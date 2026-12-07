#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { loadSkills } from '@modelcontextprotocol/server/ext/skills/node';
import {
  toNodeHandler,
  localhostHostValidation,
  localhostOriginValidation,
} from '@modelcontextprotocol/node';
import { RessieStore, StoreValidationError, resolveStorePath } from './store.js';
import { createRessieMcpServer, getAffectedResourceUris } from './server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SKILLS_DIR = path.join(__dirname, 'skills');
const MAX_BRIDGE_BODY_BYTES = 4 * 1024 * 1024;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const SSE_KEEPALIVE_MS = 15_000;
const DISK_POLL_INTERVAL_MS = 1500;

function isLoopbackHost(host) {
  return LOOPBACK_HOSTS.has(String(host || '').toLowerCase());
}

function isAllowedLoopbackOrigin(origin) {
  if (typeof origin !== 'string' || !origin) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return isLoopbackHost(parsed.hostname);
  } catch {
    return false;
  }
}

function applyLoopbackCors(req, res) {
  const origin = req.headers.origin;
  if (isAllowedLoopbackOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Accept, Authorization, Mcp-Protocol-Version, Mcp-Method, Mcp-Name'
    );
    res.setHeader('Access-Control-Expose-Headers', 'Mcp-Protocol-Version');
  }
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Content-Length': String(Buffer.byteLength(body)),
    ...extraHeaders,
  });
  res.end(body);
}

class BodyTooLargeError extends Error {
  constructor(limit) {
    super(`Request body exceeds ${limit} bytes`);
    this.name = 'BodyTooLargeError';
    this.status = 413;
  }
}

async function readJsonBody(req, maxBytes = MAX_BRIDGE_BODY_BYTES) {
  const contentLength = req.headers['content-length'];
  if (contentLength !== undefined && Number(contentLength) > maxBytes) {
    throw new BodyTooLargeError(maxBytes);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    total += buf.byteLength;
    if (total > maxBytes) {
      throw new BodyTooLargeError(maxBytes);
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) {
    throw new SyntaxError('Empty JSON body');
  }
  return JSON.parse(text);
}

export function parseHttpArgs(argv = process.argv.slice(2), env = process.env) {
  let port = Number(env.RESSIE_MCP_PORT || env.PORT || 3333);
  let host = env.RESSIE_MCP_HOST || '127.0.0.1';
  let legacyReject = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' && argv[i + 1]) {
      port = Number(argv[++i]);
    } else if (arg.startsWith('--port=')) {
      port = Number(arg.slice('--port='.length));
    } else if (arg === '--host' && argv[i + 1]) {
      host = argv[++i];
    } else if (arg.startsWith('--host=')) {
      host = arg.slice('--host='.length);
    } else if (arg === '--legacy-reject') {
      legacyReject = true;
    }
  }

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError(`Invalid port: ${port}`);
  }

  const storePath = resolveStorePath({ argv, env });
  return {
    port,
    host,
    legacy: legacyReject ? 'reject' : 'stateless',
    storePath,
  };
}

