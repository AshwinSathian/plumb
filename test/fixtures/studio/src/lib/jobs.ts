import "server-only";
import { admin } from "./supabase";
import { sendInviteEmail } from "./mail";

type Job = { id: number; kind: string; payload: Record<string, unknown> };

const HANDLERS: Record<string, (job: Job) => Promise<void>> = {
  async grant_plan(job) {
    const { error } = await admin.rpc("set_plan", { p_customer: job.payload.customer, p_owner: job.payload.owner, p_plan: "pro" });
    if (error) throw error;
  },
  async revoke_plan(job) {
    const { error } = await admin.rpc("set_plan", { p_customer: job.payload.customer, p_owner: null, p_plan: "free" });
    if (error) throw error;
  },
  async invite_email(job) {
    await sendInviteEmail(String(job.payload.to), Number(job.payload.invite), `job-${job.id}`);
  },
};

export async function runJob(job: Job): Promise<boolean> {
  const handler = HANDLERS[job.kind];
  if (!handler) return false;
  try {
    await handler(job);
    return true;
  } catch (err) {
    console.error("job failed", { id: job.id, kind: job.kind, message: (err as Error).message });
    return false;
  }
}
