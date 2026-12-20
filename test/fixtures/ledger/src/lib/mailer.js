import { config } from "./config.js";

const MAIL_API = "https://api.mail.example.com/v1/messages";

// Sends one message. The outbox passes its row id as the idempotency key, so a retry after a timeout
// cannot send the same message twice.
export async function deliver({ to, subject, text, key }) {
  const res = await fetch(MAIL_API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.mailApiKey}`, "Idempotency-Key": key },
    body: JSON.stringify({ to, subject, text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`mail api ${res.status}`);
}
