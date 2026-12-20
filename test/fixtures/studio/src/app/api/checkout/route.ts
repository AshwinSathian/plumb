import { requireUser, unauthorized } from "@/lib/auth";
import { stripe, PRICES } from "@/lib/stripe";

export async function POST(request: Request) {
  const user = await requireUser(request);
  if (!user) return unauthorized();
  const body = (await request.json()) as { plan?: string };
  const price = PRICES[String(body.plan)];
  if (!price) return Response.json({ error: { code: "invalid", message: "plan: pro_monthly or pro_yearly" } }, { status: 422 });
  const key = request.headers.get("idempotency-key");
  if (!key) return Response.json({ error: { code: "idempotency_key_required", message: "Send an Idempotency-Key header" } }, { status: 400 });
  const session = await stripe.checkout.sessions.create(
    {
      mode: "subscription",
      line_items: [{ price, quantity: 1 }],
      client_reference_id: user.id,
      customer_email: user.email,
      success_url: "https://studio.example.com/billing/thanks?session={CHECKOUT_SESSION_ID}",
      cancel_url: "https://studio.example.com/billing",
    },
    { idempotencyKey: `checkout-${user.id}-${key}` },
  );
  return Response.json({ url: session.url }, { status: 201 });
}
