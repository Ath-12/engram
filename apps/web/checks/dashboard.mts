import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import type { Client } from 'pg';
import { searchFixtureMcp } from '../../../packages/mcp/test/stdio-checks.ts';
import {
  galaxyQuery,
  galaxyQueryVector,
  type seedGalaxyLibrary,
} from '../../../scripts/storage/galaxy-fixture.mts';
import { verifyMainBrainGalaxy } from './main-brains.mts';
import { verifyMap } from './map.mts';

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const cache = fileURLToPath(new URL('../../../.cache/', import.meta.url));
const providerCanary = 'synthetic-web-provider-secret';
const localCanary = 'synthetic-web-private-db-marker';

export async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  server.close();
  await once(server, 'close');
  return address.port;
}

export async function waitForApp(url: string, assertRunning: () => void) {
  for (let attempt = 0; attempt < 60; attempt++) {
    assertRunning();
    const status = await fetch(url, { signal: AbortSignal.timeout(1000) })
      .then((response) => response.status)
      .catch(() => 0);
    if (status === 200) return;
    await delay(250);
  }
  throw new Error('The production dashboard did not start.');
}

async function countLogs(owner: Client) {
  const {
    rows: [row],
  } = await owner.query<{ count: number }>(
    'SELECT count(*)::int AS count FROM engram.retrieval_logs',
  );
  return row.count;
}

function assertNoSecret(text: string, url: string) {
  for (const marker of [
    new URL(url).password,
    providerCanary,
    localCanary,
    'postgresql://engram_app',
  ]) {
    assert.ok(!text.includes(marker), 'Dashboard exposed a runtime secret.');
  }
}

const launchBrowser = () =>
  chromium.launch(
    process.env.ENGRAM_GPU_CHECK === '1'
      ? {
          channel: 'chromium',
          args: [
            '--enable-gpu',
            '--ignore-gpu-blocklist',
            '--force_high_performance_gpu',
          ],
        }
      : {},
  );

/** Starts the production dashboard of the made-up library. */
async function withDashboard<T>(
  url: string,
  demoUrl: string,
  presetPath: string,
  check: (base: string) => Promise<T>,
) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(
    process.execPath,
    [
      fileURLToPath(import.meta.resolve('next/dist/bin/next')),
      'start',
      '--hostname',
      '127.0.0.1',
      '--port',
      String(port),
    ],
    {
      cwd: appRoot,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        NEXT_TELEMETRY_DISABLED: '1',
        ENGRAM_WEB_MODE: 'demo',
        ENGRAM_DEMO_DATABASE_URL: demoUrl,
        ENGRAM_DEMO_PRESETS_FILE: presetPath,
        DATABASE_URL: localCanary,
        DATABASE_URL_DIRECT: localCanary,
        GROQ_API_KEY: providerCanary,
        LLM_PROVIDERS: '',
        MODEL_CACHE_DIR: '',
      },
    },
  );
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk: Buffer) => {
    output += chunk.toString();
  });
  const closed = once(child, 'close');
  try {
    await waitForApp(base, () =>
      assert.equal(
        child.exitCode,
        null,
        'Production Next.js exited before the check.',
      ),
    );
    return await check(base);
  } finally {
    child.kill();
    await closed;
    assertNoSecret(output, url);
  }
}

