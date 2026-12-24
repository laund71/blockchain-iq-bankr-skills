// Turns Blockchain IQ JSON into short, readable text. Raw JSON is always available with --json.

const pct = (v) => (v === null || v === undefined ? "n/a" : `${v > 0 ? "+" : ""}${Number(v).toFixed(2)}%`);
const usd = (v) =>
  v === null || v === undefined ? "n/a" : "$" + Number(v).toLocaleString("en-US", { maximumFractionDigits: v < 1 ? 6 : 2 });

export function formatBrief(body) {
  const d = body?.data ?? {};
  const lines = [`Blockchain IQ Market brief (as of ${d.asOf ?? "unknown"})`, ""];
  for (const c of d.coins ?? []) {
    lines.push(
      `  ${String(c.symbol ?? "").toUpperCase().padEnd(5)} ${usd(c.price).padStart(12)}   24h ${pct(c.change24h).padStart(8)}   7d ${pct(c.change7d).padStart(8)}   30d ${pct(c.change30d).padStart(8)}   rank ${c.marketCapRank ?? "n/a"}`,
    );
  }
  lines.push("", `Events in the next 48h (${body?.eventCount ?? (d.events ?? []).length}):`);
  if ((d.events ?? []).length === 0) lines.push("  none scheduled");
  for (const e of d.events ?? []) lines.push(`  ${e.date} ${e.time ?? "--:--"} ET  [${e.category ?? ""}] ${e.title} (importance ${e.importance ?? "?"})`);
  lines.push("", `Risk flags (${body?.flagCount ?? (d.flags ?? []).length}):`);
  if ((d.flags ?? []).length === 0) lines.push("  none");
  for (const f of d.flags ?? []) lines.push(`  - ${f}`);
  lines.push("", body?.disclaimer ?? "Market data and analysis, not investment advice.");
  return lines.join("\n");
}

export function formatEventRisk(body) {
  const d = body?.data ?? {};
  const events = d.events ?? [];
  const lines = [`Blockchain IQ Event risk: ${events.length} events from ${d.from ?? "?"} over ${d.days ?? "?"} days (${d.highImportance ?? 0} high importance)`, ""];
  for (const e of events) {
    lines.push(`  ${e.date} ${(e.time ?? "--:--").padEnd(5)} ET  imp ${e.importance ?? "?"}  [${e.category ?? ""}] ${e.title}${e.firm === false ? " (tentative)" : ""}`);
  }
  return lines.join("\n");
}

export function formatNetwork(body) {
  const d = body?.data ?? {};
  const lines = [`Blockchain IQ Network activity: ${d.title ?? d.chain ?? ""}`, ""];
  for (const m of d.metrics ?? []) {
    lines.push(`  ${m.title}: ${m.latest?.v ?? "n/a"} ${m.unit ?? ""} (prior ${m.prior?.v ?? "n/a"}, 7d ${pct(m.change7dPct)})`);
  }
  const reads = Object.entries(d.analystReads ?? {});
  if (reads.length) {
    lines.push("", "Analyst reads:");
    for (const [k, v] of reads) lines.push(`  - ${k}: ${v}`);
  }
  return lines.join("\n");
}

export function formatSample(body) {
  const d = body?.data ?? {};
  return [
    `Blockchain IQ free sample: ${d.title ?? "Bitcoin Network"} for ${d.asOf ?? "?"}`,
    `  transactions:     ${d.transactions?.value ?? "n/a"}`,
    `  active addresses: ${d.activeAddresses?.value ?? "n/a"}`,
    `  fees:             ${d.fees?.value ?? "n/a"} ${d.fees?.unit ?? ""}`,
  ].join("\n");
}

export function formatCatalog(body) {
  const rows = body?.data ?? [];
  const lines = [`Blockchain IQ x402 catalog: ${rows.length} resources`, ""];
  for (const r of rows) lines.push(`  ${String(r.price).padStart(7)}  ${r.method.padEnd(4)} ${r.path.padEnd(52)} ${r.title}`);
  return lines.join("\n");
}
