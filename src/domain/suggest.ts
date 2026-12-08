/**
 * Fix hints for diagnostics. A suggestion is offered only when one candidate
 * is clearly closest, so a hint never sends the author to the wrong name.
 */

/** Optimal string alignment distance: a swap of two neighbouring letters counts as one edit. */
function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) best = Math.min(best, d[i - 2]![j - 2]! + 1);
      d[i]![j] = best;
    }
  }

  return d[a.length]![b.length]!;
}

/** The single closest candidate within a third of the name's length (at least 1 edit), if any. */
export function closestName(name: string, candidates: Iterable<string>): string | undefined {
  const limit = Math.max(1, Math.floor(name.length / 3));
  const ranked = [...new Set(candidates)]
    .map((candidate) => ({ candidate, distance: editDistance(name, candidate) }))
    .filter((c) => c.distance <= limit && c.candidate !== name)
    .sort((a, b) => a.distance - b.distance || a.candidate.localeCompare(b.candidate));
  const [best, next] = ranked;
  if (best === undefined || (next !== undefined && next.distance === best.distance)) return undefined;

  return best.candidate;
}

/** `. Did you mean '@entity'?`, or the fallback sentence when nothing is close. */
export function didYouMean(name: string, candidates: Iterable<string>, sigil: string, fallback: string): string {
  const match = closestName(name, candidates);

  return match === undefined ? `. ${fallback}` : `. Did you mean '${sigil}${match}'?`;
}
