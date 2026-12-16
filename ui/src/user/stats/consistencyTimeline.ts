export function createConsistencyScrollGroup(
  batch: (update: () => void) => void = (update) => update(),
) {
  const panes = new Set<HTMLElement>();
  const preparers = new Map<
    HTMLElement,
    (position: number, force: boolean) => (() => void) | undefined
  >();
  const expected = new WeakMap<HTMLElement, number>();
  const maxima = new WeakMap<HTMLElement, number>();
  let visible: HTMLElement[] = [];
  let maximum = 0;
  let position: number | undefined;
  let atEnd = true;
  function prepare(force = false) {
    if (position === undefined) return;
    const updates = visible
      .map((pane) => preparers.get(pane)?.(position!, force))
      .filter((update): update is () => void => Boolean(update));
    if (updates.length)
      batch(() => {
        for (const update of updates) update();
      });
  }
  function measure() {
    visible = [];
    maximum = 0;
    for (const pane of panes) {
      const width = pane.clientWidth;
      if (!width) {
        maxima.delete(pane);
        continue;
      }
      const end = Math.max(0, pane.scrollWidth - width);
      visible.push(pane);
      maxima.set(pane, end);
      maximum = Math.max(maximum, end);
    }
  }
  function apply(source?: HTMLElement) {
    if (!visible.length) return;
    position = atEnd || position === undefined ? maximum : Math.min(position, maximum);
    for (const pane of visible) {
      if (pane === source) continue;
      if (Math.abs(pane.scrollLeft - position) > 0.1) {
        pane.scrollLeft = position;
        expected.set(pane, pane.scrollLeft);
      } else if (expected.has(pane) && Math.abs(expected.get(pane)! - pane.scrollLeft) > 0.1)
        expected.delete(pane);
    }
  }
  function reconcile() {
    measure();
    apply();
  }
  return {
    register(
      pane: HTMLElement,
      prepareView?: (position: number, force: boolean) => (() => void) | undefined,
    ) {
      panes.add(pane);
      if (prepareView) preparers.set(pane, prepareView);
      measure();
      return () => {
        panes.delete(pane);
        expected.delete(pane);
        preparers.delete(pane);
        maxima.delete(pane);
        measure();
      };
    },
    reconcile,
    refreshViews() {
      prepare(true);
    },
    pan(pane: HTMLElement, left: number) {
      const end = maxima.get(pane);
      if (end === undefined) return;
      position = Math.max(0, Math.min(left, end));
      atEnd = end - position < 1;
      prepare();
      apply();
    },
    synchronize(pane: HTMLElement) {
      const end = maxima.get(pane);
      if (end === undefined) return;
      const programmed = expected.get(pane);
      // Safari can deliver more than one scroll event for a programmed peer offset.
      if (programmed !== undefined && Math.abs(programmed - pane.scrollLeft) < 0.5) return;
      expected.delete(pane);
      position = Math.max(0, Math.min(pane.scrollLeft, end));
      atEnd = end - position < 1;
      prepare();
      // Never write back into the native scroller that owns the finger/momentum.
      apply(pane);
    },
  };
}
