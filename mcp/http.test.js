import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSkills } from '@modelcontextprotocol/server/ext/skills/node';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { RessieStore } from './store.js';
import { createRessieHttpServer } from './http.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.join(__dirname, 'skills');

function rawHttpRequest({ port, method = 'GET', reqPath = '/health', headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function readSseUntil(reader, predicate, timeoutMs = 4000) {
  const decoder = new TextDecoder();
  let buffer = '';
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const remaining = Math.max(10, deadline - Date.now());
    const result = await Promise.race([
      reader.read(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`SSE timeout waiting for event. Buffer:\n${buffer}`)), remaining)
      ),
    ]);
    if (result.done) break;
    buffer += decoder.decode(result.value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';
    for (const frame of frames) {
      if (!frame.trim() || frame.startsWith(':')) continue;
      const lines = frame.split('\n');
      let event = 'message';
      const dataLines = [];
      for (const line of lines) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      const parsed = { event, data: dataLines.length ? JSON.parse(dataLines.join('\n')) : null };
      if (predicate(parsed)) return parsed;
    }
  }
  throw new Error(`SSE condition not met within ${timeoutMs}ms`);
}

describe('createRessieHttpServer', () => {
  it('always refuses non-loopback hosts even if allowNonLoopback is passed', async () => {
    const store = new RessieStore({ filePath: null });
    const skills = await loadSkills(SKILLS_DIR, { strict: true });
    await assert.rejects(
      () =>
        createRessieHttpServer({
          store,
          skills,
          host: '0.0.0.0',
          port: 0,
          allowNonLoopback: true,
        }),
      /Refusing to bind non-loopback host/
    );
  });

  it('serves modern MCP over Streamable HTTP, enforces Host/Origin guards, and broadcasts bridge SSE events', async () => {
    const store = new RessieStore({ filePath: null });
    const skills = await loadSkills(SKILLS_DIR, { strict: true });
    const httpServer = await createRessieHttpServer({ store, skills, host: '127.0.0.1', port: 0 });
    const client = new Client(
      { name: 'ressie-http-test', version: '1.0.0' },
      { versionNegotiation: { mode: { pin: '2026-07-28' } } }
    );
    const sseAbort = new AbortController();

    try {
      // 1. Host header DNS rebinding protection -> 403
      const badHost = await rawHttpRequest({
        port: httpServer.port,
        reqPath: '/health',
        headers: { Host: 'evil.attacker.com:3333' },
      });
      assert.equal(badHost.status, 403);

      // 2. Origin header protection -> 403, and loopback Origin -> echoed CORS (never *)
      const badOrigin = await fetch(`${httpServer.url}/health`, {
        headers: { Origin: 'https://evil.attacker.com' },
      });
      assert.equal(badOrigin.status, 403);

      const goodOrigin = await fetch(`${httpServer.url}/health`, {
        headers: { Origin: 'http://localhost:5173' },
      });
      assert.equal(goodOrigin.status, 200);
      assert.equal(goodOrigin.headers.get('access-control-allow-origin'), 'http://localhost:5173');
      const healthBody = await goodOrigin.json();
      assert.equal(healthBody.status, 'ok');
      assert.equal(healthBody.server, 'ressie-mcp');
      assert.equal(healthBody.specVersion, '2026-07-28');
      assert.equal(healthBody.skillsCount, 2);
      assert.equal(healthBody.resumeCount, 0);

      // 3. Connect MCP client in modern era
      const transport = new StreamableHTTPClientTransport(new URL(`${httpServer.url}/mcp`));
      await client.connect(transport);
      assert.equal(client.getProtocolEra(), 'modern');

      // 4. Open /bridge/events SSE stream and verify connected + store_updated on MCP tool mutation
      const sseResponse = await fetch(`${httpServer.url}/bridge/events`, {
        signal: sseAbort.signal,
      });
      assert.equal(sseResponse.status, 200);
      assert.match(sseResponse.headers.get('content-type') || '', /text\/event-stream/);
      const reader = sseResponse.body.getReader();

      const connectedEv = await readSseUntil(reader, (ev) => ev.event === 'connected');
      assert.equal(connectedEv.data.revision, 0);

      const created = await client.callTool({
        name: 'ressie_create_resume',
        arguments: {
          name: 'HTTP Bridge Resume',
          template: 'jakes',
          data: { header: { name: 'Margaret Hamilton' }, sections: [] },
        },
      });
      const createdId = created.structuredContent.id;

      const updatedEv = await readSseUntil(
        reader,
        (ev) => ev.event === 'store_updated' && ev.data?.resumeId === createdId
      );
      assert.equal(updatedEv.data.kind, 'created');
      assert.equal(updatedEv.data.revision, 1);

      // 5. GET /bridge/state reflects new resume
      const stateRes = await fetch(`${httpServer.url}/bridge/state`);
      assert.equal(stateRes.status, 200);
      const stateJson = await stateRes.json();
      assert.equal(stateJson.version, '1.0');
      assert.equal(stateJson.revision, 1);
      assert.equal(stateJson.resumes.length, 1);
      assert.equal(stateJson.resumes[0].data.header.name, 'Margaret Hamilton');

      // 6. PUT /bridge/state updates store and emits store_updated
      const putRes = await fetch(`${httpServer.url}/bridge/state`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: '1.0',
          exportedAt: new Date().toISOString(),
          resumes: [
            {
              metadata: {
                id: 'bridge123',
                name: 'Synced from Browser',
                template: 'harvard',
                tags: ['browser'],
                pinned: false,
                archived: false,
                createdAt: Date.now(),
                lastEditedAt: Date.now(),
              },
              data: { header: { name: 'Katherine Johnson' }, sections: [] },
              settings: { template: 'harvard' },
              versions: [],
            },
          ],
        }),
      });
      assert.equal(putRes.status, 200);
      const putJson = await putRes.json();
      assert.equal(putJson.ok, true);
      assert.equal(putJson.revision, 2);
      assert.equal(putJson.resumeCount, 1);

      const syncEv = await readSseUntil(
        reader,
        (ev) => ev.event === 'store_updated' && ev.data?.kind === 'backup_replaced'
      );
      assert.equal(syncEv.data.revision, 2);

      // Verify invalid PUT -> 400
      const invalidPut = await fetch(`${httpServer.url}/bridge/state`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bad: true }),
      });
      assert.equal(invalidPut.status, 400);

      // Verify > 4MiB PUT -> 413
      const hugeBody = JSON.stringify({ pad: 'a'.repeat(4 * 1024 * 1024 + 128) });
      const tooLargePut = await fetch(`${httpServer.url}/bridge/state`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: hugeBody,
      });
      assert.equal(tooLargePut.status, 413);

      // Verify MCP subscriptions/listen receives resources/list_changed + resources/updated
      const notifications = [];
      client.setNotificationHandler('notifications/resources/list_changed', () => {
        notifications.push({ type: 'list_changed' });
      });
      client.setNotificationHandler('notifications/resources/updated', (n) => {
        notifications.push({ type: 'updated', uri: n.params.uri });
      });
      const sub = await client.listen({
        resourcesListChanged: true,
        resourceSubscriptions: ['ressie://resumes/bridge123'],
      });
      try {
        await client.callTool({
          name: 'ressie_update_header',
          arguments: { id: 'bridge123', email: 'katherine@nasa.gov' },
        });
        await new Promise((r) => setTimeout(r, 50));
        assert.ok(notifications.some((n) => n.type === 'list_changed'));
        assert.ok(notifications.some((n) => n.type === 'updated' && n.uri === 'ressie://resumes/bridge123'));
      } finally {
        await sub.close();
      }

      // Verify MCP tool sees the browser-synced resume
      const listRes = await client.callTool({ name: 'ressie_list_resumes', arguments: {} });
      assert.equal(listRes.structuredContent.count, 1);
      assert.equal(listRes.structuredContent.resumes[0].id, 'bridge123');
    } finally {
      sseAbort.abort();
      await client.close().catch(() => {});
      await httpServer.close();
    }
  });

  it('handles OPTIONS /mcp preflight with required MCP CORS headers', async () => {
    const store = new RessieStore({ filePath: null });
    const skills = await loadSkills(SKILLS_DIR, { strict: true });
    const httpServer = await createRessieHttpServer({ store, skills, host: '127.0.0.1', port: 0 });
    try {
      const res = await rawHttpRequest({
        port: httpServer.port,
        method: 'OPTIONS',
        reqPath: '/mcp',
        headers: {
          Host: `127.0.0.1:${httpServer.port}`,
          Origin: 'http://localhost:5173',
        },
      });
      assert.equal(res.status, 204);
      assert.equal(res.headers['access-control-allow-origin'], 'http://localhost:5173');
      const allowHeaders = String(res.headers['access-control-allow-headers'] || '');
      for (const h of ['Mcp-Method', 'Mcp-Name', 'Accept', 'Mcp-Protocol-Version']) {
        assert.ok(allowHeaders.includes(h), `Expected Allow-Headers to include ${h}`);
      }
      const exposeHeaders = String(res.headers['access-control-expose-headers'] || '');
      assert.ok(exposeHeaders.includes('Mcp-Protocol-Version'));
    } finally {
      await httpServer.close();
    }
  });
});
