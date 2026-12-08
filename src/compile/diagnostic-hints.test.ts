import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { repoRoot } from "../../test/fixture-paths.js";
import { compileWorkspace } from "./compile.js";

/** Compiles the relay fixture with one edit to its order service and returns the messages. */
function messagesAfter(edit: (source: string) => string): string[] {
  const root = mkdtempSync(join(tmpdir(), "pactiac-hints-"));
  const savedVendor = process.env["PACTIA_VENDOR_ROOT"];
  process.env["PACTIA_VENDOR_ROOT"] = join(repoRoot, "test/fixtures/packages");
  try {
    cpSync(join(repoRoot, "test/fixtures/workspace/relay"), root, { recursive: true });
    const fragment = join(root, "fragments/order.service.pactia");
    writeFileSync(fragment, edit(readFileSync(fragment, "utf8")));

    return compileWorkspace(root).diagnostics.map((d) => d.message);
  } finally {
    if (savedVendor === undefined) delete process.env["PACTIA_VENDOR_ROOT"];
    else process.env["PACTIA_VENDOR_ROOT"] = savedVendor;
    rmSync(root, { recursive: true, force: true });
  }
}

test("a misspelled tag, macro or field names the one it was probably meant to be", () => {
  const messages = messagesAfter((s) =>
    s.replace("@auth { roles", "@auht { roles").replace("  #create\n", "  #craete\n").replace("method: POST", "methd: POST"),
  );

  assert.ok(messages.includes("Unknown tag '@auht'. Did you mean '@auth'?"), messages.join("\n"));
  assert.ok(messages.includes("Unknown macro '#craete'. Did you mean '#create'?"), messages.join("\n"));
  assert.ok(messages.includes("@api is missing required field 'method'. Is 'methd' meant to be 'method'?"), messages.join("\n"));
  assert.equal(messages.length, 3, `one message per mistake, no follow-on noise:\n${messages.join("\n")}`);
});

test("a macro that cannot expand is reported once", () => {
  const messages = messagesAfter((s) => s.replace("  #create\n", "  #create(extra)\n"));

  assert.deepEqual(messages, ["Macro '#create' expects 0 argument(s), got 1"]);
});

test("an unknown name with nothing close says how to fix it", () => {
  const messages = messagesAfter((s) => s.replace("  #create\n", "  @bogus_tag {}\n  #create\n"));

  assert.ok(
    messages.includes("Unknown tag '@bogus_tag'. Import the package that defines it, or check the spelling."),
    messages.join("\n"),
  );
});
