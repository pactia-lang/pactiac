import { Provenance } from "../domain/provenance.js";

const PROVENANCE_KEY = "provenance";

/**
 * Counts the provenance label of every fact in the emitted IR.
 *
 * `workspace.json` bundles every slice, so it is skipped to avoid counting
 * each fact twice.
 */
export function countIrProvenance(
  files: ReadonlyMap<string, string>,
): ReadonlyMap<Provenance, number> {
  const counts = new Map<Provenance, number>();
  const known = new Set<string>(Object.values(Provenance));

  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);

      return;
    }

    if (value === null || typeof value !== "object") return;

    for (const [key, child] of Object.entries(value)) {
      if (key === PROVENANCE_KEY && typeof child === "string" && known.has(child)) {
        const label = child as Provenance;
        counts.set(label, (counts.get(label) ?? 0) + 1);
        continue;
      }

      visit(child);
    }
  };

  for (const [path, content] of files) {
    if (path.endsWith("workspace.json") || !path.endsWith(".json")) continue;

    visit(JSON.parse(content) as unknown);
  }

  return counts;
}
