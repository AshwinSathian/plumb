// Required settings fail at start, not on the first request that needs them.
export function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export const config = {
  sessionSecret: requireEnv("SESSION_SECRET"),
  webhookSecret: requireEnv("PAYMENTS_WEBHOOK_SECRET"),
  mailApiKey: requireEnv("MAIL_API_KEY"),
  databaseUrl: process.env.DATABASE_URL,
  uploadDir: process.env.UPLOAD_DIR || "./uploads",
};
