const MAX_JSON_BYTES = 64 * 1024;

// Reads a JSON body with a size cap; answers 413 or 400 itself and returns null when it does.
export async function readJson(req, res, limit = MAX_JSON_BYTES) {
  const type = req.headers["content-type"] || "";
  if (!type.startsWith("application/json")) {
    res.status(415).json({ error: { code: "unsupported_media_type", message: "Send application/json" } });
    return null;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      res.status(413).json({ error: { code: "too_large", message: `Body over ${limit} bytes` } });
      return null;
    }
    chunks.push(chunk);
  }
  let value;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    res.status(400).json({ error: { code: "bad_json", message: "Body is not valid JSON" } });
    return null;
  }
  // Callers read null as "already answered", so a body of null, 0 or "" must not reach them.
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    res.status(400).json({ error: { code: "bad_json", message: "Body must be a JSON object" } });
    return null;
  }
  return value;
}

export const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));
