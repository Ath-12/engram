// Run against checks/stress-site.mts. No data services are needed.
import assert from 'node:assert/strict';
import { chromium, expect, type Page } from '@playwright/test';
import { mockMap } from './galaxy-stress.mts';
const base = 'http://127.0.0.1:3467';
const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--disable-background-networking', '--enable-unsafe-swiftshader'],
});
async function instrument(page: Page) {
  await mockMap(page, base);
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    const contexts = new Map<HTMLCanvasElement, WebGL2RenderingContext>();
    const attempted = new Set<HTMLCanvasElement>();
    Object.assign(window, { contexts, attempted });
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value(this: HTMLCanvasElement, ...args: Parameters<typeof original>) {
        if (args[0] === 'webgl2') {
          attempted.add(this);
          if (document.documentElement?.dataset.disableGl) return null;
        }
        const result = original.apply(this, args);
        if (result instanceof WebGL2RenderingContext)
          contexts.set(this, result);
        return result;
      },
    });
  });
}
async function check(width: number, count: number) {
  const mobile = width === 390;
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 844 : 900 },
    hasTouch: true,
    extraHTTPHeaders: { 'x-uneven': String(count) },
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.stack ?? e.message));
  page.setDefaultTimeout(15000);
  await instrument(page);
  const map = page.locator('.map-galaxy'),
    library = page.locator('.map-list'),
    hint = map.locator('.topic-hint');
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  const ready = async () => {
    await expect(map).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
    await expect(map.locator('[data-core]')).toHaveCount(count);
  };
  const core = async () =>
    JSON.parse(
      (await map.locator('[data-node-key="b0"]').getAttribute('data-core'))!,
    ) as [number, number];
  await page.goto(base, { timeout: 60000 });
  await ready();
  console.log(
    width,
    count,
    await map
      .locator('canvas')
      .evaluate((c: HTMLCanvasElement) => [c.width, c.height]),
  );
  await button('Pause motion').click();
  await button('Hide names').click();
  await expect(map.locator('.map-axis')).toBeHidden();
  await expect(map.locator('.map-node-label').first()).toHaveCSS(
    'opacity',
    '0',
  );
  const start = await map.boundingBox();
  await button(mobile ? 'List view' : 'Hide Library').click();
  await expect(library).toBeVisible({ visible: mobile });
  if (!mobile)
    await expect
      .poll(async () => (await map.boundingBox())!.width)
      .toBeGreaterThan(start!.width + 200);
  await page.reload();
  await ready();
  await expect(button('Show names')).toBeVisible();
  await expect(library).toBeVisible({ visible: mobile });
  await page.keyboard.press('Control+.');
  await expect(library).toBeVisible({ visible: !mobile });
  await page.keyboard.press('Meta+.');
  await expect(library).toBeVisible({ visible: mobile });
  await page.keyboard.press('Control+.');
  await expect(library).toBeVisible({ visible: !mobile });
  await page.waitForTimeout(1500);
  await button('Pause motion').click();
  await page.waitForTimeout(200);
  const [x, y] = await core();
  await page.mouse.move(x, y);
  await expect(hint).toHaveText('Customer Support');
  await expect(hint).toBeVisible();
  await page.mouse.click(x, y);
  const current = page.locator('.map-breadcrumb [aria-current]');
  await expect(current).toHaveText('Customer Support');
  await button('Full view').click();
  await expect(library).toBeHidden();
  await expect(page.locator('.map-inspector')).toBeHidden();
  await expect(page.locator('.map-search')).toBeHidden();
  await expect(map.locator('.map-node-label:visible')).toHaveCount(0);
  await expect(hint).toBeHidden();
  await expect(page.locator('.map-controls')).toHaveCSS('opacity', '0', {
    timeout: 6500,
  });
  // Escape must work on the first key press even while controls are asleep.
  await page.keyboard.press('Escape');
  await expect(current).toHaveText('Customer Support');
  await expect(button('Full view')).toBeVisible();
  await button('Full view').click();
  await expect(page.locator('.map-controls')).toHaveCSS('opacity', '0', {
    timeout: 6500,
  });
  await page.mouse.move(10, 10);
  await expect(page.locator('.map-controls')).toHaveCSS('opacity', '1');
  const [fx, fy] = await core();
  await page.mouse.move(fx, fy);
  await expect(hint).toBeVisible();
  await page.mouse.move(10, 10);
  await expect(hint).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(current).toHaveText('Customer Support');
  await expect(button('Resume motion')).toBeVisible();
  await expect(button('Show names')).toBeVisible();
  await button('Galaxy').click();
  await page.waitForTimeout(250);
  const [tx, ty] = await core();
  await page.touchscreen.tap(tx, ty);
  await expect(hint).toBeVisible();
  await expect(current).toHaveText('Galaxy');
  await page.touchscreen.tap(tx, ty);
  await expect(current).toHaveText('Customer Support');
  await button('Galaxy').click();
  await page.waitForTimeout(200);
  await page.locator('.skip-link').focus();
  await page.keyboard.press('Tab');
  await expect(map.locator('.map-node-label:focus-visible')).toHaveText(
    'Customer Support',
  );
  await expect(map.locator('.map-node-label:focus-visible')).toHaveCSS(
    'opacity',
    '1',
  );
  await page.keyboard.press('Enter');
  await expect(current).toHaveText('Customer Support');
  await button('Show names').click();
  await page.getByRole('link', { name: 'Search dashboard' }).click();
  await page.locator('#search-query').fill('refund');
  await page.keyboard.press('Enter');
  await expect(page.locator('.search-results')).toContainText(
    'Refunds take two days.',
  );
  const cards = page.locator('.brains li');
  await expect(cards).toHaveCount(Math.min(12, count - 1));
  await expect(page.locator('.unsorted')).toContainText('Unsorted notes');
  if (count > 12) {
    await button('Show all').click();
    await expect(cards).toHaveCount(count - 1);
  }
  await page
    .getByRole('searchbox', { name: 'Filter brains' })
    .fill('launch planning');
  await expect(cards.first()).toContainText('Launch Planning');
  const destination = await cards.first().locator('strong').innerText();
  await cards.first().locator('a').click();
  await expect(current).toHaveText(destination);
  await expect(map).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  await button('Full view').click();
  await map.locator('canvas').evaluate((c: HTMLCanvasElement) => {
    c.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
    document.documentElement.dataset.disableGl = '1';
  });
  const fallback = page.locator('.map-unavailable');
  await expect(fallback).toContainText(
    "Your browser's 3D graphics are off. Your memories are still here.",
  );
  await expect(library).toBeHidden();
  await expect(page.locator('.map-inspector')).toBeHidden();
  await expect(page.locator('.map-breadcrumb')).toBeHidden();
  const attempts = () =>
    page.evaluate(() => Reflect.get(window, 'attempted').size);
  const before = await attempts();
  await button('Try again').click();
  await expect(fallback).toBeVisible();
  await page.waitForTimeout(800);
  assert.equal(await attempts(), before + 1);
  await expect(page.locator('.map-inspector')).toBeHidden();
  await page.evaluate(() => delete document.documentElement.dataset.disableGl);
  await button('Try again').click();
  await expect(map).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  assert.equal(await attempts(), before + 2);
  await expect(button('Exit full view')).toBeVisible();
  await expect(library).toBeHidden();
  await expect(page.locator('.map-inspector')).toBeHidden();
  await map.locator('canvas').evaluate((c: HTMLCanvasElement) => {
    c.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
  });
  await button('Browse the list').click();
  await expect(library.locator('input')).toBeFocused();
  assert.deepEqual(errors, []);
  console.log('passed', width, count);
  await page.close();
}
try {
  for (const count of [12, 88])
    for (const width of [1440, 390]) await check(width, count);
  const page = await browser.newPage({
    extraHTTPHeaders: { 'x-uneven': '12' },
    reducedMotion: 'reduce',
  });
  await instrument(page);
  await page.goto(base);
  for (let i = 0; i < 30; i++) {
    if (i) await page.getByRole('link', { name: 'Brain map' }).click();
    await expect(page.locator('.map-galaxy')).toHaveAttribute(
      'data-ready',
      'true',
      { timeout: 30000 },
    );
    await page.getByRole('link', { name: 'Search dashboard' }).click();
    await expect(page.locator('#search-query')).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            [...Reflect.get(window, 'contexts').values()].filter(
              (gl) => !gl.isContextLost(),
            ).length,
        ),
      )
      .toBe(0);
  }
  assert.ok(
    (await page.evaluate(() => Reflect.get(window, 'contexts').size)) >= 30,
  );
  console.log('30/30 released');
} finally {
  await browser.close();
}
