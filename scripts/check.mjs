#!/usr/bin/env node
// Repo hygiene checks: syntax of every .mjs, Bankr skill frontmatter, and no committed secrets.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const skip = new Set(["node_modules", ".git", "receipts"]);
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
})(root);

let problems = 0;
const fail = (msg) => {
  problems++;
  console.error("FAIL " + msg);
};

for (const f of files.filter((f) => f.endsWith(".mjs"))) {
  try {
    execFileSync(process.execPath, ["--check", f], { stdio: "pipe" });
  } catch (e) {
    fail(`syntax: ${relative(root, f)}\n${e.stderr}`);
  }
}

const skillsDir = join(root, "skills");
const skills = readdirSync(skillsDir).filter((d) => statSync(join(skillsDir, d)).isDirectory());
if (skills.length < 3) fail(`Bankr slot needs at least 3 skills, found ${skills.length}`);
for (const s of skills) {
  let text;
  try {
    text = readFileSync(join(skillsDir, s, "SKILL.md"), "utf8");
  } catch {
    fail(`skills/${s}/SKILL.md missing`);
    continue;
  }
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) fail(`skills/${s}/SKILL.md has no YAML frontmatter`);
  else {
    if (!/^name:\s*\S+/m.test(m[1])) fail(`skills/${s}/SKILL.md frontmatter missing name`);
    if (!/^description:\s*\S+/m.test(m[1])) fail(`skills/${s}/SKILL.md frontmatter missing description`);
    const name = m[1].match(/^name:\s*(\S+)/m)?.[1];
    if (name && name !== s) fail(`skills/${s}/SKILL.md name "${name}" does not match its folder`);
  }
}

const secretPatterns = [
  [/\b0x[0-9a-fA-F]{64}\b/g, "64-hex private key"],
  [/\b(bk|sk)_(live_)?[A-Za-z0-9]{20,}\b/g, "API key"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/g, "PEM private key"],
];
for (const f of files) {
  const rel = relative(root, f);
  if (rel === "bun.lock" || rel === "package-lock.json") continue;
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((line, i) => {
    for (const [re, label] of secretPatterns) {
      for (const hit of line.match(re) ?? []) {
        // A 32-byte hex value is only key-like when its line talks about a key; nonces and tx hashes are public.
        if (label === "64-hex private key" && !/key|secret|priv/i.test(line)) continue;
        fail(`possible ${label} in ${rel}:${i + 1}`);
      }
    }
  });
}

for (const required of ["README.md", "LICENSE"]) {
  if (!files.some((f) => relative(root, f) === required)) fail(`${required} missing`);
}

if (problems) {
  console.error(`\n${problems} problem(s)`);
  process.exit(1);
}
console.log(`OK: ${files.length} files checked, ${skills.length} skills (${skills.join(", ")}), no secrets found`);
