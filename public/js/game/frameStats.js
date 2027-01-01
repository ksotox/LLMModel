// What a list of frame times says. Shared by the F3 readout and the speed check (F8). Pure.

/**
 * Statistics of frame intervals `ms` (milliseconds, oldest first): { fps, low1, worst, p95, p99, long, refresh }.
 * `refresh` is the screen's interval (the quickest fifth of the frames); a frame is "long" when it took
 * more than 1.5 of those (a frame the screen had to show twice). `low1` ("1% low") is the frame rate of
 * the slowest 1% of frames: a game that stutters shows it far below its average.
 */
export function frameStats(ms) {
  const n = ms.length;
  if (!n) return { fps: 0, low1: 0, worst: 0, p95: 0, p99: 0, long: 0, refresh: 0 };
  const sorted = [...ms].sort((a, b) => a - b);
  const total = ms.reduce((a, b) => a + b, 0);
  const refresh = sorted[Math.floor(n * 0.2)];
  const slowest = sorted.slice(n - Math.max(1, Math.round(n * 0.01)));
  const at = (q) => Math.round(sorted[Math.min(n - 1, Math.floor(n * q))] * 10) / 10;
  return {
    fps: Math.round((n * 1000) / total),
    low1: Math.round((slowest.length * 1000) / slowest.reduce((a, b) => a + b, 0)),
    worst: Math.round(sorted[n - 1] * 10) / 10,
    p95: at(0.95),
    p99: at(0.99),
    long: ms.filter((x) => x > refresh * 1.5).length,
    refresh: Math.round(refresh * 10) / 10,
  };
}
