import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills';

describe('mcp/stdio.js CLI transport', () => {
  it('negotiates modern era with auto mode, creates a resume, compiles LaTeX, and persists to --store', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ressie-stdio-test-'));
    const storePath = path.join(tmpDir, 'resumes.json');

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.resolve('mcp/stdio.js'), '--store', storePath],
      stderr: 'pipe',
    });
    const client = new Client(
      { name: 'ressie-stdio-test-client', version: '1.0.0' },
      { versionNegotiation: { mode: 'auto' } }
    );

    try {
      await client.connect(transport);
      assert.equal(client.getProtocolEra(), 'modern');

      const skillsClient = new SkillsClient(client);
      assert.equal(skillsClient.supported, true);
      const { skills } = await skillsClient.list();
      assert.equal(skills.length, 2);

      const created = await client.callTool({
        name: 'ressie_create_resume',
        arguments: {
          name: 'Stdio Engineer',
          template: 'jakes',
          data: {
            header: {
              name: 'Alan Turing',
              email: 'alan@bletchley.org',
              website: 'turingarchive.org',
            },
            sections: [
              {
                type: 'experience',
                title: 'Experience',
                entries: [
                  {
                    role: 'Lead Cryptanalyst',
                    company: 'Government Code and Cypher School',
                    location: 'Bletchley Park',
                    dateRange: { startMonth: 'Sep', startYear: '1939', endMonth: 'May', endYear: '1945' },
                    bullets: ['Designed Bombe machine to break Enigma traffic'],
                  },
                ],
              },
            ],
          },
        },
      });
      assert.equal(created.isError, undefined);
      const id = created.structuredContent.id;

      const texRes = await client.callTool({
        name: 'ressie_generate_latex',
        arguments: { id },
      });
      assert.equal(texRes.isError, undefined);
      assert.match(texRes.structuredContent.latex, /Alan Turing/);
      assert.match(texRes.structuredContent.latex, /Designed Bombe machine/);

      // Verify persistence to disk
      const persistedRaw = JSON.parse(await fs.readFile(storePath, 'utf8'));
      assert.equal(persistedRaw.version, '1.0');
      assert.equal(persistedRaw.resumes.length, 1);
      assert.equal(persistedRaw.resumes[0].metadata.id, id);
      assert.equal(persistedRaw.resumes[0].data.header.name, 'Alan Turing');

      // Verify modern subscriptions/listen over stdio delivers resource updates
      const stdioNotifications = [];
      client.setNotificationHandler('notifications/resources/updated', (n) => {
        stdioNotifications.push(n.params.uri);
      });
      const sub = await client.listen({
        resourcesListChanged: true,
        resourceSubscriptions: [`ressie://resumes/${id}`],
      });
      try {
        await client.callTool({
          name: 'ressie_update_header',
          arguments: { id, phone: '555-0100' },
        });
        await new Promise((r) => setTimeout(r, 50));
        assert.ok(stdioNotifications.includes(`ressie://resumes/${id}`));
      } finally {
        await sub.close();
      }
    } finally {
      await client.close().catch(() => {});
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects legacy initialize when --legacy-reject is passed', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ressie-stdio-reject-'));
    const storePath = path.join(tmpDir, 'resumes.json');
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.resolve('mcp/stdio.js'), '--store', storePath, '--legacy-reject'],
      stderr: 'pipe',
    });
    const legacyClient = new Client(
      { name: 'ressie-legacy-client', version: '1.0.0' },
      { versionNegotiation: { mode: 'legacy' } }
    );

    try {
      await assert.rejects(() => legacyClient.connect(transport));
    } finally {
      await legacyClient.close().catch(() => {});
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
