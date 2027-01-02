/** What is open: nothing is the whole galaxy. */
export type MapView = { brain?: string; group?: string; note?: string };

type Tab = Pick<History, 'state' | 'go'> & {
  pushState(state: unknown, unused: string): void;
  replaceState(state: unknown, unused: string): void;
};
const field = 'engramMap';
const same = (a: MapView, b: MapView) =>
  a.brain === b.brain && a.group === b.group && a.note === b.note;

/** The levels from the whole galaxy down to this view. */
export function viewPath({ brain, group, note }: MapView): MapView[] {
  return [
    {},
    // A search result opens its note straight from the galaxy.
    ...(brain && (group || !note) ? [{ brain }] : []),
    ...(brain && group ? [{ brain, group }] : []),
    ...(brain && note ? [{ brain, ...(group && { group }), note }] : []),
  ];
}

function readPath(state: unknown): MapView[] | null {
  const path = (state as Record<string, unknown> | null)?.[field];
  return Array.isArray(path) && path.length ? path : null;
}

/**
 * Keeps one browser step for each open level, so Back closes the innermost one
 * and leaves the page from the whole galaxy. The address never changes.
 */
export class MapHistory {
  private path: MapView[];
  private target: MapView[];
  private moving = false;

  constructor(
    private readonly tab: Tab,
    private readonly onView: (view: MapView) => void,
  ) {
    const saved = readPath(tab.state);
    this.path = this.target = saved ?? [{}];
    if (!saved) this.write('replaceState', this.path);
  }

  /** What was open before a reload, or null on the whole galaxy. */
  saved() {
    return this.path.length > 1 ? this.path.at(-1)! : null;
  }

  show(view: MapView) {
    this.target = viewPath(view);
    this.sync();
  }

  /** Reports that the browser moved to another step. */
  popped(state: unknown) {
    const path = readPath(state) ?? [{}];
    this.path = path;
    if (this.moving) {
      this.moving = false;
      this.sync();
      return;
    }
    this.target = path;
    this.onView(path.at(-1)!);
  }

  private sync() {
    if (this.moving) return;
    const shared = this.target.findIndex(
      (view, i) => !this.path[i] || !same(view, this.path[i]),
    );
    const kept = shared < 0 ? this.target.length : shared;
    if (this.path.length > kept) {
      // Only the last step differs, so it can be replaced in place.
      if (
        this.path.length === kept + 1 &&
        this.target.length === this.path.length
      ) {
        this.write('replaceState', this.target);
        return;
      }
      this.moving = true;
      this.tab.go(kept - this.path.length);
      return;
    }
    for (let end = kept + 1; end <= this.target.length; end++)
      this.write('pushState', this.target.slice(0, end));
  }

  // Next.js keeps its own data in the same place.
  private write(how: 'pushState' | 'replaceState', path: MapView[]) {
    this.path = path;
    this.tab[how]({ ...(this.tab.state as object | null), [field]: path }, '');
  }
}
