---
name: biq-network-check
description: Check blockchain network activity (transactions, active addresses, fees and weekly changes) from Blockchain IQ, starting with the free Bitcoin sample and, if the user approves, the $0.03 per-chain network activity resource over x402. Use when the user asks how busy a chain is, whether on-chain activity is rising or falling, or wants to test the Blockchain IQ API without paying.
tags: [crypto, on-chain, network-activity, x402, blockchain-iq]
version: 1
metadata:
  clawdbot:
    emoji: "⛓️"
    homepage: "https://www.blockchainiq.co/api/x402/v1"
    requires:
      bins: [node]
---

# Blockchain IQ Network activity check (free sample, then $0.03 x402)

## Free first

- `GET /api/x402/v1/sample`: Bitcoin network activity for the latest single day (transactions, active addresses, fees in BTC). Free. A 503 means the figures are missing or more than 3 days old.
- `GET /api/x402/v1/free/dashboards` and `/api/x402/v1/free/dashboards/{slug}`: free dashboards.

```bash
node src/cli.mjs sample
```

## Paid: one chain's network activity ($0.03)

`GET /api/x402/v1/network/{chain}` returns each metric with latest and prior values and the 7-day change, plus analyst reads. `{chain}` is a dashboard slug such as `solana-network`, `ethereum-network`, `bitcoin-network`; symbols such as `sol`, `eth`, `btc` are also accepted.

For all networks at once use `GET /api/x402/v1/networks` ($0.10). See `references/chains.md` for the chain slugs.

```bash
node src/cli.mjs quote network/solana-network                 # free: shows HTTP 402 and $0.03
node src/cli.mjs network solana-network --dry-run --max-usd 0.03
node src/cli.mjs network solana-network --max-usd 0.03        # pays $0.03
```

With Bankr's own client:

```bash
bankr x402 call https://www.blockchainiq.co/api/x402/v1/network/solana-network --max-payment 0.03
```

Confirm the price with the user before any paid call. The default cap is $0.01, so paid network calls need `--max-usd 0.03`.

## How to present the result

For each metric give the latest value, the prior value and the 7-day change, then any analyst read. Say when a figure is missing instead of estimating. Market data, not investment advice.
