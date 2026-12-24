---
name: biq-market-brief
description: Get Blockchain IQ's $0.01 crypto Market brief over x402 (BTC, ETH, SOL and XRP prices with 24h/7d/30d moves and rank, scheduled events in the next 48 hours, and risk flags). Use when the user asks for a market brief, market snapshot, morning crypto update, "what's moving", or upcoming macro events in the next two days.
tags: [crypto, market-data, x402, blockchain-iq, research]
version: 1
metadata:
  clawdbot:
    emoji: "📰"
    homepage: "https://www.blockchainiq.co/api/x402/v1"
    requires:
      bins: [node]
---

# Blockchain IQ Market brief ($0.01 per call, x402)

One paid call returns BTC, ETH, SOL and XRP on Blockchain IQ's own BIQ Price with 24h, 7d and 30d moves and market-cap rank, the scheduled macro and crypto events in the next 48 hours, and short risk flags. Refreshed every minute. JSON, no API key.

- Endpoint: `GET https://www.blockchainiq.co/api/x402/v1/brief`
- Price: **$0.01 USDC** on Base (`eip155:8453`), Solana, or Polygon. x402 version 2.
- Catalog (free): `GET https://www.blockchainiq.co/api/x402/v1`

## Before paying

1. Check the price without paying: `node src/cli.mjs quote brief`. Expect HTTP 402 and $0.01.
2. Tell the user the price and get their OK before any paid call. Never pay more than the user approved.
3. The CLI refuses any call priced above its cap (default $0.01), so the brief is the only resource it pays unless the cap is raised.

## How to make the paid call

**Option A: this repo's CLI** (needs `EVM_PRIVATE_KEY` for a Base wallet holding USDC; no ETH needed):

```bash
npm install            # or: bun install
node src/cli.mjs brief --dry-run   # shows price and cap, pays nothing
node src/cli.mjs brief             # pays $0.01 and prints the brief, tx hash and receipt
```

**Option B: Bankr's built-in x402 client** (pays from the user's Bankr wallet, asks the user to confirm the price):

```bash
bankr x402 call https://www.blockchainiq.co/api/x402/v1/brief --max-payment 0.01
```

## How to present the result

The response is `{ asOf, coins[], events[], flags[] }` under `data`:

- `coins[]`: `symbol`, `price`, `change24h`, `change7d`, `change30d`, `marketCapRank`. A figure not available yet is `null`; say so rather than guessing.
- `events[]`: `date`, `time` (US Eastern), `title`, `category`, `importance` (1 to 3).
- `flags[]`: short risk strings.

Lead with the flags, then a one-line move summary per coin, then the 48h events. Keep it short. Always repeat that this is market data, not investment advice, and never turn it into a buy or sell instruction.

## Errors

- `402` after paying: the payment was not accepted. Check the wallet holds at least $0.01 USDC on Base. Do not retry in a loop.
- `price ... is above the spending cap`: nothing was signed. Only raise `--max-usd` if the user asked for a pricier resource.
- `5xx` or timeout: the data is temporarily unavailable. Report it; do not pay again unless the user asks.
