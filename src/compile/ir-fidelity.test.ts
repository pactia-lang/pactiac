import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { repoRoot } from "../../test/fixture-paths.js";
import { compileSource } from "../application/compile-source.js";
import { compileWorkspace, type CompileResult } from "./compile.js";

/**
 * IR fidelity against the published kernel (v1.2.0): what the author wrote,
 * and what a macro supplied, must both survive lowering and stay attributable.
 */

const workspaceRoot = join(repoRoot, "test/fixtures/workspace/ir-fidelity");
type Json = Record<string, unknown>;

let savedVendorRoot: string | undefined;

before(() => {
  savedVendorRoot = process.env["PACTIA_VENDOR_ROOT"];
  process.env["PACTIA_VENDOR_ROOT"] = join(repoRoot, "test/fixtures/packages");
});

after(() => {
  if (savedVendorRoot === undefined) delete process.env["PACTIA_VENDOR_ROOT"];
  else process.env["PACTIA_VENDOR_ROOT"] = savedVendorRoot;
});

function compileProduct(body: string, imports = "import @pactia/kernel;\nimport @test/macros;"): CompileResult {
  return compileSource({
    source: `pactia 1.0\n\n${imports}\n\nproduct Fidelity {\n${body}\n}\n`,
    workspaceRoot,
    entryFile: "product.pactia",
  });
}

function slice(result: CompileResult, suffix: string): Json {
  const errors = result.diagnostics.filter((d) => d.provenance === "NOT_DERIVABLE");
  assert.deepEqual(errors, [], "compiles without errors");
  const entry = [...result.files.entries()].find(([path]) => path.endsWith(suffix));
  assert.ok(entry, `${suffix} is emitted`);

  return JSON.parse(String(entry[1])) as Json;
}

function serviceBody(result: CompileResult): Json[] {
  const service = slice(result, "s.service.json")["service"] as { body: Json[] };

  return service.body;
}

function inService(lines: string): string {
  return `  module m {\n    service S {\n${lines}\n    }\n  }`;
}

