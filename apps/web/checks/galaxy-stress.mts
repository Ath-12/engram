import assert from 'node:assert/strict';
import { chromium, expect, type Page } from '@playwright/test';
import { pressLabel } from './label-press.mts';

export async function mockMap(page: Page, base: string) {
  const notes = [
    {
      id: 'n0-1',
      rank: 1,
      similarity: 0.9,
      brain_id: 'b0',
      brain_name: 'Customer Support',
      text: 'Refunds take two days.',
      source_references: [],
      open_contradictions: [],
    },
  ];
  const baseline = { tokens: 5000, tokens_saved: 4950, percent_saved: 99 };
  const proof = {
    tokens_returned: 50,
    whole_library_baseline: baseline,
    contributing_brains_baseline: baseline,
  };
  await page.route('**/*', (r) => {
    const url = new URL(r.request().url());
    if (url.origin !== base) return r.abort();
    if (url.pathname.endsWith('/brain')) return r.fulfill({ json: { notes } });
    if (url.pathname.endsWith('/source-labels'))
      return r.fulfill({ json: { labels: [] } });
    if (url.pathname.endsWith('/note'))
      return r.fulfill({
        json: { ...notes[0], id: r.request().postDataJSON().noteId },
      });
    if (url.pathname.endsWith('/api/search'))
      return r.fulfill({
        json: {
          notes,
          proof,
          route: { mode: 'automatic', reason: 'Synthetic fixture' },
        },
      });
    return r.continue();
  });
}

export async function stress(page: Page, base: string) {
  page.setDefaultTimeout(10000);
  await mockMap(page, base);
  await page.goto(base, { timeout: 60000 });
  const map = page.locator('.map-galaxy');
  await expect(map).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  await expect(page.locator('.map-status')).toContainText(
    '3631 published notes',
  );
  await expect(map.locator('[data-core]')).toHaveCount(88);
  const visible = map.locator('.map-node-label:visible');
  const label = map.locator('[data-node-key="b0"]');
  const crumb = page.locator('.map-breadcrumb');
  const reset = async () => {
    await page.getByText('Reset galaxy', { exact: true }).click();
    await expect(visible.first()).toBeVisible();
  };
  const search = async () => {
    await page.getByRole('searchbox').fill('refunds');
    await page.getByRole('searchbox').press('Enter');
    await expect(map).toHaveAttribute('data-highlighted', '1');
  };
  await search();
  await expect(label).toBeVisible();
  await page.waitForTimeout(250);
  // Simulate a busy renderer. The previous search frame must retire with
  // the results, before the browser is able to hit its obsolete labels.
  await page.evaluate(() => {
    const raf = window.requestAnimationFrame;
    const queue: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (cb) => queue.push(cb);
    window.addEventListener(
      'resume-scene',
      () => {
        window.requestAnimationFrame = raf;
        for (const cb of queue) raf(cb);
      },
      { once: true },
    );
  });
  await page
    .getByRole('button', { name: 'Clear search' })
    .click({ force: true });
  await expect(map).toHaveAttribute('data-highlighted', '0');
  const stale = await label.isVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('resume-scene')));
  assert.equal(
    stale,
    false,
    'Previous search label still clickable before the first cleared frame',
  );
  async function openFirst() {
    const target = visible.first();
    await target.waitFor({ state: 'visible' });
    const key = await target.getAttribute('data-node-key');
    const stable = map.locator('[data-node-key="' + key + '"]');
    const name = await stable.innerText();
    await pressLabel(page, stable);
    await expect(crumb).toContainText(name);
  }
  await openFirst();
  await reset();
  const snapshot = () =>
    visible.evaluateAll((nodes) =>
      nodes.map((n) => [
        n.textContent,
        n.getBoundingClientRect().x,
        n.getBoundingClientRect().y,
      ]),
    );
  const initial = await snapshot();
  await visible.nth(1).hover();
  await visible.first().hover();
  assert.deepEqual(await snapshot(), initial, 'Hover rearranged the labels');
  await openFirst();
  await reset();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.getByText('Pause motion', { exact: true })).toBeVisible();
  await page.waitForTimeout(650);
  await visible.first().hover({ force: true });
  await openFirst();
  await reset();
  // Stretch the flight clock until a real pointer has acquired a label.
  await page.evaluate(() => {
    const raf = window.requestAnimationFrame;
    let t = performance.now();
    window.requestAnimationFrame = (cb) =>
      raf(() =>
        cb(
          (t +=
            document
              .querySelector('.map-galaxy')
              ?.getAttribute('data-phase') === 'pulse'
              ? 24
              : 2),
        ),
      );
    window.addEventListener(
      'restore-clock',
      () => {
        window.requestAnimationFrame = raf;
      },
      { once: true },
    );
  });
  await search();
  // Press a real target while the camera is travelling. Check the item
  // at pointerdown rather than assuming a pre-flight screen position.
  await expect(map).toHaveAttribute('data-phase', 'pulse');
  await expect(map).toHaveAttribute('data-phase', 'flight', { timeout: 30000 });
  await visible.first().hover({ force: true });
  await page.evaluate(() => window.dispatchEvent(new Event('restore-clock')));
  await expect(map).toHaveAttribute('data-flying', 'true');
  await openFirst();
}
if (process.argv[2] === '--stress') {
  const base = 'http://127.0.0.1:3467';
  const b = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--disable-background-networking'],
  });
  try {
    const p = await b.newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
      extraHTTPHeaders: { 'x-uneven': '88' },
    });
    await stress(p, base);
    console.log('88-brain pointer checks passed');
  } finally {
    await b.close();
  }
}
