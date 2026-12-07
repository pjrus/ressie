import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { loadSkills } from '@modelcontextprotocol/server/ext/skills/node';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills';
import { RessieStore } from './store.js';
import { createRessieMcpServer } from './server.js';
import { LOCAL_MCP_TOOL_SPECS } from '../src/mcp/toolCatalog.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.join(__dirname, 'skills');

async function createTestClient({ store, skills, versionNegotiation, legacy = 'stateless' }) {
  const handler = createMcpHandler(
    ({ era }) => createRessieMcpServer({ store, skills, era }),
    { legacy }
  );
  const client = new Client(
    { name: 'ressie-test-client', version: '1.0.0' },
    { versionNegotiation }
  );
  const transport = new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
  });
  await client.connect(transport);
  return {
    client,
    handler,
    close: async () => {
      await client.close();
      await handler.close();
    },
  };
}

describe('createRessieMcpServer (modern & legacy eras)', () => {
  it('serves all 14 tools, 6 resources, 3 prompts, and SEP-2640 skills in modern era (2026-07-28)', async () => {
    const store = new RessieStore({ filePath: null });
    const skills = await loadSkills(SKILLS_DIR, {
      strict: true,
      cacheHint: { ttlMs: 3_600_000, cacheScope: 'public' },
    });
    const ctx = await createTestClient({
      store,
      skills,
      versionNegotiation: { mode: { pin: '2026-07-28' } },
    });

    try {
      const { client } = ctx;
      assert.equal(client.getProtocolEra(), 'modern');
      assert.equal(client.getNegotiatedProtocolVersion(), '2026-07-28');
      assert.ok(client.getInstructions()?.includes('Ressie'));

      // SEP-2640 Skills listing & SHA-256 verification
      const skillsClient = new SkillsClient(client);
      assert.equal(skillsClient.supported, true);
      const listing = await skillsClient.list();
      assert.equal(listing.skills.length, 2);
      const names = listing.skills.map((s) => s.frontmatter.name).sort();
      assert.deepEqual(names, ['ressie-job-tailoring', 'ressie-resume-authoring']);

      for (const skill of listing.skills) {
        const manifest = await skillsClient.read(skill);
        assert.equal(manifest.verified, true);
        assert.ok(manifest.body?.length > 20);
        for (const resEntry of skill.resources) {
          const refFile = await skillsClient.read(skill, resEntry.uri);
          assert.equal(refFile.verified, true);
        }
      }

      // 14 Tools
      const { tools } = await client.listTools();
      assert.equal(tools.length, 14);

      // 1. Create resume
      const created = await client.callTool({
        name: 'ressie_create_resume',
        arguments: {
          name: 'Backend Engineer',
          template: 'jakes',
          tags: ['backend'],
          data: {
            header: { name: 'Linus Torvalds', email: 'linus@kernel.org' },
            sections: [],
          },
        },
      });
      assert.equal(created.isError, undefined);
      const id = created.structuredContent.id;
      assert.ok(id);

      // 2. List resumes
      const listed = await client.callTool({ name: 'ressie_list_resumes', arguments: {} });
      assert.equal(listed.structuredContent.count, 1);

      // 3. Update resume meta
      const metaRes = await client.callTool({
        name: 'ressie_update_resume_meta',
        arguments: { id, pinned: true, tags: ['systems', 'c'] },
      });
      assert.equal(metaRes.structuredContent.metadata.pinned, true);

      // 4. Update header
      const headerRes = await client.callTool({
        name: 'ressie_update_header',
        arguments: { id, website: 'github.com/torvalds' },
      });
      assert.equal(headerRes.structuredContent.header.website, 'github.com/torvalds');

      // 5. Update settings
      const settingsRes = await client.callTool({
        name: 'ressie_update_settings',
        arguments: { id, template: 'deedy', applyTemplateDefaults: true },
      });
      assert.equal(settingsRes.structuredContent.settings.template, 'deedy');
      assert.equal(settingsRes.structuredContent.settings.deedySectionSpacing, '8');

      // 6. Manage section (add -> update -> reorder -> remove)
      const secAdd = await client.callTool({
        name: 'ressie_manage_section',
        arguments: {
          id,
          action: 'add',
          type: 'experience',
          title: 'Experience',
          entries: [
            {
              role: 'Creator',
              company: 'Linux Foundation',
              dateRange: { startMonth: 'Aug', startYear: '1991', present: true },
              bullets: ['Created Linux kernel & Git'],
            },
          ],
        },
      });
      const secId = secAdd.structuredContent.section.id;
      assert.equal(secAdd.structuredContent.sections.length, 1);

      const sec2Add = await client.callTool({
        name: 'ressie_manage_section',
        arguments: { id, action: 'add', type: 'skills', title: 'Skills' },
      });
      const sec2Id = sec2Add.structuredContent.section.id;

      await client.callTool({
        name: 'ressie_manage_section',
        arguments: { id, action: 'reorder', sectionIds: [sec2Id, secId] },
      });

      // 7. Manage entry (add -> update -> remove)
      const entryAdd = await client.callTool({
        name: 'ressie_manage_entry',
        arguments: {
          id,
          action: 'add',
          sectionId: sec2Id,
          entry: { label: 'Systems', value: 'C, Assembly, Git' },
        },
      });
      const entryId = entryAdd.structuredContent.entry.id;

      const entryUpd = await client.callTool({
        name: 'ressie_manage_entry',
        arguments: {
          id,
          action: 'update',
          sectionId: sec2Id,
          entryId,
          entry: { value: 'C, Git, Kernel' },
        },
      });
      assert.equal(entryUpd.structuredContent.entry.value, 'C, Git, Kernel');

      await client.callTool({
        name: 'ressie_manage_entry',
        arguments: { id, action: 'remove', sectionId: sec2Id, entryId },
      });

      // 8. Replace resume content (auto-saves safety checkpoint)
      const replaced = await client.callTool({
        name: 'ressie_replace_resume_content',
        arguments: {
          id,
          data: {
            header: { name: 'Linus Torvalds', email: 'linus@linux.org' },
            sections: [
              {
                type: 'experience',
                title: 'Experience',
                entries: [
                  {
                    role: 'Lead Maintainer',
                    company: 'Linux Kernel',
                    bullets: ['Maintained Linux kernel for 30+ years'],
                  },
                ],
              },
            ],
          },
        },
      });
      assert.equal(replaced.structuredContent.safetyCheckpoint.label, 'Before MCP bulk update');

      // 9. Manage versions (list, save, rename, restore, delete)
      const vSave = await client.callTool({
        name: 'ressie_manage_versions',
        arguments: { id, action: 'save', label: 'Manual v2' },
      });
      const vId = vSave.structuredContent.version.versionId;

      await client.callTool({
        name: 'ressie_manage_versions',
        arguments: { id, action: 'rename', versionId: vId, label: 'Renamed v2' },
      });
      const vList = await client.callTool({
        name: 'ressie_manage_versions',
        arguments: { id, action: 'list' },
      });
      assert.equal(vList.structuredContent.versions.length, 2);
      assert.equal(vList.structuredContent.versions[1].label, 'Renamed v2');

      await client.callTool({
        name: 'ressie_manage_versions',
        arguments: { id, action: 'restore', versionId: vId },
      });
      await client.callTool({
        name: 'ressie_manage_versions',
        arguments: { id, action: 'delete', versionId: vId },
      });

      // 10. Get resume (with versions & latex)
      const fetched = await client.callTool({
        name: 'ressie_get_resume',
        arguments: { id, includeVersions: true, includeLatex: true },
      });
      assert.equal(fetched.structuredContent.versions.length, 1);
      assert.match(fetched.structuredContent.latex, /\\begin\{document\}/);

      // 11. Generate LaTeX (by id + inline data across all 4 templates)
      for (const tpl of ['jakes', 'awesomecv', 'deedy', 'harvard']) {
        const texRes = await client.callTool({
          name: 'ressie_generate_latex',
          arguments: { id, template: tpl },
        });
        assert.equal(texRes.structuredContent.template, tpl);
        assert.match(texRes.structuredContent.latex, /\\begin\{document\}/);
      }

      const inlineTex = await client.callTool({
        name: 'ressie_generate_latex',
        arguments: {
          template: 'awesomecv',
          data: {
            header: { name: 'Ada Lovelace', email: 'ada@example.com' },
            sections: [{ type: 'skills', entries: [{ label: 'Math', value: 'Calculus' }] }],
          },
        },
      });
      assert.equal(inlineTex.structuredContent.template, 'awesomecv');
      assert.match(inlineTex.structuredContent.latex, /\\name\{Ada\}\{Lovelace\}/);

      // 12. Duplicate resume
      const dupRes = await client.callTool({
        name: 'ressie_duplicate_resume',
        arguments: { id, name: 'Linus Copy' },
      });
      const copyId = dupRes.structuredContent.id;

      // 13. Import/Export
      const expRes = await client.callTool({
        name: 'ressie_import_export',
        arguments: { action: 'export_resume', id },
      });
      const valRes = await client.callTool({
        name: 'ressie_import_export',
        arguments: { action: 'validate', json: expRes.structuredContent.payload },
      });
      assert.equal(valRes.structuredContent.valid, true);

      const impRes = await client.callTool({
        name: 'ressie_import_export',
        arguments: { action: 'import_resume', json: expRes.structuredContent.payload },
      });
      assert.ok(impRes.structuredContent.id);

      const expBackup = await client.callTool({
        name: 'ressie_import_export',
        arguments: { action: 'export_backup' },
      });
      assert.equal(expBackup.structuredContent.payload.version, '1.0');

      const impBackup = await client.callTool({
        name: 'ressie_import_export',
        arguments: { action: 'import_backup', json: expBackup.structuredContent.payload },
      });
      assert.equal(impBackup.structuredContent.importedCount, 3);

      // 14. Delete resume: refusal without confirm: true, archive by default, permanent with confirm
      const refuseDel = await client.callTool({
        name: 'ressie_delete_resume',
        arguments: { id: copyId, permanent: true },
      });
      assert.equal(refuseDel.isError, true);

      const archDel = await client.callTool({
        name: 'ressie_delete_resume',
        arguments: { id: copyId },
      });
      assert.equal(archDel.structuredContent.action, 'archived');

      const permDel = await client.callTool({
        name: 'ressie_delete_resume',
        arguments: { id: copyId, permanent: true, confirm: true },
      });
      assert.equal(permDel.structuredContent.action, 'deleted');

      // Missing resume returns isError: true cleanly
      const missingRes = await client.callTool({
        name: 'ressie_get_resume',
        arguments: { id: 'does_not_exist' },
      });
      assert.equal(missingRes.isError, true);

      // Resources (3 static + 3 templates + skills)
      const { resources } = await client.listResources();
      const uris = resources.map((r) => r.uri);
      assert.ok(uris.includes('ressie://schema'));
      assert.ok(uris.includes('ressie://templates'));
      assert.ok(uris.includes('ressie://resumes'));
      assert.ok(uris.includes(`ressie://resumes/${id}`));
      assert.ok(uris.includes(`ressie://resumes/${id}/latex`));
      assert.ok(uris.includes(`ressie://resumes/${id}/versions`));

      const { resourceTemplates } = await client.listResourceTemplates();
      const templatePatterns = resourceTemplates.map((t) => t.uriTemplate);
      assert.ok(templatePatterns.includes('ressie://resumes/{id}'));
      assert.ok(templatePatterns.includes('ressie://resumes/{id}/latex'));
      assert.ok(templatePatterns.includes('ressie://resumes/{id}/versions'));

      const schemaRes = await client.readResource({ uri: 'ressie://schema' });
      assert.equal(JSON.parse(schemaRes.contents[0].text).title, 'Ressie Single Resume Export Schema');
      assert.equal(schemaRes.ttlMs, 3_600_000);
      assert.equal(schemaRes.cacheScope, 'public');

      const templatesRes = await client.readResource({ uri: 'ressie://templates' });
      assert.equal(JSON.parse(templatesRes.contents[0].text).templates.length, 4);
      assert.equal(templatesRes.ttlMs, 3_600_000);
      assert.equal(templatesRes.cacheScope, 'public');

      const resumesIndex = await client.readResource({ uri: 'ressie://resumes' });
      assert.ok(JSON.parse(resumesIndex.contents[0].text).count >= 1);
      assert.equal(resumesIndex.ttlMs, 0);
      assert.equal(resumesIndex.cacheScope, 'private');

      const detailRes = await client.readResource({ uri: `ressie://resumes/${id}` });
      assert.equal(JSON.parse(detailRes.contents[0].text).metadata.id, id);

      const latexRes = await client.readResource({ uri: `ressie://resumes/${id}/latex` });
      assert.equal(latexRes.contents[0].mimeType, 'text/x-tex');
      assert.match(latexRes.contents[0].text, /\\begin\{document\}/);

      const versionsRes = await client.readResource({ uri: `ressie://resumes/${id}/versions` });
      assert.equal(JSON.parse(versionsRes.contents[0].text).id, id);

      // Missing resource -> ResourceNotFoundError (-32602 with uri)
      await assert.rejects(
        () => client.readResource({ uri: 'ressie://resumes/unknown999' }),
        (err) => err?.data?.uri === 'ressie://resumes/unknown999'
      );

      // Malformed ID -> InvalidParams (-32602)
      await assert.rejects(
        () => client.readResource({ uri: 'ressie://resumes/bad%20id!' }),
        (err) => err?.code === -32602
      );

      // 3 Prompts
      const { prompts } = await client.listPrompts();
      assert.deepEqual(
        prompts.map((p) => p.name).sort(),
        ['convert-cv-to-ressie', 'review-resume-ats', 'tailor-resume-to-job']
      );

      const p1 = await client.getPrompt({
        name: 'convert-cv-to-ressie',
        arguments: { rawText: 'Jane Doe\nSWE', targetTemplate: 'jakes' },
      });
      assert.match(p1.messages[0].content.text, /Jane Doe/);

      const p2 = await client.getPrompt({
        name: 'tailor-resume-to-job',
        arguments: { resumeId: id, jobDescription: 'Distributed Systems Engineer' },
      });
      assert.match(p2.messages[0].content.text, new RegExp(id));

      const p3 = await client.getPrompt({
        name: 'review-resume-ats',
        arguments: { resumeId: id, targetRole: 'Staff Engineer' },
      });
      assert.match(p3.messages[0].content.text, /Staff Engineer/);
    } finally {
      await ctx.close();
    }
  });

  it('maintains full backward compatibility in legacy era (2025-11-25)', async () => {
    const store = new RessieStore({ filePath: null });
    const skills = await loadSkills(SKILLS_DIR, { strict: true });
    const ctx = await createTestClient({
      store,
      skills,
      versionNegotiation: { mode: 'legacy' },
    });

    try {
      const { client } = ctx;
      assert.equal(client.getProtocolEra(), 'legacy');

      const { tools } = await client.listTools();
      assert.equal(tools.length, 14);

      const created = await client.callTool({
        name: 'ressie_create_resume',
        arguments: { name: 'Legacy Test', template: 'jakes' },
      });
      const id = created.structuredContent.id;

      const skillsClient = new SkillsClient(client);
      const { skills: listedSkills } = await skillsClient.list();
      assert.equal(listedSkills.length, 2);

      const { prompts } = await client.listPrompts();
      assert.equal(prompts.length, 3);

      const res = await client.readResource({ uri: `ressie://resumes/${id}` });
      assert.equal(JSON.parse(res.contents[0].text).metadata.name, 'Legacy Test');
    } finally {
      await ctx.close();
    }
  });

  it('registers the exact 14 tool names matching LOCAL_MCP_TOOL_SPECS in src/mcp/toolCatalog.js', async () => {
    const store = new RessieStore({ filePath: null });
    const skills = await loadSkills(SKILLS_DIR, { strict: true });
    const ctx = await createTestClient({ store, skills });
    try {
      const { tools } = await ctx.client.listTools();
      const registeredNames = tools.map((t) => t.name).sort();
      const catalogNames = LOCAL_MCP_TOOL_SPECS.map((t) => t.name).sort();
      assert.deepEqual(registeredNames, catalogNames);
      assert.equal(registeredNames.length, 14);
    } finally {
      await ctx.close();
    }
  });
});
