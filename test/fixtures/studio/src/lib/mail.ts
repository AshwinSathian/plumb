import "server-only";

// Sends one email through Resend. The job id is the idempotency key, so a retried job sends once.
export async function sendInviteEmail(to: string, inviteId: number, key: string): Promise<void> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify({ from: "studio@example.com", to, subject: "You're invited", text: `Accept invite ${inviteId} at https://studio.example.com/invites/${inviteId}` }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`resend ${res.status}`);
}
