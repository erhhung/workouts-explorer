export function scheduleSummaryReveal(reveal: () => void) {
  let active = true,
    frame = 0,
    idle = 0,
    previous: number | undefined,
    quietFrames = 0;
  const restart = () => {
    previous = undefined;
    quietFrames = 0;
    frame = requestAnimationFrame(check);
  };
  const finish = () => {
    if (!active) return;
    active = false;
    reveal();
  };
  const check = () => {
    frame = 0;
    if (!active) return;
    const now = performance.now();
    // Measure callback arrival, not the frame timestamp: layout can delay delivery.
    quietFrames =
      document.visibilityState !== "hidden" && previous !== undefined && now - previous <= 34
        ? quietFrames + 1
        : 0;
    previous = now;
    if (quietFrames < 4) {
      frame = requestAnimationFrame(check);
      return;
    }
    if (typeof window.requestIdleCallback === "function") {
      idle = window.requestIdleCallback((deadline) => {
        idle = 0;
        if (!active) return;
        if (document.visibilityState !== "hidden" && deadline.timeRemaining() >= 5) finish();
        else restart();
      });
    } else finish();
  };
  restart();
  return () => {
    active = false;
    cancelAnimationFrame(frame);
    if (idle) window.cancelIdleCallback(idle);
  };
}
