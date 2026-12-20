// SARIF 2.1.0 for code scanning: one rule per check, one result per location. partialFingerprints carry
// the finding id, so a scanner that tracks results across runs matches them the way a baseline does.
const LEVEL = { Blocker: "error", Major: "error", Minor: "warning", Polish: "note" };
const text = (s, cap) => { s = String(s ?? "").replace(/[\u0000-\u001f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, " ").replace(/\[/g, "(").replace(/\]/g, ")"); return s.length > cap ? s.slice(0, cap - 1) + "…" : s; };

export function toSarif(findings, version) {
  const rules = new Map(), results = [];
  for (const f of findings) {
    if (!rules.has(f.check)) rules.set(f.check, { id: f.check, shortDescription: { text: `plumb ${f.check}` }, helpUri: `https://github.com/AshwinSathian/plumb/blob/main/docs/checks.md#${f.check.replace(".", "")}`, properties: { basis: f.basis } });
    for (const l of f.locations)
      results.push({ ruleId: f.check, ruleIndex: [...rules.keys()].indexOf(f.check), level: LEVEL[f.impact] || "warning",
        message: { text: `${f.impact} (${f.proof}): ${text(f.problem, 500)} Fix: ${text(f.fix, 300)}` },
        locations: [{ physicalLocation: { artifactLocation: { uri: l.file }, region: { startLine: l.line } } }],
        partialFingerprints: { "plumbFindingId/v1": f.id }, properties: { impact: f.impact, basis: f.basis, proof: f.proof } });
  }
  return { $schema: "https://json.schemastore.org/sarif-2.1.0.json", version: "2.1.0",
    runs: [{ tool: { driver: { name: "plumb", version, informationUri: "https://github.com/AshwinSathian/plumb", rules: [...rules.values()] } }, results }] };
}
