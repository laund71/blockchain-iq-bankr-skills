import test from "node:test";
import assert from "node:assert/strict";
import {
  addressFromPrivateKey,
  eip712Digest,
  recoverSigner,
  signTransferWithAuthorization,
  toChecksumAddress,
} from "../src/eip712.mjs";

// Well-known throwaway test key (0x11..11). Never funded for this project.
const TEST_KEY = "0x" + "11".repeat(32);

test("EIP-55 checksum matches known vectors", () => {
  assert.equal(toChecksumAddress("0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed"), "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed");
  assert.equal(toChecksumAddress("0xfb6916095ca1df60bb79ce92ce3ea74c37c5d359"), "0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359");
  assert.equal(toChecksumAddress("0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"), "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
});

test("derives the address for the test key", () => {
  assert.equal(addressFromPrivateKey(TEST_KEY), "0x19E7E376E7C213B7E7e7e46cc70A5dD086DAff2A");
});

test("EIP-3009 signature is 65 bytes, v is 27/28, and recovers to the signer", () => {
  const domain = { name: "USD Coin", version: "2", chainId: 8453, verifyingContract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" };
  const auth = {
    from: addressFromPrivateKey(TEST_KEY),
    to: "0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e",
    value: "10000",
    validAfter: "0",
    validBefore: "1798127753",
    nonce: "0xaecc8199cb36986ae81c1b0bc33b3626dfa5374c46f94a6fe730c6f9ecb2bd06",
  };
  const sig = signTransferWithAuthorization(TEST_KEY, domain, auth);
  assert.match(sig, /^0x[0-9a-f]{130}$/);
  assert.ok([27, 28].includes(parseInt(sig.slice(130), 16)));
  assert.equal(recoverSigner(eip712Digest(domain, auth), sig), auth.from);
  // Deterministic: same input, same signature (RFC 6979).
  assert.equal(signTransferWithAuthorization(TEST_KEY, domain, auth), sig);
});

test("rejects malformed private keys", () => {
  assert.throws(() => addressFromPrivateKey("0x1234"));
  assert.throws(() => addressFromPrivateKey("not hex"));
});
