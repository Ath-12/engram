import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { retireSource } from '@engram/core';
import {
  expect,
  type Browser,
  type Page,
  type Response,
} from '@playwright/test';
import pg, { type Client } from 'pg';
import { pressLabel } from './label-press.mts';

import {
  alternateSource,
  fixtureId,
  pathCanary,
  publishDenseMapFixture,
  publishMapFixture,
  scaleNote,
  scaleNoteText,
  scaleSource,
  seedMapScale,
} from '../../../scripts/storage/map-fixture.mts';

const evidence = fileURLToPath(
  new URL('../../../.cache/web-evidence/', import.meta.url),
);

async function framePacing(page: Page) {
  return page.evaluate(async () => {
    const samples: number[] = [];
    let previous = await new Promise<number>((resolve) =>
      requestAnimationFrame(resolve),
    );
    const start = previous;
    while (previous - start < 10_000 || samples.length < 50) {
      const next = await new Promise<number>((resolve) =>
        requestAnimationFrame(resolve),
      );
      samples.push(next - previous);
      previous = next;
    }
    function percentile(window: number[]) {
      window.sort((a, b) => a - b);
      return window[Math.floor(window.length * 0.95)].toFixed(1);
    }
    return {
      initial: percentile(samples.slice(0, 30)),
      settled: percentile(samples.slice(-30)),
    };
  });
}

async function graphicsRenderer(page: Page) {
  return page
    .locator('.map-galaxy canvas')
    .evaluate((element: HTMLCanvasElement) => {
      const gl = element.getContext('webgl2');
      const debug = gl?.getExtension('WEBGL_debug_renderer_info');
      return debug && gl?.getParameter(debug.UNMASKED_RENDERER_WEBGL);
    });
}

function captureScripts(page: Page) {
  const scripts = new Map<string, Response>();
  page.on('response', (response) => {
    if (response.request().resourceType() === 'script')
      scripts.set(response.url(), response);
  });
  return scripts;
}

async function sceneReady(page: Page, staticDprCap: number) {
  const canvas = page.locator('.map-galaxy canvas');
  await expect(canvas).toBeVisible();
  await expect(page.locator('.map-axis')).toHaveAttribute('data-zoom', '1.0');
  await expect(page.getByRole('region', { name: '3D galaxy' })).toHaveAttribute(
    'aria-busy',
    'false',
  );
  const drawingBuffer = await canvas.evaluate((element: HTMLCanvasElement) => ({
    width: element.width,
    height: element.height,
    dpr: devicePixelRatio,
    cssWidth: element.clientWidth,
    cssHeight: element.clientHeight,
    antialias: element.getContext('webgl2')?.getContextAttributes()?.antialias,
  }));
  assert.equal(
    drawingBuffer.width,
    Math.floor(
      drawingBuffer.cssWidth * Math.min(drawingBuffer.dpr, staticDprCap),
    ),
    'Reduced-motion rendering must start with a conservative drawing buffer.',
  );
  assert.equal(
    drawingBuffer.height,
    Math.floor(
      drawingBuffer.cssHeight * Math.min(drawingBuffer.dpr, staticDprCap),
    ),
  );
  assert.equal(drawingBuffer.antialias, true);
  return canvas;
}

async function assertClearScene(page: Page) {
  const canvas = page.locator('.map-galaxy canvas');
  await expect(canvas).toBeInViewport({ ratio: 1 });
  const area = await canvas.boundingBox();
  assert.ok(area && area.width >= 300 && area.height >= 180);
  for (const panel of await page.locator('[data-occlusion]:visible').all()) {
    const rect = await panel.boundingBox();
    if (rect)
      assert.ok(
        rect.x + rect.width <= area.x + 1 ||
          rect.x >= area.x + area.width - 1 ||
          rect.y + rect.height <= area.y + 1 ||
          rect.y >= area.y + area.height - 1,
        'Panel overlaps the canvas',
      );
  }
}

