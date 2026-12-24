---
name: biq-event-risk
description: Check scheduled market-moving events from Blockchain IQ over x402 ($0.05 event risk; $0.03 economic and crypto calendar). Use when the user asks what events, data releases, FOMC or central-bank decisions, Treasury auctions, or crypto and regulatory deadlines are coming up, or whether it is a risky time window.
tags: [crypto, macro, calendar, event-risk, x402, blockchain-iq]
version: 1
metadata:
  clawdbot:
    emoji: "📅"
    homepage: "https://www.blockchainiq.co/api/x402/v1"
    requires:
      bins: [node]
---

# Blockchain IQ Event risk and calendar (x402)

Two paid resources cover upcoming events:

| Resource | Endpoint | Price | Notes |
| --- | --- | --- | --- |
| Event risk | `GET /api/x402/v1/event-risk` | $0.05 | Next N days (default 7, up to 90). Optional `?days=` and `?minImportance=` (1, 2 or 3). |
| Economic and crypto calendar | `GET /api/x402/v1/calendar` | $0.03 | Next 90 days of US data releases, FOMC/ECB/BoJ decisions, Treasury auctions, crypto and regulatory milestones. |

Events include `date`, `time` (US Eastern), `category`, `title`, `importance` (1 to 3) and the official `source`/`sourceUrl`.

If the user only needs the next 48 hours, the $0.01 Market brief (`biq-market-brief`) already lists those events. Suggest it first when it is cheaper for the question.

## Payment rules

- These cost more than the default $0.01 cap, so the CLI refuses them unless the cap is raised on purpose.
- Confirm the price with the user before paying.

```bash
node src/cli.mjs quote event-risk                          # free: shows HTTP 402 and $0.05
node src/cli.mjs events --days 7 --min-importance 2 --dry-run --max-usd 0.05
node src/cli.mjs events --days 7 --min-importance 2 --max-usd 0.05   # pays $0.05
node src/cli.mjs get calendar --max-usd 0.03                          # pays $0.03
```

With Bankr's own client:

```bash
bankr x402 call "https://www.blockchainiq.co/api/x402/v1/event-risk?days=7&minImportance=2" --max-payment 0.05
```

## How to present the result

Group by date, soonest first. Mark importance 3 events clearly. Show times in US Eastern as returned, and mention the source when the user asks where a date comes from. Market data, not investment advice.
