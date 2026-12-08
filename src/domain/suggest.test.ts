import assert from "node:assert/strict";
import { test } from "node:test";
import { closestName, didYouMean } from "./suggest.js";

test("suggests the single closest name within reach", () => {
  assert.equal(closestName("entiy", ["entity", "enum", "event"]), "entity");
  assert.equal(closestName("methd", ["method", "path", "summary"]), "method");
  assert.equal(closestName("auht", ["auth", "api"]), "auth", "a swapped pair is one edit");
});

test("suggests nothing when no name is close or two are equally close", () => {
  assert.equal(closestName("bogus_tag", ["api", "auth", "entity"]), undefined);
  assert.equal(closestName("ab", ["ac", "ad"]), undefined, "tie: a guess could be wrong");
  assert.equal(closestName("api", ["api"]), undefined, "an exact name needs no hint");
});

test("didYouMean adds the sigil, or falls back to the given sentence", () => {
  assert.equal(didYouMean("lst", ["list"], "#", "Check it."), ". Did you mean '#list'?");
  assert.equal(didYouMean("zzzz", ["list"], "#", "Check it."), ". Check it.");
});
