import { requireUser, unauthorized } from "@/lib/auth";
import { admin } from "@/lib/supabase";

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;

export async function POST(request: Request) {
  const user = await requireUser(request);
  if (!user) return unauthorized();
  const body = (await request.json()) as { email?: unknown };
  if (typeof body.email !== "string" || !EMAIL.test(body.email))
    return Response.json({ error: { code: "invalid", message: "email: an address" } }, { status: 422 });
  // The invite row and its email job are written together; the cron drain sends the email.
  const { data: id, error } = await admin.rpc("create_invite", { p_owner: user.id, p_email: body.email.toLowerCase() });
  if (error) throw error;
  return Response.json({ id, status: id ? "invited" : "already_invited" }, { status: id ? 201 : 200 });
}
