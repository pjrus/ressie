import { useState, useEffect, useRef, useCallback } from 'react';
import Editor from './components/Editor.jsx';
import Dashboard from './components/Dashboard.jsx';
import McpControlModal from './components/McpControlModal.jsx';
import { defaultResumeData, defaultSettings } from './data/defaultData.js';
import {
  loadResumesList,
  createResume,
  loadResume,
  saveResume,
  updateResumeMeta,
  setLastActiveResumeId,
  getLastActiveResumeId,
  exportFullBackup,
} from './utils/storageManager.js';
import { saveVersion, loadVersions } from './utils/versionManager.js';
import {
  registerRessieWebMcpTools,
  createRessieBrowserController,
} from './mcp/webMcp.js';
import {
  loadBridgeConfig,
  applyBridgeBackupToLocalStorage,
  createBridgeSyncController,
} from './mcp/bridgeClient.js';

function canonicalResumeContentSig(data, settings) {
  return JSON.stringify({ data: data || null, settings: settings || null });
}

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
  const [bridgeState, setBridgeState] = useState(() => ({
    config: loadBridgeConfig(),
    status: 'disconnected',
    revision: null,
    lastSyncAt: null,
    error: null,
    feedback: null,
    isSyncing: false,
    connected: false,
  }));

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

  // Tracks last synced content signature for the open resume so remote updates
  // touching only OTHER resumes never clobber unpushed local edits.
  const lastSyncedActiveSnapshotRef = useRef({ id: null, sig: null });
  const pendingPushActiveSnapshotRef = useRef(null);
  const bridgeControllerRef = useRef(null);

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

  const flushActiveResumeToStorage = useCallback(() => {
    const cur = liveStateRef.current;
    if (cur.view !== 'editor' || !cur.activeResumeId) return false;
    const stored = loadResume(cur.activeResumeId);
    const liveSig = canonicalResumeContentSig(cur.resumeData, cur.settings);
    const storedSig = stored ? canonicalResumeContentSig(stored.data, stored.settings) : null;
    if (liveSig === storedSig) return false;

    saveResume(cur.activeResumeId, cur.resumeData, cur.settings);
    const nextList = loadResumesList();
    liveStateRef.current = { ...liveStateRef.current, resumesList: nextList };
    setResumesList(nextList);
    return true;
  }, []);

  const applyRemoteBackup = useCallback((backupObj) => {
    const cur = liveStateRef.current;
    const isEditorOpen = Boolean(cur.view === 'editor' && cur.activeResumeId);
    const activeId = isEditorOpen ? cur.activeResumeId : null;
    const incomingActive = activeId
      ? (backupObj?.resumes || []).find((r) => r?.metadata?.id === activeId) || null
      : null;
    const incomingSig = incomingActive
      ? canonicalResumeContentSig(incomingActive.data, incomingActive.settings)
      : null;
    const localLiveSig = activeId
      ? canonicalResumeContentSig(cur.resumeData, cur.settings)
      : null;
    const prevSynced = lastSyncedActiveSnapshotRef.current;

    const result = applyBridgeBackupToLocalStorage(backupObj);

    if (activeId) {
      if (!incomingActive) {
        const nextList = loadResumesList();
        lastSyncedActiveSnapshotRef.current = { id: null, sig: null };
        liveStateRef.current = {
          ...cur,
          view: 'dashboard',
          activeResumeId: null,
          resumesList: nextList,
        };
        setView('dashboard');
        setActiveResumeId(null);
        setLastActiveResumeId(null);
        setResumesList(nextList);
        setExternalSyncTick((t) => t + 1);
        return result;
      }

      const activeUnchangedRemotely =
        prevSynced.id === activeId && incomingSig === prevSynced.sig;
      const localHasUnsavedEdits = localLiveSig !== incomingSig;

      if (activeUnchangedRemotely && localHasUnsavedEdits) {
        // Restore live local edits to localStorage so updates to other resumes
        // never clobber the user's active buffer.
        saveResume(activeId, cur.resumeData, cur.settings);
        const nextList = loadResumesList();
        liveStateRef.current = { ...cur, resumesList: nextList };
        setResumesList(nextList);
        return result;
      }

      if (incomingSig === localLiveSig) {
        lastSyncedActiveSnapshotRef.current = { id: activeId, sig: incomingSig };
        const nextList = loadResumesList();
        liveStateRef.current = { ...cur, resumesList: nextList };
        setResumesList(nextList);
        return result;
      }

      const reloaded = loadResume(activeId);
      const nextList = loadResumesList();
      if (reloaded) {
        lastSyncedActiveSnapshotRef.current = {
          id: activeId,
          sig: canonicalResumeContentSig(reloaded.data, reloaded.settings),
        };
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
      setResumesList(nextList);
      setExternalSyncTick((t) => t + 1);
      return result;
    }

    const nextList = loadResumesList();
    liveStateRef.current = { ...cur, resumesList: nextList };
    setResumesList(nextList);
    setExternalSyncTick((t) => t + 1);
    return result;
  }, []);

  if (!bridgeControllerRef.current) {
    bridgeControllerRef.current = createBridgeSyncController({
      loadLocalBackup: () => {
        flushActiveResumeToStorage();
        const raw = exportFullBackup();
        const parsed = raw
          ? JSON.parse(raw)
          : { version: '1.0', exportedAt: new Date().toISOString(), resumes: [] };
        const cur = liveStateRef.current;
        if (cur.view === 'editor' && cur.activeResumeId) {
          const item = parsed.resumes.find((r) => r?.metadata?.id === cur.activeResumeId);
          pendingPushActiveSnapshotRef.current = item
            ? {
                id: cur.activeResumeId,
                sig: canonicalResumeContentSig(item.data, item.settings),
              }
            : null;
        } else {
          pendingPushActiveSnapshotRef.current = null;
        }
        return parsed;
      },
      applyLocalBackup: applyRemoteBackup,
      onStateChange: (next) => {
        setBridgeState(next);
        if (
          !next.isSyncing &&
          next.status === 'connected' &&
          !next.error &&
          pendingPushActiveSnapshotRef.current
        ) {
          lastSyncedActiveSnapshotRef.current = pendingPushActiveSnapshotRef.current;
          pendingPushActiveSnapshotRef.current = null;
        }
      },
    });
  }

  const scheduleBridgeAutoPush = useCallback(() => {
    bridgeControllerRef.current?.scheduleAutoPush();
  }, []);

  // Reconnect automatically on mount ONLY if user previously opted in
  useEffect(() => {
    const controller = bridgeControllerRef.current;
    const initialCfg = loadBridgeConfig();
    if (initialCfg.enabled) {
      void controller.connect(initialCfg.url, { autoSync: initialCfg.autoSync });
    }
    return () => {
      controller.destroy();
    };
  }, []);

  const syncUiStateFromController = useCallback((patch) => {
    const cur = liveStateRef.current;
    const next = {
      ...cur,
      ...patch,
    };
    liveStateRef.current = next;
    if (patch.view === 'dashboard') {
      lastSyncedActiveSnapshotRef.current = { id: null, sig: null };
    } else if (patch.activeResumeId !== undefined && patch.resumeData !== undefined) {
      lastSyncedActiveSnapshotRef.current = {
        id: patch.activeResumeId,
        sig: canonicalResumeContentSig(
          patch.resumeData,
          patch.settings ?? cur.settings
        ),
      };
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'view')) setView(patch.view);
    if (Object.prototype.hasOwnProperty.call(patch, 'activeResumeId')) {
      setActiveResumeId(patch.activeResumeId);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'resumeData')) {
      setResumeData(patch.resumeData);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'settings')) {
      setSettings(patch.settings);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'resumesList')) {
      setResumesList(patch.resumesList);
    }
  }, []);

  // Register W3C WebMCP tools against live controller
  const webMcpControllerRef = useRef(null);
  webMcpControllerRef.current = createRessieBrowserController({
    getState: () => liveStateRef.current,
    setState: syncUiStateFromController,
    loadResumesList,
    loadResume,
    saveResume,
    createResumeRecord: ({ name, template, data, settings }) =>
      createResume(name, template, data || defaultResumeData, settings || defaultSettings),
    setLastActiveResumeId,
    loadVersions,
    saveVersion,
    flushActiveResume: flushActiveResumeToStorage,
    onScheduleBridgePush: scheduleBridgeAutoPush,
    onExternalSyncTick: () => setExternalSyncTick((t) => t + 1),
  });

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
    flushActiveResumeToStorage();
    if (createOptions) {
      // Create new resume
      const newResume = createResume(
        createOptions.name,
        createOptions.template,
        defaultResumeData,
        defaultSettings
      );
      const newList = loadResumesList();
      lastSyncedActiveSnapshotRef.current = {
        id: newResume.id,
        sig: canonicalResumeContentSig(newResume.data, newResume.settings),
      };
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
        lastSyncedActiveSnapshotRef.current = {
          id: resumeId,
          sig: canonicalResumeContentSig(resume.data, resume.settings),
        };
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

  const handleAutoSaveResume = useCallback(
    (id, nextData, nextSettings) => {
      if (!id) return;
      saveResume(id, nextData, nextSettings);
      const newList = loadResumesList();
      liveStateRef.current = { ...liveStateRef.current, resumesList: newList };
      setResumesList(newList);
      scheduleBridgeAutoPush();
    },
    [scheduleBridgeAutoPush]
  );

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
    const didFlush = flushActiveResumeToStorage();
    const newList = loadResumesList();
    lastSyncedActiveSnapshotRef.current = { id: null, sig: null };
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
    if (didFlush) {
      scheduleBridgeAutoPush();
    }
  };

  const handleRenameActiveResume = useCallback((nextName) => {
    const id = liveStateRef.current.activeResumeId;
    const trimmed = (nextName || '').trim();
    if (!id || !trimmed) return;
    updateResumeMeta(id, { name: trimmed });
    const nextList = loadResumesList();
    liveStateRef.current = { ...liveStateRef.current, resumesList: nextList };
    setResumesList(nextList);
    scheduleBridgeAutoPush();
  }, [scheduleBridgeAutoPush]);

  const activeResumeMeta = resumesList.find((r) => r.id === activeResumeId) || null;

  const badgeState =
    bridgeState.status === 'connected'
      ? 'connected'
      : bridgeState.status === 'connecting'
        ? 'connecting'
        : bridgeState.status === 'error'
          ? 'error'
          : webMcpStatus.supported
            ? 'webmcp'
            : 'idle';

  const mcpStatus = {
    connected: bridgeState.status === 'connected',
    badgeState,
    label:
      bridgeState.status === 'connected'
        ? `MCP Control (Bridge Connected · rev #${bridgeState.revision ?? 0})`
        : bridgeState.status === 'error'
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
          onAutoSave={handleAutoSaveResume}
          onRestoreVersion={handleRestoreVersion}
          onVersionChange={scheduleBridgeAutoPush}
          externalSyncTick={externalSyncTick}
          isSaving={isSaving}
          activeResumeId={activeResumeId}
          resumeName={activeResumeMeta?.name || 'Untitled resume'}
          onRenameResume={handleRenameActiveResume}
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
          bridgeConfig={bridgeState.config}
          bridgeStatus={bridgeState.status}
          bridgeRevision={bridgeState.revision}
          bridgeLastSyncAt={bridgeState.lastSyncAt}
          bridgeError={bridgeState.error}
          bridgeFeedback={bridgeState.feedback}
          isSyncing={bridgeState.isSyncing}
          onConnectBridge={(url) => bridgeControllerRef.current?.connect(url)}
          onDisconnectBridge={() => bridgeControllerRef.current?.disconnect({ disableConfig: true })}
          onToggleAutoSync={(next) => bridgeControllerRef.current?.toggleAutoSync(next)}
          onPushBridge={() => bridgeControllerRef.current?.push({ source: 'manual' })}
          onPullBridge={() => bridgeControllerRef.current?.pull()}
        />
      )}
    </>
  );
}
