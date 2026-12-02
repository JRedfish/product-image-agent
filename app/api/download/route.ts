export const dynamic = "force-dynamic";
export const maxDuration = 60;

function safeFilename(value: string) {
  return value.replace(/[\r\n"\\/]/g, "-").slice(0, 120) || "product-image.png";
}

export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const rawUrl = search.get("url");
  if (!rawUrl) return Response.json({ error: "缺少图片地址。" }, { status: 400 });

  let source: URL;
  try {
    source = new URL(rawUrl);
  } catch {
    return Response.json({ error: "图片地址无效。" }, { status: 400 });
  }

  if (source.protocol !== "https:" || source.hostname !== "upload.dify.ai" || !source.pathname.startsWith("/files/tools/")) {
    return Response.json({ error: "只允许下载 Dify 生成的图片。" }, { status: 403 });
  }

  const upstream = await fetch(source, { cache: "no-store" });
  if (!upstream.ok || !upstream.body) {
    return Response.json({ error: "生成图片已过期，请重新生成。" }, { status: upstream.status || 502 });
  }

  const name = safeFilename(search.get("name") || source.pathname.split("/").pop() || "product-image.png");
  return new Response(upstream.body, {
    headers: {
      "Content-Type": upstream.headers.get("content-type") || "image/png",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, max-age=300",
    },
  });
}
