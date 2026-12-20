import type { Env } from "./index";

const MAX_PHOTO = 2 * 1024 * 1024;

export async function uploadPhoto(request: Request, env: Env): Promise<Response> {
  const size = Number(request.headers.get("content-length"));
  if (!size || size > MAX_PHOTO) return Response.json({ error: { code: "too_large", message: "Photos are capped at 2 MB" } }, { status: 413 });
  const form = await request.formData();
  const file = form.get("photo");
  if (!(file instanceof File) || !file.type.startsWith("image/")) return Response.json({ error: { code: "invalid", message: "Send an image in the photo field" } }, { status: 422 });
  const key = crypto.randomUUID();
  await env.PHOTOS.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
  return Response.json({ id: key }, { status: 201 });
}
