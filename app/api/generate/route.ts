import { collectImages, difyFetch, readDifyError, type ResultImage } from "@/lib/dify";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const encoder = new TextEncoder();

type StreamEvent = {
  event?: string;
  task_id?: string;
  message_id?: string;
  conversation_id?: string;
  answer?: string;
  data?: Record<string, unknown>;
  [key: string]: unknown;
};

function line(payload: unknown) {
  return encoder.encode(`${JSON.stringify(payload)}\n`);
}

function progressFor(event: string, nodeTitle = "") {
  const title = nodeTitle.toLowerCase();
  if (event === "workflow_started") return { progress: 22, title: "已启动生成流程", detail: "正在读取商品和选项" };
  if (event === "node_started") {
    if (/image|vision|analy|分析|识别/.test(title)) return { progress: 36, title: "正在分析商品", detail: nodeTitle || "识别材质、外形和画面主体" };
    if (/prompt|提示|脚本|构图/.test(title)) return { progress: 48, title: "正在设计构图", detail: nodeTitle || "组合尺寸与场景要求" };
    if (/generat|image|生成|绘图/.test(title)) return { progress: 66, title: "正在生成图片", detail: nodeTitle || "这一步通常需要 1–2 分钟" };
    return { progress: 56, title: "已进入生成节点", detail: nodeTitle || "Dify 正在处理" };
  }
  if (event === "node_finished") return { progress: 78, title: "生成节点已完成", detail: nodeTitle || "正在收集结果" };
  if (event === "workflow_finished") return { progress: 92, title: "正在整理图片", detail: "准备图片墙和下载链接" };
  return null;
}

async function getConversationImages(conversationId: string, user: string) {
  const response = await difyFetch(
    `/messages?conversation_id=${encodeURIComponent(conversationId)}&user=${encodeURIComponent(user)}&limit=20`,
  );
  if (!response.ok) return [] as ResultImage[];
  const payload = (await response.json()) as { data?: Array<{ message_files?: unknown[] }> };
  const target = new Map<string, ResultImage>();
  for (const message of payload.data || []) collectImages(message.message_files || [], target);
  return [...target.values()];
}

function parseSseFrames(buffer: string) {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const frames = normalized.split("\n\n");
  return { frames: frames.slice(0, -1), rest: frames.at(-1) || "" };
}

function parseFrame(frame: string) {
  let eventName = "message";
  const dataLines: string[] = [];
  for (const row of frame.split("\n")) {
    if (row.startsWith("event:")) eventName = row.slice(6).trim();
    if (row.startsWith("data:")) dataLines.push(row.slice(5).trimStart());
  }
  if (!dataLines.length) return null;
  try {
    const payload = JSON.parse(dataLines.join("\n")) as StreamEvent;
    if (!payload.event) payload.event = eventName;
    return payload;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const form = await request.formData();
  const image = form.get("image");
  const ratio = String(form.get("ratio") || "1:1");
  const scene = String(form.get("scene") || "两种都要");
  const count = Math.min(4, Math.max(1, Number(form.get("count") || 2)));
  const user = String(form.get("user") || `web-${crypto.randomUUID()}`);

  if (!(image instanceof File) || !image.type.startsWith("image/")) {
    return Response.json({ error: "请上传一张商品图片。" }, { status: 400 });
  }
  if (image.size > 3 * 1024 * 1024) {
    return Response.json({ error: "图片仍超过 3 MB，请重新选择。" }, { status: 413 });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const images = new Map<string, ResultImage>();
      let answer = "";
      let conversationId = "";
      let messageId = "";

      try {
        controller.enqueue(line({ type: "status", progress: 12, title: "正在上传图片", detail: "已在浏览器中压缩到 3 MB 以内" }));
        const uploadForm = new FormData();
        uploadForm.set("file", image, image.name);
        uploadForm.set("user", user);
        const uploadResponse = await difyFetch("/files/upload", { method: "POST", body: uploadForm });
        if (!uploadResponse.ok) throw new Error(await readDifyError(uploadResponse));
        const uploaded = (await uploadResponse.json()) as { id: string };

        controller.enqueue(line({ type: "status", progress: 18, title: "图片已安全上传", detail: "正在将生成要求交给 Dify" }));
        const chatResponse = await difyFetch("/chat-messages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            inputs: {
              image: { type: "image", transfer_method: "local_file", upload_file_id: uploaded.id },
              ratio,
              scene,
              count: String(count),
            },
            query: `请根据上传的商品图生成 ${count} 张图片。尺寸：${ratio}；场景：${scene}。`,
            response_mode: "streaming",
            conversation_id: "",
            user,
          }),
        });
        if (!chatResponse.ok || !chatResponse.body) throw new Error(await readDifyError(chatResponse));

        const reader = chatResponse.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
          const parsed = parseSseFrames(buffer);
          buffer = parsed.rest;

          for (const frame of parsed.frames) {
            const event = parseFrame(frame);
            if (!event) continue;
            const eventName = String(event.event || "message");
            conversationId = String(event.conversation_id || conversationId);
            messageId = String(event.message_id || messageId);
            if (typeof event.answer === "string") answer += event.answer;
            collectImages(event, images);

            const data = event.data || {};
            const nodeTitle = String(data.title || data.node_title || data.name || "");
            const progress = progressFor(eventName, nodeTitle);
            if (progress) controller.enqueue(line({ type: "status", ...progress }));

            if (eventName === "text_chunk" && typeof data.text === "string") answer += data.text;
            if (eventName === "error") throw new Error(String(data.message || data.error || "Dify 生成失败。"));
          }
          if (done) break;
        }

        if (buffer.trim()) {
          const finalEvent = parseFrame(buffer);
          if (finalEvent) collectImages(finalEvent, images);
        }

        if (conversationId) {
          const historyImages = await getConversationImages(conversationId, user);
          for (const imageItem of historyImages) images.set(imageItem.url, imageItem);
        }

        const candidates = [...images.values()];
        const unique = new Map<string, ResultImage>();
        for (const imageItem of candidates) {
          let key = imageItem.name;
          try { key = new URL(imageItem.url, "http://local").pathname.split("/").pop() || key; } catch { /* use the name */ }
          const existing = unique.get(key);
          if (!existing || imageItem.url.startsWith("http")) unique.set(key, imageItem);
        }
        const results = [...unique.values()].slice(-count);
        controller.enqueue(line({
          type: "result",
          progress: 100,
          images: results,
          answer,
          conversationId,
          messageId,
          empty: results.length === 0,
        }));
      } catch (error) {
        controller.enqueue(line({ type: "error", message: error instanceof Error ? error.message : "生成失败，请重试。" }));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
