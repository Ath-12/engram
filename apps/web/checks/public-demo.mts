import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import type { loadBrainMap } from '@engram/core';
import { freePort, waitForApp } from './dashboard.mts';

type Points = Awaited<ReturnType<typeof loadBrainMap>>;
type Preset = { query: string; vector: number[] };

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const next = fileURLToPath(import.meta.resolve('next/dist/bin/next'));
const banner = 'Synthetic demo · Read-only sample library';

function start(args: string[], env: NodeJS.ProcessEnv) {
  const processHandle = spawn(process.execPath, [next, ...args], {
    cwd: appRoot,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  processHandle.stdout.on('data', (chunk: Buffer) => {
    output += chunk.toString();
  });
  processHandle.stderr.on('data', (chunk: Buffer) => {
    output += chunk.toString();
  });
  const done = once(processHandle, 'close');
  return { processHandle, done, output: () => output };
}

export async function verifyUnavailableDemoMap() {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = start(
    ['start', '--hostname', '127.0.0.1', '--port', String(port)],
    {
      ...process.env,
      ENGRAM_WEB_MODE: 'demo',
      ENGRAM_DEMO_DATABASE_URL: '',
      DATABASE_URL: '',
      DATABASE_URL_DIRECT: '',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  );
  try {
    await waitForApp(base, () =>
      assert.equal(server.processHandle.exitCode, null),
    );
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.goto(base);
      await expect(page.getByRole('main').getByRole('alert')).toContainText(
        'Map coordinates are temporarily unavailable',
      );
      await expect(page.getByText(banner)).toBeVisible();
    } finally {
      await browser.close();
    }
  } finally {
    server.processHandle.kill();
    await server.done;
  }
}

export async function verifyPublicDemo(
  url: string,
  points: Points,
  sourceIds: Set<string>,
  presets: Preset[],
) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    ENGRAM_WEB_MODE: 'demo',
    ENGRAM_DEMO_DATABASE_URL: url,
    ENGRAM_DEMO_PRESETS_FILE: '',
    ENGRAM_DEMO_OWNER_DATABASE_URL: '',
    ENGRAM_DEMO_SEED_DATABASE_URL: '',
    DATABASE_URL: 'unused-private-database-canary',
    DATABASE_URL_DIRECT: '',
    MODEL_CACHE_DIR: '',
    NEXT_TELEMETRY_DISABLED: '1',
  };
  const secrets = [url, new URL(url).password, String(presets[0].vector[0])];
  function assertServerOnly(text: string) {
    assert.ok(
      secrets.every((secret) => !text.includes(secret)),
      'Demo exposed a credential or vector.',
    );
  }
  const build = start(['build'], env);
  const [code] = await build.done;
  assertServerOnly(build.output());
  assert.equal(code, 0, build.output());
  const output = join(appRoot, '.next');
  for (const file of await readdir(output, { recursive: true })) {
    if (!file.endsWith('.nft.json')) continue;
    const trace: { files: string[] } = JSON.parse(
      await readFile(join(output, file), 'utf8'),
    );
    assert.ok(
      trace.files.every(
        (entry) =>
          !/node_modules\/.*(?:huggingface.*transformers|onnxruntime)/u.test(
            entry,
          ),
      ),
      'A hosted demo trace includes the local embedding runtime.',
    );
  }
  await verifyUnavailableDemoMap();

  const server = start(
    ['start', '--hostname', '127.0.0.1', '--port', String(port)],
    env,
  );
  try {
    await waitForApp(base, () =>
      assert.equal(server.processHandle.exitCode, null),
    );
    const browser = await chromium.launch({
      args: ['--enable-unsafe-swiftshader'],
    });
    try {
      const page = await browser.newPage({
        viewport: { width: 1360, height: 960 },
      });
      await page.goto(base);
      await expect(page.getByText(banner)).toBeVisible();
      await expect(
        page.getByText(`${points.length} published notes`, { exact: true }),
      ).toBeVisible();
      await expect(page.locator('.map-galaxy canvas')).toBeVisible();
      await expect(page.locator('.map-axis')).toHaveAttribute(
        'data-zoom',
        '1.0',
      );
      await page.getByRole('button', { name: 'Zoom in' }).click();
      await expect(page.locator('.map-axis')).not.toHaveAttribute(
        'data-zoom',
        '1.0',
      );
      await page.getByRole('button', { name: 'List view' }).click();
      const list = page.getByRole('region', { name: 'Brains and notes' });
      await list.getByRole('button', { name: /Ceramic Glazes.*notes/ }).click();
      await list
        .getByRole('button', { name: /ceramics.*notes/ })
        .first()
        .click();
      await list.getByRole('button', { name: /^Note 1$/ }).click();
      await expect(
        page.getByRole('dialog').getByLabel('Citations').first(),
      ).toBeVisible();
      await expect(
        page
          .getByRole('dialog')
          .getByText(/Passage \d+|\d+:\d\d/)
          .first(),
      ).toBeVisible();
      assertServerOnly(await page.content());

      await page.getByRole('button', { name: 'Close note' }).click();
      await page.getByRole('link', { name: 'Search dashboard' }).click();
      await page.waitForURL(base + '/search');
      await expect(page.getByText(banner)).toBeVisible();
      const preset = page.getByRole('button', {
        name: presets[0].query,
        exact: true,
      });
      const wholeLibrary = page.getByText('Whole-library baseline');
      // A prefetched page can render its buttons before React handles clicks.
      await expect(async () => {
        if (!(await wholeLibrary.isVisible())) await preset.click();
        await expect(wholeLibrary).toBeVisible({ timeout: 1500 });
      }).toPass({ timeout: 15_000 });
      await expect(page.getByText('Searched-brain baseline')).toBeVisible();
      assertServerOnly(await page.content());
    } finally {
      await browser.close();
    }

    const post = (path: string, body: unknown) =>
      fetch(base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    function checkEvidence(note: {
      source_references: { source_id: string }[];
      open_contradictions?: {
        other_claim?: { source_references: { source_id: string }[] };
      }[];
    }) {
      assert.ok(note.source_references.length > 0);
      for (const citation of note.source_references)
        assert.ok(sourceIds.has(citation.source_id));
      for (const flag of note.open_contradictions ?? [])
        if (flag.other_claim) checkEvidence(flag.other_claim);
    }
    assert.equal(
      (await post('/api/search', { query: 'Unlisted search query' })).status,
      400,
    );
    for (const { query } of presets) {
      const response = await post('/api/search', { query });
      assert.equal(response.status, 200);
      const text = await response.text();
      const body = JSON.parse(text);
      assert.ok(body.notes.length > 0);
      assert.ok(
        body.proof.tokens_returned > 0 &&
          body.proof.searched_brain_baseline.tokens > 0 &&
          body.proof.whole_library_baseline.tokens >
            body.proof.searched_brain_baseline.tokens,
      );
      for (const note of body.notes) checkEvidence(note);
      assertServerOnly(text);
    }
    assert.equal(
      (await fetch(base + '/api/search', { method: 'PUT' })).status,
      405,
    );
    const point = points[0];
    const note = await post('/api/map/note', { noteId: point.note_id });
    assert.equal(note.status, 200);
    checkEvidence(await note.json());
    for (const [path, body] of [
      ['/api/search', { query: '' }],
      ['/api/map/note', {}],
    ] as const) {
      let limited = false;
      for (let attempt = 0; attempt <= 30; attempt++) {
        const response = await post(path, body);
        if (response.status === 429) {
          assert.ok(Number(response.headers.get('retry-after')) > 0);
          limited = true;
          break;
        }
        assert.equal(response.status, 400);
      }
      assert.ok(limited, `${path} did not rate-limit.`);
    }
    assert.equal((await post('/api/map/source-labels', {})).status, 429);
    const assets = join(appRoot, '.next', 'static');
    for (const file of await readdir(assets, { recursive: true })) {
      if (file.endsWith('.js'))
        assertServerOnly(await readFile(join(assets, file), 'utf8'));
    }
  } finally {
    server.processHandle.kill();
    await server.done;
    assertServerOnly(server.output());
  }
}
