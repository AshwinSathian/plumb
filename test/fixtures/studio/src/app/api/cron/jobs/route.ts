import { admin } from "@/lib/supabase";
import { runJob } from "@/lib/jobs";

// Vercel Cron calls this path with GET every minute and sends CRON_SECRET as a bearer token.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`)
    return Response.json({ error: { code: "unauthorized", message: "Cron only" } }, { status: 401 });
  const { data: jobs, error } = await admin.from("jobs").select("id, kind, payload").eq("status", "pending").lte("run_after", new Date().toISOString()).order("id").limit(25);
  if (error) throw error;
  let done = 0;
  for (const job of jobs) {
    const ok = await runJob(job);
    const marked = await admin.rpc("finish_job", { p_id: job.id, p_ok: ok });
    if (marked.error) throw marked.error;
    if (ok) done++;
  }
  return Response.json({ ran: jobs.length, done });
}
