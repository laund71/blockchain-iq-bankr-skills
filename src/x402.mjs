// x402 v2 client for the Blockchain IQ API: request -> 402 -> check price and cap ->
// sign an EIP-3009 USDC authorization on Base -> retry with PAYMENT-SIGNATURE -> read receipt.
import {
  addressFromPrivateKey,
  randomNonce,
  signTransferWithAuthorization,
  toChecksumAddress,
} from "./eip712.mjs";

export const DEFAULT_BASE_URL = "https://www.blockchainiq.co";
export const API_PREFIX = "/api/x402/v1";
export const BASE_MAINNET = "eip155:8453";
export const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const USDC_DECIMALS = 6;

export class BiqError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "BiqError";
    Object.assign(this, details);
  }
}

export function decodeBase64Json(value, label = "header") {
  let text;
  try {
    text = Buffer.from(value, "base64").toString("utf8");
  } catch {
    throw new BiqError(`${label} is not valid base64`);
  }
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new BiqError(`${label} does not decode to JSON`);
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) throw new BiqError(`${label} is not a JSON object`);
  return json;
}

export const encodeBase64Json = (obj) => Buffer.from(JSON.stringify(obj), "utf8").toString("base64");

/** Atomic USDC units (6 decimals) -> decimal USD string, e.g. "10000" -> "0.01". */
export function atomicToUsd(atomic) {
  const v = BigInt(atomic);
  const base = 10n ** BigInt(USDC_DECIMALS);
  const frac = (v % base).toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "");
  return `${v / base}${frac ? "." + frac : ""}`;
}

/** Decimal USD string -> atomic USDC units. */
export function usdToAtomic(usd) {
  const s = String(usd).trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,6})?$/.test(s)) throw new BiqError(`invalid USD amount: ${usd}`);
  const [whole, frac = ""] = s.split(".");
  return BigInt(whole) * 10n ** BigInt(USDC_DECIMALS) + BigInt(frac.padEnd(USDC_DECIMALS, "0"));
}

/** Builds an absolute URL on the API host. Accepts an id path ("brief", "network/solana-network") or a full path. */
export function buildUrl(resource, query = {}, baseUrl = process.env.BIQ_BASE_URL || DEFAULT_BASE_URL) {
  let path = String(resource).trim();
  if (/^https?:\/\//i.test(path)) {
    const u = new URL(path);
    if (u.origin !== new URL(baseUrl).origin) throw new BiqError(`refusing to call a different host: ${u.origin}`);
    path = u.pathname + u.search;
  }
  if (path === "") path = API_PREFIX;
  else if (!path.startsWith("/")) path = `${API_PREFIX}/${path.replace(/^\/+/, "")}`;
  if (!path.startsWith(API_PREFIX)) throw new BiqError(`path must be under ${API_PREFIX}: ${path}`);
  if (path.includes("..")) throw new BiqError("invalid path");
  const url = new URL(path, baseUrl);
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  return url.toString();
}

async function fetchWithTimeout(url, init = {}, timeoutMs = 30000) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const reason = err?.name === "TimeoutError" ? `timed out after ${timeoutMs} ms` : err?.cause?.code || err?.message || String(err);
    throw new BiqError(`network error calling ${url}: ${reason}`, { retryable: true });
  }
}

async function readJson(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text.slice(0, 2000) };
  }
}

/** Reads the x402 PaymentRequired object from a 402 response (PAYMENT-REQUIRED header, or a v1 JSON body). */
export function parsePaymentRequired(res, body) {
  const header = res.headers.get("payment-required");
  if (header) return decodeBase64Json(header, "PAYMENT-REQUIRED header");
  if (body && typeof body === "object" && Array.isArray(body.accepts)) return body;
  throw new BiqError("402 response did not include payment requirements");
}

