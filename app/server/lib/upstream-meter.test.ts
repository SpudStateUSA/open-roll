import assert from "node:assert/strict";
import { test } from "node:test";
import { costOf, countUpstream, upstreamMeter, type Meter } from "./upstream-meter.ts";

test("counts upstream requests made inside a metered call, across awaits", async () => {
  const meter: Meter = { calls: 0 };
  await upstreamMeter.run(meter, async () => {
    countUpstream();
    await new Promise((resolve) => setTimeout(resolve, 1));
    await Promise.all([1, 2, 3].map(async () => countUpstream()));
  });
  assert.equal(meter.calls, 4);
  assert.equal(costOf(meter), 4);
  countUpstream(); // outside a call: no-op
  assert.equal(meter.calls, 4);
  assert.equal(costOf({ calls: 0 }), 1);
});