async function assertLabelLayout(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const labels = [
          ...document.querySelectorAll<HTMLElement>(
            '.map-node-label:not([hidden])',
          ),
        ];
        const panels = [
          ...document.querySelectorAll<HTMLElement>('[data-occlusion]'),
        ].filter(
          (panel) =>
            !panel.hidden && getComputedStyle(panel).visibility !== 'hidden',
        );
        const overlap = (a: DOMRect, b: DOMRect) =>
          a.left < b.right &&
          a.right > b.left &&
          a.top < b.bottom &&
          a.bottom > b.top;
        return labels.every((label, index) => {
          const a = label.getBoundingClientRect();
          return (
            a.left >= 0 &&
            a.top >= 0 &&
            a.right <= innerWidth &&
            a.bottom <= innerHeight &&
            [...labels.slice(index + 1), ...panels].every(
              (other) => !overlap(a, other.getBoundingClientRect()),
            )
          );
        });
      }),
    )
    .toBe(true);
}

async function pinchZoom(page: Page) {
  const bounds = (await page.locator('.map-galaxy canvas').boundingBox())!;
  const x = Math.round(bounds.x + bounds.width / 2);
  const y = Math.round(bounds.y + bounds.height * 0.76);
  const device = await page.context().newCDPSession(page);
  try {
    await device.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: x - 30, y, id: 0 }],
    });
    await device.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: x - 30, y, id: 0 },
        { x: x + 30, y, id: 1 },
      ],
    });
    for (const spread of [45, 60, 75]) {
      await device.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          { x: x - spread, y, id: 0 },
          { x: x + spread, y, id: 1 },
        ],
      });
    }
    await device.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    await expect(page.locator('.map-axis')).not.toHaveAttribute(
      'data-zoom',
      '1.0',
    );
    await expect(page.getByRole('dialog')).toHaveCount(0);
  } finally {
    await device.detach();
  }
}

async function labelRequest(
  page: Page,
  base: string,
  brainId: string,
  sourceId: string,
) {
  const response = await page.request.post(base + '/api/map/source-labels', {
    data: { brainId, sourceId, noteIds: [scaleNote] },
  });
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['cache-control'], 'no-store');
  return response.json();
}

async function verifyInlinePathRedaction(
  page: Page,
  owner: Client,
  base: string,
) {
  const paths = [
    ['C:\\synthetic', '\\'],
    ['D:/synthetic', '/'],
    ['/home/synthetic', '/'],
    ['\\\\synthetic\\share', '\\'],
    ['file:///synthetic', '/'],
  ];
  const cases = paths.flatMap(([path, separator], index) =>
    [false, true].map((quoted, variant) => {
      const noteId = fixtureId(1002 + 18 * (1 + index * 2 + variant));
      const prefix =
        'Synthetic interview reference. ' +
        (quoted && index % 2 ? 'Reference: ' : 'Source:');
      const file = [
        path,
        ...(quoted ? ['fixture folder'] : []),
        pathCanary + '.md',
      ].join(separator);
      return {
        noteId,
        text: prefix + (quoted ? '"' + file + '"' : file) + ' end',
        expected: prefix + '(local file) end',
      };
    }),
  );
  for (const { noteId, text, expected } of cases) {
    assert.ok(text.length > 60 && expected.length <= 60);
    await owner.query('UPDATE engram.memory_notes SET text=$1 WHERE id=$2', [
      text,
      noteId,
    ]);
  }
  const response = await page.request.post(base + '/api/map/source-labels', {
    data: {
      brainId: fixtureId(5),
      sourceId: scaleSource,
      noteIds: cases.map(({ noteId }) => noteId),
    },
  });
  assert.equal(response.status(), 200);
  const { labels } = await response.json();
  const excerpts = new Map<string, string>(
    labels.map(({ noteId, label }: { noteId: string; label: string }) => [
      noteId,
      label,
    ]),
  );
  const failures: string[] = [];
  for (const { noteId, text, expected } of cases) {
    const detail = await page.request.post(base + '/api/map/note', {
      data: { noteId },
    });
    assert.equal(detail.status(), 200);
    if (excerpts.get(noteId) !== expected)
      failures.push('Excerpt failed to redact before truncation: ' + text);
    if ((await detail.json()).text !== expected)
      failures.push('Note detail failed to redact: ' + text);
  }
  assert.deepEqual(failures, []);
}

