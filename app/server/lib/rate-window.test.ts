import assert from "node:assert/strict";
import { test } from "node:test";
import { clientKey, countCall, type Window } from "./rate-window.ts";

test("allows up to the limit, then denies until the window resets", () => {
  let w: Window | undefined;
  const results = [0, 1, 2, 999, 1000].map((now) => {
    const r = countCall(w, now, 3, 1000);
    w = r.window;
    return r.allowed;
  });
  assert.deepEqual(results, [true, true, true, false, true]);
  assert.deepEqual(w, { start: 1000, count: 1 });
});

test("IPv6 clients share one key per /64; IPv4 is unchanged", () => {
  assert.equal(clientKey("2a09:bac1:76c0:e5d0::3dc:3"), "2a09:bac1:76c0:e5d0::/64");
  assert.equal(clientKey("2A09:BAC1:76C0:E5D0:0:0:77:8C"), "2a09:bac1:76c0:e5d0::/64");
  assert.equal(clientKey("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(clientKey("::1"), "0:0:0:0::/64");
  assert.equal(clientKey("104.28.204.122"), "104.28.204.122");
});

test("weighted calls: a cost counts as that many units", () => {
  const a = countCall(undefined, 0, 10, 1000, 4);
  assert.deepEqual(a, { window: { start: 0, count: 4 }, allowed: true });
  const b = countCall(a.window, 1, 10, 1000, 7);
  assert.deepEqual(b, { window: { start: 0, count: 11 }, allowed: false });
  const c = countCall(b.window, 1000, 10, 1000, 2);
  assert.deepEqual(c, { window: { start: 1000, count: 2 }, allowed: true });
});
