import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { Client, PoolClient } from 'pg';
import { readSourceFile } from '../../packages/core/src/source.ts';
import { DemoError } from './config.mts';

export const demoFixtureLock = '1162757970, 22';

type Topic = {
  key: string;
  label: string;
  query: string;
  subject: string;
  duplicate?: string;
  disagreement?: [string, string];
};

export const fixtureRoot = new URL('./fixtures/', import.meta.url);
export const topics = JSON.parse(
  await readFile(new URL('manifest.json', fixtureRoot), 'utf8'),
) as Topic[];
export const files = topics.flatMap((topic) =>
  ['field-notes.md', 'discussion.txt'].map((suffix) => ({
    name: `${topic.key}-${suffix}`,
    key: `demo-${topic.key}-${suffix}`,
  })),
);

export async function readDemoSources(db: Client | PoolClient) {
  const expected = new Map(
    await Promise.all(
      files.map(async (file) => {
        const prepared = await readSourceFile(
          file.key,
          fileURLToPath(new URL(file.name, fixtureRoot)),
        );
        return [file.key, prepared.contentSha256] as const;
      }),
    ),
  );
  const { rows } = await db.query<{
    id: string;
    source_key: string;
    hash: string;
    ingest_state: string;
  }>(
    "SELECT id,source_key,encode(content_sha256,'hex') AS hash,ingest_state FROM engram.sources",
  );
  if (rows.some(({ source_key, hash }) => expected.get(source_key) !== hash))
    throw new DemoError(
      'The demo database contains a source outside the fixture manifest.',
    );

  const {
    rows: [manual],
  } = await db.query<{ present: boolean }>(
    'SELECT EXISTS (SELECT FROM engram.manual_requests) AS present',
  );
  if (manual.present)
    throw new DemoError('The demo database contains manually added notes.');

  return rows;
}

export function fixtureProviderEnvironment(baseUrl: string) {
  return {
    LLM_PROVIDERS: 'fixture',
    FIXTURE_BASE_URL: baseUrl,
    FIXTURE_MODEL: 'fixture',
  };
}

function fixtureReply(prompt: string) {
  if (prompt === 'Reply with the JSON number 1.') return 1;
  const sourceJson =
    /^<source-json>\n(.*)\n<\/source-json>(?:\n<context-json>\n.*\n<\/context-json>)?$/u.exec(
      prompt,
    );
  if (sourceJson) {
    const source: string = JSON.parse(sourceJson[1]);
    return source.split(/\r?\n/u).flatMap((line) => {
      const text = line.replace(/^\[\d\d:\d\d\] Guide: /u, '');
      return topics.some(({ subject }) => text.startsWith(subject + ' ')) &&
        text.endsWith('.')
        ? [{ text, supportingQuote: text }]
        : [];
    });
  }

  const { excerpts, claims } = JSON.parse(prompt) as {
    excerpts?: string[];
    claims?: [{ text: string }, { text: string }];
  };
  if (excerpts) {
    const ranked = topics
      .map((topic) => ({
        topic,
        votes: excerpts.filter((excerpt) => excerpt.includes(topic.subject))
          .length,
      }))
      .sort((left, right) => right.votes - left.votes);
    if (!ranked[0].votes) throw new Error('Unrecognized synthetic cluster.');
    return { label: ranked[0].topic.label };
  }
  if (!claims) throw new Error('Unrecognized fixture request.');
  const [left, right] = claims.map(({ text }) => text);
  const topic = topics.find(
    ({ duplicate, disagreement }) =>
      (duplicate === left && duplicate === right) ||
      (left !== right &&
        disagreement?.includes(left) &&
        disagreement.includes(right)),
  );
  if (!topic) return { verdict: 'unrelated' };
  return {
    verdict: left === right ? 'equivalent' : 'incompatible',
    left: topic.subject,
    right: topic.subject,
    left_claim: left,
    right_claim: right,
    left_qualifiers: [],
    right_qualifiers: [],
    rationale:
      'The two fictional observations disagree about the same glaze ingredient.',
  };
}

export async function withFixtureProvider<T>(
  work: (url: string) => Promise<T>,
) {
  const server = createServer(async (request, response) => {
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const { messages } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const value = fixtureReply(messages.at(-1).content);
      response.setHeader('Content-Type', 'application/json');
      response.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(value) } }],
        }),
      );
    } catch {
      response.writeHead(400).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (typeof address !== 'object' || !address)
      throw new Error('Fixture provider unavailable.');
    return await work(`http://127.0.0.1:${address.port}`);
  } finally {
    const closed = once(server, 'close');
    server.close();
    await closed;
  }
}
