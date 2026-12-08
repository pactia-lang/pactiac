import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { compileWorkspace } from "../../compile/compile.js";
import { repoRoot } from "../../../test/fixture-paths.js";
import { createSourceLocator } from "./source-locator.js";

function workspace(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "pactiac-locator-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }

  return root;
}

test("unique lines map exactly; repeated lines follow the nearest unique line; braces are not mapped", () => {
  const root = workspace({
    "product.pactia": "product P {\n  > Only here.\n  name: x,\n}\n",
    "fragments/a.pactia": "service A {\n  > In A.\n  name: x,\n}\n",
  });
  try {
    const locate = createSourceLocator(root, "product P {\n  > In A.\n  name: x,\n  }\n  > Only here.\n");

    assert.deepEqual(locate(1), { file: "product.pactia", line: 1 });
    assert.deepEqual(locate(2), { file: "fragments/a.pactia", line: 2 });
    assert.deepEqual(locate(3), { file: "fragments/a.pactia", line: 3 }, "repeated: same file as the anchor above");
    assert.equal(locate(4), undefined);
    assert.deepEqual(locate(5), { file: "product.pactia", line: 2 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a compile error inside an attached fragment names the fragment file and line", () => {
  const root = mkdtempSync(join(tmpdir(), "pactiac-locator-"));
  const savedVendor = process.env["PACTIA_VENDOR_ROOT"];
  process.env["PACTIA_VENDOR_ROOT"] = join(repoRoot, "test/fixtures/packages");
  try {
    cpSync(join(repoRoot, "test/fixtures/workspace/relay"), root, { recursive: true });
    const fragment = join(root, "fragments/order.service.pactia");
    const source = readFileSync(fragment, "utf8").replace("  #create\n", "  @bogus_tag {}\n  #create\n");
    writeFileSync(fragment, source);
    const line = source.split("\n").indexOf("  @bogus_tag {}") + 1;

    const gap = compileWorkspace(root).diagnostics.find((d) => d.message.includes("@bogus_tag"));

    assert.deepEqual(gap?.location, { file: "fragments/order.service.pactia", line });
  } finally {
    if (savedVendor === undefined) delete process.env["PACTIA_VENDOR_ROOT"];
    else process.env["PACTIA_VENDOR_ROOT"] = savedVendor;
    rmSync(root, { recursive: true, force: true });
  }
});
