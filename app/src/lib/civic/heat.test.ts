import assert from "node:assert/strict";
import { test } from "node:test";
import { contrast, heatBin, heatBreaks, inkFor } from "./heat.ts";

test("breaks split states into even groups, rounded to two digits", () => {
  const breaks = heatBreaks([1_234_000, 2_000_000, 12_340_000, 20_000_000, 123_400_000, 200_000_000], 3);
  assert.deepEqual(breaks, [12_000_000, 120_000_000]);
});

test("bins: 0 for missing, 1 at the low end, top bin at the max", () => {
  const breaks = [10, 100, 1000, 10000];
  assert.equal(heatBin(null, breaks), 0);
  assert.equal(heatBin(0, breaks), 0);
  assert.equal(heatBin(5, breaks), 1);
  assert.equal(heatBin(100, breaks), 3);
  assert.equal(heatBin(50_000, breaks), 5);
});

test("flat or empty data gives no breaks", () => {
  assert.deepEqual(heatBreaks([]), []);
  assert.deepEqual(heatBreaks([5, 5, 5, 5, 5, 5]), []);
});

test("ink always meets 4.5:1 on the cividis ends", () => {
  for (const fill of ["#00224e", "#fee838", "#7c7b78", "rgb(35, 62, 108)"]) {
    assert.ok(contrast(fill, inkFor(fill)) >= 4.5, fill);
  }
});