/** Picks the Base mainnet USDC "exact" option and validates it before anything is signed. */
export function selectBaseUsdc(paymentRequired) {
  if (paymentRequired.x402Version !== 2) {
    throw new BiqError(`unsupported x402 version: ${paymentRequired.x402Version}`);
  }
  const accepts = Array.isArray(paymentRequired.accepts) ? paymentRequired.accepts : [];
  const option = accepts.find((a) => a.scheme === "exact" && a.network === BASE_MAINNET);
  if (!option) {
    throw new BiqError(`server does not offer USDC on Base (${BASE_MAINNET}); offered: ${accepts.map((a) => a.network).join(", ") || "none"}`);
  }
  if (String(option.asset).toLowerCase() !== BASE_USDC.toLowerCase()) {
    throw new BiqError(`unexpected asset ${option.asset}; expected Base USDC ${BASE_USDC}`);
  }
  if (!/^\d+$/.test(String(option.amount)) || BigInt(option.amount) <= 0n) throw new BiqError(`invalid amount: ${option.amount}`);
  if (!/^0x[0-9a-fA-F]{40}$/.test(String(option.payTo))) throw new BiqError(`invalid payTo: ${option.payTo}`);
  if (option.extra?.assetTransferMethod && option.extra.assetTransferMethod !== "eip3009") {
    throw new BiqError(`unsupported transfer method: ${option.extra.assetTransferMethod}`);
  }
  if (!option.extra?.name || !option.extra?.version) throw new BiqError("missing EIP-712 domain (extra.name / extra.version)");
  return option;
}

export function describeOptions(paymentRequired) {
  return (paymentRequired.accepts || []).map((a) => ({
    network: a.network,
    scheme: a.scheme,
    amountAtomic: String(a.amount),
    priceUsd: atomicToUsd(a.amount),
    asset: a.asset,
    payTo: a.payTo,
  }));
}

/** Free GET (catalog, sample, free dashboards). Never pays. */
export async function getFree(resource, query = {}) {
  const url = buildUrl(resource, query);
  const res = await fetchWithTimeout(url, { headers: { accept: "application/json" } });
  const body = await readJson(res);
  if (res.status === 402) throw new BiqError(`${url} is a paid resource; use the "get" command to pay for it`, { status: 402 });
  if (!res.ok) throw new BiqError(`HTTP ${res.status} from ${url}`, { status: res.status, body });
  return { url, status: res.status, body };
}

/**
 * Unpaid probe of a paid resource: returns the 402 challenge and decoded payment options.
 * Never signs or pays anything.
 */
export async function quote(resource, query = {}) {
  const url = buildUrl(resource, query);
  const res = await fetchWithTimeout(url, { headers: { accept: "application/json" } });
  const body = await readJson(res);
  if (res.status !== 402) {
    return { url, status: res.status, paid: false, body };
  }
  const paymentRequired = parsePaymentRequired(res, body);
  const option = selectBaseUsdc(paymentRequired);
  return {
    url,
    status: 402,
    paid: true,
    priceUsd: atomicToUsd(option.amount),
    base: { network: option.network, asset: option.asset, payTo: option.payTo, amountAtomic: String(option.amount) },
    options: describeOptions(paymentRequired),
    resource: paymentRequired.resource,
    body,
  };
}

/** Creates the x402 v2 PaymentPayload for an EIP-3009 USDC transfer on Base. */
export function createPaymentPayload({ paymentRequired, option, privateKey, now = Math.floor(Date.now() / 1000) }) {
  const from = addressFromPrivateKey(privateKey);
  const timeout = Number(option.maxTimeoutSeconds) > 0 ? Number(option.maxTimeoutSeconds) : 300;
  const authorization = {
    from,
    to: toChecksumAddress(option.payTo),
    value: String(option.amount),
    validAfter: "0",
    validBefore: String(now + timeout),
    nonce: randomNonce(),
  };
  const domain = {
    name: option.extra.name,
    version: option.extra.version,
    chainId: 8453,
    verifyingContract: toChecksumAddress(option.asset),
  };
  const signature = signTransferWithAuthorization(privateKey, domain, authorization);
  const payload = {
    x402Version: 2,
    payload: { authorization, signature },
    resource: paymentRequired.resource,
    accepted: option,
  };
  if (paymentRequired.extensions) payload.extensions = paymentRequired.extensions;
  return payload;
}