export async function createRessieHttpServer({
  store: providedStore,
  skills: providedSkills,
  host = '127.0.0.1',
  port = 3333,
  legacy = 'stateless',
  storePath,
  skillsDir = DEFAULT_SKILLS_DIR,
  diskPollIntervalMs = DISK_POLL_INTERVAL_MS,
} = {}) {
  if (!isLoopbackHost(host)) {
    throw new Error(
      `Refusing to bind non-loopback host "${host}". Use a loopback address (127.0.0.1, localhost, or ::1).`
    );
  }

  let store = providedStore;
  if (!store) {
    store = new RessieStore({ filePath: storePath });
    await store.load();
  }

  const skills = providedSkills ?? await loadSkills(skillsDir, {
    strict: true,
    cacheHint: { ttlMs: 3_600_000, cacheScope: 'public' },
    onWarning: (warning) => {
      console.error(`[ressie-mcp:skills] ${warning.path}: ${warning.message}`);
    },
  });

  const handler = createMcpHandler(
    ({ era }) => createRessieMcpServer({ store, skills, era }),
    {
      legacy,
      onerror: (err) => {
        console.error('[ressie-mcp:http]', err);
      },
    }
  );

  const nodeMcpHandler = toNodeHandler(handler, {
    onerror: (err) => {
      console.error('[ressie-mcp:http-node]', err);
    },
  });

  const validateHost = localhostHostValidation();
  const validateOrigin = localhostOriginValidation();

  const sseClients = new Set();
  const unsubscribeStore = store.subscribe((event) => {
    handler.notify.resourcesChanged();
    for (const uri of getAffectedResourceUris(event.resumeId)) {
      handler.notify.resourceUpdated(uri);
    }
    const frame = `event: store_updated\ndata: ${JSON.stringify(event)}\n\n`;
    for (const client of [...sseClients]) {
      if (client.res.destroyed || client.res.writableEnded) {
        client.cleanup();
        continue;
      }
      client.res.write(frame);
    }
  });

  let diskPollTimer;
  if (store.filePath && diskPollIntervalMs > 0) {
    diskPollTimer = setInterval(() => {
      store.refreshFromDisk({ emitIfChanged: true }).catch((err) => {
        console.error('[ressie-mcp:http] disk refresh error:', err);
      });
    }, diskPollIntervalMs);
    diskPollTimer.unref?.();
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (!validateHost(req, res)) return;
      if (!validateOrigin(req, res)) return;

      applyLoopbackCors(req, res);

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      let urlObj;
      try {
        urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      } catch {
        sendJson(res, 400, { error: 'Invalid request URL' });
        return;
      }
      const pathname = urlObj.pathname;

      if (pathname === '/mcp') {
        await nodeMcpHandler(req, res);
        return;
      }

      if (pathname === '/health') {
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'Method Not Allowed' });
          return;
        }
        await store.refreshFromDisk({ emitIfChanged: true });
        sendJson(res, 200, {
          status: 'ok',
          server: 'ressie-mcp',
          specVersion: '2026-07-28',
          resumeCount: store.size,
          skillsCount: skills?.entries?.length ?? 0,
          revision: store.revision,
        });
        return;
      }

      if (pathname === '/bridge/state') {
        if (req.method === 'GET') {
          await store.refreshFromDisk({ emitIfChanged: true });
          sendJson(res, 200, {
            revision: store.revision,
            ...store.exportBackup(),
          });
          return;
        }
        if (req.method === 'PUT') {
          let body;
          try {
            body = await readJsonBody(req, MAX_BRIDGE_BODY_BYTES);
          } catch (err) {
            if (err instanceof BodyTooLargeError) {
              sendJson(res, 413, { error: err.message });
              return;
            }
            sendJson(res, 400, { error: `Invalid JSON body: ${err.message}` });
            return;
          }
          try {
            const result = await store.replaceFromBackup(body);
            sendJson(res, 200, {
              ok: true,
              revision: result.revision,
              resumeCount: result.resumeCount,
            });
          } catch (err) {
            if (err instanceof StoreValidationError) {
              sendJson(res, 400, {
                error: err.message,
                errors: err.details || [err.message],
              });
              return;
            }
            throw err;
          }
          return;
        }
        sendJson(res, 405, { error: 'Method Not Allowed' });
        return;
      }

      if (pathname === '/bridge/events') {
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'Method Not Allowed' });
          return;
        }

        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.flushHeaders?.();

        let cleaned = false;
        let keepaliveTimer;
        const client = {
          res,
          cleanup: () => {
            if (cleaned) return;
            cleaned = true;
            sseClients.delete(client);
            if (keepaliveTimer !== undefined) {
              clearInterval(keepaliveTimer);
              keepaliveTimer = undefined;
            }
            if (!res.destroyed && !res.writableEnded) {
              res.end();
            }
          },
        };

        keepaliveTimer = setInterval(() => {
          if (res.destroyed || res.writableEnded) {
            client.cleanup();
            return;
          }
          res.write(': keepalive\n\n');
        }, SSE_KEEPALIVE_MS);
        keepaliveTimer.unref?.();

        sseClients.add(client);
        req.on('close', client.cleanup);
        res.on('close', client.cleanup);

        res.write(`event: connected\ndata: ${JSON.stringify({ revision: store.revision })}\n\n`);
        return;
      }

      sendJson(res, 404, { error: 'Not Found' });
    } catch (err) {
      console.error('[ressie-mcp:http] unhandled error:', err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal server error' });
      } else if (!res.destroyed && !res.writableEnded) {
        res.end();
      }
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const boundPort = typeof addr === 'object' && addr ? addr.port : port;
  const formattedHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  const url = `http://${formattedHost}:${boundPort}`;

  let closePromise = null;
  const close = async () => {
    if (closePromise) return closePromise;
    closePromise = (async () => {
      if (diskPollTimer !== undefined) {
        clearInterval(diskPollTimer);
        diskPollTimer = undefined;
      }
      unsubscribeStore();
      for (const client of [...sseClients]) {
        client.cleanup();
      }
      await handler.close();
      server.closeAllConnections?.();
      await new Promise((resolve) => {
        server.close(() => resolve());
      });
    })();
    return closePromise;
  };

  return {
    server,
    handler,
    store,
    host,
    port: boundPort,
    url,
    close,
  };
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const opts = parseHttpArgs();
  createRessieHttpServer(opts)
    .then((instance) => {
      console.error(`[ressie-mcp:http] listening on ${instance.url}/mcp (legacy=${opts.legacy})`);
      let shuttingDown = false;
      const shutdown = async () => {
        if (shuttingDown) return;
        shuttingDown = true;
        try {
          await instance.close();
        } catch (err) {
          console.error('[ressie-mcp:http] shutdown error:', err);
        }
        process.exit(0);
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[ressie-mcp:http] fatal startup error:', err);
      process.exit(1);
    });
}
