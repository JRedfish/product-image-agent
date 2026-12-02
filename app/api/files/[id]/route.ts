import { difyFetch, readDifyError } from "@/lib/dify";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const download = new URL(request.url).searchParams.get("download") === "1";
  const response = await difyFetch(`/files/${encodeURIComponent(id)}/preview?as_attachment=${download}`);
  if (!response.ok) {
    return Response.json({ error: await readDifyError(response) }, { status: response.status });
  }

  const headers = new Headers();
  headers.set("Content-Type", response.headers.get("content-type") || "application/octet-stream");
  headers.set("Cache-Control", "private, max-age=300");
  const disposition = response.headers.get("content-disposition");
  if (disposition) headers.set("Content-Disposition", disposition);
  return new Response(response.body, { status: 200, headers });
}
