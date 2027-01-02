import { expect, test } from 'vitest';
import { MapHistory, type MapView } from './map-history';

/** A tab: the pages before the map, then the entries that the map adds. */
function tab() {
  const entries: { state: unknown }[] = [
    { state: 'previous page' },
    { state: { __NA: true } },
  ];
  let at = 1;
  const waiting: (() => void)[] = [];
  let view: MapView = {};
  const history = {
    get state() {
      return entries[at].state;
    },
    pushState(state: unknown) {
      entries.splice(++at, Infinity, { state: structuredClone(state) });
    },
    replaceState(state: unknown) {
      entries[at] = { state: structuredClone(state) };
    },
    // A browser moves a little later and then reports it.
    go(steps: number) {
      waiting.push(() => {
        at += steps;
        map.popped(history.state);
      });
    },
  };
  const open = () =>
    new MapHistory(history, (next) => {
      view = next;
    });
  let map = open();
  const settle = () => {
    while (waiting.length) waiting.shift()!();
  };
  return {
    show(next: MapView) {
      view = next;
      map.show(next);
      settle();
    },
    /** Returns false when Back leaves the page. */
    back() {
      at--;
      if (entries[at].state === 'previous page') return false;
      map.popped(history.state);
      settle();
      return true;
    },
    forward() {
      at++;
      map.popped(history.state);
      settle();
    },
    reload() {
      map = open();
      const saved = map.saved();
      view = saved ?? {};
      return saved;
    },
    showTwice(first: MapView, second: MapView) {
      map.show(first);
      map.show(second);
      view = second;
      settle();
    },
    get view() {
      return view;
    },
    get steps() {
      return at - 1;
    },
    get state() {
      return history.state;
    },
  };
}
const brain = { brain: 'a' };
const group = { brain: 'a', group: 'g' };
const note = { brain: 'a', group: 'g', note: 'n' };

test('Back goes from note to group to main brain to galaxy, then leaves', () => {
  const page = tab();
  page.show({});
  for (const view of [brain, group, note]) page.show(view);
  expect(page.steps).toBe(3);
  for (const view of [group, brain, {}]) {
    expect(page.back()).toBe(true);
    expect(page.view).toEqual(view);
  }
  expect(page.back()).toBe(false);
});

test('Forward opens the same level again', () => {
  const page = tab();
  for (const view of [{}, brain, group]) page.show(view);
  page.back();
  page.back();
  page.forward();
  expect(page.view).toEqual(brain);
  page.forward();
  expect(page.view).toEqual(group);
});

test('the path above the map goes up without leaving old steps behind', () => {
  const page = tab();
  for (const view of [{}, brain, group, note, {}]) page.show(view);
  expect(page.steps).toBe(0);
  expect(page.back()).toBe(false);
});

test('opening another brain replaces the steps of the first one', () => {
  const page = tab();
  for (const view of [{}, brain, group]) page.show(view);
  page.show({ brain: 'b', group: 'h' });
  expect(page.steps).toBe(2);
  page.back();
  expect(page.view).toEqual({ brain: 'b' });
  page.show({ brain: 'c' });
  expect(page.steps).toBe(1);
  page.back();
  expect(page.view).toEqual({});
  expect(page.back()).toBe(false);
});

test('a search adds no steps, and a note opened from it adds one', () => {
  const page = tab();
  for (const view of [{}, brain, group]) page.show(view);
  // A search returns to the whole galaxy with the results beside it.
  page.show({});
  expect(page.steps).toBe(0);
  page.show({ brain: 'b', note: 'hit' });
  expect(page.steps).toBe(1);
  page.back();
  expect(page.view).toEqual({});
  expect(page.back()).toBe(false);
});

test('a reload keeps the level and its way back', () => {
  const page = tab();
  for (const view of [{}, brain, group]) page.show(view);
  expect(page.reload()).toEqual(group);
  page.show(group);
  expect(page.steps).toBe(2);
  page.back();
  expect(page.view).toEqual(brain);
  // The brain was removed in the meantime.
  page.reload();
  page.show({});
  expect(page.steps).toBe(0);
  expect(page.back()).toBe(false);
});

test('a link straight to a brain can go back to the galaxy', () => {
  const page = tab();
  expect(page.reload()).toBeNull();
  page.show(brain);
  expect(page.back()).toBe(true);
  expect(page.view).toEqual({});
  expect(page.back()).toBe(false);
});

test('quick changes end at the last one, and the page state of Next.js stays', () => {
  const page = tab();
  for (const view of [{}, brain, group]) page.show(view);
  page.showTwice({}, { brain: 'b' });
  expect(page.steps).toBe(1);
  expect(page.view).toEqual({ brain: 'b' });
  expect(page.state).toMatchObject({ __NA: true });
  // An entry of something else counts as the whole galaxy.
  const other = tab();
  expect(other.reload()).toBeNull();
});
