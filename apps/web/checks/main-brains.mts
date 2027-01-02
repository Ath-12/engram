// Checks the galaxy of main brains on 3,701 made-up notes in a real browser.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, type Browser, type Page } from '@playwright/test';
import {
  galaxyFacts,
  galaxyQuery,
} from '../../../scripts/storage/galaxy-fixture.mts';

const evidence = fileURLToPath(
  new URL('../../../.cache/web-evidence/', import.meta.url),
);
type Brains = { id: string; name: string; size: number }[];

const map = (page: Page) => page.locator('.map-galaxy');
const names = (page: Page) => page.locator('.map-node-label:visible');
const crumb = (page: Page) => page.locator('.map-breadcrumb');
const listing = (page: Page) =>
  page.getByRole('region', { name: 'Brains and notes' });
const steps = (page: Page) => page.evaluate(() => history.length);

async function open(
  browser: Browser,
  base: string,
  [width, height]: [number, number],
  path = '/',
) {
  const phone = width < 700;
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: 'reduce',
    hasTouch: phone,
    isMobile: phone,
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    throw error;
  });
  await page.addInitScript(() =>
    localStorage.setItem('engram.galaxy.intro.v2', 'yes'),
  );
  // Something to go back to from the galaxy.
  await page.goto(base + '/how-it-works');
  await page.goto(base + path);
  await expect(map(page)).toHaveAttribute('data-ready', 'true');
  return page;
}

async function shownNames(page: Page) {
  await expect(names(page).first()).toBeVisible();
  await page.waitForTimeout(400);
  return (await names(page).allTextContents()).map((text) => text.trim());
}

async function assertApart(page: Page) {
  const clash = await names(page).evaluateAll((labels) => {
    const boxes = labels.map((label) => label.getBoundingClientRect());
    return boxes.some((a, i) =>
      boxes
        .slice(i + 1)
        .some(
          (b) =>
            a.left < b.right &&
            a.right > b.left &&
            a.top < b.bottom &&
            a.bottom > b.top,
        ),
    );
  });
  assert.equal(clash, false, 'Two names overlap.');
}

async function verifyDesktop(browser: Browser, base: string, brains: Brains) {
  const page = await open(browser, base, [1440, 900]);
  await expect(page.locator('.map-status')).toContainText('25 main brains');
  await expect(page.locator('.map-status')).toContainText(
    galaxyFacts.notes + ' notes',
  );
  const wanted = [
    ...brains.filter(({ size }) => size).map(({ name }) => name),
    'Unsorted',
  ].sort();
  assert.deepEqual((await shownNames(page)).sort(), wanted);
  await assertApart(page);
  // No name is cut short.
  assert.ok(
    await names(page).evaluateAll((labels) =>
      labels.every((label) => label.scrollWidth <= label.clientWidth + 1),
    ),
  );
  await page.screenshot({ path: evidence + 'main-brains-desktop.png' });

  // The Library has the order of the person, also for the empty brain.
  const buttons = listing(page).locator('.map-brains > li > h3 > button');
  const listed = await buttons.allTextContents();
  const expected = [
    ...brains,
    { name: 'Unsorted', size: galaxyFacts.unsorted },
  ];
  assert.equal(listed.length, expected.length);
  expected.forEach(({ name, size }, i) => {
    assert.ok(listed[i].startsWith(name), `${listed[i]} is not ${name}`);
    assert.match(listed[i], new RegExp(`\\D${size} notes?$`));
  });
  await expect(buttons.filter({ hasText: galaxyFacts.empty })).toBeDisabled();

  // Names stay complete while the galaxy turns.
  const canvas = (await map(page).locator('canvas').boundingBox())!;
  const places = () =>
    names(page).evaluateAll((labels) =>
      labels.map((label) => label.dataset.core),
    );
  for (const turn of [140, 140, 140, 140, -90]) {
    const before = await places();
    const x = canvas.x + canvas.width / 2;
    const y = canvas.y + canvas.height - 30;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + turn, y + (turn < 0 ? -60 : 0), { steps: 6 });
    await page.mouse.up();
    assert.deepEqual((await shownNames(page)).sort(), wanted);
    assert.notDeepEqual(await places(), before, 'The galaxy did not turn.');
    await assertApart(page);
  }
  await page.getByRole('button', { name: 'Reset galaxy' }).click();
  await shownNames(page);

  const { name, notes } = galaxyFacts.largest;
  await names(page).filter({ hasText: name }).click();
  await expect(crumb(page)).toContainText(name);
  await expect(page.locator('.map-status')).toContainText(notes + ' notes');
  await expect(page.locator('.examples li')).toHaveCount(3);
  const groups = await shownNames(page);
  assert.ok(
    groups.length >= 12 && groups.every((text) => / · \d+$/.test(text)),
  );
  await assertApart(page);
  await page.screenshot({ path: evidence + 'main-brain-open-desktop.png' });

  await names(page).filter({ hasText: 'garden-planning-1.md' }).click();
  await expect(crumb(page)).toContainText('garden-planning-1.md');
  await expect(names(page).first()).toContainText('Synthetic memory');
  await page.waitForTimeout(400);
  await page.screenshot({ path: evidence + 'main-group-open-desktop.png' });

  // One project is one group, however its label was typed.
  await listing(page)
    .getByRole('button', { name: new RegExp('^' + galaxyFacts.projects) })
    .click();
  const projects = await listing(page)
    .locator('.map-sources > li > button')
    .allTextContents();
  const keys = projects.map((text) => text.split(' ·')[0].toLowerCase());
  assert.ok(keys.length > 3);
  assert.equal(new Set(keys).size, keys.length);
  const html =
    (await page.request.get(base).then((r) => r.text())) +
    (await page.content());
  assert.ok(
    !html.toLowerCase().includes(galaxyFacts.pathCanary),
    'The page shows a local path.',
  );

  await listing(page)
    .getByRole('button', { name: /^Unsorted/ })
    .click();
  await expect(page.locator('.map-status')).toContainText(
    galaxyFacts.unsorted + ' notes',
  );
  await page.context().close();
}

