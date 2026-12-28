import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, type Browser } from '@playwright/test';
import type { loadBrainMap } from '@engram/core';
import { freePort, waitForApp } from './dashboard.mts';

type Points = Awaited<ReturnType<typeof loadBrainMap>>;
type Preset = { query: string; vector: number[] };

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const next = fileURLToPath(import.meta.resolve('next/dist/bin/next'));
const banner = 'Synthetic demo · Read-only sample library';

async function verifyMobileDemo(
  browser: Browser,
  base: string,
  sample: string,
) {
  const failures: string[] = [];
  for (const [width, height] of [
    [390, 740],
    [360, 640],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    });
    const check = async (name: string, verify: () => Promise<void>) => {
      try {
        await verify();
      } catch (error) {
        failures.push(`${width}x${height} ${name}: ${error}`);
      }
    };
    try {
      await page.goto(base);
      await page.getByRole('button', { name: 'Skip intro' }).click();
      const galaxy = page.getByRole('region', { name: '3D galaxy' });
      await expect(galaxy).toHaveAttribute('data-ready', 'true');
      const cores = galaxy.locator('[data-core]');
      await expect(cores).toHaveCount(12);
      const toggle = page.getByRole('button', {
        name: 'Try a sample question',
      });
      const question = page.getByRole('button', { name: sample, exact: true });
      const search = page.locator('.map-search');
      const positions = () =>
        cores.evaluateAll((labels) =>
          labels.map((label) => {
            const [x, y] = JSON.parse(label.getAttribute('data-core')!);
            return [Math.round(x * 10), Math.round(y * 10)];
          }),
        );
      const visibleCores = () =>
        cores.evaluateAll((labels) => {
          const panels = [...document.querySelectorAll('[data-occlusion]')].map(
            (panel) => panel.getBoundingClientRect(),
          );
          const visibleLabels = [
            ...document.querySelectorAll('.map-node-label:not([hidden])'),
          ].map((label) => label.getBoundingClientRect());
          return labels.filter((label) => {
            const [x, y, depth] = JSON.parse(label.getAttribute('data-core')!);
            return (
              Math.abs(depth) <= 1 &&
              x >= 12 &&
              x <= innerWidth - 12 &&
              y >= 12 &&
              y <= innerHeight - 12 &&
              panels.every(
                (panel) =>
                  x < panel.left - 12 ||
                  x > panel.right + 12 ||
                  y < panel.top - 12 ||
                  y > panel.bottom + 12,
              ) &&
              visibleLabels.every(
                (label) =>
                  x < label.left ||
                  x > label.right ||
                  y < label.top ||
                  y > label.bottom,
              )
            );
          }).length;
        });
      const phase = process.env.ENGRAM_MOBILE_EVIDENCE;
      if (width === 390 && (phase === 'before' || phase === 'after')) {
        const path = fileURLToPath(
          new URL(
            `../../../evidence/screenshots/2026-12-23_build_mobile-demo-${phase}-390x740.png`,
            import.meta.url,
          ),
        );
        await page.screenshot({ path, scale: 'css' });
        console.log(
          'Mobile capture',
          phase,
          await galaxy
            .locator('canvas')
            .evaluate((canvas: HTMLCanvasElement) => ({
              viewport: [canvas.clientWidth, canvas.clientHeight],
              buffer: [canvas.width, canvas.height],
              dpr: devicePixelRatio,
            })),
        );
      }
      await check('collapsed samples', async () => {
        await expect(toggle).toHaveAttribute('aria-expanded', 'false', {
          timeout: 2000,
        });
        await expect(question).toBeHidden();
        assert.ok((await search.boundingBox())!.height <= 115);
        const touchTargets = page.locator(
          '.map-heading nav a, .map-heading nav button, .map-breadcrumb button, .map-controls button, .map-search-input input, .map-search-input button, .map-samples-toggle',
        );
        for (const target of await touchTargets.all()) {
          const bounds = (await target.boundingBox())!;
          assert.ok(
            bounds.width >= 44 && bounds.height >= 44,
            'Mobile touch target is too small',
          );
        }
      });
      await check('all twelve cores in free area', async () => {
        await expect.poll(visibleCores, { timeout: 3000 }).toBe(12);
      });
      await check('no horizontal scrolling', async () => {
        assert.ok(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth === innerWidth &&
              document.body.scrollWidth === innerWidth,
          ),
        );
      });
      await check('sample toggle and search', async () => {
        const initial = await positions();
        await toggle.click({ timeout: 2000 });
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await expect(question).toBeVisible();
        await expect.poll(positions).not.toEqual(initial);
        await expect.poll(visibleCores).toBe(12);
        await toggle.click();
        await expect.poll(positions).toEqual(initial);
        await page.getByRole('button', { name: 'Zoom in' }).click();
        await expect.poll(positions).not.toEqual(initial);
        const zoom = page.locator('.map-axis');
        const moved = await zoom.getAttribute('data-zoom');
        await toggle.click();
        await expect(question).toBeVisible();
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        // Opening the samples now resizes the canvas. Preserve the user's zoom
        // relative to its fitted overview, even though pixel positions change.
        await expect(zoom).toHaveAttribute('data-zoom', moved!);
        await page.getByRole('button', { name: 'Reset galaxy' }).click();
        await expect.poll(visibleCores).toBe(12);
        await question.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(question).toBeHidden();
        await page.locator('.token-summary summary').click();
        await expect(page.getByText('Whole-library baseline')).toBeVisible();
        await expect(page.getByText('Contributing brains')).toBeVisible();
        await expect(
          page.getByText(/\d+ of \d+ matches on the map/),
        ).toBeVisible();
        assert.ok((await search.boundingBox())!.height <= height * 0.42 + 1);
        for (const label of ['Whole-library baseline', 'Contributing brains']) {
          const proof = page.getByText(label);
          await proof.scrollIntoViewIfNeeded();
          await expect(proof).toBeInViewport();
        }
        const clear = page.getByRole('button', { name: 'Clear search' });
        await clear.scrollIntoViewIfNeeded();
        await clear.click();
        await expect(clear).toBeHidden();
      });
    } finally {
      await page.close();
    }
  }
  assert.deepEqual(failures, [], 'Mobile demo checks failed');
  console.log('Mobile demo passed at 390x740 and 360x640.');
}

