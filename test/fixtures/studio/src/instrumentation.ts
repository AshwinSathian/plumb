// Server errors Next.js catches are reported to the error tracker, with request bodies and headers left out.
export async function onRequestError(err: unknown, request: { path: string; method: string }) {
  await fetch(process.env.ERROR_INGEST_URL ?? "https://errors.example.com/ingest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: (err as Error).message, stack: (err as Error).stack, path: request.path, method: request.method }),
    signal: AbortSignal.timeout(2000),
  });
}
