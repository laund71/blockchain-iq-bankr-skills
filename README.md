# Blockchain IQ x402 Bankr skills

A Bankr skills package (three skills) plus a small Node CLI that calls the [Blockchain IQ x402 API](https://www.blockchainiq.co/api/x402/v1) and pays per call in USDC on Base.

Built for the **Bankr skills package** slot of the [Blockchain IQ Happy Holidays Build Contest](https://www.blockchainiq.co/happy-holidays).

## Skills

| Skill | What it does | Paid resource |
| --- | --- | --- |
| [`biq-market-brief`](skills/biq-market-brief/SKILL.md) | BTC, ETH, SOL, XRP prices and moves, events in the next 48h, risk flags | `/api/x402/v1/brief` ($0.01) |
| [`biq-event-risk`](skills/biq-event-risk/SKILL.md) | Upcoming macro, central-bank, Treasury and crypto events | `/api/x402/v1/event-risk` ($0.05), `/api/x402/v1/calendar` ($0.03) |
| [`biq-network-check`](skills/biq-network-check/SKILL.md) | Chain activity, starting from the free Bitcoin sample | `/api/x402/v1/sample` (free), `/api/x402/v1/network/{chain}` ($0.03) |

Each skill is a `SKILL.md` with Bankr frontmatter (`name`, `description`). In Bankr, install one with:

```
install the skill at https://github.com/laund71/blockchain-iq-bankr-skills/tree/main/skills/biq-market-brief
```

The skills work two ways: with this repo's CLI, or with Bankr's built-in x402 client (`bankr x402 call <url> --max-payment 0.01`), which pays from the Bankr wallet.

## Requirements

- Node.js 20 or newer (or Bun)
- For the paid call only: a Base wallet holding at least $0.01 USDC. No ETH is needed, because the x402 facilitator submits the USDC transfer and pays the gas.

## Setup

```bash
git clone https://github.com/laund71/blockchain-iq-bankr-skills.git
cd blockchain-iq-bankr-skills
npm install        # installs @noble/curves and @noble/hashes only (about 3 MB)
```

## Try it without paying

```bash
npm run catalog               # free: every resource and its price
npm run sample                # free: Bitcoin network sample
npm run quote                 # free: shows the HTTP 402 challenge and price for /brief
node src/cli.mjs brief --dry-run   # walks the paid flow up to signing, pays nothing
npm test                      # unit tests plus live checks that never pay
npm run check                 # syntax, skill frontmatter, and secret scan
```

## Make the paid call ($0.01)

```bash
export EVM_PRIVATE_KEY=0x...   # private key of the Base wallet; never commit it
node src/cli.mjs address       # optional: confirm which wallet will pay
npm run brief                  # pays $0.01 for the Market brief
```

The output ends with the amount paid, the paying wallet, the settlement transaction hash and an explorer link, and saves the response plus receipt to `receipts/` (git-ignored):

```
Paid $0.01 USDC on Base from 0x...
Transaction: 0x...
Explorer:    https://basescan.org/tx/0x...
Saved:       receipts/<timestamp>-brief.json
```

Other paid resources cost more than the default $0.01 cap and are refused unless you raise it, for example `node src/cli.mjs events --days 7 --max-usd 0.05`.

## How the x402 payment works

```
CLI                         Blockchain IQ API                    Base
 |-- GET /api/x402/v1/brief ------>|                               |
 |<-- 402 + PAYMENT-REQUIRED ------|  (x402 v2, accepts: Base, Solana, Polygon USDC)
 |  decode challenge, pick Base USDC (eip155:8453),                |
 |  check asset is Base USDC and price <= cap                      |
 |  sign EIP-3009 transferWithAuthorization (off-chain signature)  |
 |-- GET /brief + PAYMENT-SIGNATURE -->|                           |
 |                                  |-- verify + settle ---------->|
 |<-- 200 + data + PAYMENT-RESPONSE ---|  (transaction hash)        |
```

Details:

1. The first request is unpaid. A paid resource answers **HTTP 402** with a base64 `PAYMENT-REQUIRED` header: `x402Version: 2`, the resource, and an `accepts` list.
2. The client picks the `exact` scheme on **Base** (`eip155:8453`) and checks the asset is Base USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`. It refuses to sign if the price is above the cap (default `BIQ_MAX_USD=0.01`).
3. It signs an [EIP-3009](https://eips.ethereum.org/EIPS/eip-3009) `TransferWithAuthorization` for the exact amount with EIP-712 (domain `USD Coin`, version `2`, chain 8453). This is an off-chain signature; the wallet sends no transaction itself.
4. It retries once with the `PAYMENT-SIGNATURE` header carrying the base64 x402 v2 payment payload.
5. On success the API returns the data and a `PAYMENT-RESPONSE` header with the settlement `transaction` hash.

The signature produced by this client was checked byte-for-byte against the official `@x402/evm` client for the same authorization.

## Safety and error handling

- **Spending cap:** every paid call is checked against `--max-usd` / `BIQ_MAX_USD` (default $0.01) before anything is signed.
- **Dry run:** `--dry-run` shows the price, recipient and cap without signing.
- **No secrets in the repo:** the key is read only from `EVM_PRIVATE_KEY`; `.env` and `receipts/` are git-ignored; `npm run check` scans for private keys.
- **Host lock:** the client only calls `https://www.blockchainiq.co/api/x402/v1/...`.
- **Clear failures:** missing key, price above cap, rejected payment (with the server's reason), HTTP errors, and network timeouts each produce a specific message and exit code 1. The client never retries a payment automatically.
- **Asset checks:** unexpected x402 versions, assets, recipients or transfer methods are rejected before signing.

## Project layout

```
src/cli.mjs         command line interface
src/x402.mjs        x402 v2 client: quote, cap check, payment payload, paid retry, receipt
src/eip712.mjs      EIP-712 / EIP-3009 signing with @noble
src/format.mjs      readable output for brief, events, network, sample, catalog
skills/             three Bankr skills (SKILL.md each)
test/               node:test unit tests, mocked payment flows, live unpaid checks
scripts/check.mjs   syntax, skill frontmatter and secret checks
```

## Tests

```bash
npm test
```

Covers EIP-55 checksums, address derivation, signature format and recovery, USD/atomic conversion, URL host locking, payment option validation, the payload shape, spending cap refusal, dry run, missing key, a successful mocked paid retry with receipt, and a rejected payment. The live tests call the real API for the free catalog and sample, and confirm `/brief` answers HTTP 402 with a $0.01 Base USDC challenge. No test pays.

## License

[MIT](LICENSE)

Market data and analysis from Blockchain IQ, not investment advice.
