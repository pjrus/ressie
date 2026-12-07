import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { esc, escHref, hrefUrl, formatDateRange } from './utils.js';
import { buildLaTeX } from './builder.js';
import { buildAwesomeCV } from './awesomecv-builder.js';
import { buildDeedyResume } from './deedy-builder.js';
import { buildHarvardCV } from './harvard-builder.js';

const fullResume = {
  header: {
    name: 'Ada Lovelace',
    phone: '+1 555-0100',
    email: 'ada%test@example.com',
    linkedin: 'linkedin.com/in/ada-lovelace',
    website: 'example.com/cv%20final#top',
  },
  sections: [
    {
      id: 's1',
      type: 'projects',
      title: 'Projects',
      entries: [
        {
          id: 'p1',
          name: 'Engine #1',
          tech: 'C++ & Rust',
          link: 'github.com/ada/engine#readme',
          dateRange: { startMonth: 'Jan', startYear: '2025', present: true },
          bullets: ['Cut latency by 40% & saved $100_000'],
        },
      ],
    },
    {
      id: 's2',
      type: 'education',
      title: 'Education',
      entries: [
        {
          id: 'e1',
          institution: 'University of London',
          location: 'London, UK',
          degree: 'B.S. Mathematics',
          dateRange: { startMonth: 'Sep', startYear: '2020', endMonth: 'May', endYear: '2024' },
        },
      ],
    },
    {
      id: 's3',
      type: 'skills',
      title: 'Empty Skills',
      entries: [{ id: 'sk1', label: '', value: '' }],
    },
    {
      id: 's4',
      type: 'certifications',
      title: 'Empty Certs',
      entries: [{ id: 'c1', text: '', url: '' }],
    },
  ],
};

describe('latex utils', () => {
  it('escapes all LaTeX special characters', () => {
    assert.equal(
      esc('a & b % $ # _ { } ^ ~ \\'),
      'a \\& b \\% \\$ \\# \\_ \\{ \\} \\^{} \\~{} \\textbackslash{}'
    );
  });

  it('normalizes and escapes URLs for \\href', () => {
    assert.equal(hrefUrl(''), '');
    assert.equal(hrefUrl('example.com/a%20b#sec'), 'https://example.com/a\\%20b\\#sec');
    assert.equal(hrefUrl('https://a.com/{x}'), 'https://a.com/\\{x\\}');
    assert.equal(escHref('user%1@test.com'), 'user\\%1@test.com');
  });

  it('formats date ranges across edge cases', () => {
    assert.equal(formatDateRange(null), '');
    assert.equal(formatDateRange({ startMonth: 'May', startYear: '2024', present: true }), 'May 2024 -- Present');
    assert.equal(formatDateRange({ startMonth: 'Jan', startYear: '2022' }), 'Jan. 2022');
    assert.equal(formatDateRange({ endMonth: 'Dec', endYear: '2023' }), 'Dec. 2023');
  });
});

describe('latex template builders', () => {
  const builders = [
    ['jakes', buildLaTeX],
    ['awesomecv', buildAwesomeCV],
    ['deedy', buildDeedyResume],
    ['harvard', buildHarvardCV],
  ];

  for (const [name, build] of builders) {
    it(`${name} escapes URLs/text and omits empty skills/certifications sections`, () => {
      const tex = build(fullResume, { template: name });
      assert.match(tex, /\\begin\{document\}/);
      assert.match(tex, /\\end\{document\}/);
      assert.doesNotMatch(tex, /Empty Skills/);
      assert.doesNotMatch(tex, /Empty Certs/);
      assert.match(tex, /40\\% \\& saved \\\$100\\_000/);
      // URLs with % or # must be escaped inside \href
      assert.doesNotMatch(tex, /\\href\{[^}]*(?<!\\)[%#]/);
    });
  }

  it('deedy respects user section order and multiple sections of the same type', () => {
    const tex = buildDeedyResume(fullResume, { template: 'deedy' });
    const projectsIdx = tex.indexOf('\\section{Projects}');
    const educationIdx = tex.indexOf('\\section{Education}');
    assert.ok(projectsIdx !== -1 && educationIdx !== -1);
    assert.ok(projectsIdx < educationIdx, 'Projects should appear before Education as ordered');
  });

  it('sanitizes malicious numeric settings to prevent LaTeX injection across all builders', () => {
    const maliciousSettings = {
      fontSize: '11pt}\\write18{id}%',
      marginTop: '0.5in}\\input{/etc/passwd}',
      marginBottom: 'bad\\bad',
      marginLeft: '0.5;rm -rf',
      marginRight: '0.5{}',
      deedySectionSpacing: '8pt}\\bad',
    };

    const builders = [
      ['jakes', buildLaTeX],
      ['awesomecv', buildAwesomeCV],
      ['deedy', buildDeedyResume],
      ['harvard', buildHarvardCV],
    ];

    for (const [template, build] of builders) {
      const tex = build(fullResume, { ...maliciousSettings, template });
      assert.doesNotMatch(tex, /\\write18/);
      assert.doesNotMatch(tex, /\/etc\/passwd/);
      assert.doesNotMatch(tex, /\\bad/);
      assert.doesNotMatch(tex, /rm -rf/);
    }
  });

  it('preserves https:// and escapes special LaTeX characters in Awesome-CV \\homepage', () => {
    const tex = buildAwesomeCV(
      {
        header: {
          name: 'Ada Lovelace',
          website: 'example.com/cv%20final#top_section&v=1',
        },
        sections: [],
      },
      { template: 'awesomecv' }
    );
    assert.match(tex, /\\homepage\{https:\/\/example\.com\/cv\\%20final\\#top\\_section\\&v=1\}/);
  });
});
