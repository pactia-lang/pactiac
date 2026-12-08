import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { CompilePhase } from "../domain/compile-phase.js";
import { DiagnosticSeverity, hasErrors, type Diagnostic } from "../domain/index.js";
import type { ProvenanceGap } from "../domain/diagnostics.js";
import { Provenance } from "../domain/provenance.js";
import type { CompileResult } from "../compile/compile.js";
import { CompilePipeline } from "./compile-pipeline.js";
import { createDefaultCompilePipelinePorts } from "./default-compile-ports.js";

type GapLocation = ProvenanceGap["location"];

function toGap(d: Diagnostic, location: GapLocation): ProvenanceGap {
  return {
    provenance: d.severity === DiagnosticSeverity.Error ? Provenance.NotDerivable : Provenance.Pactia,
    target: d.target ?? d.code,
    message: d.message,
    ...(location !== undefined ? { location } : {}),
  };
}

/** Assembly diagnostics already point at a real file; make the path workspace-relative. */
function fileLocation(d: Diagnostic, workspaceRoot: string): GapLocation {
  if (d.location === undefined) return undefined;
  const file = isAbsolute(d.location.file) ? relative(workspaceRoot, d.location.file) : d.location.file;

  return { file: file.split("\\").join("/"), line: d.location.line };
}

/** Pipeline diagnostics point into `source`: map them back when it was merged, else they are already true. */
function sourceLocation(d: Diagnostic, input: CompileSourceInput): GapLocation {
  if (d.location === undefined) return undefined;

  return input.locate !== undefined ? input.locate(d.location.line) : fileLocation(d, input.workspaceRoot);
}

export interface CompileSourceInput {
  readonly source: string;
  readonly workspaceRoot: string;
  readonly entryFile?: string;
  readonly assemblyDiagnostics?: readonly Diagnostic[];
  /** Maps a line of `source` back to its `.pactia` file and line (multi-file workspaces). */
  readonly locate?: (line: number) => { readonly file: string; readonly line: number } | undefined;
}

/** Compile monolith or workspace-merged source through the v2 pipeline. */
export function compileSource(input: CompileSourceInput): CompileResult {
  const entryFile = input.entryFile ?? "product.pactia";
  const lockPath = join(input.workspaceRoot, "pactia.lock");
  const lockSource = existsSync(lockPath) ? readFileSync(lockPath, "utf8") : undefined;

  const result = new CompilePipeline({
    ports: createDefaultCompilePipelinePorts(),
    stopAfterPhase: CompilePhase.Lower,
  }).run({
    workspaceRoot: input.workspaceRoot,
    entryFile,
    source: input.source,
  });

  return {
    files: result.files,
    diagnostics: [
      ...(input.assemblyDiagnostics ?? []).map((d) => toGap(d, fileLocation(d, input.workspaceRoot))),
      ...result.diagnostics.map((d) => toGap(d, sourceLocation(d, input))),
    ],
  };
}