async function verifyRendererFailure(
  page: Page,
  base: string,
  rendererUrl: string,
) {
  let intercepted = 0;
  await page.route(
    (url) => url.href === rendererUrl,
    (route) => {
      assert.equal(route.request().resourceType(), 'script');
      intercepted++;
      return route.abort();
    },
  );
  await page.addInitScript(() =>
    localStorage.setItem('engram.galaxy.intro.v2', 'yes'),
  );
  await page.goto(base);
  await expect.poll(() => intercepted).toBeGreaterThan(0);
  const listing = page.getByRole('region', { name: 'Brains and notes' });
  await expect(listing).toContainText('3D is unavailable on this device.');
  await expect(
    page.getByRole('searchbox', { name: 'Search memory' }),
  ).toBeVisible();
  await listing
    .getByRole('button', { name: /Product Research.*notes/ })
    .click();
  await listing
    .getByRole('button', { name: /Interview notebook.*notes/ })
    .click();
  await listing.getByRole('button', { name: 'Note 1', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('from the workshop.');
}

async function verifyWithdrawnSource(
  page: Page,
  base: string,
  databaseUrl: string,
) {
  await page.addInitScript(() =>
    localStorage.setItem('engram.galaxy.intro.v2', 'yes'),
  );
  await page.goto(base);

  const listing = page.getByRole('region', { name: 'Brains and notes' });
  await listing
    .getByRole('button', { name: /Product Research.*notes/ })
    .click();
  const source = listing.getByRole('button', {
    name: /Interview notebook.*notes/,
  });
  await source.click();
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    await retireSource(
      { sourceId: fixtureId(2007), reason: 'Synthetic withdrawn source' },
      { pool },
    );
  } finally {
    await pool.end();
  }
  const documentTimeOrigin = await page.evaluate(() => performance.timeOrigin);
  const inspected = page.waitForResponse((response) =>
    response.url().endsWith('/api/map/note'),
  );
  await listing.getByRole('button', { name: 'Note 1', exact: true }).click();
  assert.equal((await inspected).status(), 404);
  await expect(page.getByRole('dialog')).toContainText(
    'This note is unavailable.',
  );
  await page.getByRole('button', { name: 'Close note' }).click();
  await expect(source).toHaveCount(0);
  const surviving = listing.getByRole('button', {
    name: /Research outline.*notes/,
  });
  await surviving.click();
  await listing.getByRole('button', { name: 'Note 1', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('from the workshop.');
  assert.equal(
    await page.evaluate(() => performance.timeOrigin),
    documentTimeOrigin,
  );
}

export async function verifyDenseGalaxy(
  browser: Browser,
  owner: Client,
  base: string,
) {
  await publishDenseMapFixture(owner);
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  });
  try {
    await page.addInitScript(() =>
      localStorage.setItem('engram.galaxy.intro.v2', 'yes'),
    );
    await page.goto(base);
    await expect(
      page.getByText('40 constellations', { exact: true }),
    ).toBeVisible();
    await sceneReady(page, 1.25);
    const png = await page.screenshot({ scale: 'css' });
    const ratio = await page.evaluate(async (base64) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + base64;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(
        0,
        0,
        canvas.width,
        canvas.height,
      ).data;
      let white = 0;
      for (let index = 0; index < pixels.length; index += 4)
        if (
          pixels[index] === 255 &&
          pixels[index + 1] === 255 &&
          pixels[index + 2] === 255
        )
          white++;
      return {
        width: canvas.width,
        height: canvas.height,
        whiteShare: white / (canvas.width * canvas.height),
      };
    }, png.toString('base64'));
    assert.deepEqual([ratio.width, ratio.height], [1366, 768]);
    console.log(
      '40-brain galaxy pure-white pixels:',
      (ratio.whiteShare * 100).toFixed(3) + '%',
    );
    assert.ok(
      ratio.whiteShare < 0.02,
      'Dense galaxy has at least 2% pure-white pixels.',
    );
  } finally {
    await page.close();
  }
}