describe("IR fidelity", () => {
  it("keeps the id and pending modifiers of an @api whose body is prose only", () => {
    const body = serviceBody(
      compileProduct(inService("      @@output VehicleListResponse\n      @api list_vehicles {\n        > Newest first.\n      }")),
    );

    const api = body.find((item) => item["tag"] === "api");
    assert.ok(api, "@api is emitted as a host");
    assert.equal(api["id"], "list_vehicles");
    assert.equal(api["text"], "Newest first.");
    assert.deepEqual(api["modifiers"], { output: "VehicleListResponse" });
  });

  it("keeps an authored summary next to prose, and never renames it", () => {
    const body = serviceBody(
      compileProduct(
        inService('      @api a {\n        summary: "List vehicles",\n        > Newest first.\n      }\n      @api b {\n        summary: "Only a summary",\n      }'),
      ),
    );

    const a = body.find((item) => item["id"] === "a");
    assert.equal(a?.["summary"], "List vehicles");
    assert.equal(a?.["text"], "Newest first.");
    const b = body.find((item) => item["id"] === "b");
    assert.equal(b?.["summary"], "Only a summary");
    assert.equal(b?.["text"], undefined);
  });

  it("lowers entity columns with annotations bound to the next column", () => {
    const model = slice(
      compileProduct(
        '  module m {\n    model {\n      @entity Vehicle {\n        table: "vehicles",\n        @@pk\n        id: uuid,\n        @@nullable\n        status: VehicleStatus,\n        vin: string,\n      }\n    }\n  }',
      ),
      "m.model.json",
    )["model"] as { body: Json[] };

    const entity = model.body.find((item) => item["tag"] === "entity");
    assert.equal(entity?.["name"], "Vehicle");
    assert.equal(entity?.["table"], "vehicles", "declared field stays a host property");
    assert.deepEqual(
      (entity?.["fields"] as Json[]).map((f) => [f["name"], f["type"], f["modifierTags"]]),
      [
        ["id", "UUID", ["pk"]],
        ["status", "VehicleStatus", ["nullable"]],
        ["vin", "STRING", undefined],
      ],
    );
  });

  it("strips a modifiers. prefix from macro fields and reads array column types", () => {
    const body = serviceBody(
      compileProduct(inService("      #prefixed\n      @api list {\n        > Lists rows.\n      }")),
    );
    const api = body.find((item) => item["id"] === "list");
    assert.deepEqual(api?.["modifiers"], { prefixed: { pageSize: 50 } });

    const model = slice(
      compileProduct("  module m {\n    model {\n      @entity Page {\n        rows: Row[],\n      }\n    }\n  }"),
      "m.model.json",
    )["model"] as { body: Json[] };
    const column = (model.body[0]?.["fields"] as Json[])[0];
    assert.deepEqual([column?.["type"], column?.["array"]], ["Row", true]);
  });

  it("keys modifier shorthand by modifier name so @@input and @@output never collide", () => {
    const body = serviceBody(
      compileProduct(
        inService('      @@input CreateOrder\n      @@output Order\n      @api create_order {\n        method: POST,\n        path: "/orders",\n      }'),
      ),
    );

    const api = body.find((item) => item["id"] === "create_order");
    assert.deepEqual(api?.["modifiers"], { input: "CreateOrder", output: "Order" });
    assert.deepEqual(api?.["modifierTags"], ["input", "output"]);
  });

  it("nests a merged tag block under modifiers instead of flattening it", () => {
    const body = serviceBody(
      compileProduct(inService("      @throws { names: [Forbidden] }\n      @api read {\n        > Reads one row.\n      }")),
    );

    const api = body.find((item) => item["id"] === "read");
    assert.equal(api?.["names"], undefined, "no bare `names` on the host");
    assert.deepEqual(api?.["modifiers"], { throws: { names: ["Forbidden"] } });
  });

  it("labels tags spliced in by a macro as MACRO and its prose with the macro name", () => {
    const product = slice(compileProduct("  #house-stack\n  > Written by hand."), "product.json")["product"] as {
      body: Json[];
    };

    const stack = product.body.find((item) => item["tag"] === "stack");
    assert.equal(stack?.["provenance"], "MACRO");
    assert.equal(stack?.["macro"], "house-stack");
    assert.equal(stack?.["language"], "rust");

    const prose = product.body.filter((item) => item["kind"] === "prose");
    assert.deepEqual(
      prose.map((item) => [item["text"], item["macro"]]),
      [
        ["Uses the house stack.", "house-stack"],
        ["Written by hand.", undefined],
      ],
    );
  });

  it("attributes macro fields and records applied macros on the next host", () => {
    const body = serviceBody(compileProduct(inService("      #paged\n      @api list {\n        > Lists rows.\n      }")));

    const api = body.find((item) => item["id"] === "list");
    assert.equal(api?.["provenance"], "Pactia");
    assert.deepEqual(api?.["macros"], ["paged"]);
    assert.deepEqual(api?.["modifiers"], { paged: { page_size: 20 } });
    assert.equal(api?.["page_size"], undefined, "macro field is not presented as authored");
  });

  it("reports an unused partial import once when compiling a workspace", () => {
    const dir = mkdtempSync(join(tmpdir(), "pactiac-fidelity-"));
    try {
      cpSync(workspaceRoot, dir, { recursive: true });
      writeFileSync(
        join(dir, "product.pactia"),
        `pactia 1.0\n\nimport { @api, @auth } from @pactia/kernel;\n\nproduct Fidelity {\n${inService("      @api ping {\n        > Health.\n      }")}\n}\n`,
      );

      const result = compileWorkspace(dir);
      const unused = result.diagnostics.filter((d) => d.message.includes("'@auth' is never referenced"));
      assert.equal(unused.length, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
