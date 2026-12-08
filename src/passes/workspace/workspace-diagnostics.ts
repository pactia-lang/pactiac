import type { Diagnostic } from "../../domain/diagnostics.js";
import { DiagnosticCode, createDiagnostic } from "../../domain/index.js";
import { parseImportSymbol, ImportSymbolKind } from "../registry/import-symbol.js";
import { FragmentExportKind } from "../../frontend/workspace/attach-merge.js";

const ATTACH_MODULE = /module\s*\(\s*(\w+)\s*\)\s*\{/g;
const ATTACH_SERVICE = /service\s*\(\s*(\w+)\s*\)/g;
const ATTACH_MODEL = /model\s*\(\s*(\w+)\s*\)/g;
const PARTIAL_IMPORT = /import\s*\{([^}]+)\}\s+from\s+([^;]+);/g;
// Symbol names may contain hyphens (e.g. #rust-stack), matching parseImportSymbol.
const TAG_USE = /@([A-Za-z_][\w-]*)/g;
const MODIFIER_USE = /@@([A-Za-z_][\w-]*)/g;
const MACRO_USE = /(?<![\w&])#([A-Za-z_][\w-]*)/g;
const CONSTANT_USE = /\$\{([A-Za-z_][\w]*)\}/g;
// Whole import statements, including multi-line `import { … } from …;`.
const ANY_IMPORT = /^[ \t]*import\b(?:\s*\{[^}]*\}\s*from\s+[^;\n]+|\s+[^;\n{]+);/gm;

function collectCaptures(source: string, patterns: readonly RegExp[]): Set<string> {
  const names = new Set<string>();

  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const name = match[1];

      if (name !== undefined) {
        names.add(name);
      }
    }
  }

  return names;
}

export function collectImportUnusedDiagnostics(
  productSource: string,
  entryFile: string,
): readonly Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  // A symbol named in an import statement is not a use of that symbol.
  const usageSource = productSource.replace(ANY_IMPORT, "");
  const usedTags = collectCaptures(usageSource, [TAG_USE]);
  const usedModifiers = collectCaptures(usageSource, [MODIFIER_USE]);
  const usedMacros = collectCaptures(usageSource, [MACRO_USE]);
  const usedConstants = collectCaptures(usageSource, [
    ATTACH_MODULE,
    ATTACH_SERVICE,
    ATTACH_MODEL,
    CONSTANT_USE,
  ]);

  let importMatch: RegExpExecArray | null = PARTIAL_IMPORT.exec(productSource);
  while (importMatch) {
    const symbolList = importMatch[1]!;
    const rawPath = importMatch[2]!.trim();
    if (rawPath.startsWith("@")) {
      for (const raw of symbolList.split(",").map((part) => part.trim()).filter(Boolean)) {
        const parsed = parseImportSymbol(raw);
        const used =
          (parsed.kind === ImportSymbolKind.Tag && usedTags.has(parsed.name)) ||
          (parsed.kind === ImportSymbolKind.ModifierTag && usedModifiers.has(parsed.name)) ||
          (parsed.kind === ImportSymbolKind.Macro && usedMacros.has(parsed.name)) ||
          (parsed.kind === ImportSymbolKind.Constant && usedConstants.has(parsed.name));
        if (!used) {
          diagnostics.push(
            createDiagnostic(
              DiagnosticCode.ImportUnused,
              `Partial import symbol '${raw}' is never referenced. Remove it from the import.`,
              { target: raw, location: { file: entryFile, line: 1, col: 1 } },
            ),
          );
        }
      }
    }
    importMatch = PARTIAL_IMPORT.exec(productSource);
  }

  return diagnostics;
}

export function attachKindMismatchDiagnostic(
  symbol: string,
  expected: FragmentExportKind,
  actual: FragmentExportKind,
  filePath: string,
): Diagnostic {
  return createDiagnostic(
    DiagnosticCode.AttachKindMismatch,
    `Attach kind mismatch for '${symbol}': expected ${expected}, got ${actual}`,
    { target: symbol, location: { file: filePath, line: 1, col: 1 } },
  );
}

export function attachUndefinedDiagnostic(symbol: string, filePath: string): Diagnostic {
  return createDiagnostic(
    DiagnosticCode.AttachUndefined,
    `Attach references undefined symbol '${symbol}'`,
    { target: symbol, location: { file: filePath, line: 1, col: 1 } },
  );
}

// Fragments now own their package imports in file-local model (1.4).
// Previously warned with FRAGMENT_PACKAGE_IMPORT; now a no-op.
// Use collectImportMissingDiagnostics to check symbol coverage per file.
export function collectFragmentPackageImportDiagnostics(
  _filePath: string,
  _source: string,
): readonly Diagnostic[] {
  return [];
}

