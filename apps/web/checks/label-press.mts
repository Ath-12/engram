import assert from 'node:assert/strict';
import type { Locator, Page } from '@playwright/test';

// A locator click retries moving targets. A person releases at the original
// coordinates, even when focusing the button caused a new collision pass.
export async function pressLabel(page: Page, label: Locator) {
  await label.waitFor({ state: 'visible' });
  const before = await label.boundingBox();
  assert.ok(before);
  await page.mouse.move(
    before.x + before.width / 2,
    before.y + before.height / 2,
  );
  await page.mouse.down();
  try {
    await page.waitForTimeout(100);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    assert.deepEqual(
      await label.boundingBox(),
      before,
      'Label moved during press',
    );
  } finally {
    await page.mouse.up();
  }
}
