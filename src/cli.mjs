#!/usr/bin/env node
// Blockchain IQ x402 CLI. Run `node src/cli.mjs help`.
import { mkdirSync, writeFileSync } from "node:fs";
import { addressFromPrivateKey } from "./eip712.mjs";
import { formatBrief, formatCatalog, formatEventRisk, formatNetwork, formatSample } from "./format.mjs";
import { BiqError, getFree, paidGet, quote } from "./x402.mjs";

const HELP = `Blockchain IQ x402 client

Usage: node src/cli.mjs <command> [args] [options]

Free commands (never pay):
  catalog                         List every API resource with its price
  sample                          Free Bitcoin network sample (tests connectivity)
  quote <resource> [--days N]     Show the HTTP 402 challenge and price for a paid resource
  address                         Print the Base address for EVM_PRIVATE_KEY

Paid commands (spend USDC on Base, capped by --max-usd, default $0.01):
  brief                           $0.01  Market brief: BTC/ETH/SOL/XRP, 48h events, risk flags
  events [--days N] [--min-importance N]
                                  $0.05  Event risk calendar (needs --max-usd 0.05)
  network <chain>                 $0.03  Network activity, e.g. solana-network or sol (needs --max-usd 0.03)
  get <resource> [--param k=v]    Any catalog resource by path or id

Options:
  --dry-run          Do everything except sign: shows the price and cap, pays nothing
  --max-usd <usd>    Per-call spending cap (default: BIQ_MAX_USD or 0.01)
  --json             Print raw JSON
  --save <dir>       Also save the response and payment receipt to <dir> (default receipts/ when paying)

Environment:
  EVM_PRIVATE_KEY    Hex private key of a Base wallet holding USDC (paid commands only)
  BIQ_MAX_USD        Default spending cap
`;

function parseArgs(argv) {
  const args = [];
  const opts = { params: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") opts.json = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--max-usd") opts.maxUsd = argv[++i];
    else if (a.startsWith("--max-usd=")) opts.maxUsd = a.slice(10);
    else if (a === "--save") opts.save = argv[++i] ?? "receipts";
    else if (a === "--days") opts.params.days = argv[++i];
    else if (a === "--min-importance") opts.params.minImportance = argv[++i];
    else if (a === "--param") {
      const [k, ...rest] = String(argv[++i] ?? "").split("=");
      if (k) opts.params[k] = rest.join("=");
    } else if (a === "-h" || a === "--help") opts.help = true;
    else if (a.startsWith("--")) throw new BiqError(`unknown option: ${a}`);
    else args.push(a);
  }
  return { args, opts };
}

function output(value, text, opts) {
  console.log(opts.json ? JSON.stringify(value, null, 2) : text);
}

function saveReceipt(result, dir) {
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = `${dir}/${stamp}-${new URL(result.url).pathname.split("/").filter(Boolean).pop()}.json`;
  writeFileSync(file, JSON.stringify(result, null, 2));
  return file;
}

async function runPaid(resource, query, opts, formatter) {
  const result = await paidGet(resource, query, { dryRun: opts.dryRun, maxUsd: opts.maxUsd });
  if (result.dryRun) {
    output(result, `Dry run: ${result.url}\n  would pay $${result.wouldPayUsd} USDC on Base to ${result.payTo} (cap $${result.capUsd}). Nothing was signed or paid.`, opts);
    return;
  }
  if (!result.paid) {
    output(result, formatter ? formatter(result.data) : JSON.stringify(result.data, null, 2), opts);
    return;
  }
  const dir = opts.save ?? "receipts";
  const file = saveReceipt(result, dir);
  if (opts.json) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(formatter ? formatter(result.data) : JSON.stringify(result.data, null, 2));
    console.log("");
    console.log(`Paid $${result.paidUsd} USDC on Base from ${result.payer}`);
    console.log(`Transaction: ${result.transaction ?? "(no PAYMENT-RESPONSE header returned)"}`);
    if (result.transaction) {
      const link = result.settlement?.network?.startsWith("solana")
        ? `https://solscan.io/tx/${result.transaction}`
        : `https://basescan.org/tx/${result.transaction}`;
      console.log(`Explorer:    ${link}`);
    }
    console.log(`Saved:       ${file}`);
  }
}

async function main() {
  const { args, opts } = parseArgs(process.argv.slice(2));
  const cmd = args[0];
  if (!cmd || opts.help || cmd === "help") {
    console.log(HELP);
    return;
  }
  switch (cmd) {
    case "catalog": {
      const r = await getFree("");
      output(r.body, formatCatalog(r.body), opts);
      return;
    }
    case "sample": {
      const r = await getFree("sample");
      output(r.body, formatSample(r.body), opts);
      return;
    }
    case "quote": {
      const r = await quote(args[1] ?? "brief", opts.params);
      const text = r.paid
        ? [
            `${r.url}`,
            `  HTTP 402 Payment Required, price $${r.priceUsd}`,
            ...r.options.map((o) => `  - ${o.network.padEnd(45)} ${o.priceUsd.padStart(6)} USDC  asset ${o.asset}  payTo ${o.payTo}`),
          ].join("\n")
        : `${r.url}\n  HTTP ${r.status} (no payment required)`;
      output(r, text, opts);
      return;
    }
    case "address": {
      if (!process.env.EVM_PRIVATE_KEY) throw new BiqError("EVM_PRIVATE_KEY is not set");
      console.log(addressFromPrivateKey(process.env.EVM_PRIVATE_KEY));
      return;
    }
    case "brief":
      return runPaid("brief", {}, opts, formatBrief);
    case "events":
      return runPaid("event-risk", opts.params, opts, formatEventRisk);
    case "network": {
      if (!args[1]) throw new BiqError("usage: network <chain>, e.g. network solana-network");
      return runPaid(`network/${encodeURIComponent(args[1])}`, {}, opts, formatNetwork);
    }
    case "get": {
      if (!args[1]) throw new BiqError("usage: get <resource>");
      return runPaid(args[1], opts.params, opts, null);
    }
    default:
      throw new BiqError(`unknown command: ${cmd}\n\n${HELP}`);
  }
}

main().catch((err) => {
  if (process.argv.includes("--json")) {
    console.error(JSON.stringify({ error: err.message, status: err.status ?? null, body: err.body ?? undefined }, null, 2));
  } else {
    console.error(`Error: ${err.message}`);
  }
  process.exitCode = 1;
});
