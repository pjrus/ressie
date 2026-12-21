import { useState, useEffect } from 'react';

const SCHEMA_SNIPPET = `{
  "metadata": {
    "name": "My Resume",
    "template": "jakes",
    "tags": [],
    "pinned": false,
    "archived": false
  },
  "data": {
    "header": {
      "name": "",
      "phone": "",
      "email": "",
      "linkedin": "",
      "website": ""
    },
    "sections": [
      {
        "id": "sec1",
        "type": "education",
        "title": "Education",
        "entries": [
          {
            "institution": "",
            "location": "",
            "degree": "",
            "dateRange": { "startMonth": "Aug", "startYear": "2019", "endMonth": "May", "endYear": "2023", "present": false }
          }
        ]
      },
      {
        "id": "sec2",
        "type": "experience",
        "title": "Experience",
        "entries": [
          {
            "role": "",
            "company": "",
            "location": "",
            "dateRange": { "startMonth": "Jan", "startYear": "2023", "endMonth": "", "endYear": "", "present": true },
            "bullets": ["Did X which improved Y by Z%"]
          }
        ]
      },
      {
        "id": "sec3",
        "type": "projects",
        "title": "Projects",
        "entries": [
          {
            "name": "",
            "tech": "React, Node.js",
            "link": "",
            "dateRange": { "startMonth": "Mar", "startYear": "2024", "endMonth": "", "endYear": "", "present": false },
            "bullets": ["Built X using Y"]
          }
        ]
      },
      {
        "id": "sec4",
        "type": "skills",
        "title": "Skills",
        "entries": [
          { "label": "Languages", "value": "Python, JavaScript, Go" },
          { "label": "Tools", "value": "Git, Docker, AWS" }
        ]
      },
      {
        "id": "sec5",
        "type": "certifications",
        "title": "Certifications",
        "entries": [
          { "text": "AWS Solutions Architect", "url": "" }
        ]
      }
    ]
  },
  "settings": {
    "template": "jakes"
  }
}`;

const PROMPTS = [
  {
    id: 'quick',
    label: 'Quick convert',
    description: 'Paste into any AI chat with your CV text to get a JSON file you can import directly.',
    text: `Convert my resume/CV into the JSON format below. Output ONLY the raw JSON — no markdown fences, no explanation.

The "template" field must be one of: "jakes", "awesomecv", "deedy", or "harvard".
For "id" fields, use short random strings like "a1b2c3".
For "dateRange", use 3-letter month ("Jan".."Dec") and 4-digit year strings, or leave blank. Set "present": true for current roles.
Only include section types that exist in my CV: education, experience, projects, skills, certifications.

JSON schema to follow:
${SCHEMA_SNIPPET}

My resume/CV:
[PASTE YOUR CV TEXT HERE]`,
  },
  {
    id: 'structured',
    label: 'Section by section',
    description: 'Best for long or multi-page CVs so no entries or bullet points get skipped.',
    text: `I want to convert my resume into a specific JSON format for an app called ressie. Process each section carefully — do not skip any entries.

Rules:
- Output ONLY raw JSON, no markdown or explanation
- "template": use "jakes" unless I specify otherwise
- "id" fields: any short unique string (e.g. "e1", "s2", "p3")
- "dateRange": { "startMonth": "Mon", "startYear": "YYYY", "endMonth": "Mon", "endYear": "YYYY", "present": true/false }
- "bullets": array of achievement strings, each starting with an action verb
- "skills" entries: { "label": "Category", "value": "comma-separated items" }
- Only include sections present in my CV

Here is the required JSON schema:
${SCHEMA_SNIPPET}

Now here is my full resume. Convert all sections faithfully:

[PASTE YOUR CV TEXT HERE]`,
  },
  {
    id: 'update',
    label: 'Update existing JSON',
    description: 'Modify an exported JSON file while preserving IDs and existing fields.',
    text: `I have an existing resume JSON file for the ressie app. I want to update it with the changes described below.

Rules:
- Output ONLY the complete updated JSON — no markdown, no explanation
- Preserve all existing fields and IDs unless I ask to change them
- Keep the same schema structure (metadata, data, settings)
- For new entries, generate short unique "id" strings
- For "dateRange": { "startMonth": "Mon", "startYear": "YYYY", "endMonth": "Mon", "endYear": "YYYY", "present": true/false }

My current JSON:
[PASTE YOUR CURRENT JSON HERE]

Changes I want:
[DESCRIBE WHAT YOU WANT TO ADD OR CHANGE]`,
  },
];

export default function HelpModal({ onClose }) {
  const [activeTab, setActiveTab] = useState('quick');
  const [copiedId, setCopiedId] = useState(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleCopy = (id, text) => {
    if (!navigator.clipboard?.writeText) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    }).catch(() => {});
  };

  const active = PROMPTS.find((p) => p.id === activeTab);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal modal--wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="help-modal-title">Convert a CV to JSON</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="modal-content modal-content--flush">
          <p className="modal-lead modal-lead--padded">
            Copy a prompt below, paste it into an AI assistant with your CV text, save the output as a <code>.json</code> file, and load it with <strong>Import JSON</strong>.
          </p>

          <div className="help-tabs" role="tablist" aria-label="Conversion prompts">
            {PROMPTS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={activeTab === p.id}
                className={`help-tab ${activeTab === p.id ? 'is-active' : ''}`}
                onClick={() => setActiveTab(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="help-panel">
            <p className="modal-lead">{active.description}</p>

            <div className="help-pre-wrap">
              <pre className="help-pre">{active.text}</pre>
              <button
                type="button"
                className={`help-copy-btn ${copiedId === active.id ? 'is-copied' : ''}`}
                onClick={() => handleCopy(active.id, active.text)}
              >
                {copiedId === active.id ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
