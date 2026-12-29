import { getFile, fileBytes } from "@/lib/db";
import { handle, bad } from "@/lib/http";
import { quickView } from "@/lib/quick";

export const runtime = "nodejs";

/* A picture of the post a link opens, and nothing else: the file has to be one of that post's
   own pictures, so a link cannot be used to read any other file in Nexus. */
export const GET = handle(async (_req, { params }) => {
  const { token, id } = await params;
  const picture = quickView(token).pictures.find((p) => p.id === id);
  if (!picture) return bad("That picture is not part of this post", 404);
  const f = getFile(picture.file_id);
  const buf = f ? fileBytes(f.id) : null;
  if (!f || !buf) return bad("That picture is not stored in Nexus", 404);
  return new Response(new Uint8Array(buf), { headers: { "content-type": f.mime, "content-length": String(buf.length), "cache-control": "private, max-age=3600" } });
});