async function captureMapEvidence(
  browser: Browser,
  base: string,
  phase: string,
) {
  const directory = fileURLToPath(
    new URL('../../../.cache/web-evidence/', import.meta.url),
  );
  await mkdir(directory, { recursive: true });
  for (const [width, height] of [
    [1920, 1080],
    [2560, 1440],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 2,
      reducedMotion: 'reduce',
    });
    const shaderErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && /THREE\.WebGL/.test(message.text()))
        shaderErrors.push(message.text());
    });
    try {
      await page.goto(base);
      await page.getByRole('button', { name: 'Skip intro' }).click();
      await expect(page.getByText(banner)).toBeVisible();
      const gallery = page.getByRole('region', { name: '3D galaxy' });
      const canvas = gallery.locator('canvas');
      const capture = async (view: string) => {
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        const dimensions = await canvas.evaluate(
          (element: HTMLCanvasElement) => {
            const gl = element.getContext('webgl2');
            const debug = gl?.getExtension('WEBGL_debug_renderer_info');
            return {
              viewport: [element.clientWidth, element.clientHeight],
              buffer: [
                gl?.drawingBufferWidth ?? element.width,
                gl?.drawingBufferHeight ?? element.height,
              ],
              dpr: window.devicePixelRatio,
              renderer:
                debug && gl?.getParameter(debug.UNMASKED_RENDERER_WEBGL),
            };
          },
        );
        const path = join(directory, `${phase}-${view}-${width}x${height}.png`);
        await page.screenshot({ path, scale: 'device', timeout: 60_000 });
        console.log(
          'UI capture',
          phase,
          view,
          JSON.stringify(dimensions),
          'zoom',
          await page.locator('.map-axis').getAttribute('data-zoom'),
        );
      };
      await expect(page.locator('.map-axis')).toHaveAttribute(
        'data-zoom',
        '1.0',
      );
      await capture('galaxy');
      const list = page.getByRole('region', { name: 'Brains and notes' });
      if (await page.getByRole('button', { name: 'List view' }).isVisible())
        await page.getByRole('button', { name: 'List view' }).click();
      await list.getByRole('button', { name: /Ceramic Glazes.*notes/ }).click();
      if (await list.getByRole('button', { name: 'Close list' }).isVisible())
        await list.getByRole('button', { name: 'Close list' }).click();
      await expect(
        gallery.locator('.source-label:visible').first(),
      ).toBeVisible();
      await capture('brain');
      if (await page.getByRole('button', { name: 'List view' }).isVisible())
        await page.getByRole('button', { name: 'List view' }).click();
      await list
        .getByRole('button', { name: /^ceramics-field-notes\.md.*notes/ })
        .click();
      if (await list.getByRole('button', { name: 'Close list' }).isVisible())
        await list.getByRole('button', { name: 'Close list' }).click();
      const visibleNotes = gallery.locator('.note-label:visible');
      await expect(visibleNotes.first()).toBeVisible();
      if (phase === 'final') {
        await expect
          .poll(async () =>
            Number(await page.locator('.map-axis').getAttribute('data-zoom')),
          )
          .toBeGreaterThan(5.4);
        await expect
          .poll(async () =>
            (await visibleNotes.allTextContents()).every(
              (title) => !/^Note \d+$/.test(title),
            ),
          )
          .toBe(true);
      }
      await capture('source');
      // Prefer the note from the original capture, if its label fits.
      const note = gallery.getByRole('button', {
        name: 'Mallow Glaze needs a thin coat around the foot.',
        exact: true,
      });
      if (await note.isVisible()) await note.click();
      else await visibleNotes.first().click();
      await expect(
        page.getByRole('dialog').getByLabel('Citations').first(),
      ).toBeVisible();
      await capture('note');
      assert.deepEqual(
        shaderErrors,
        [],
        'The galaxy must render without WebGL shader errors.',
      );
    } finally {
      await page.close();
    }
  }
}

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
      await verifyMobileDemo(browser, base, presets[0].query);
      const phase = process.env.ENGRAM_MAP_EVIDENCE;
      if (phase === 'baseline' || phase === 'final')
        await captureMapEvidence(browser, base, phase);
      const page = await browser.newPage({
        viewport: { width: 1360, height: 960 },
        reducedMotion: 'reduce',
      });
      await page.goto(base);
      const intro = page.getByRole('dialog');
      await expect(intro).toContainText(
        'Engram is one shared memory for all your AI tools.',
      );
      for (let i = 0; i < 3; i++)
        await intro.getByRole('button', { name: 'Next' }).click();
      await expect(intro).toContainText(
        'Hit your limit in one AI? Continue in another.',
      );
      await expect(intro).toContainText('Before you hit the limit');
      await expect(intro).toContainText(
        'Both apps need the same Engram library',
      );
      await expect(intro).toContainText('Chats aren’t saved automatically.');
      await intro.getByRole('button', { name: 'Take the tour' }).click();
      await expect(intro).toContainText('Start with one file');
      for (let i = 0; i < 4; i++)
        await intro.getByRole('button', { name: 'Next' }).click();
      await expect(intro.getByLabel('Citations').first()).toBeVisible();
      await intro.getByRole('button', { name: 'Show on map' }).click();
      await page.getByRole('button', { name: 'Clear search' }).click();
      await page.reload();
      await expect(page.locator('.map-galaxy')).toHaveAttribute(
        'aria-busy',
        'false',
      );
      await expect(intro).toHaveCount(0);
      await expect(page.getByText(banner)).toBeVisible();
      await expect(
        page.getByText(`${points.length} published notes`, { exact: true }),
      ).toBeVisible();
      await expect(page.locator('.map-galaxy canvas')).toBeVisible();
      await expect(page.locator('.map-samples button')).toHaveCount(12);
      await page.getByRole('button', { name: 'Try a sample question' }).click();
      await expect(page.locator('.map-samples button').last()).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Try a sample question' }),
      ).toHaveAttribute('aria-expanded', 'true');
      await page.getByRole('button', { name: 'Try a sample question' }).click();
      const preview = 'https://engram.builtbyatharva.com/social-preview.png';
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
        'content',
        preview,
      );
      await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute(
        'content',
        preview,
      );
      await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
        'content',
        'summary_large_image',
      );
      const previewResponse = await page.request.get(
        base + '/social-preview.png',
      );
      assert.equal(previewResponse.status(), 200);
      assert.deepEqual(
        await previewResponse.body(),
        await readFile(
          new URL('../../../docs/assets/social-preview.png', import.meta.url),
        ),
      );
      await expect(page.locator('.map-axis')).toHaveAttribute(
        'data-zoom',
        '1.0',
      );
      await page.getByRole('button', { name: 'Zoom in' }).click();
      await expect(page.locator('.map-axis')).not.toHaveAttribute(
        'data-zoom',
        '1.0',
      );
      if (await page.getByRole('button', { name: 'List view' }).isVisible())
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
        if (!(await page.locator('.token-summary').isVisible()))
          await preset.click();
        if (!(await wholeLibrary.isVisible()))
          await page.locator('.token-summary summary').click({ timeout: 1500 });
        await expect(wholeLibrary).toBeVisible({ timeout: 1500 });
      }).toPass({ timeout: 15_000 });
      await expect(page.getByText('Contributing brains')).toBeVisible();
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
      assert.equal(body.brain, null);
      assert.equal(body.route.mode, 'automatic');
      assert.ok(
        body.notes.every(
          (n: { id: string; brain_id: string; brain_name: string }) =>
            points.some(
              (point) =>
                point.note_id === n.id &&
                point.brain_id === n.brain_id &&
                point.brain_name === n.brain_name,
            ),
        ),
      );
      assert.ok(
        body.proof.tokens_returned > 0 &&
          body.proof.contributing_brains_baseline.tokens > 0 &&
          body.proof.whole_library_baseline.tokens >=
            body.proof.contributing_brains_baseline.tokens,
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
    let searchLimited = false;
    for (let attempt = 0; attempt <= 30; attempt++) {
      const response = await post('/api/search', { query: '' });
      await response.arrayBuffer();
      if (response.status === 429) {
        assert.ok(Number(response.headers.get('retry-after')) > 0);
        searchLimited = true;
        break;
      }
      assert.equal(response.status, 400);
    }
    assert.ok(searchLimited, 'Search did not rate-limit.');
    for (let attempt = 0; attempt <= 30; attempt++) {
      for (const path of ['/api/map/note', '/api/map/source-labels']) {
        const invalid = await post(path, {});
        assert.equal(invalid.status, 400);
        await invalid.arrayBuffer();
      }
    }
    let inspectorLimited = false;
    // The viewer may have used part of this window during the browser smoke.
    for (let attempt = 0; attempt <= 120; attempt++) {
      const response = await post('/api/map/note', { noteId: point.note_id });
      await response.arrayBuffer();
      if (response.status === 429) {
        assert.ok(Number(response.headers.get('retry-after')) > 0);
        inspectorLimited = true;
        break;
      }
      assert.equal(response.status, 200);
    }
    assert.ok(inspectorLimited, 'Inspector did not rate-limit.');
    assert.equal(
      (
        await post('/api/map/source-labels', {
          brainId: point.brain_id,
          sourceId: point.primary_source_id,
          noteIds: [point.note_id],
        })
      ).status,
      429,
    );
    assert.equal((await post('/api/map/source-labels', {})).status, 400);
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