export async function verifyMap(
  browser: Browser,
  owner: Client,
  base: string,
  query: string,
  databaseUrl: string,
  withFreshApp: (check: (base: string) => Promise<void>) => Promise<void>,
) {
  await mkdir(evidence, { recursive: true });
  await seedMapScale(owner);
  await publishMapFixture(owner);
  const desktop = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  });
  let rendererUrl: string;
  try {
    const searchScripts = captureScripts(desktop);
    await desktop.goto(base + '/search');
    await expect(
      desktop.getByRole('heading', { name: 'Search your memory' }),
    ).toBeVisible();
    const originalScripts = new Set(searchScripts.keys());
    const mapScripts = captureScripts(desktop);
    await desktop.addInitScript(() =>
      localStorage.setItem('engram.galaxy.intro.v2', 'yes'),
    );
    const initial = await desktop.goto(base + '/map');
    assert.equal(new URL(desktop.url()).pathname, '/');
    await sceneReady(desktop, 1.25);
    await assertClearScene(desktop);
    await desktop.getByLabel('Filter brains').fill('Product Research');
    await expect(desktop.locator('.map-brains h3')).toHaveCount(1);
    await desktop.getByLabel('Filter brains').clear();
    await desktop.getByRole('button', { name: 'Files', exact: true }).click();
    await desktop.getByLabel('Filter files').fill('Synthetic field guide');
    await desktop.locator('.map-brains button').first().click();
    const inspector = desktop.locator('.file-inspector');
    await expect(inspector.locator('time')).toBeVisible();
    await inspector.locator('summary').first().click();
    await expect(inspector.locator('.citations').first()).toBeVisible();
    await expect(desktop.locator('.map-galaxy')).not.toHaveAttribute(
      'data-highlighted',
      '0',
    );
    assert.ok(!(await desktop.content()).includes(pathCanary));
    await inspector.locator('.brain-link').first().click();
    await expect(desktop.locator('.map-breadcrumb button')).toHaveCount(2);
    await desktop.getByRole('button', { name: 'Reset galaxy' }).click();
    await desktop.getByRole('button', { name: 'Brains', exact: true }).click();
    await expect(desktop.getByText('215 published notes')).toBeVisible();
    assert.ok(!(await initial!.text()).includes(scaleNoteText));
    assert.ok(!(await desktop.content()).includes(pathCanary));
    const additional = [...mapScripts].filter(
      ([url]) => !originalScripts.has(url),
    );
    const rendererFiles = [];
    for (const [url, response] of additional) {
      const content = await response.body();
      if (content.includes('WebGLRenderer') || content.includes('cloudSize')) {
        rendererFiles.push([url, gzipSync(content).length] as const);
      }
    }
    assert.ok(
      rendererFiles.length > 0,
      'No lazy WebGL renderer chunk was transferred.',
    );
    rendererUrl = rendererFiles[0][0];
    const rendererBytes = rendererFiles.reduce(
      (sum, [, bytes]) => sum + bytes,
      0,
    );
    console.log(
      'Lazy map renderer and effects gzip transfer:',
      rendererBytes,
      'bytes',
    );
    assert.ok(
      rendererBytes <= 200 * 1024,
      'The renderer exceeded 200 KiB gzip.',
    );
    await desktop.screenshot({
      path: join(evidence, 't20-desktop-galaxy.png'),
    });
    await desktop.getByRole('button', { name: 'Zoom in' }).click();
    await expect(desktop.locator('.map-axis')).not.toHaveAttribute(
      'data-zoom',
      '1.0',
    );
    await desktop.getByRole('button', { name: 'Reset galaxy' }).click();
    await expect(desktop.locator('.map-axis')).toHaveAttribute(
      'data-zoom',
      '1.0',
    );
    await expect(
      desktop.getByText('System setting reduces motion'),
    ).toBeVisible();
    await desktop.getByRole('button', { name: 'Enable motion' }).click();
    await expect(
      desktop.getByRole('button', { name: 'Pause motion' }),
    ).toBeEnabled();
    const gallery = desktop.getByRole('region', { name: '3D galaxy' });
    await desktop.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(
      desktop.getByRole('button', { name: 'Pause motion' }),
    ).toBeEnabled();
    await expect(gallery).toHaveAttribute('data-render-dpr', '2');
    await desktop.getByRole('button', { name: 'Pause motion' }).click();
    await expect(gallery).toHaveAttribute('data-render-dpr', '1.25');
    await desktop.getByRole('button', { name: 'Resume motion' }).click();
    await expect(gallery).toHaveAttribute('data-render-dpr', '2');
    const desktopTier = await gallery.getAttribute('data-effect-quality');
    const desktopFrame = await framePacing(desktop);
    const settledDesktopTier = await gallery.getAttribute(
      'data-effect-quality',
    );
    const angle = async () =>
      Number(await gallery.getAttribute('data-azimuth'));
    const rotation = await angle();
    await desktop.waitForTimeout(3000);
    const delta = rotation - (await angle());
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    assert.ok(
      turn > 0.105 && turn < 0.35,
      'Expected about 12 degrees in 3 seconds. Got ' + (turn * 180) / Math.PI,
    );
    const rotatingLabel = gallery.locator('.map-node-label:visible').first();
    await rotatingLabel.hover({ force: true });
    const stationary = await rotatingLabel.boundingBox();
    await desktop.waitForTimeout(500);
    assert.deepEqual(await rotatingLabel.boundingBox(), stationary);
    await desktop.getByRole('button', { name: 'Pause motion' }).click();
    await expect(
      desktop.getByRole('button', { name: 'Resume motion' }),
    ).toBeVisible();
    await expect
      .poll(async () => Number(await gallery.getAttribute('data-render-dpr')))
      .toBeLessThanOrEqual(1.25);

    const stopped = await angle();
    await desktop.waitForTimeout(3000);
    assert.equal(await angle(), stopped);
    const lean = await desktop.request.post(base + '/api/search?view=map', {
      data: { query },
      headers: { Origin: base },
    });
    const payload = await lean.json();
    await desktop
      .getByRole('button', { name: 'Try a sample question' })
      .click();
    await desktop.getByRole('button', { name: query, exact: true }).click();
    await expect(
      desktop
        .locator('.map-proof article')
        .first()
        .getByLabel('Citations')
        .first(),
    ).toBeVisible();
    await assertClearScene(desktop);
    await desktop.locator('.token-summary summary').click();
    assert.ok(payload.noteIds.length > 0 && !Object.hasOwn(payload, 'notes'));
    assert.equal(payload.brain, null);
    assert.equal(payload.route.mode, 'automatic');
    assert.ok(payload.proof.contributing_brains_baseline.tokens > 0);
    assert.ok(JSON.stringify(payload).includes('whole_library_baseline'));
    assert.ok(!JSON.stringify(payload).includes('Cold email subject.'));
    await expect(gallery).toHaveAttribute(
      'data-highlighted',
      String(payload.noteIds.length),
    );
    await expect(
      desktop.getByRole('heading', { name: 'Token proof' }),
    ).toBeVisible();
    await desktop.getByRole('button', { name: 'Clear search' }).click();
    await expect(gallery).toHaveAttribute('data-highlighted', '0');
    await pressLabel(
      desktop,
      gallery.getByRole('button', { name: 'Product Research', exact: true }),
    );
    const breadcrumb = desktop.getByRole('navigation', {
      name: 'Map breadcrumb',
    });
    await expect(breadcrumb).toContainText('Product Research');
    await expect(desktop.locator('.examples li')).toHaveCount(3);
    await expect(
      gallery.getByRole('button', {
        name: 'Synthetic field guide',
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      gallery.getByRole('button', { name: 'Interview notebook', exact: true }),
    ).toBeVisible();
    await assertLabelLayout(desktop);
    await desktop.screenshot({ path: join(evidence, 't20-focused-brain.png') });

    const brainZoom = Number(
      await desktop.locator('.map-axis').getAttribute('data-zoom'),
    );
    await pressLabel(
      desktop,
      gallery.getByRole('button', {
        name: 'Synthetic field guide',
        exact: true,
      }),
    );
    await expect(gallery.locator('.note-label:visible').first()).toBeVisible();
    await expect
      .poll(async () =>
        Number(await desktop.locator('.map-axis').getAttribute('data-zoom')),
      )
      .toBeGreaterThan(brainZoom);
    await assertLabelLayout(desktop);
    const key = await gallery
      .locator('.note-label:visible')
      .last()
      .getAttribute('data-node-key');
    assert.ok(key);
    const [inspected] = await Promise.all([
      desktop.waitForRequest((request) =>
        request.url().endsWith('/api/map/note'),
      ),
      pressLabel(desktop, gallery.locator('[data-node-key="' + key + '"]')),
    ]);
    assert.equal(inspected.postDataJSON().noteId, key.split(':')[1]);
    await expect(desktop.getByRole('dialog')).toBeVisible();
    await desktop.keyboard.press('Escape');
    await breadcrumb.getByRole('button', { name: 'Product Research' }).click();

    assert.deepEqual(
      await labelRequest(desktop, base, fixtureId(5), alternateSource),
      { labels: [] },
    );
    assert.deepEqual(
      await labelRequest(desktop, base, fixtureId(6), scaleSource),
      { labels: [] },
    );
    const labelPayload = await labelRequest(
      desktop,
      base,
      fixtureId(5),
      scaleSource,
    );
    assert.equal(labelPayload.labels[0].noteId, scaleNote);
    assert.equal([...labelPayload.labels[0].label].length, 60);
    assert.ok(!JSON.stringify(labelPayload).includes(scaleNoteText));

    const listing = desktop.getByRole('region', { name: 'Brains and notes' });
    await listing
      .getByRole('button', { name: /Synthetic field guide.*notes/ })
      .press('Enter');
    const opener = listing.getByRole('button', { name: 'Note 1', exact: true });
    await expect(opener).toBeVisible();
    const pending = desktop.waitForResponse((response) =>
      response.url().endsWith('/api/map/note'),
    );
    await opener.press('Enter');
    const detail = await pending;
    assert.equal(detail.request().postDataJSON().noteId, scaleNote);
    const body = await detail.json();
    assert.equal(body.primary_source_id, scaleSource);
    assert.equal(
      body.source_references.length,
      4,
      'All active citations remain available to the inspector.',
    );
    assert.ok(!JSON.stringify(body).includes(pathCanary));
    const dialog = desktop.getByRole('dialog');
    const desktopClose = dialog.getByRole('button', { name: 'Close note' });
    await expect(desktopClose).toHaveCSS('white-space', 'nowrap');
    await expect(desktopClose).toHaveCSS('min-width', '80px');
    await expect(dialog).toContainText(scaleNoteText);
    await expect(dialog).toContainText('(local file)');
    await expect(
      dialog.getByRole('list', { name: 'Citations' }).first(),
    ).toContainText('Interview planning');
    await expect(
      dialog.getByRole('heading', { name: 'Open disagreement' }),
    ).toBeVisible();
    await expect(dialog).toContainText('Synthetic memory 4');
    await desktop.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await opener.press('Enter');
    await dialog
      .getByRole('button', { name: 'Follow-up observations' })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(breadcrumb).toContainText('Follow-up observations');
    await expect(
      listing.getByRole('button', { name: 'Citing note 1' }),
    ).toBeVisible();

    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1.5,
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    });
    try {
      await mobile.addInitScript(() =>
        localStorage.setItem('engram.galaxy.intro.v2', 'yes'),
      );
      await mobile.goto(base);
      await sceneReady(mobile, 1);
      await assertClearScene(mobile);
      await pinchZoom(mobile);
      await mobile.getByRole('button', { name: 'Reset galaxy' }).tap();
      await mobile.emulateMedia({ reducedMotion: 'no-preference' });
      await expect(
        mobile.getByRole('button', { name: 'Pause motion' }),
      ).toBeEnabled();
      const mobileGallery = mobile.getByRole('region', { name: '3D galaxy' });
      await expect(mobileGallery).toHaveAttribute('data-render-dpr', '1.5');
      const mobileTier = await mobileGallery.getAttribute(
        'data-effect-quality',
      );
      const mobileFrame = await framePacing(mobile);
      const settledMobileTier = await mobileGallery.getAttribute(
        'data-effect-quality',
      );
      console.log(
        'Chromium 215-note p95 frame interval desktop (initial/settled), tiers:',
        desktopFrame,
        desktopTier,
        settledDesktopTier,
        await gallery.getAttribute('data-render-dpr'),
        await graphicsRenderer(desktop),
      );
      console.log(
        'Chromium 215-note p95 frame interval mobile emulation (initial/settled), tiers:',
        mobileFrame,
        mobileTier,
        settledMobileTier,
        await mobileGallery.getAttribute('data-render-dpr'),
        await graphicsRenderer(mobile),
      );

      await mobile.emulateMedia({ reducedMotion: 'reduce' });
      await expect
        .poll(async () =>
          Number(await mobileGallery.getAttribute('data-render-dpr')),
        )
        .toBeLessThanOrEqual(1);
      await mobile.getByRole('button', { name: 'Reset galaxy' }).tap();
      await mobile.getByRole('button', { name: 'List view' }).tap();
      const mobileList = mobile.getByRole('region', {
        name: 'Brains and notes',
      });
      await mobileList
        .getByRole('button', { name: /Product Research.*35 notes/ })
        .tap();
      const requested = mobile.waitForResponse((response) =>
        response.url().endsWith('/api/map/source-labels'),
      );
      await mobileList
        .getByRole('button', { name: /Synthetic field guide.*notes/ })
        .tap();
      await mobileList.getByRole('button', { name: 'Close list' }).tap();
      const excerpts = await (await requested).json();
      assert.ok(excerpts.labels.length > 0);
      assert.ok(
        excerpts.labels.every(
          ({ label }: { label: string }) => [...label].length <= 60,
        ),
      );
      assert.ok(!JSON.stringify(excerpts).includes(pathCanary));
      const excerptLabel = mobileGallery
        .locator('.note-label:visible')
        .filter({ hasText: /Synthetic memory|Review the interview/ })
        .first();
      await expect(excerptLabel).toBeVisible();
      await assertLabelLayout(mobile);
      await excerptLabel.tap({ timeout: 5000 });
      await expect(mobile.getByRole('dialog')).toBeVisible();
      const mobileClose = mobile.getByRole('button', { name: 'Close note' });
      await expect(mobileClose).toHaveCSS('white-space', 'nowrap');
      await expect(mobileClose).toHaveCSS('min-width', '80px');
      await mobileClose.tap();
      await mobile.getByRole('button', { name: 'List view' }).tap();
      await mobileList
        .getByRole('button', { name: 'Note 1', exact: true })
        .tap();
      await expect(mobile.getByRole('dialog')).toContainText(scaleNoteText);
      await mobile.screenshot({ path: join(evidence, 't20-mobile-note.png') });
    } finally {
      await mobile.close();
    }

    if (process.env.ENGRAM_GPU_CHECK === '1') {
      const dense = await browser.newPage({
        viewport: { width: 2560, height: 1440 },
        deviceScaleFactor: 2,
      });
      try {
        await dense.addInitScript(() =>
          localStorage.setItem('engram.galaxy.intro.v2', 'yes'),
        );
        await dense.goto(base);
        const denseGallery = dense.getByRole('region', { name: '3D galaxy' });
        await expect(denseGallery).toHaveAttribute('aria-busy', 'false');
        const denseFrame = await framePacing(dense);
        console.log(
          'Chromium 215-note p95 frame interval 2560x1440 at DPR 2 (initial/settled):',
          denseFrame,
          await denseGallery.getAttribute('data-effect-quality'),
          await denseGallery.getAttribute('data-render-dpr'),
          await graphicsRenderer(dense),
        );
      } finally {
        await dense.close();
      }
    }

    await publishMapFixture(owner, true);
    assert.deepEqual(
      await labelRequest(desktop, base, fixtureId(5), scaleSource),
      { labels: [] },
    );
    assert.equal(
      (await labelRequest(desktop, base, fixtureId(6), scaleSource)).labels[0]
        .noteId,
      scaleNote,
    );
    await desktop.reload();
    await expect(desktop.getByText('215 published notes')).toBeVisible();

    await expect(
      listing.getByRole('button', { name: /Product Research.*34 notes/ }),
    ).toBeVisible();
    await listing
      .getByRole('button', { name: /Design Systems.*36 notes/ })
      .click();
    await listing
      .getByRole('button', {
        name: 'Synthetic field guide · 1 note',
        exact: true,
      })
      .last()
      .click();
    const newSourceNotes = listing.getByRole('button', {
      name: 'Note 1',
      exact: true,
    });
    await newSourceNotes.last().click();
    await expect(desktop.getByRole('dialog')).toContainText(scaleNoteText);
  } finally {
    await desktop.close();
  }

  const fallback = await browser.newPage();
  try {
    await fallback.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
        value(this: HTMLCanvasElement, ...args: Parameters<typeof getContext>) {
          return String(args[0]).startsWith('webgl')
            ? null
            : getContext.apply(this, args);
        },
      });
    });
    await fallback.addInitScript(() =>
      localStorage.setItem('engram.galaxy.intro.v2', 'yes'),
    );
    await fallback.goto(base);
    await expect(
      fallback.getByText(
        '3D is unavailable on this device. Explore the list below.',
      ),
    ).toBeVisible();
    await expect(
      fallback.getByRole('region', { name: 'Brains and notes' }),
    ).toBeVisible();
  } finally {
    await fallback.close();
  }

  // These independent scenarios share a production note quota. Isolate them
  // from the interactive and frame-pacing checks without changing the limiter.
  await withFreshApp(async (regressionBase) => {
    const renderer = new URL(rendererUrl);
    const chunk = new URL(renderer.pathname + renderer.search, regressionBase)
      .href;
    const failures: unknown[] = [];
    for (const [name, check] of [
      [
        'inline path redaction',
        (page: Page) => verifyInlinePathRedaction(page, owner, regressionBase),
      ],
      [
        'renderer download fallback',
        (page: Page) => verifyRendererFailure(page, regressionBase, chunk),
      ],
      [
        'withdrawn source refresh',
        (page: Page) =>
          verifyWithdrawnSource(page, regressionBase, databaseUrl),
      ],
    ] as const) {
      const page = await browser.newPage({ reducedMotion: 'reduce' });
      try {
        await check(page);
        console.log('Map regression passed: ' + name);
      } catch (error) {
        failures.push(
          new Error('Map regression failed: ' + name, { cause: error }),
        );
      } finally {
        await page.close();
      }
    }
    if (failures.length)
      throw new AggregateError(failures, 'Map regressions failed.');
  });
  await withFreshApp((denseBase) =>
    verifyDenseGalaxy(browser, owner, denseBase),
  );
}
