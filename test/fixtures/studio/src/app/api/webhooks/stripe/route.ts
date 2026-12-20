import { stripe, WEBHOOK_SECRET } from "@/lib/stripe";
import { admin } from "@/lib/supabase";

// Stripe event types this app acts on, and the job each becomes. Everything else is acknowledged and ignored.
const KINDS: Record<string, string> = {
  "checkout.session.completed": "grant_plan",
  "customer.subscription.deleted": "revoke_plan",
};

export async function POST(request: Request) {
  const raw = await request.text();
  let event;
  try {
    event = await stripe.webhooks.constructEventAsync(raw, request.headers.get("stripe-signature") ?? "", WEBHOOK_SECRET);
  } catch {
    return Response.json({ error: { code: "bad_signature", message: "Signature check failed" } }, { status: 400 });
  }
  const kind = KINDS[event.type];
  if (!kind) return Response.json({ received: true });
  const object = event.data.object as { customer?: string; client_reference_id?: string; payment_status?: string };
  if (event.type === "checkout.session.completed" && object.payment_status !== "paid") return Response.json({ received: true });
  // The event id is the dedupe key: Stripe retries for up to three days and may deliver twice.
  const { error } = await admin.rpc("enqueue", { p_kind: kind, p_payload: { customer: object.customer, owner: object.client_reference_id }, p_dedupe: event.id });
  if (error) return Response.json({ error: { code: "unavailable", message: "Try again" } }, { status: 503, headers: { "Retry-After": "30" } });
  return Response.json({ received: true });
}