const IMPORT_LINE = /^\s*import\s+.+;/gm;
const TAG_USAGE = /(?<![@#\w])@([A-Za-z_][\w-]*)/g;
const MODIFIER_USAGE = /@@([A-Za-z_][\w-]*)/g;
const MACRO_USAGE = /(?<![\w@])#([A-Za-z_][\w-]*)/g;

function extractImportedSymbols(source: string): Set<string> {
  const symbols = new Set<string>();
  let match: RegExpExecArray | null = IMPORT_LINE.exec(source);
  while (match) {
    const line = match[0];
    // Bare import: import @pactia/kernel → wildcard (all symbols accepted)
    const bareMatch = /^import\s+(@\S+)\s*;/.exec(line);
    if (bareMatch) {
      symbols.add("*" + bareMatch[1]!); // marker: all from this package
    }
    // Partial import: import { @api, #list } from @pkg
    const partialMatch = /\{\s*([^}]+)\s*\}\s+from\s+(@\S+)/.exec(line);
    if (partialMatch) {
      for (const part of partialMatch[1]!.split(",").map((s) => s.trim()).filter(Boolean)) {
        symbols.add(part);
      }
    }
    match = IMPORT_LINE.exec(source);
  }
  return symbols;
}

function extractUsages(sourceWithoutImports: string): Map<string, number[]> {
  const usages = new Map<string, number[]>();
  const lines = sourceWithoutImports.split("\n");

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const line = lines[lineIdx]!;

    let tagMatch: RegExpExecArray | null = TAG_USAGE.exec(line);
    while (tagMatch) {
      const name = `@${tagMatch[1]}`;
      const positions = usages.get(name) ?? [];
      positions.push(lineIdx + 1);
      usages.set(name, positions);
      tagMatch = TAG_USAGE.exec(line);
    }

    let modMatch: RegExpExecArray | null = MODIFIER_USAGE.exec(line);
    while (modMatch) {
      const name = `@@${modMatch[1]}`;
      const positions = usages.get(name) ?? [];
      positions.push(lineIdx + 1);
      usages.set(name, positions);
      modMatch = MODIFIER_USAGE.exec(line);
    }

    let macroMatch: RegExpExecArray | null = MACRO_USAGE.exec(line);
    while (macroMatch) {
      const name = `#${macroMatch[1]}`;
      const positions = usages.get(name) ?? [];
      positions.push(lineIdx + 1);
      usages.set(name, positions);
      macroMatch = MACRO_USAGE.exec(line);
    }
  }

  return usages;
}

/**
 * Checks if every @tag, @@tag, #macro usage in a file has a corresponding import.
 * Emits IMPORT_MISSING for symbols used without an import statement.
 */
export function collectImportMissingDiagnostics(
  source: string,
  filePath: string,
): readonly Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  // Strip all import lines to avoid false positives (symbols in import lines)
  const sourceWithoutImports = source.replace(IMPORT_LINE, "");

  // Strip all export def lines to avoid false positives in package index files
  const sourceWithoutDefs = sourceWithoutImports.replace(
    /^\s*export\s+def\s+[@#@][\w]*/gm,
    "",
  );

  const imports = extractImportedSymbols(source);
  const usages = extractUsages(sourceWithoutDefs);

  // Check if any wildcard import covers all symbols
  const hasWildcard = [...imports].some((s) => s.startsWith("*"));

  for (const [symbol, lines] of usages) {
    if (hasWildcard || imports.has(symbol)) continue;

    // Also check bare symbol name (e.g. "api" if imported as "@api")
    const bareName = symbol.replace(/^[@#]+/, "");
    const importedAsBare = imports.has(bareName);

    if (!importedAsBare) {
      diagnostics.push(
        createDiagnostic(
          DiagnosticCode.ImportMissing,
          `Symbol '${symbol}' is used but not imported — add 'import { ${symbol} } from @package'`,
          { target: symbol, location: { file: filePath, line: lines[0]!, col: 1 } },
        ),
      );
    }
  }

  return diagnostics;
}

/**
 * Checks if every imported symbol in a file is actually used.
 * Emits UNUSED_IMPORT for imported symbols never referenced.
 * Skip wildcard imports (bare `import @pkg`) — no per-symbol tracking.
 */
export function collectUnusedImportDiagnostics(
  source: string,
  filePath: string,
): readonly Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  const imports = extractImportedSymbols(source);

  const nonWildcardImports = [...imports].filter((s) => !s.startsWith("*"));
  if (nonWildcardImports.length === 0) return diagnostics;

  const sourceWithoutImports = source.replace(IMPORT_LINE, "");
  const sourceClean = sourceWithoutImports.replace(
    /^\s*export\s+def\s+[@#@][\w]*/gm,
    "",
  );

  const usages = extractUsages(sourceClean);

  for (const symbol of nonWildcardImports) {
    if (usages.has(symbol)) continue;
    const bareName = symbol.replace(/^[@#]+/, "");
    if (usages.has(bareName)) continue;

    diagnostics.push(
      createDiagnostic(
        DiagnosticCode.UnusedImport,
        `Imported symbol '${symbol}' is never referenced in this file. Remove it from the import.`,
        { target: symbol, location: { file: filePath, line: 1, col: 1 } },
      ),
    );
  }

  return diagnostics;
}