async function verifyPhone(browser: Browser, base: string) {
  const page = await open(browser, base, [390, 844]);
  const shown = await shownNames(page);
  await assertApart(page);
  await page.screenshot({ path: evidence + 'main-brains-phone.png' });
  await names(page).filter({ hasText: galaxyFacts.largest.name }).tap();
  await expect(crumb(page)).toContainText(galaxyFacts.largest.name);
  await shownNames(page);
  await page.screenshot({ path: evidence + 'main-brain-open-phone.png' });
  await names(page).first().tap();
  await expect(names(page).first()).toContainText('Synthetic memory');
  await page.waitForTimeout(400);
  await page.screenshot({ path: evidence + 'main-group-open-phone.png' });
  await page.context().close();
  return shown.length;
}

async function verifyBack(browser: Browser, base: string, brains: Brains) {
  const page = await open(browser, base, [1440, 900]);
  const at = crumb(page).locator('[aria-current="location"]');
  const brain = galaxyFacts.largest.name;
  const group = 'garden-planning-1.md';
  const start = await steps(page);

  await names(page).filter({ hasText: brain }).click();
  await expect(at).toHaveText(brain);
  await names(page).filter({ hasText: group }).click();
  await expect(at).toHaveText(group);
  await listing(page)
    .getByRole('button', { name: 'Note 1', exact: true })
    .click();
  const note = page.getByRole('dialog');
  await expect(note).toBeVisible();
  assert.equal(await steps(page), start + 3);

  await page.goBack();
  await expect(note).toBeHidden();
  await expect(at).toHaveText(group);
  await page.reload();
  await expect(at).toHaveText(group);
  await page.goBack();
  await expect(at).toHaveText(brain);
  await page.goForward();
  await expect(at).toHaveText(group);
  await page.goBack();
  await page.goBack();
  await expect(at).toHaveText('Galaxy');

  // A search adds no step. An opened result is one step back to the results.
  await page.getByRole('searchbox').fill(galaxyQuery);
  await page.getByRole('searchbox').press('Enter');
  const results = page.locator('.map-inspector');
  await expect(results).toContainText(brain + ' · garden-planning-');
  assert.ok(Number(await map(page).getAttribute('data-highlighted')) > 0);
  // The lit stars belong to the cluster that the result names.
  await expect(names(page).filter({ hasText: brain })).toBeVisible();
  await page.screenshot({ path: evidence + 'main-brains-search.png' });
  await page.goBack();
  await expect(page).toHaveURL(/how-it-works/);
  await page.goForward();
  await expect(map(page)).toHaveAttribute('data-ready', 'true');

  await page.getByRole('searchbox').fill(galaxyQuery);
  await page.getByRole('searchbox').press('Enter');
  await results
    .getByRole('button', { name: /Synthetic memory/ })
    .first()
    .click();
  await expect(note).toBeVisible();
  await page.goBack();
  await expect(note).toBeHidden();
  await expect(results).toContainText(brain + ' · garden-planning-');
  await page.goBack();
  await expect(page).toHaveURL(/how-it-works/);
  await page.context().close();

  // A link opens its brain, and Back goes to the galaxy before it leaves.
  const { id } = brains.find((item) => item.name === brain)!;
  const linked = await open(browser, base, [1440, 900], '/?brain=' + id);
  const place = crumb(linked).locator('[aria-current="location"]');
  await expect(place).toHaveText(brain);
  await linked.goBack();
  await expect(place).toHaveText('Galaxy');
  await linked.goBack();
  await expect(linked).toHaveURL(/how-it-works/);
  await linked.context().close();

  // An old link to a brain of the dream opens the galaxy and says why.
  const old = await open(
    browser,
    base,
    [1440, 900],
    '/?brain=00000000-0000-4000-8000-000000000001',
  );
  await expect(
    old.getByRole('status').filter({ hasText: 'That link' }),
  ).toBeVisible();
  await expect(crumb(old).locator('[aria-current="location"]')).toHaveText(
    'Galaxy',
  );
  await old.goBack();
  await expect(old).toHaveURL(/how-it-works/);
  await old.context().close();
}

async function verifySearchPage(
  browser: Browser,
  base: string,
  brains: Brains,
) {
  const page = await browser.newPage();
  await page.goto(base + '/search');
  const cards = page.getByRole('region', { name: 'Browse your brains' });
  await cards.getByRole('button', { name: /Show all/ }).click();
  const shown = await cards.locator('.brain-card strong').allTextContents();
  assert.deepEqual(shown, [...brains.map(({ name }) => name), 'Unsorted']);
  await expect(
    cards.getByRole('link').filter({ hasText: galaxyFacts.empty }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: galaxyQuery, exact: true }).click();
  await expect(page.locator('.score').first()).toContainText(
    galaxyFacts.largest.name + ' · garden-planning-',
  );
  await page.close();
}

export async function verifyMainBrainGalaxy(
  browser: Browser,
  base: string,
  brains: Brains,
) {
  await mkdir(evidence, { recursive: true });
  await verifyDesktop(browser, base, brains);
  const onPhone = await verifyPhone(browser, base);
  await verifyBack(browser, base, brains);
  await verifySearchPage(browser, base, brains);
  console.log(
    `Main brain galaxy passed: all names on desktop, ${onPhone} of 25 on a phone, groups, notes, Back, links and search.`,
  );
}
