// Live checks against the real Blockchain IQ API. None of these pay anything.
import test from "node:test";
import assert from "node:assert/strict";
import { getFree, paidGet, quote } from "../src/x402.mjs";

test("live: catalog and free sample respond 200", async () => {
  const cat = await getFree("");
  assert.equal(cat.status, 200);
  const brief = cat.body.data.find((r) => r.id === "brief");
  assert.equal(brief.price, "$0.01");
  const sample = await getFree("sample");
  assert.equal(sample.status, 200);
  assert.equal(sample.body.data.chain, "btc");
});

test("live: /brief answers HTTP 402 with a Base USDC x402 v2 challenge for $0.01", async () => {
  const q = await quote("brief");
  assert.equal(q.status, 402);
  assert.equal(q.priceUsd, "0.01");
  assert.equal(q.base.network, "eip155:8453");
  assert.equal(q.base.asset.toLowerCase(), "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913");
  assert.equal(q.base.amountAtomic, "10000");
});

test("live: dry run of the brief signs and pays nothing", async () => {
  const r = await paidGet("brief", {}, { dryRun: true });
  assert.equal(r.dryRun, true);
  assert.equal(r.wouldPayUsd, "0.01");
});

test("live: $0.05 event-risk is refused under the default $0.01 cap", async () => {
  await assert.rejects(paidGet("event-risk", {}, { dryRun: true, maxUsd: "0.01" }), /above the spending cap/);
});
