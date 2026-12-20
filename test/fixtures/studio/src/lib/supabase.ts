import "server-only";
import { createClient } from "@supabase/supabase-js";
import { required } from "./env";

// Server only. The secret key bypasses row-level security, so every query here scopes by the caller itself.
export const admin = createClient(required("NEXT_PUBLIC_SUPABASE_URL"), required("SUPABASE_SECRET_KEY"), {
  auth: { persistSession: false },
});
