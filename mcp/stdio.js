#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { loadSkills } from '@modelcontextprotocol/server/ext/skills/node';
import { RessieStore, resolveStorePath } from './store.js';
import { createRessieMcpServer, getAffectedResourceUris } from './server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SKILLS_DIR = path.join(__dirname, 'skills');

export function parseStdioArgs(argv = process.argv.slice(2), env = process.env) {
  const legacyReject = argv.includes('--legacy-reject');
  const storePath = resolveStorePath({ argv, env });
  return { legacyReject, storePath };
}

export async function startStdioServer({
  argv = process.argv.slice(2),
  env = process.env,
  skillsDir = DEFAULT_SKILLS_DIR,
} = {}) {
  const { legacyReject, storePath } = parseStdioArgs(argv, env);
  const store = new RessieStore({ filePath: storePath });
  await store.load();

  const skills = await loadSkills(skillsDir, {
    strict: true,
    cacheHint: { ttlMs: 3_600_000, cacheScope: 'public' },
    onWarning: (warning) => {
      console.error(`[ressie-mcp:skills] ${warning.path}: ${warning.message}`);
    },
  });

  const handle = serveStdio(
    ({ era }) => {
      const server = createRessieMcpServer({ store, skills, era });
      const unsubscribe = store.subscribe((event) => {
        if (!server.isConnected()) return;
        if (!server.server.getNegotiatedProtocolVersion()) return;

        Promise.resolve(server.server.sendResourceListChanged()).catch((err) => {
          console.error('[ressie-mcp:stdio] sendResourceListChanged failed:', err);
        });

        for (const uri of getAffectedResourceUris(event.resumeId)) {
          if (era === 'modern' || server.subscribedUris?.has(uri)) {
            Promise.resolve(server.server.sendResourceUpdated({ uri })).catch((err) => {
              console.error(`[ressie-mcp:stdio] sendResourceUpdated(${uri}) failed:`, err);
            });
          }
        }
      });

      const previousOnClose = server.server.onclose;
      server.server.onclose = () => {
        unsubscribe();
        previousOnClose?.();
      };

      return server;
    },
    {
      legacy: legacyReject ? 'reject' : 'serve',
      onerror: (err) => {
        console.error('[ressie-mcp:stdio]', err);
      },
    }
  );

  return { handle, store, skills };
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
  let shuttingDown = false;
  startStdioServer()
    .then(({ handle }) => {
      const shutdown = async () => {
        if (shuttingDown) return;
        shuttingDown = true;
        try {
          await handle.close();
        } catch (err) {
          console.error('[ressie-mcp:stdio] close error:', err);
        }
        process.exit(0);
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[ressie-mcp:stdio] fatal startup error:', err);
      process.exit(1);
    });
}
