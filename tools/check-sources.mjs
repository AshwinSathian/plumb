#!/usr/bin/env node
// Every check's Source names a section that exists, and that section carries a `Verified: <date> <url>`
// line. A check whose source was never fetched does not ship.
import { loadChecks, allSections, sourcePairs } from "../lib/checks.mjs";

export function checkSources() {
  const problems = [];
  const secs = allSections();
  for (const c of loadChecks().byId.values()) {
    const pairs = sourcePairs(c.source);
    if (!pairs.length) problems.push(`${c.id}: Source names no references/<file>.md "Heading"`);
    for (const p of pairs) {
      const s = secs.find((x) => x.file === p.file && x.heading === p.heading);
      if (!s) problems.push(`${c.id}: ${p.file} has no heading "${p.heading}"`);
      else if (!/^Verified: \d{4}-\d{2}-\d{2} https?:\/\/\S+/m.test(s.text)) problems.push(`${c.id}: ${p.file} "${p.heading}" has no Verified: <date> <url> line`);
      else if (/^Unverified/m.test(s.text)) problems.push(`${c.id}: ${p.file} "${p.heading}" is marked Unverified`);
    }
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const p = checkSources();
  console.log(p.length ? p.join("\n") : `ok: ${loadChecks().byId.size} checks, every source verified`);
  process.exit(p.length ? 1 : 0);
}
