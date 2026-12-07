import { useState, useEffect, useRef, useCallback } from 'react';
import Editor from './components/Editor.jsx';
import Dashboard from './components/Dashboard.jsx';
import McpControlModal from './components/McpControlModal.jsx';
import { defaultResumeData, defaultSettings } from './data/defaultData.js';
import {
  normalizeResumeData,
  normalizeSettings,
  patchHeader,
  addSectionToData,
  updateSectionInData,
  removeSectionFromData,
  reorderSectionsInData,
  addEntryToSection,
  updateEntryInSection,
  removeEntryFromSection,
  applySettingsPatch,
} from './data/resumeOperations.js';
import {
  VALID_TEMPLATE_IDS,
  getTemplateDefaults,
  buildResumeLaTeX,
} from './latex/templates.js';
import {
  loadResumesList,
  createResume,
  loadResume,
  saveResume,
  setLastActiveResumeId,
  getLastActiveResumeId,
  exportFullBackup,
} from './utils/storageManager.js';
import { saveVersion, loadVersions } from './utils/versionManager.js';
import { registerRessieWebMcpTools } from './mcp/webMcp.js';
import {
  DEFAULT_BRIDGE_URL,
  isLoopbackUrl,
  loadBridgeConfig,
  saveBridgeConfig,
  checkBridgeHealth,
  pullBridgeState,
  pushBridgeState,
  applyBridgeBackupToLocalStorage,
  subscribeBridgeEvents,
} from './mcp/bridgeClient.js';

