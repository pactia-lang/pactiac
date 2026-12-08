import assert from "node:assert/strict";
import { test } from "node:test";
import { Provenance } from "../domain/provenance.js";
import { countIrProvenance } from "./provenance-report.js";

test("countIrProvenance counts facts in slices and skips the workspace bundle", () => {
  const product = {
    product: {
      name: "Fleet",
      body: [
        { kind: "prose", text: "a", provenance: "GUIDANCE" },
        { tag: "stack", provenance: "Pactia", nested: { provenance: "MACRO" } },
      ],
    },
  };
  const files = new Map<string, string>([
    ["product.json", JSON.stringify(product)],
    ["workspace.json", JSON.stringify({ product })],
    ["context.index.yaml", "provenance: GUIDANCE"],
  ]);

  const counts = countIrProvenance(files);

  assert.equal(counts.get(Provenance.Guidance), 1);
  assert.equal(counts.get(Provenance.Pactia), 1);
  assert.equal(counts.get(Provenance.Macro), 1);
  assert.equal(counts.get(Provenance.Package), undefined);
});
