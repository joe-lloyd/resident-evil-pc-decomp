// Line a run's trace (tools/harness/trace.ts) up with its recording. The
// trace stamps each state with the harness machine's clock; the video starts
// whenever the recorder opened the window, on the game machine's clock. A
// camera switch is a hard cut in the picture, so the camera changes in the
// trace and the cuts ffmpeg finds in the video pin the offset, and any drift
// between the two clocks, to about a frame.

export interface Fit {
  /** Video seconds = rate × trace seconds + offset. */
  readonly rate: number;
  readonly offset: number;
  /** Camera changes in the trace, and how many of them landed on a cut. */
  readonly events: number;
  readonly matched: number;
  /** How far the matched cuts sit from where the fit puts them, in seconds. */
  readonly median: number;
  readonly p95: number;
}

/** The value in `sorted` closest to `t`. */
function nearest(sorted: readonly number[], t: number): number {
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! < t) lo = mid + 1;
    else hi = mid;
  }
  const after = sorted[lo]!;
  const before = sorted[lo - 1];
  return before !== undefined && t - before < after - t ? before : after;
}

const quantile = (sorted: readonly number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? Infinity;

/**
 * Fit video time to trace time from camera changes (`events`, trace seconds)
 * and picture cuts (`cuts`, video seconds). `prior` is the offset the clocks
 * suggest; the true one is searched for within `window` seconds of it. A
 * change counts as on a cut within `tolerance` seconds.
 */
export function fitCuts(events: readonly number[], cuts: readonly number[], prior: number, window = 20, tolerance = 1.5 / 30): Fit {
  const sorted = [...cuts].sort((a, b) => a - b);
  if (!events.length || !sorted.length) throw new Error('no camera changes or no cuts to line up');
  const near = (t: number) => Math.abs(nearest(sorted, t) - t);
  let offset = prior;
  let best = -1;
  for (let b = prior - window; b <= prior + window; b += 1 / 120) {
    let score = 0;
    for (const e of events) if (near(e + b) <= tolerance) score++;
    if (score > best || (score === best && Math.abs(b - prior) < Math.abs(offset - prior))) {
      best = score;
      offset = b;
    }
  }
  let rate = 1;
  let pairs: [number, number][] = [];
  for (let round = 0; round < 3; round++) {
    pairs = events.flatMap((e) => {
      const t = rate * e + offset;
      const cut = nearest(sorted, t);
      return Math.abs(cut - t) <= tolerance ? [[e, cut] as [number, number]] : [];
    });
    if (pairs.length < 2) break;
    const n = pairs.length;
    // Drift is a few parts in 100,000: too little to measure over a short
    // stretch, where a slope fitted to a handful of cuts is only noise.
    if (n < 20 || pairs.at(-1)![0] - pairs[0]![0] < 600) {
      const gaps = pairs.map(([e, c]) => c - e).sort((a, b) => a - b);
      rate = 1;
      offset = gaps[n >> 1]!;
      continue;
    }
    const mx = pairs.reduce((s, [e]) => s + e, 0) / n;
    const my = pairs.reduce((s, [, c]) => s + c, 0) / n;
    const sxx = pairs.reduce((s, [e]) => s + (e - mx) ** 2, 0);
    const sxy = pairs.reduce((s, [e, c]) => s + (e - mx) * (c - my), 0);
    rate = sxx > 0 ? sxy / sxx : 1;
    offset = my - rate * mx;
  }
  const residuals = pairs.map(([e, c]) => Math.abs(c - (rate * e + offset))).sort((a, b) => a - b);
  return { rate, offset, events: events.length, matched: pairs.length, median: quantile(residuals, 0.5), p95: quantile(residuals, 0.95) };
}
