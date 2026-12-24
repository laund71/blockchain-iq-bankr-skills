// Minimal EIP-712 / EIP-3009 signing for the x402 "exact" scheme on EVM chains.
// Only dependency: @noble (audited, small) for keccak-256 and secp256k1.
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { keccak_256 } from "@noble/hashes/sha3.js";

const enc = new TextEncoder();

export function bytesToHex(bytes) {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return "0x" + s;
}

export function hexToBytes(hex) {
  const h = hex.startsWith("0x") || hex.startsWith("0X") ? hex.slice(2) : hex;
  if (h.length % 2 !== 0 || /[^0-9a-fA-F]/.test(h)) throw new Error("invalid hex");
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function concat(...parts) {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const keccak = (bytes) => keccak_256(bytes);
const keccakText = (text) => keccak(enc.encode(text));

function word(bytes) {
  if (bytes.length > 32) throw new Error("word too long");
  const out = new Uint8Array(32);
  out.set(bytes, 32 - bytes.length);
  return out;
}

function uintWord(value) {
  let v = BigInt(value);
  if (v < 0n) throw new Error("negative uint");
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0 && v > 0n; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  if (v > 0n) throw new Error("uint overflow");
  return out;
}

function addressWord(address) {
  const b = hexToBytes(address);
  if (b.length !== 20) throw new Error(`invalid address: ${address}`);
  return word(b);
}

function bytes32Word(hex) {
  const b = hexToBytes(hex);
  if (b.length !== 32) throw new Error("bytes32 must be 32 bytes");
  return b;
}

/** EIP-55 checksummed address. */
export function toChecksumAddress(address) {
  const lower = address.toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{40}$/.test(lower)) throw new Error(`invalid address: ${address}`);
  const hash = bytesToHex(keccakText(lower)).slice(2);
  let out = "0x";
  for (let i = 0; i < 40; i++) out += parseInt(hash[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
  return out;
}

export function normalizePrivateKey(key) {
  if (typeof key !== "string") throw new Error("private key must be a hex string");
  const bytes = hexToBytes(key.trim());
  if (bytes.length !== 32) throw new Error("private key must be 32 bytes (64 hex chars)");
  return bytes;
}

export function addressFromPrivateKey(privateKey) {
  const pub = secp256k1.getPublicKey(normalizePrivateKey(privateKey), false); // 0x04 || x || y
  const hash = keccak(pub.slice(1));
  return toChecksumAddress(bytesToHex(hash.slice(12)));
}

const DOMAIN_TYPEHASH = keccakText("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
const TRANSFER_TYPEHASH = keccakText(
  "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)",
);

export function hashDomain({ name, version, chainId, verifyingContract }) {
  return keccak(concat(DOMAIN_TYPEHASH, keccakText(name), keccakText(version), uintWord(chainId), addressWord(verifyingContract)));
}

export function hashTransferWithAuthorization(a) {
  return keccak(
    concat(
      TRANSFER_TYPEHASH,
      addressWord(a.from),
      addressWord(a.to),
      uintWord(a.value),
      uintWord(a.validAfter),
      uintWord(a.validBefore),
      bytes32Word(a.nonce),
    ),
  );
}

export function eip712Digest(domain, authorization) {
  return keccak(concat(Uint8Array.of(0x19, 0x01), hashDomain(domain), hashTransferWithAuthorization(authorization)));
}

/** Signs EIP-3009 TransferWithAuthorization; returns a 65-byte 0x r||s||v signature (v = 27/28). */
export function signTransferWithAuthorization(privateKey, domain, authorization) {
  const digest = eip712Digest(domain, authorization);
  const sig = secp256k1.sign(digest, normalizePrivateKey(privateKey), { prehash: false, format: "recovered" });
  // noble's "recovered" format is recovery byte || r || s; Ethereum wants r || s || v with v = 27 or 28.
  const out = new Uint8Array(65);
  out.set(sig.slice(1, 65), 0);
  out[64] = 27 + sig[0];
  return bytesToHex(out);
}

/** Recovers the signer address from a 65-byte signature (used by tests). */
export function recoverSigner(digest, signatureHex) {
  const sig = hexToBytes(signatureHex);
  if (sig.length !== 65) throw new Error("signature must be 65 bytes");
  const rec = sig[64] >= 27 ? sig[64] - 27 : sig[64];
  const recovered = secp256k1.Signature.fromBytes(sig.slice(0, 64)).addRecoveryBit(rec).recoverPublicKey(digest);
  const pub = recovered.toBytes(false);
  return toChecksumAddress(bytesToHex(keccak(pub.slice(1)).slice(12)));
}

export function randomNonce() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return bytesToHex(b);
}
