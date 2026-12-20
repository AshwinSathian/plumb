import "server-only";
import { admin } from "./supabase";

export type Caller = { id: string; email: string };

// The caller from the Authorization bearer token, checked with Supabase Auth; null when it is missing or invalid.
export async function requireUser(request: Request): Promise<Caller | null> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user?.email) return null;
  return { id: data.user.id, email: data.user.email };
}

export const unauthorized = () => Response.json({ error: { code: "unauthorized", message: "Sign in first" } }, { status: 401 });
