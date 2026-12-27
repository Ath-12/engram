'use client';

import Link from 'next/link';
import { useState } from 'react';
import './guide.css';

const simple = [
  [
    'Choose your files',
    'Add a document, a transcript or a note once. You choose what goes into your library.',
  ],
  [
    'Keep the source',
    'Engram writes short notes and links each one to its original passage. Open a note to check its source.',
  ],
  [
    'Explore a brain',
    'Related notes form a brain. Open a coloured cluster to browse the files that contributed to it.',
  ],
  [
    'Ask a question',
    'A connected AI tool can retrieve relevant notes across the library. Open token details to compare their size with the full library.',
  ],
];
const technical = [
  [
    'Import and cite',
    'Files are split into passages. An agent or a configured provider writes notes with supporting quotes. Engram verifies the quote and records its position.',
  ],
  [
    'Embed locally',
    'The TypeScript service turns notes into vectors using a local embedding model. PostgreSQL stores the vectors with pgvector.',
  ],
  [
    'Group and review',
    'The dream worker clusters stored vectors, publishes a 3D layout and can flag contradictions. The map spaces clusters for display. Its lines connect brains with similar average vectors.',
  ],
  [
    'Retrieve over MCP',
    'The Model Context Protocol lets tools call search_memory. Search ranks eligible notes across brains unless you supply a brain ID. Results include citations and a token comparison.',
  ],
];

export default function Guide() {
  const [technicalView, setTechnical] = useState(false);
  return (
    <main className="shell explanation" id="main">
      <p className="demo-banner">
        The public demo is a small sample with made-up data. A real library can
        hold thousands of notes.
      </p>
      <h1>How it works</h1>
      <p className="intro">
        Engram is one shared memory for all your AI tools.
      </p>
      <div role="group" aria-label="Explanation level">
        {['Simple', 'Technical'].map((label, i) => (
          <button
            type="button"
            key={label}
            aria-pressed={technicalView === Boolean(i)}
            onClick={() => setTechnical(Boolean(i))}
          >
            {label}
          </button>
        ))}
      </div>
      <ol>
        {(technicalView ? technical : simple).map(([title, body]) => (
          <li key={title}>
            <h2>{title}</h2>
            <p>{body}</p>
          </li>
        ))}
      </ol>
      <section>
        <h2>Hit your limit in one AI? Continue in another.</h2>
        <p>
          Instead of copying a chat summary between apps, connect both to the
          same Engram library. Before you hit the limit, ask the first AI to
          “Save a handoff for Windmill.” It saves the goal, decisions, current
          state and next step as short notes.
        </p>
        <p>
          In the second app, ask “Continue Windmill from its handoff.” The AI
          searches for the notes it needs and can cite their sources. Engram
          does not automatically capture chats.
        </p>
      </section>
      <section>
        <h2>Connect your tools</h2>
        <p>
          Use the{' '}
          <a href="https://www.npmjs.com/package/engram-galaxy">
            engram-galaxy package on npm
          </a>{' '}
          to set up a new, dedicated database and your local model cache. For an
          existing Engram installation, follow the{' '}
          <a href="https://github.com/Ath-12/engram/tree/main/packages/mcp">
            repository instructions
          </a>{' '}
          instead of running setup again.
        </p>
        <p>
          After setup, register a local MCP server named <code>engram</code>. On
          Linux the command is <code>engram-galaxy</code> with no arguments. On
          Windows use <code>cmd.exe</code> with arguments <code>/d</code>,{' '}
          <code>/c</code> and <code>engram-galaxy.cmd</code>.
        </p>
        <details>
          <summary>Codex</summary>
          <p>
            Add this server to your Codex configuration. The example uses
            Windows.
          </p>
          <pre>
            {
              '[mcp_servers.engram]\ncommand = "cmd.exe"\nargs = ["/d", "/c", "engram-galaxy.cmd"]'
            }
          </pre>
        </details>
        <details>
          <summary>Claude Code</summary>
          <p>
            Register the local server in your project. On Windows run the
            following command.
          </p>
          <pre>
            claude mcp add --scope local --transport stdio engram -- cmd.exe /d
            /c engram-galaxy.cmd
          </pre>
        </details>
        <details>
          <summary>Other MCP tools</summary>
          <p>
            Select the stdio transport and enter the command and arguments for
            your operating system. In a client that accepts JSON, the Linux
            configuration looks like this.
          </p>
          <pre>
            {JSON.stringify(
              {
                mcpServers: { engram: { command: 'engram-galaxy', args: [] } },
              },
              null,
              2,
            )}
          </pre>
        </details>
        <p>
          Restart your client, then ask it to list your Engram brains. The npm
          server supports memory tools. The galaxy and maintenance worker run
          from the{' '}
          <a href="https://github.com/Ath-12/engram">full project on GitHub</a>.
        </p>
      </section>
      <section>
        <h2>What stays private?</h2>
        <p>
          The public demo searches only fictional data. Your library lives in
          the database you choose. Embeddings run locally. An import provider or
          connected agent can receive passages, and a client can see the notes
          and sources it retrieves. Keep credentials private and connect only
          tools you trust.
        </p>
      </section>
      <Link className="back-to-map" href="/">
        Explore the galaxy →
      </Link>
    </main>
  );
}
