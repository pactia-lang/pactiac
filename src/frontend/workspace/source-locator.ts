import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Maps a line of the merged workspace source back to the `.pactia` file and
 * line it came from. Merging splices text without a line map, so the locator
 * matches by content: a line whose text is unique in the workspace maps
 * exactly; a repeated line maps to the copy in the same file as the nearest
 * unique line above it; structural lines (`}`, blank) are not mapped. A
 * location is therefore either right or absent, never a guess at another file.
 */

export interface OriginalLine {
  /** Workspace-relative path, `/`-separated. */
  readonly file: string;
  readonly line: number;
}

export type SourceLocator = (mergedLine: number) => OriginalLine | undefined;

const SKIP_DIRS = new Set([".pactia", ".git", "node_modules", "out", "dist"]);
const STRUCTURAL = /^[{}()[\],;]*$/;

function pactiaFiles(root: string, dir: string, found: string[]): void {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    const stat = statSync(path, { throwIfNoEntry: false });
    if (stat?.isDirectory() && !SKIP_DIRS.has(name)) pactiaFiles(root, path, found);
    if (stat?.isFile() && name.endsWith(".pactia")) found.push(path);
  }
}

function lineIndex(root: string): Map<string, OriginalLine[]> {
  const files: string[] = [];
  pactiaFiles(root, root, files);
  const index = new Map<string, OriginalLine[]>();
  for (const path of files) {
    const file = relative(root, path).split("\\").join("/");
    readFileSync(path, "utf8")
      .split(/\r?\n/)
      .forEach((text, i) => {
        const key = text.trim();
        if (STRUCTURAL.test(key)) return;
        index.set(key, [...(index.get(key) ?? []), { file, line: i + 1 }]);
      });
  }

  return index;
}

function pick(candidates: readonly OriginalLine[], anchor: OriginalLine | undefined): OriginalLine | undefined {
  if (candidates.length === 1) return candidates[0];
  if (anchor === undefined) return undefined;

  return candidates
    .filter((c) => c.file === anchor.file && c.line > anchor.line)
    .sort((a, b) => a.line - b.line)[0];
}

export function createSourceLocator(root: string, mergedSource: string): SourceLocator {
  const index = lineIndex(root);
  const resolved: (OriginalLine | undefined)[] = [];
  let anchor: OriginalLine | undefined;
  for (const text of mergedSource.split(/\r?\n/)) {
    const key = text.trim();
    const hit = STRUCTURAL.test(key) ? undefined : pick(index.get(key) ?? [], anchor);
    resolved.push(hit);
    if (hit !== undefined) anchor = hit;
  }

  return (mergedLine) => resolved[mergedLine - 1];
}
