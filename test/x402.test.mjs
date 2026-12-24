import test from "node:test";
import assert from "node:assert/strict";
import {
  atomicToUsd,
  buildUrl,
  createPaymentPayload,
  decodeBase64Json,
  encodeBase64Json,
  paidGet,
  selectBaseUsdc,
  usdToAtomic,
} from "../src/x402.mjs";

const TEST_KEY = "0x" + "11".repeat(32);

const challenge = {
  x402Version: 2,
  resource: { url: "https://www.blockchainiq.co/api/x402/v1/brief" },
  accepts: [
    { scheme: "exact", network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", amount: "10000", asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", payTo: "HJF8qQWbgwHM3yzVSnsGDupTaZ2mfpjwwyzUfgqwvZUu" },
    { scheme: "exact", network: "eip155:8453", amount: "10000", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", payTo: "0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e", maxTimeoutSeconds: 300, extra: { name: "USD Coin", version: "2" } },
  ],
};

test("USD / atomic conversions", () => {
  assert.equal(atomicToUsd("10000"), "0.01");
  assert.equal(atomicToUsd("30000"), "0.03");
  assert.equal(atomicToUsd("250000000"), "250");
  assert.equal(usdToAtomic("0.01"), 10000n);
  assert.equal(usdToAtomic("$0.05"), 50000n);
  assert.throws(() => usdToAtomic("abc"));
});

test("URL building stays on the API host and prefix", () => {
  assert.equal(buildUrl("brief"), "https://www.blockchainiq.co/api/x402/v1/brief");
  assert.equal(buildUrl(""), "https://www.blockchainiq.co/api/x402/v1");
  assert.equal(buildUrl("event-risk", { days: 3, minImportance: 2 }), "https://www.blockchainiq.co/api/x402/v1/event-risk?days=3&minImportance=2");
  assert.equal(buildUrl("/api/x402/v1/macro"), "https://www.blockchainiq.co/api/x402/v1/macro");
  assert.throws(() => buildUrl("https://evil.example/api/x402/v1/brief"));
  assert.throws(() => buildUrl("/other/path"));
  assert.throws(() => buildUrl("../secret"));
});

test("selects Base USDC and rejects bad options", () => {
  const o = selectBaseUsdc(challenge);
  assert.equal(o.network, "eip155:8453");
  assert.throws(() => selectBaseUsdc({ ...challenge, x402Version: 1 }));
  assert.throws(() => selectBaseUsdc({ ...challenge, accepts: [challenge.accepts[0]] }));
  const wrongAsset = structuredClone(challenge);
  wrongAsset.accepts[1].asset = "0x0000000000000000000000000000000000000001";
  assert.throws(() => selectBaseUsdc(wrongAsset));
});

test("payment payload has the x402 v2 shape", () => {
  const option = selectBaseUsdc(challenge);
  const p = createPaymentPayload({ paymentRequired: challenge, option, privateKey: TEST_KEY, now: 1000 });
  assert.equal(p.x402Version, 2);
  assert.equal(p.payload.authorization.from, "0x19E7E376E7C213B7E7e7e46cc70A5dD086DAff2A");
  assert.equal(p.payload.authorization.validBefore, "1300");
  assert.equal(p.payload.authorization.value, "10000");
  assert.match(p.payload.authorization.nonce, /^0x[0-9a-f]{64}$/);
  assert.deepEqual(p.accepted, option);
  assert.deepEqual(decodeBase64Json(encodeBase64Json(p)), p);
});

// Mocked network: verifies client behaviour without touching the real API.
function mockFetch(handler) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), headers: new Headers(init?.headers) });
    return handler(String(url), init, calls.length);
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}

const challengeResponse = () =>
  new Response(JSON.stringify({ error: "Payment required" }), {
    status: 402,
    headers: { "payment-required": encodeBase64Json(challenge) },
  });

test("refuses to pay above the spending cap and never retries with a signature", async () => {
  const m = mockFetch(() => challengeResponse());
  try {
    await assert.rejects(paidGet("brief", {}, { maxUsd: "0.005", privateKey: TEST_KEY }), /above the spending cap/);
    assert.equal(m.calls.length, 1);
  } finally {
    m.restore();
  }
});

test("dry run stops before signing", async () => {
  const m = mockFetch(() => challengeResponse());
  try {
    const r = await paidGet("brief", {}, { dryRun: true });
    assert.equal(r.dryRun, true);
    assert.equal(r.wouldPayUsd, "0.01");
    assert.equal(m.calls.length, 1);
  } finally {
    m.restore();
  }
});

test("missing key gives a clear error", async () => {
  const saved = process.env.EVM_PRIVATE_KEY;
  delete process.env.EVM_PRIVATE_KEY;
  const m = mockFetch(() => challengeResponse());
  try {
    await assert.rejects(paidGet("brief"), /EVM_PRIVATE_KEY is not set/);
  } finally {
    m.restore();
    if (saved !== undefined) process.env.EVM_PRIVATE_KEY = saved;
  }
});

test("successful paid retry returns data and the settlement transaction", async () => {
  const receipt = { success: true, transaction: "0xabc123", network: "eip155:8453", payer: "0x19E7E376E7C213B7E7e7e46cc70A5dD086DAff2A" };
  const m = mockFetch((url, init, n) => {
    if (n === 1) return challengeResponse();
    const h = new Headers(init.headers).get("payment-signature");
    assert.ok(h, "retry must carry PAYMENT-SIGNATURE");
    const payload = decodeBase64Json(h);
    assert.equal(payload.x402Version, 2);
    assert.equal(payload.accepted.network, "eip155:8453");
    return new Response(JSON.stringify({ data: { ok: true } }), {
      status: 200,
      headers: { "payment-response": encodeBase64Json(receipt) },
    });
  });
  try {
    const r = await paidGet("brief", {}, { privateKey: TEST_KEY });
    assert.equal(r.paid, true);
    assert.equal(r.transaction, "0xabc123");
    assert.equal(r.paidUsd, "0.01");
    assert.deepEqual(r.data, { data: { ok: true } });
    assert.equal(m.calls.length, 2);
  } finally {
    m.restore();
  }
});

test("rejected payment surfaces the server error", async () => {
  const m = mockFetch((url, init, n) =>
    n === 1
      ? challengeResponse()
      : new Response("{}", { status: 402, headers: { "payment-required": encodeBase64Json({ ...challenge, error: "insufficient_funds" }) } }),
  );
  try {
    await assert.rejects(paidGet("brief", {}, { privateKey: TEST_KEY }), /insufficient_funds/);
  } finally {
    m.restore();
  }
});