function readSettlement(res) {
  const header = res.headers.get("payment-response") || res.headers.get("x-payment-response");
  if (!header) return null;
  try {
    return decodeBase64Json(header, "PAYMENT-RESPONSE header");
  } catch {
    return { raw: header };
  }
}

/**
 * Paid GET. Flow:
 *  1. GET without payment.
 *  2. If 402, decode the challenge, pick Base USDC, and refuse if the price is above maxUsd.
 *  3. If dryRun, stop here and report what would be paid.
 *  4. Sign the authorization and retry once with PAYMENT-SIGNATURE.
 */
export async function paidGet(resource, query = {}, opts = {}) {
  const maxUsd = opts.maxUsd ?? process.env.BIQ_MAX_USD ?? "0.01";
  const url = buildUrl(resource, query);
  const first = await fetchWithTimeout(url, { headers: { accept: "application/json" } });
  const firstBody = await readJson(first);
  if (first.status !== 402) {
    if (!first.ok) throw new BiqError(`HTTP ${first.status} from ${url}`, { status: first.status, body: firstBody });
    return { url, status: first.status, paid: false, data: firstBody };
  }

  const paymentRequired = parsePaymentRequired(first, firstBody);
  const option = selectBaseUsdc(paymentRequired);
  const price = BigInt(option.amount);
  const cap = usdToAtomic(maxUsd);
  if (price > cap) {
    throw new BiqError(
      `price $${atomicToUsd(price)} is above the spending cap $${atomicToUsd(cap)}; nothing was signed. Raise the cap with --max-usd if you want this resource.`,
      { status: 402, priceUsd: atomicToUsd(price) },
    );
  }
  if (opts.dryRun) {
    return {
      url,
      status: 402,
      dryRun: true,
      wouldPayUsd: atomicToUsd(price),
      capUsd: atomicToUsd(cap),
      payTo: option.payTo,
      network: option.network,
    };
  }

  const privateKey = opts.privateKey ?? process.env.EVM_PRIVATE_KEY;
  if (!privateKey) {
    throw new BiqError("EVM_PRIVATE_KEY is not set. Export the private key of a Base wallet holding USDC, or use --dry-run.", { status: 402 });
  }
  let paymentPayload;
  try {
    paymentPayload = createPaymentPayload({ paymentRequired, option, privateKey });
  } catch (err) {
    throw new BiqError(`could not create payment: ${err.message}`);
  }

  const second = await fetchWithTimeout(url, {
    headers: { accept: "application/json", "PAYMENT-SIGNATURE": encodeBase64Json(paymentPayload) },
  });
  const secondBody = await readJson(second);
  const settlement = readSettlement(second);
  if (second.status === 402) {
    let reason = "";
    const again = second.headers.get("payment-required");
    if (again) {
      try {
        reason = decodeBase64Json(again).error || "";
      } catch {}
    }
    throw new BiqError(
      `payment was not accepted (HTTP 402)${reason ? ": " + reason : ""}. Check that the wallet holds at least $${atomicToUsd(price)} USDC on Base.`,
      { status: 402, body: secondBody, settlement },
    );
  }
  if (!second.ok) throw new BiqError(`HTTP ${second.status} after payment from ${url}`, { status: second.status, body: secondBody, settlement });
  return {
    url,
    status: second.status,
    paid: true,
    paidUsd: atomicToUsd(price),
    payer: paymentPayload.payload.authorization.from,
    transaction: settlement?.transaction ?? null,
    settlement,
    data: secondBody,
  };
}