export default function App() {
  // Navigation
  const [view, setView] = useState('dashboard'); // 'dashboard' | 'editor'
  const [activeResumeId, setActiveResumeId] = useState(null);
  const [resumesList, setResumesList] = useState([]);

  // Editor state
  const [resumeData, setResumeData] = useState(defaultResumeData);
  const [settings, setSettings] = useState(defaultSettings);
  const [isSaving, setIsSaving] = useState(false);
  const [externalSyncTick, setExternalSyncTick] = useState(0);

  // MCP & Bridge state
  const [showMcpModal, setShowMcpModal] = useState(false);
  const [webMcpStatus, setWebMcpStatus] = useState({
    supported: false,
    apiSource: null,
    registeredCount: 0,
  });
  const [bridgeConfig, setBridgeConfig] = useState(() => loadBridgeConfig());
  const [bridgeStatus, setBridgeStatus] = useState('disconnected'); // 'disconnected' | 'connecting' | 'connected' | 'error'
  const [bridgeRevision, setBridgeRevision] = useState(null);
  const [bridgeLastSyncAt, setBridgeLastSyncAt] = useState(null);
  const [bridgeError, setBridgeError] = useState('');
  const [bridgeFeedback, setBridgeFeedback] = useState('');
  const [isBridgeSyncing, setIsBridgeSyncing] = useState(false);

  // Live snapshot ref so WebMCP tools and SSE handlers always read/mutate latest state
  const liveStateRef = useRef({
    view,
    activeResumeId,
    resumeData,
    settings,
    resumesList,
  });
  liveStateRef.current = {
    view,
    activeResumeId,
    resumeData,
    settings,
    resumesList,
  };

  // Bridge coordination refs
  const bridgeConfigRef = useRef(bridgeConfig);
  bridgeConfigRef.current = bridgeConfig;
  const bridgeConnectedRef = useRef(false);
  const bridgeUnsubscribeRef = useRef(null);
  const connectAttemptIdRef = useRef(0);
  const pushDebounceTimerRef = useRef(null);
  const lastSyncedRevisionRef = useRef(0);
  const pushInFlightRef = useRef(0);
  const deferredSseRevisionRef = useRef(0);
  const suppressNextAutoPushRef = useRef(false);

  // Theme
  // Paper is the default ground; dark mode is the inversion, taken only when
  // the system explicitly asks for it.
  const [theme, setTheme] = useState(
    () => localStorage.getItem('theme') ??
          (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  );

  // Apply theme
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  // Load resumes list on mount
  useEffect(() => {
    const list = loadResumesList();
    setResumesList(list);

    // Restore last active resume if exists and no data loaded
    const lastId = getLastActiveResumeId();
    if (lastId && list.find(r => r.id === lastId)) {
      // Don't auto-open editor, just note it for later
      setActiveResumeId(lastId);
    }
  }, []);

  // Apply a pulled bridge backup cleanly into localStorage + React state
  const applyRemoteBackup = useCallback((pullResult) => {
    const { backup, revision } = pullResult;
    suppressNextAutoPushRef.current = true;
    try {
      const result = applyBridgeBackupToLocalStorage(backup);
      lastSyncedRevisionRef.current = Math.max(
        lastSyncedRevisionRef.current,
        typeof revision === 'number' ? revision : 0
      );
      setBridgeRevision(typeof revision === 'number' ? revision : 0);
      setBridgeLastSyncAt(Date.now());

      const nextList = loadResumesList();
      const cur = liveStateRef.current;

      if (cur.view === 'editor' && cur.activeResumeId) {
        const stillExists = nextList.some((r) => r.id === cur.activeResumeId);
        if (stillExists) {
          const reloaded = loadResume(cur.activeResumeId);
          if (reloaded) {
            liveStateRef.current = {
              ...cur,
              resumesList: nextList,
              resumeData: reloaded.data,
              settings: reloaded.settings,
            };
            setResumeData(reloaded.data);
            setSettings(reloaded.settings);
          } else {
            liveStateRef.current = { ...cur, resumesList: nextList };
          }
        } else {
          liveStateRef.current = {
            ...cur,
            view: 'dashboard',
            activeResumeId: null,
            resumesList: nextList,
          };
          setView('dashboard');
          setActiveResumeId(null);
          setLastActiveResumeId(null);
        }
      } else {
        liveStateRef.current = { ...cur, resumesList: nextList };
      }

      setResumesList(nextList);
      setExternalSyncTick((t) => t + 1);
      return result;
    } finally {
      suppressNextAutoPushRef.current = false;
    }
  }, []);

  const pushLocalStateToBridge = useCallback(
    async (urlOverride) => {
      const targetUrl = urlOverride || bridgeConfigRef.current.url || DEFAULT_BRIDGE_URL;
      const raw = exportFullBackup();
      if (!raw) {
        throw new Error('Failed to export local backup');
      }
      const backupObj = JSON.parse(raw);

      pushInFlightRef.current += 1;
      try {
        const res = await pushBridgeState(targetUrl, backupObj);
        const rev = typeof res?.revision === 'number' ? res.revision : lastSyncedRevisionRef.current;
        // Record returned revision BEFORE SSE triggers a self-pull loop
        lastSyncedRevisionRef.current = Math.max(lastSyncedRevisionRef.current, rev);
        setBridgeRevision(rev);
        setBridgeLastSyncAt(Date.now());
        return { revision: rev, count: backupObj.resumes.length };
      } finally {
        pushInFlightRef.current = Math.max(0, pushInFlightRef.current - 1);
        if (pushInFlightRef.current === 0) {
          const pendingRev = deferredSseRevisionRef.current;
          deferredSseRevisionRef.current = 0;
          if (
            pendingRev > lastSyncedRevisionRef.current &&
            bridgeConnectedRef.current &&
            bridgeConfigRef.current.autoSync
          ) {
            pullBridgeState(targetUrl)
              .then((pulled) => {
                if (pulled.revision > lastSyncedRevisionRef.current) {
                  applyRemoteBackup(pulled);
                }
              })
              .catch((err) => setBridgeError(err.message || 'Bridge sync pull failed'));
          }
        }
      }
    },
    [applyRemoteBackup]
  );

  const scheduleBridgeAutoPush = useCallback(() => {
    if (suppressNextAutoPushRef.current) return;
    if (!bridgeConnectedRef.current || !bridgeConfigRef.current.autoSync) return;
    clearTimeout(pushDebounceTimerRef.current);
    pushDebounceTimerRef.current = setTimeout(() => {
      if (!bridgeConnectedRef.current || !bridgeConfigRef.current.autoSync) return;
      pushLocalStateToBridge().catch((err) => {
        setBridgeError(err.message || 'Auto-sync push to bridge failed');
      });
    }, 400);
  }, [pushLocalStateToBridge]);

  const disconnectBridge = useCallback(({ keepConfig = false } = {}) => {
    connectAttemptIdRef.current += 1;
    clearTimeout(pushDebounceTimerRef.current);
    if (bridgeUnsubscribeRef.current) {
      bridgeUnsubscribeRef.current();
      bridgeUnsubscribeRef.current = null;
    }
    bridgeConnectedRef.current = false;
    setBridgeStatus('disconnected');
    setBridgeError('');
    if (!keepConfig) {
      setBridgeFeedback('');
      const nextCfg = saveBridgeConfig({
        ...bridgeConfigRef.current,
        enabled: false,
      });
      bridgeConfigRef.current = nextCfg;
      setBridgeConfig(nextCfg);
    }
  }, []);

  const connectBridge = useCallback(
    async (urlOverride, configOverride) => {
      const candidateUrl = (urlOverride || bridgeConfigRef.current.url || DEFAULT_BRIDGE_URL).trim();
      if (!isLoopbackUrl(candidateUrl)) {
        setBridgeStatus('error');
        setBridgeError(
          'Bridge URL must use http:// with a loopback host (127.0.0.1, localhost, or [::1]).'
        );
        return;
      }

      if (bridgeUnsubscribeRef.current) {
        bridgeUnsubscribeRef.current();
        bridgeUnsubscribeRef.current = null;
      }
      clearTimeout(pushDebounceTimerRef.current);
      bridgeConnectedRef.current = false;

      const nextCfg = saveBridgeConfig({
        ...(configOverride || bridgeConfigRef.current),
        enabled: true,
        url: candidateUrl,
      });
      bridgeConfigRef.current = nextCfg;
      setBridgeConfig(nextCfg);

      const attemptId = ++connectAttemptIdRef.current;
      setBridgeStatus('connecting');
      setBridgeError('');
      setBridgeFeedback('');

      try {
        await checkBridgeHealth(nextCfg.url);
        if (attemptId !== connectAttemptIdRef.current) return;

        const initialPull = await pullBridgeState(nextCfg.url);
        if (attemptId !== connectAttemptIdRef.current) return;

        const remoteResumes = initialPull.backup.resumes || [];
        const localResumes = loadResumesList();

        lastSyncedRevisionRef.current = initialPull.revision || 0;
        setBridgeRevision(initialPull.revision ?? 0);

        if (nextCfg.autoSync) {
          if (remoteResumes.length > 0) {
            applyRemoteBackup(initialPull);
            setBridgeFeedback(
              `Synced ${remoteResumes.length} resume${remoteResumes.length === 1 ? '' : 's'} from bridge (rev #${initialPull.revision}).`
            );
          } else if (localResumes.length > 0) {
            const pushed = await pushLocalStateToBridge(nextCfg.url);
            if (attemptId !== connectAttemptIdRef.current) return;
            setBridgeFeedback(
              `Pushed ${pushed.count} local resume${pushed.count === 1 ? '' : 's'} to bridge (rev #${pushed.revision}).`
            );
          }
        }

        const unsubscribe = subscribeBridgeEvents(nextCfg.url, {
          onConnected: (payload) => {
            if (attemptId !== connectAttemptIdRef.current) return;
            bridgeConnectedRef.current = true;
            setBridgeStatus('connected');
            setBridgeError('');
            const rev = typeof payload?.revision === 'number' ? payload.revision : null;
            if (rev !== null) {
              setBridgeRevision(rev);
              if (
                bridgeConfigRef.current.autoSync &&
                rev > lastSyncedRevisionRef.current &&
                pushInFlightRef.current === 0
              ) {
                pullBridgeState(nextCfg.url)
                  .then((pulled) => {
                    if (attemptId === connectAttemptIdRef.current) {
                      applyRemoteBackup(pulled);
                    }
                  })
                  .catch((err) => setBridgeError(err.message || 'Failed to sync bridge state'));
              }
            }
          },
          onUpdate: (event) => {
            if (attemptId !== connectAttemptIdRef.current) return;
            const rev = typeof event?.revision === 'number' ? event.revision : 0;
            if (!bridgeConfigRef.current.autoSync) {
              if (rev > 0) setBridgeRevision(rev);
              return;
            }
            if (pushInFlightRef.current > 0) {
              deferredSseRevisionRef.current = Math.max(deferredSseRevisionRef.current, rev);
              return;
            }
            if (rev > lastSyncedRevisionRef.current || rev === 0) {
              pullBridgeState(nextCfg.url)
                .then((pulled) => {
                  if (attemptId !== connectAttemptIdRef.current) return;
                  if (pulled.revision > lastSyncedRevisionRef.current || rev === 0) {
                    applyRemoteBackup(pulled);
                    setBridgeFeedback(`Synced update from MCP bridge (rev #${pulled.revision}).`);
                  }
                })
                .catch((err) => setBridgeError(err.message || 'Failed to pull bridge update'));
            }
          },
          onError: () => {
            if (attemptId !== connectAttemptIdRef.current) return;
            bridgeConnectedRef.current = false;
            setBridgeStatus('error');
            setBridgeError(
              `Bridge SSE error at ${nextCfg.url}. Ensure "npm run mcp:http" is running.`
            );
          },
        });

        if (attemptId !== connectAttemptIdRef.current) {
          unsubscribe();
          return;
        }

        bridgeUnsubscribeRef.current = unsubscribe;
        bridgeConnectedRef.current = true;
        setBridgeStatus('connected');
      } catch (err) {
        if (attemptId !== connectAttemptIdRef.current) return;
        bridgeConnectedRef.current = false;
        setBridgeStatus('error');
        setBridgeError(err.message || `Failed to connect to bridge at ${nextCfg.url}`);
      }
    },
    [applyRemoteBackup, pushLocalStateToBridge]
  );

  // Reconnect automatically on mount ONLY if user previously opted in
  useEffect(() => {
    const initialCfg = loadBridgeConfig();
    if (initialCfg.enabled) {
      connectBridge(initialCfg.url, initialCfg);
    }
    return () => {
      disconnectBridge({ keepConfig: true });
    };
  }, [connectBridge, disconnectBridge]);

  const handleToggleAutoSync = useCallback((nextAutoSync) => {
    const nextCfg = saveBridgeConfig({
      ...bridgeConfigRef.current,
      autoSync: Boolean(nextAutoSync),
    });
    bridgeConfigRef.current = nextCfg;
    setBridgeConfig(nextCfg);
  }, []);

  const handlePushBridge = useCallback(async () => {
    setIsBridgeSyncing(true);
    setBridgeError('');
    setBridgeFeedback('');
    try {
      const res = await pushLocalStateToBridge();
      setBridgeFeedback(
        `Pushed ${res.count} resume${res.count === 1 ? '' : 's'} to MCP bridge (rev #${res.revision}).`
      );
    } catch (err) {
      setBridgeError(err.message || 'Failed to push browser state to bridge');
    } finally {
      setIsBridgeSyncing(false);
    }
  }, [pushLocalStateToBridge]);

  const handlePullBridge = useCallback(async () => {
    setIsBridgeSyncing(true);
    setBridgeError('');
    setBridgeFeedback('');
    try {
      const pulled = await pullBridgeState(bridgeConfigRef.current.url);
      const applied = applyRemoteBackup(pulled);
      setBridgeFeedback(
        `Pulled ${applied.appliedCount} resume${applied.appliedCount === 1 ? '' : 's'} from MCP bridge (rev #${pulled.revision}).`
      );
    } catch (err) {
      setBridgeError(err.message || 'Failed to pull bridge state');
    } finally {
      setIsBridgeSyncing(false);
    }
  }, [applyRemoteBackup]);

  // Helper for WebMCP tools to commit active resume edits safely
  const commitActiveWebMcpEdit = useCallback(
    (nextData, nextSettings) => {
      const cur = liveStateRef.current;
      if (cur.view !== 'editor' || !cur.activeResumeId) {
        throw new Error(
          'No resume is currently open in the editor. Use ressie_list_resumes and ressie_open_resume first.'
        );
      }
      saveResume(cur.activeResumeId, nextData, nextSettings);
      const nextList = loadResumesList();
      liveStateRef.current = {
        ...cur,
        resumeData: nextData,
        settings: nextSettings,
        resumesList: nextList,
      };
      setResumeData(nextData);
      setSettings(nextSettings);
      setResumesList(nextList);
      scheduleBridgeAutoPush();
      return cur.activeResumeId;
    },
    [scheduleBridgeAutoPush]
  );

  // Register W3C WebMCP tools against live controller
  const webMcpControllerRef = useRef(null);
  webMcpControllerRef.current = {
    getState: () => {
      const cur = liveStateRef.current;
      return {
        ...cur,
        versions:
          cur.view === 'editor' && cur.activeResumeId ? loadVersions(cur.activeResumeId) : [],
      };
    },
    refreshFromStorage: () => {
      const nextList = loadResumesList();
      liveStateRef.current = { ...liveStateRef.current, resumesList: nextList };
      setResumesList(nextList);
      return nextList;
    },
    getResume: (id) => {
      const list = loadResumesList();
      const metadata = list.find((r) => r.id === id) || null;
      const loaded = loadResume(id);
      if (!metadata || !loaded) return null;
      return {
        metadata,
        data: loaded.data,
        settings: loaded.settings,
        versions: loadVersions(id),
      };
    },
    openResume: (id) => {
      const list = loadResumesList();
      const metadata = list.find((r) => r.id === id);
      const resume = loadResume(id);
      if (!metadata || !resume) return null;
      liveStateRef.current = {
        ...liveStateRef.current,
        view: 'editor',
        activeResumeId: id,
        resumeData: resume.data,
        settings: resume.settings,
        resumesList: list,
      };
      setActiveResumeId(id);
      setResumeData(resume.data);
      setSettings(resume.settings);
      setResumesList(list);
      setView('editor');
      setLastActiveResumeId(id);
      return {
        view: 'editor',
        activeResumeId: id,
        metadata,
        data: resume.data,
        settings: resume.settings,
      };
    },
    createResume: ({ name, template = 'jakes', openInEditor = true, data, settings: initSettings } = {}) => {
      const normalizedData = data ? normalizeResumeData(data) : defaultResumeData;
      const mergedSettings = initSettings
        ? normalizeSettings({ ...initSettings, template }, template)
        : normalizeSettings({ ...defaultSettings, ...getTemplateDefaults(template), template }, template);
      const created = createResume(name, template, normalizedData, mergedSettings);
      const nextList = loadResumesList();
      const metadata = nextList.find((r) => r.id === created.id) || created;

      if (openInEditor) {
        liveStateRef.current = {
          ...liveStateRef.current,
          view: 'editor',
          activeResumeId: created.id,
          resumeData: created.data,
          settings: created.settings,
          resumesList: nextList,
        };
        setActiveResumeId(created.id);
        setResumeData(created.data);
        setSettings(created.settings);
        setView('editor');
        setLastActiveResumeId(created.id);
      } else {
        liveStateRef.current = { ...liveStateRef.current, resumesList: nextList };
      }

      setResumesList(nextList);
      scheduleBridgeAutoPush();
      return {
        id: created.id,
        view: openInEditor ? 'editor' : liveStateRef.current.view,
        metadata,
        data: created.data,
        settings: created.settings,
      };
    },
    updateHeader: (patch) => {
      const cur = liveStateRef.current;
      if (cur.view !== 'editor' || !cur.activeResumeId) {
        throw new Error(
          'No resume is currently open in the editor. Use ressie_list_resumes and ressie_open_resume first.'
        );
      }
      const nextData = patchHeader(cur.resumeData, patch);
      const id = commitActiveWebMcpEdit(nextData, cur.settings);
      return { activeResumeId: id, header: nextData.header };
    },
    manageSection: ({ action, sectionId, type, title, entries, index, sectionIds }) => {
      const cur = liveStateRef.current;
      if (cur.view !== 'editor' || !cur.activeResumeId) {
        throw new Error(
          'No resume is currently open in the editor. Use ressie_list_resumes and ressie_open_resume first.'
        );
      }
      let nextData = cur.resumeData;
      let section = null;
      let removed = null;
      if (action === 'add') {
        const res = addSectionToData(cur.resumeData, { type, title, entries, index });
        nextData = res.data;
        section = res.section;
      } else if (action === 'update') {
        const res = updateSectionInData(cur.resumeData, sectionId, { title, entries });
        nextData = res.data;
        section = res.section;
      } else if (action === 'remove') {
        const res = removeSectionFromData(cur.resumeData, sectionId);
        nextData = res.data;
        removed = res.removed;
      } else if (action === 'reorder') {
        nextData = reorderSectionsInData(cur.resumeData, sectionIds);
      } else {
        throw new Error(`Unsupported section action "${action}"`);
      }
      const id = commitActiveWebMcpEdit(nextData, cur.settings);
      return { activeResumeId: id, section, removed, sections: nextData.sections };
    },
    manageEntry: ({ action, sectionId, entryId, entry, index }) => {
      const cur = liveStateRef.current;
      if (cur.view !== 'editor' || !cur.activeResumeId) {
        throw new Error(
          'No resume is currently open in the editor. Use ressie_list_resumes and ressie_open_resume first.'
        );
      }
      let res;
      if (action === 'add') {
        res = addEntryToSection(cur.resumeData, sectionId, entry, index);
      } else if (action === 'update') {
        res = updateEntryInSection(cur.resumeData, sectionId, entryId, entry);
      } else if (action === 'remove') {
        res = removeEntryFromSection(cur.resumeData, sectionId, entryId);
      } else {
        throw new Error(`Unsupported entry action "${action}"`);
      }
      const id = commitActiveWebMcpEdit(res.data, cur.settings);
      return {
        activeResumeId: id,
        entry: res.entry ?? null,
        removed: res.removed ?? null,
        section: res.section,
      };
    },
    updateSettings: (patch, { applyDefaults = true } = {}) => {
      const cur = liveStateRef.current;
      if (cur.view !== 'editor' || !cur.activeResumeId) {
        throw new Error(
          'No resume is currently open in the editor. Use ressie_list_resumes and ressie_open_resume first.'
        );
      }
      const nextSettings = applySettingsPatch(cur.settings, patch, { applyDefaults });
      const id = commitActiveWebMcpEdit(cur.resumeData, nextSettings);
      return { activeResumeId: id, settings: nextSettings };
    },
    saveCheckpoint: (label = '') => {
      const cur = liveStateRef.current;
      if (cur.view !== 'editor' || !cur.activeResumeId) {
        throw new Error(
          'No resume is currently open in the editor. Use ressie_list_resumes and ressie_open_resume first.'
        );
      }
      saveResume(cur.activeResumeId, cur.resumeData, cur.settings);
      const version = saveVersion(cur.activeResumeId, cur.resumeData, cur.settings, label, true);
      const nextList = loadResumesList();
      liveStateRef.current = { ...cur, resumesList: nextList };
      setResumesList(nextList);
      setExternalSyncTick((t) => t + 1);
      scheduleBridgeAutoPush();
      return { activeResumeId: cur.activeResumeId, version };
    },
    generateLatex: ({ resumeId, template } = {}) => {
      const cur = liveStateRef.current;
      const isEditorOpen = Boolean(cur.view === 'editor' && cur.activeResumeId);
      let targetId = resumeId;
      let targetData;
      let targetSettings;

      if (resumeId && (!isEditorOpen || resumeId !== cur.activeResumeId)) {
        const loaded = loadResume(resumeId);
        if (!loaded) {
          throw new Error(`Resume not found: "${resumeId}"`);
        }
        targetData = loaded.data;
        targetSettings = loaded.settings;
      } else if (isEditorOpen) {
        targetId = cur.activeResumeId;
        targetData = cur.resumeData;
        targetSettings = cur.settings;
      } else {
        throw new Error(
          'No resume is active and no resumeId was provided. Pass resumeId or open a resume first.'
        );
      }

      if (template !== undefined && !VALID_TEMPLATE_IDS.includes(template)) {
        throw new Error(`Invalid template "${template}"`);
      }

      const effectiveSettings = template
        ? { ...targetSettings, template }
        : targetSettings;
      const latex = buildResumeLaTeX(targetData, effectiveSettings);
      return {
        resumeId: targetId,
        template: effectiveSettings?.template || 'jakes',
        latex,
      };
    },
  };

  useEffect(() => {
    const proxyController = {
      getState: (...args) => webMcpControllerRef.current.getState(...args),
      refreshFromStorage: (...args) => webMcpControllerRef.current.refreshFromStorage(...args),
      getResume: (...args) => webMcpControllerRef.current.getResume(...args),
      openResume: (...args) => webMcpControllerRef.current.openResume(...args),
      createResume: (...args) => webMcpControllerRef.current.createResume(...args),
      updateHeader: (...args) => webMcpControllerRef.current.updateHeader(...args),
      manageSection: (...args) => webMcpControllerRef.current.manageSection(...args),
      manageEntry: (...args) => webMcpControllerRef.current.manageEntry(...args),
      updateSettings: (...args) => webMcpControllerRef.current.updateSettings(...args),
      saveCheckpoint: (...args) => webMcpControllerRef.current.saveCheckpoint(...args),
      generateLatex: (...args) => webMcpControllerRef.current.generateLatex(...args),
    };
    const registration = registerRessieWebMcpTools(proxyController);
    setWebMcpStatus({
      supported: registration.supported,
      apiSource: registration.apiSource,
      registeredCount: registration.registeredTools.length,
    });
    return () => {
      registration.unregister();
    };
  }, []);

  const handleSelectResume = (resumeId, createOptions = null) => {
    if (createOptions) {
      // Create new resume
      const newResume = createResume(
        createOptions.name,
        createOptions.template,
        defaultResumeData,
        defaultSettings
      );
      const newList = loadResumesList();
      liveStateRef.current = {
        view: 'editor',
        activeResumeId: newResume.id,
        resumeData: newResume.data,
        settings: newResume.settings,
        resumesList: newList,
      };
      setResumesList(newList);
      setActiveResumeId(newResume.id);
      setResumeData(newResume.data);
      setSettings(newResume.settings);
      setView('editor');
      setLastActiveResumeId(newResume.id);
      scheduleBridgeAutoPush();
    } else {
      // Load existing resume
      const resume = loadResume(resumeId);
      if (resume) {
        liveStateRef.current = {
          ...liveStateRef.current,
          view: 'editor',
          activeResumeId: resumeId,
          resumeData: resume.data,
          settings: resume.settings,
        };
        setActiveResumeId(resumeId);
        setResumeData(resume.data);
        setSettings(resume.settings);
        setView('editor');
        setLastActiveResumeId(resumeId);
      }
    }
  };

  const handleSaveResume = async () => {
    const id = liveStateRef.current.activeResumeId;
    if (!id) return;
    setIsSaving(true);
    try {
      saveResume(id, liveStateRef.current.resumeData, liveStateRef.current.settings);
      const newList = loadResumesList();
      liveStateRef.current = { ...liveStateRef.current, resumesList: newList };
      setResumesList(newList);
      scheduleBridgeAutoPush();
    } finally {
      setIsSaving(false);
    }
  };

  const handleRestoreVersion = (restoredData, restoredSettings) => {
    const id = liveStateRef.current.activeResumeId;
    if (!id) return;
    saveResume(id, restoredData, restoredSettings);
    const newList = loadResumesList();
    liveStateRef.current = {
      ...liveStateRef.current,
      resumeData: restoredData,
      settings: restoredSettings,
      resumesList: newList,
    };
    setResumeData(restoredData);
    setSettings(restoredSettings);
    setResumesList(newList);
    scheduleBridgeAutoPush();
  };

  const handleDashboardUpdate = useCallback(
    (newList) => {
      liveStateRef.current = { ...liveStateRef.current, resumesList: newList };
      setResumesList(newList);
      scheduleBridgeAutoPush();
    },
    [scheduleBridgeAutoPush]
  );

  const handleBackToDashboard = () => {
    const newList = loadResumesList();
    liveStateRef.current = {
      ...liveStateRef.current,
      view: 'dashboard',
      activeResumeId: null,
      resumesList: newList,
    };
    setView('dashboard');
    setActiveResumeId(null);
    // Reload list in case other tabs or external updates made changes
    setResumesList(newList);
  };

  const badgeState =
    bridgeStatus === 'connected'
      ? 'connected'
      : bridgeStatus === 'connecting'
        ? 'connecting'
        : bridgeStatus === 'error'
          ? 'error'
          : webMcpStatus.supported
            ? 'webmcp'
            : 'idle';

  const mcpStatus = {
    connected: bridgeStatus === 'connected',
    badgeState,
    label:
      bridgeStatus === 'connected'
        ? `MCP Control (Bridge Connected · rev #${bridgeRevision ?? 0})`
        : bridgeStatus === 'error'
          ? 'MCP Control (Bridge Error)'
          : webMcpStatus.supported
            ? `MCP Control (WebMCP Active via ${webMcpStatus.apiSource})`
            : 'MCP Control',
  };

  return (
    <>
      {view === 'editor' && activeResumeId ? (
        <Editor
          resumeData={resumeData}
          setResumeData={setResumeData}
          settings={settings}
          setSettings={setSettings}
          onBack={handleBackToDashboard}
          theme={theme}
          toggleTheme={toggleTheme}
          onSave={handleSaveResume}
          onRestoreVersion={handleRestoreVersion}
          onVersionChange={scheduleBridgeAutoPush}
          externalSyncTick={externalSyncTick}
          isSaving={isSaving}
          activeResumeId={activeResumeId}
          onOpenMcp={() => setShowMcpModal(true)}
          mcpStatus={mcpStatus}
        />
      ) : (
        <Dashboard
          resumesList={resumesList}
          onSelectResume={handleSelectResume}
          onUpdate={handleDashboardUpdate}
          theme={theme}
          toggleTheme={toggleTheme}
          onOpenMcp={() => setShowMcpModal(true)}
          mcpStatus={mcpStatus}
        />
      )}

      {showMcpModal && (
        <McpControlModal
          onClose={() => setShowMcpModal(false)}
          webMcpStatus={webMcpStatus}
          bridgeConfig={bridgeConfig}
          bridgeStatus={bridgeStatus}
          bridgeRevision={bridgeRevision}
          bridgeLastSyncAt={bridgeLastSyncAt}
          bridgeError={bridgeError}
          bridgeFeedback={bridgeFeedback}
          isSyncing={isBridgeSyncing}
          onConnectBridge={(url) => connectBridge(url)}
          onDisconnectBridge={() => disconnectBridge({ keepConfig: false })}
          onToggleAutoSync={handleToggleAutoSync}
          onPushBridge={handlePushBridge}
          onPullBridge={handlePullBridge}
        />
      )}
    </>
  );
}
