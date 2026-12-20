import { mkdtempSync, cpSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FIX = join(ROOT, "test", "fixtures");
// A private copy of a fixture, so tests that write .plumb/ never share state.
export function copy(name, t) {
  const dir = mkdtempSync(join(tmpdir(), `plumb-test-${name}-`));
  cpSync(join(FIX, name), dir, { recursive: true, filter: (s) => !/[/\\]\.plumb([/\\]|$)/.test(s) });
  t?.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
