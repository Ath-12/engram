import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import {
  expect,
  type Browser,
  type Page,
  type Response,
} from '@playwright/test';
import type { Client } from 'pg';
import { Box3, PerspectiveCamera, Sphere, Vector3 } from 'three';
import {
  pathCanary,
  publishMapFixture,
  scaleNote,
  scaleNoteText,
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
    for (let index = 0; index < 50; index++) {
      const next = await new Promise<number>((resolve) =>
        requestAnimationFrame(resolve),
      );
      samples.push(next - previous);
      previous = next;
    }
    samples.sort((a, b) => a - b);
    return samples[Math.floor(samples.length * 0.95)].toFixed(1);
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

async function sceneReady(page: Page) {
  const canvas = page.locator('.map-galaxy canvas');
  await expect(canvas).toBeVisible();
  await expect(page.locator('.map-axis')).toHaveAttribute('data-zoom', '1.0');
  return canvas;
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

async function tapPublishedNote(page: Page, owner: Client) {
  const { rows } = await owner.query<{
    note_id: string;
    brain_id: string;
    x: number;
    y: number;
    z: number;
  }>('SELECT note_id,brain_id,x,y,z FROM engram.current_note_layout');
  const note = rows.find(({ note_id }) => note_id === scaleNote)!;
  const toVector = ({ x, y, z }: typeof note) => new Vector3(x, y, z);
  const cluster = rows
    .filter(({ brain_id }) => brain_id === note.brain_id)
    .map(toVector);
  const sphere = (points: Vector3[]) =>
    new Box3().setFromPoints(points).getBoundingSphere(new Sphere());
  const clusterSphere = sphere(cluster);
  const center = cluster
    .reduce((sum, point) => sum.add(point), new Vector3())
    .divideScalar(cluster.length);
  const radius = clusterSphere.radius + clusterSphere.center.distanceTo(center);
  const span = sphere(rows.map(toVector)).radius;
  const { width, height } = (await page
    .locator('.map-galaxy canvas')
    .boundingBox())!;
  const camera = new PerspectiveCamera(46, width / height, 0.05, span * 40);
  const angle = Math.min(
    (23 * Math.PI) / 180,
    Math.atan(Math.tan((23 * Math.PI) / 180) * camera.aspect),
  );
  const distance =
    (Math.max(radius, (span * 0.9) / 2.8) * 1.1) / Math.sin(angle);
  camera.position
    .copy(center)
    .addScaledVector(new Vector3(0.23, 0.34, 1).normalize(), distance);
  camera.lookAt(center);
  camera.updateMatrixWorld();
  const point = toVector(note).project(camera);
  await page.locator('.map-galaxy canvas').tap({
    position: {
      x: (width * (point.x + 1)) / 2,
      y: (height * (1 - point.y)) / 2,
    },
  });
}

export async function verifyMap(
  browser: Browser,
  owner: Client,
  base: string,
  query: string,
) {
  await mkdir(evidence, { recursive: true });
  await seedMapScale(owner);
  await publishMapFixture(owner);
  const desktop = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    reducedMotion: 'reduce',
  });
  try {
    const searchScripts = captureScripts(desktop);
    await desktop.goto(base + '/search');
    await expect(
      desktop.getByRole('heading', { name: 'Search your memory' }),
    ).toBeVisible();
    const originalScripts = new Set(searchScripts.keys());
    const mapScripts = captureScripts(desktop);
    const initial = await desktop.goto(base + '/map');
    assert.equal(new URL(desktop.url()).pathname, '/');
    await sceneReady(desktop);
    await expect(desktop.getByText('215 published notes')).toBeVisible();
    assert.ok(!(await initial!.text()).includes(scaleNoteText));
    assert.ok(!(await desktop.content()).includes(pathCanary));
    const additional = [...mapScripts].filter(
      ([url]) => !originalScripts.has(url),
    );
    const rendererFiles = [];
    for (const [url, response] of additional) {
      const content = await response.body();
      if (content.includes('WebGLRenderer'))
        rendererFiles.push([url, gzipSync(content).length] as const);
    }
    assert.ok(
      rendererFiles.length > 0,
      'No lazy WebGL renderer chunk was transferred.',
    );
    assert.ok(rendererFiles.every(([url]) => !originalScripts.has(url)));
    const rendererBytes = rendererFiles.reduce(
      (sum, [, bytes]) => sum + bytes,
      0,
    );
    console.log('Lazy map renderer gzip transfer:', rendererBytes, 'bytes');
    assert.ok(
      rendererBytes <= 200 * 1024,
      'The renderer exceeded 200 KiB gzip.',
    );
    await desktop.screenshot({
      path: join(evidence, 't20-desktop-galaxy.png'),
    });
    await desktop.getByRole('button', { name: 'Zoom in' }).click();
    await expect(desktop.locator('.map-axis')).toHaveAttribute(
      'data-zoom',
      '1.4',
    );
    await desktop.getByRole('button', { name: 'Reset galaxy' }).click();
    await expect(desktop.locator('.map-axis')).toHaveAttribute(
      'data-zoom',
      '1.0',
    );
    await expect(
      desktop.getByRole('button', { name: 'Reduced motion' }),
    ).toBeDisabled();
    await desktop.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(
      desktop.getByRole('button', { name: 'Pause rotation' }),
    ).toBeEnabled();
    const desktopFrame = await framePacing(desktop);
    await desktop.getByRole('button', { name: 'Pause rotation' }).click();
    await expect(
      desktop.getByRole('button', { name: 'Resume rotation' }),
    ).toBeVisible();
    const result = desktop.waitForResponse((response) =>
      response.url().endsWith('/api/search?view=map'),
    );
    await desktop.getByRole('button', { name: query, exact: true }).click();
    const payload = await (await result).json();
    assert.ok(payload.noteIds.length > 0 && !Object.hasOwn(payload, 'notes'));
    assert.ok(JSON.stringify(payload).includes('whole_library_baseline'));
    assert.ok(!JSON.stringify(payload).includes('Cold email subject.'));
    await expect(desktop.locator('.map-galaxy')).toHaveAttribute(
      'data-highlighted',
      String(payload.noteIds.length),
    );
    await expect(
      desktop.getByRole('heading', { name: 'Token proof' }),
    ).toBeVisible();

    await desktop.getByRole('button', { name: 'List view' }).press('Enter');
    await desktop
      .getByRole('button', { name: /Product Research.*35 notes/ })
      .press('Enter');
    const opener = desktop
      .getByRole('region', { name: 'Brains and notes' })
      .getByRole('button', { name: 'Note 1', exact: true });
    await expect(opener).toBeVisible();
    const pending = desktop.waitForResponse((response) =>
      response.url().endsWith('/api/map/note'),
    );
    await opener.press('Enter');
    const detail = await pending;
    assert.equal(detail.request().postDataJSON().noteId, scaleNote);
    assert.ok(!(await detail.text()).includes(pathCanary));
    const dialog = desktop.getByRole('dialog');
    await expect(dialog).toContainText(scaleNoteText);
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

    const mobile = await browser.newPage({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1.5,
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    });
    try {
      await mobile.goto(base);
      await sceneReady(mobile);
      await pinchZoom(mobile);
      await mobile.getByRole('button', { name: 'Reset galaxy' }).tap();
      await mobile.emulateMedia({ reducedMotion: 'no-preference' });
      await expect(
        mobile.getByRole('button', { name: 'Pause rotation' }),
      ).toBeEnabled();
      const mobileFrame = await framePacing(mobile);
      await mobile.emulateMedia({ reducedMotion: 'reduce' });
      await mobile.getByRole('button', { name: 'Reset galaxy' }).tap();
      await mobile
        .getByRole('button', { name: 'Product Research', exact: true })
        .tap();
      await expect(mobile.locator('.map-axis')).toHaveAttribute(
        'data-zoom',
        '2.8',
      );
      await tapPublishedNote(mobile, owner);
      await expect(mobile.getByRole('dialog')).toContainText(scaleNoteText);
      await mobile.screenshot({ path: join(evidence, 't20-mobile-note.png') });
      console.log(
        'Chromium frame interval p95 at 215 notes, desktop/mobile emulation:',
        desktopFrame,
        mobileFrame,
        'ms',
      );
    } finally {
      await mobile.close();
    }

    await publishMapFixture(owner, true);
    await desktop.reload();
    await expect(desktop.getByText('215 published notes')).toBeVisible();
    await desktop.getByRole('button', { name: 'List view' }).click();
    await expect(
      desktop.getByRole('button', { name: /Product Research.*34 notes/ }),
    ).toBeVisible();
    await desktop
      .getByRole('button', { name: /Design Systems.*36 notes/ })
      .click();
    await desktop.getByRole('button', { name: 'Note 1', exact: true }).click();
    await expect(
      desktop.getByRole('dialog', { name: /Design Systems/ }),
    ).toContainText(scaleNoteText);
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
}