export async function verifyDashboard(
  owner: Client,
  url: string,
  query: string,
  vector: number[],
  points: number,
  demoUrl: string,
) {
  await mkdir(cache, { recursive: true });
  const directory = await mkdtemp(join(cache, 'web-fixture-'));
  try {
    const { search_id, ...mcp } = await searchFixtureMcp(url, directory, query);
    assert.ok(search_id);
    const initialLogs = await countLogs(owner);
    const presetPath = join(directory, 'presets.json');
    await writeFile(presetPath, JSON.stringify([{ query, vector }]));
    const withApp = <T,>(check: (base: string) => Promise<T>) =>
      withDashboard(url, demoUrl, presetPath, check);
    await withApp(async (base) => {
      const browser = await launchBrowser();
      try {
        const page = await browser.newPage({
          viewport: { width: 1360, height: 960 },
        });
        await page.goto(base + '/search');
        await expect(
          page.getByRole('heading', { name: 'Search your memory' }),
        ).toBeVisible();
        await expect(
          page.getByRole('region', { name: 'Browse your brains' }),
        ).toContainText('3 notes');
        await page.keyboard.press('Tab');
        await expect(
          page.getByRole('link', { name: 'Skip to content' }),
        ).toBeFocused();
        await page.getByRole('button', { name: query, exact: true }).focus();
        const pending = page.waitForResponse(
          (response) => response.url() === `${base}/api/search`,
        );
        await page.keyboard.press('Enter');
        const web = await pending;
        expect(web.status()).toBe(200);
        assertNoSecret(await web.text(), url);
        assert.deepEqual(await web.json(), mcp);
        assert.ok(new Set(mcp.notes.map((n) => n.brain_id)).size > 1);
        for (const label of new Set(mcp.notes.map((n) => n.brain_name)))
          await expect(
            page.locator('.score').filter({ hasText: label }).first(),
          ).toBeVisible();
        await page.locator('.token-summary summary').click();
        await expect(
          page.getByRole('heading', { name: 'Token proof' }),
        ).toBeVisible();
        await expect(page.getByText('Whole-library baseline')).toBeVisible();
        await expect(page.getByText('Contributing brains')).toBeVisible();
        await expect(
          page.getByText('Synthetic reference', { exact: true }).first(),
        ).toBeVisible();
        await expect(
          page.getByRole('heading', { name: 'Open disagreement' }).first(),
        ).toBeVisible();
        assertNoSecret(await page.content(), url);
        const evidence = join(cache, 'web-evidence');
        await mkdir(evidence, { recursive: true });
        await page.screenshot({
          path: join(evidence, 't18-t19-desktop-proof.png'),
        });
        await page.setViewportSize({ width: 390, height: 844 });
        const note = page.locator('.notes > li').first();
        await expect(note.getByLabel('Citations').first()).toBeVisible();
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        );
        await note.screenshot({
          path: join(evidence, 't18-t19-mobile-citation.png'),
        });
        await page
          .getByRole('searchbox', { name: 'What are you working on?' })
          .fill('A query outside the presets');
        await page.getByRole('button', { name: 'Search', exact: true }).click();
        await expect(page.getByRole('main').getByRole('alert')).toHaveText(
          'Choose a sample query to search the demo library.',
        );
        await page.getByRole('link', { name: 'Brain map' }).click();
        await expect(
          page.getByText(points + ' published notes', { exact: true }),
        ).toBeVisible();
        assert.ok(
          !(await page.content()).includes('Cold email subject.'),
          'Map exposed note text.',
        );
        await page.close();
        await verifyMap(browser, owner, base, query, url, withApp);
      } finally {
        await browser.close();
      }
    });

    // Exercise the exact search quota in a fresh production process. The
    // independent browser scenarios may span a limiter window.
    await withApp(async (base) => {
      const submit = (queryValue: string) =>
        fetch(`${base}/api/search`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: queryValue }),
        });
      const put = await fetch(`${base}/api/search`, { method: 'PUT' });
      assert.equal(put.status, 405);
      const stalled = httpRequest(`${base}/api/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      try {
        const responseEvent = once(stalled, 'response');
        stalled.write('{"query":"');
        const [response] = await responseEvent;
        assert.equal(response.statusCode, 408);
        let errorBody = '';
        for await (const chunk of response) errorBody += chunk.toString();
        assert.deepEqual(JSON.parse(errorBody), {
          message: 'The search request took too long to read.',
        });
      } finally {
        stalled.destroy();
      }
      for (let request = 0; request < 29; request++)
        assert.equal((await submit('')).status, 400);
      const throttled = await submit(query);
      assert.equal(throttled.status, 429);
      assert.ok(Number(throttled.headers.get('retry-after')) > 0);
      assert.equal(
        await countLogs(owner),
        initialLogs,
        'Demo search wrote retrieval history.',
      );

      const assets = join(appRoot, '.next', 'static');
      for (const path of await readdir(assets, { recursive: true })) {
        if (path.endsWith('.js'))
          assertNoSecret(await readFile(join(assets, path), 'utf8'), url);
      }
      console.log(
        'Dashboard Chromium search, MCP parity, map boundary and demo controls passed.',
      );
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** The same dashboard on a library that has main brains. */
export async function verifyMainBrainDashboard(
  { brains }: Awaited<ReturnType<typeof seedGalaxyLibrary>>,
  url: string,
  demoUrl: string,
) {
  await mkdir(cache, { recursive: true });
  const directory = await mkdtemp(join(cache, 'web-fixture-'));
  try {
    const presetPath = join(directory, 'presets.json');
    await writeFile(
      presetPath,
      JSON.stringify([{ query: galaxyQuery, vector: galaxyQueryVector() }]),
    );
    await withDashboard(url, demoUrl, presetPath, async (base) => {
      const browser = await launchBrowser();
      try {
        await verifyMainBrainGalaxy(browser, base, brains);
      } finally {
        await browser.close();
      }
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
