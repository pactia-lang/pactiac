# Changelog

All notable compiler changes are documented here.

Format based on [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

### Added

- **String escapes**: `\"` and `\\` inside a string literal, so `summary: "Get a \"thing\""` compiles. Any other backslash is kept as written.
- **Diagnostics name the `.pactia` file and line**: `error: fragments/order.service.pactia:24: Unknown tag '@bogus_tag'`. `ProvenanceGap` has an optional `location` (workspace-relative file, line), also in the `--provenance` report. Workspace merging has no line map, so the compiler maps merged lines back by content: unique lines map exactly, repeated lines follow the nearest unique line in the same file, and structural lines are not mapped. A location is either right or absent.

### Fixed

- **Altitude 0 compiles** — a product with only prose and no `module` is a complete program (was `Lower requires at least one module`). Emits `product` with an empty `modules` list.
- **Failed compiles exit 1** — `pactiac compile` now exits non-zero when there are errors and always prints `error:` / `warning:` lines to stderr. Previously it exited 0 and printed errors only with `--report`, so CI steps passed while compiling nothing.
- **Provenance summary counts IR facts** — the summary (now "Provenance of IR facts") counts provenance labels in the emitted slices. It previously counted diagnostics, so a clean build always showed zeros.
- **Hyphenated symbols in unused-import checks** — `#rust-stack` (and any `-` name) is no longer reported as never referenced when used; symbols named in import statements no longer count as uses.
- **`@api` with a prose-only body keeps its id.** `@api list_vehicles { > … }` lowered to an anonymous prose item, losing `id` and any pending `@@output`, which then leaked onto the next host. Only anonymous blocks (`@guide { > … }`) are split into prose items now.
- **Modifier values survive.** `@@output VehicleListResponse` was dropped when the modifier def declares no field, as in the published kernel. It now lowers to `modifiers: { output: VehicleListResponse }`, keyed by modifier name, so `@@input` and `@@output` never collide.
- **Merged tag blocks nest.** `@throws { names: [Forbidden] }` lowers to `modifiers.throws.names` instead of a bare `names` field on the `@api`.
- **Macro provenance.**
  - Tags spliced in by a `#macro` (e.g. `@stack` from `#rust-stack`) are labelled `MACRO`, not `Pactia`, and carry `macro: <name>`.
  - Macro prose carries `macro: <name>`.
  - Macro fields lower to `modifiers.<macro>.<field>`.
  - The next host lists the macros applied to it in `macros: [...]`.
- **Entity columns.**
  - `@entity` bodies lower to `fields[]` again; with the published kernel they came out as flat `name: type` keys, because `@entity` declares optional `table`/`schema`. Declared fields stay host properties.
  - `@@pk` / `@@nullable` bind to the **next** column, as the spec writes them; they were dropped.
  - Type references keep their name (`VehicleStatus`, was `VEHICLESTATUS`); lowercase scalars stay canonical (`UUID`).
- **Macro fields written as `modifiers.x`** lower to `modifiers.<macro>.x` (was `modifiers.<macro>.modifiers.x`). **Array column types** are recognised when the parser spaces the brackets (`Row [ ]`).
- **Authored `summary` is kept.** A single prose line was stored as `summary`, overwriting `summary: "…"` written by the author, then renamed to `text`. Prose now goes straight to `text`, and authored fields keep their names.
- **Unused imports reported once** — workspace compiles no longer emit each `IMPORT_UNUSED` warning twice.
- **CI relay monolith fixture** — `test/fixtures/kernel` now has `pactia.toml` + `pactia.lock`; the CI step had been failing silently with 33 errors.

### Changed

- `--report` is accepted but no longer needed; diagnostics always print.

### Added

- **Test fixtures for the published kernel** — `test/fixtures/packages/@pactia--kernel@1.2.0` is the tagged `pactia-io/kernel` tree; `src/compile/ir-fidelity.test.ts` checks lowering against it.
- **Package import resolution (1.3)** — package `index.pactia` files MAY use `import @pkg` to declare symbol dependencies. Compiler resolves them transitively via BFS walk of vendored packages.
- **`as` aliasing** — `import { @api as @endpoint, #list as #collection } from @pkg` with sigil-preserving validation. `IMPORT_ALIAS_SIGIL_MISMATCH` when sigils don't match.
- **Transitive dependency resolution** — symbols from packages imported by direct dependencies flow into the consumer's `effectiveRegistry` via `ExplicitImport` tier. Supports any depth.
- **7 new diagnostic codes**: `PACKAGE_IMPORT_UNRESOLVED`, `PACKAGE_SYMBOL_UNRESOLVED`, `PACKAGE_CIRCULAR_DEPENDENCY`, `CONSUMER_REDUNDANT_IMPORT`, `IMPORT_ALIAS_SIGIL_MISMATCH`, `IMPORT_ALIAS_COLLISION`, `IMPORT_COLLISION_RESOLVABLE`.
- **Collision detection**: `REGISTRY_COLLISION` thrown when two packages export the same tag name. Same-source transitive chains do not produce false collisions.
- **Wildcard import fix**: `import { *, @api } from @pkg` — wildcard `*` now correctly returns all entries (was silently returning zero).

### Changed

- **`ImportNode`** extended with `aliases` field (`ReadonlyMap<string, string>`).
- **`applyPartialImportFilter`** treats `*` as "no filter" (returns all entries).

- **Package constants** — `export def name = value` in package `index.pactia`; parsed at file root and stored in `EffectiveRegistry.constants`. Consumers import with `import { name } from @pkg` and interpolate via `${name}` in prose/macro bodies.
- **`CONSTANT_DEF_REQUIRED`** diagnostic — emitted in bind pass for bare `export name = value` (missing `def` keyword).
- **`EXPORT_KIND_AMBIGUITY`** diagnostic code reserved for 1.3 mixed-package detection.
- **Topology packages (1.3)** — `export "./file.pactia"` manifest parsing; `PackageProfile` detection (Registry/Topology/Mixed); `extractExportBody()` for topology body extraction; `EffectiveRegistry.structuralExports` map; manifest file loading in `FsRegistryLoader`; topology body inlining during workspace assembly.
- **Topology diagnostics** — `TOPOLOGY_DEF_FORBIDDEN`, `TOPOLOGY_WILDCARD_FORBIDDEN`, `TOPOLOGY_NESTED_EXPORT`, `TOPOLOGY_MULTIPLE_ROOT_EXPORTS`, `TOPOLOGY_MANIFEST_INLINE_EXPORT`, `TOPOLOGY_EXPORT_FILE_MISSING`, `PACKAGE_EXPORT_MIXED`, `PACKAGE_PROFILE_MISMATCH`, `HYBRID_PACKAGE_DISCOURAGED`, `PACKAGE_IMPORT_MIXED`, `EXPORT_NOT_DECLARED`, `TOPOLOGY_DUPLICATE_SERVICE`.
- **`mixed-exports` in `PactiaPackageToml`** — parsed from `[package]` section for mixed package opt-in.
- **`exports` field in `pactia.toml`** — parsed from `[package]` section for declared export profile (`"registry"` / `"topology"`); validated via `PACKAGE_PROFILE_MISMATCH`.
- **`*` wildcard import** — parser supports `import { *, commerce } from @pkg` for importing all registry exports alongside topology symbols.
- **Validate pass** — validates tag body fields against registry `def` field specs after macro expansion. Checks missing required fields, unknown fields (openExtension-aware), and duplicate keys. All diagnostics are warnings (non-blocking).
- **90% statement coverage** — 166 tests; new test files: `ir-path`, `ir-slot-writer`, `token-stream`, `registry`, `loader`, `manifest`, `extract-body`.

### Changed

- **`context` keyword** — lowers to structural **`context[]`** on each IR slice with `name` (not `id`); registry `@context` (if any) uses `body[]` with `tag: context`
- **`FRAGMENT_PACKAGE_IMPORT`** — warning when a fragment file contains a package import (ignored at assembly)
- Breaking: IR no longer uses per-type aggregation arrays (`entities[]`, `endpoints[]`, …); host tags use source-order **`body[]`**, context keyword uses structural **`context[]`**

### Removed

- **`#[name]` bracket macro syntax** — parser no longer accepts legacy bracket form; `#name` / `#name(args)` is the only macro invocation syntax
- **Legacy folder scan** — `modules/<dir>/module.pactia` directory convention removed from discover; only import + attach supported
- **v0.1 scenario extraction code** — `frontend/scenarios/` directory deleted
- **v0.1 diagnostics shim** — `diagnostics/diagnostic.ts` deleted
- **Legacy diagnostic codes** — `LegacyMacroSyntax`, `StateBindingInvalid`, `StateDuplicateTransition`, `StateTransitionUndefined`, `StackBindingMismatch` removed
- **`legacyBracketed` field** — removed from `MacroInvocationNode`

## [0.2.0] - 2026-06-24

### Added

- **`context` keyword** — lowers to `context[]` on IR slices (structural); not mixed into `body[]`
- **Package `export context`** — resolve partial imports from vendored `index.pactia`; package-relative paths in lowered IR

### Changed

- Vendored `.pactia/packages/` are produced by **`pactia install`** / **`pactia build`** in the product workspace — not by pactiac alone
- Gitignore vendored `.pactia/` directories under test fixtures

## [0.1.0] - 2026-06-18

Initial `@pactia/pactiac` release track.

[Unreleased]: https://github.com/pactia-lang/pactiac/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/pactia-lang/pactiac/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/pactia-lang/pactiac/releases/tag/v0.1.0
