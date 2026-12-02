const DEFAULT_BASE_URL = "https://api.dify.ai/v1";

export function getDifyConfig() {
  const apiKey = process.env.DIFY_API_KEY;
  if (!apiKey) throw new Error("服务端缺少 DIFY_API_KEY 环境变量。");
  return {
    apiKey,
    baseUrl: (process.env.DIFY_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, ""),
  };
}

export async function difyFetch(path: string, init: RequestInit = {}) {
  const { apiKey, baseUrl } = getDifyConfig();
  return fetch(`${baseUrl}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...init.headers,
    },
  });
}

export async function readDifyError(response: Response) {
  const body = await response.text();
  try {
    const parsed = JSON.parse(body) as { message?: string; code?: string };
    return parsed.message || parsed.code || `Dify 请求失败（${response.status}）`;
  } catch {
    return body || `Dify 请求失败（${response.status}）`;
  }
}

export type ResultImage = {
  url: string;
  downloadUrl: string;
  name: string;
};

function looksLikeImageUrl(value: string) {
  return /^https?:\/\//i.test(value) && (/\.(png|jpe?g|webp|gif|avif)(\?|#|$)/i.test(value) || /\/files\//i.test(value));
}

function directDownloadUrl(url: string, name: string) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "upload.dify.ai" && parsed.pathname.startsWith("/files/tools/")) {
      return `/api/download?url=${encodeURIComponent(url)}&name=${encodeURIComponent(name)}`;
    }
  } catch {
    // Keep the original URL when it is not a valid absolute URL.
  }
  return url;
}

export function collectImages(value: unknown, target = new Map<string, ResultImage>()) {
  if (!value) return target;
  if (typeof value === "string") {
    const markdownUrls = [...value.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g)].map((match) => match[1]);
    const plainUrls = value.match(/https?:\/\/[^\s)\]"']+/g) || [];
    for (const url of [...markdownUrls, ...plainUrls]) {
      if (looksLikeImageUrl(url)) {
        const name = `生成图-${target.size + 1}.jpg`;
        target.set(url, { url, downloadUrl: directDownloadUrl(url, name), name });
      }
    }
    return target;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectImages(item, target);
    return target;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const belongsTo = typeof record.belongs_to === "string" ? record.belongs_to : "";
    const transferMethod = typeof record.transfer_method === "string" ? record.transfer_method : "";
    const mime = typeof record.mime_type === "string" ? record.mime_type : "";
    const type = typeof record.type === "string" ? record.type : "";
    const id = typeof record.id === "string" ? record.id : typeof record.file_id === "string" ? record.file_id : "";
    const url = typeof record.url === "string" ? record.url : typeof record.source_url === "string" ? record.source_url : "";
    const filename = typeof record.filename === "string" ? record.filename : typeof record.name === "string" ? record.name : "";
    const isImage = mime.startsWith("image/") || type === "image" || (url && looksLikeImageUrl(url));

    if (belongsTo !== "user" && isImage && url && transferMethod === "tool_file") {
      const name = filename || `生成图-${target.size + 1}.jpg`;
      target.set(url, { url, downloadUrl: directDownloadUrl(url, name), name });
    } else if (belongsTo !== "user" && isImage && id) {
      const proxyUrl = `/api/files/${encodeURIComponent(id)}`;
      target.set(id, {
        url: proxyUrl,
        downloadUrl: `${proxyUrl}?download=1`,
        name: filename || `生成图-${target.size + 1}.jpg`,
      });
    } else if (belongsTo !== "user" && isImage && url) {
      const name = filename || `生成图-${target.size + 1}.jpg`;
      target.set(url, { url, downloadUrl: directDownloadUrl(url, name), name });
    }

    for (const nested of Object.values(record)) collectImages(nested, target);
  }
  return target;
}
