const HIDDEN = new Set(["authorization", "cookie", "password", "card_number"]);
const clean = (fields = {}) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, HIDDEN.has(k.toLowerCase()) ? "[REDACTED]" : v]));
const write = (level, msg, fields) => process.stdout.write(JSON.stringify({ level, msg, ...clean(fields), at: new Date().toISOString() }) + "\n");

export const log = {
  info: (msg, fields) => write("info", msg, fields),
  warn: (msg, fields) => write("warn", msg, fields),
  error: (msg, fields) => write("error", msg, fields),
};
