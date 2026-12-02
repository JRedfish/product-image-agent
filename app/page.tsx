"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { compressImage } from "@/lib/compress-image";

const ratios = ["1:1", "3:4", "4:3", "2:3", "3:2", "16:9", "9:16"];
const scenes = ["两种都要", "纯商品展示场景", "人机交互场景"];

type ResultImage = { url: string; downloadUrl: string; name: string };
type Status = { progress: number; title: string; detail: string };

const initialStatus: Status = { progress: 0, title: "等待生成", detail: "上传一张商品图开始" };

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function Icon({ name }: { name: "upload" | "spark" | "download" | "close" | "check" | "image" }) {
  const paths = {
    upload: <><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 20h14"/></>,
    spark: <><path d="m12 3 1.4 4.1L17.5 8.5l-4.1 1.4L12 14l-1.4-4.1-4.1-1.4 4.1-1.4L12 3Z"/><path d="m19 15 .7 2.3L22 18l-2.3.7L19 21l-.7-2.3L16 18l2.3-.7L19 15Z"/></>,
    download: <><path d="M12 4v11"/><path d="m8 11 4 4 4-4"/><path d="M5 20h14"/></>,
    close: <><path d="m7 7 10 10"/><path d="M17 7 7 17"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    image: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m3 16 5-5 4 4 3-3 6 6"/><path d="M16 8h.01"/></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [ratio, setRatio] = useState("1:1");
  const [scene, setScene] = useState(scenes[0]);
  const [count, setCount] = useState(2);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [compressProgress, setCompressProgress] = useState(0);
  const [status, setStatus] = useState<Status>(initialStatus);
  const [results, setResults] = useState<ResultImage[]>([]);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState<{ preview: string; ratio: string; scene: string; count: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const chatEnd = useRef<HTMLDivElement>(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => { if (submitted || busy) chatEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [submitted, busy, results.length, status.title]);

  const selectFile = useCallback(async (selected?: File) => {
    if (!selected) return;
    if (!selected.type.startsWith("image/") && !/\.(heic|heif)$/i.test(selected.name)) {
      setError("请选择 JPG、PNG、WebP 或 HEIC 图片。");
      return;
    }
    setError("");
    setCompressing(true);
    setCompressProgress(0);
    try {
      const compressed = await compressImage(selected, setCompressProgress);
      if (preview) URL.revokeObjectURL(preview);
      setFile(compressed);
      setPreview(URL.createObjectURL(compressed));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "图片压缩失败。");
    } finally {
      setCompressing(false);
    }
  }, [preview]);

  const userId = useMemo(() => {
    if (typeof window === "undefined") return "web-user";
    const stored = localStorage.getItem("product-agent-user");
    if (stored) return stored;
    const created = `web-${crypto.randomUUID()}`;
    localStorage.setItem("product-agent-user", created);
    return created;
  }, []);

  async function generate() {
    if (!file || !preview) {
      setError("请先上传一张商品图。");
      return;
    }
    setBusy(true);
    setError("");
    setResults([]);
    setStatus({ progress: 6, title: "已压缩图片", detail: `${formatBytes(file.size)}，准备上传` });
    setSubmitted({ preview, ratio, scene, count });

    const body = new FormData();
    body.set("image", file);
    body.set("ratio", ratio);
    body.set("scene", scene);
    body.set("count", String(count));
    body.set("user", userId);

    try {
      const response = await fetch("/api/generate", { method: "POST", body });
      if (!response.ok || !response.body) {
        const payload = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(payload.error || "生成请求失败。");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
        const rows = buffer.split("\n");
        buffer = rows.pop() || "";
        for (const row of rows) {
          if (!row.trim()) continue;
          const event = JSON.parse(row) as { type: string; message?: string; images?: ResultImage[] } & Partial<Status>;
          if (event.type === "status") setStatus({ progress: event.progress || 0, title: event.title || "正在生成", detail: event.detail || "" });
          if (event.type === "result") {
            const images = event.images || [];
            setResults(images);
            setStatus({
              progress: 100,
              title: images.length ? `已生成 ${images.length} 张图片` : "Dify 已完成",
              detail: images.length ? "点开图片查看，或直接下载" : "未在返回结果中识别到图片文件",
            });
          }
          if (event.type === "error") throw new Error(event.message || "生成失败。");
        }
        if (done) break;
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "生成失败，请重试。");
      setStatus({ progress: 0, title: "生成中断", detail: "调整选项后可以重新生成" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="skip-link" href="#composer">跳到生成设置</a>
        <div className="brand" aria-label="商品图 Agent 首页">
          <span className="brand-mark"><Icon name="spark" /></span>
          <span>商品图 Agent</span>
        </div>
        <div className="service-state"><span />Dify 已连接</div>
      </header>

      <main className="workspace">
        <aside className="composer" id="composer" aria-label="生成设置">
          <div className="composer-head">
            <p className="eyebrow">新建一次生成</p>
            <h1>把商品照变成场景图</h1>
            <p>上传一张清晰照片，平均需要 1–2 分钟。</p>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="product-image">商品图</label>
            {preview ? (
              <div className="upload-preview">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={preview} alt="已上传的商品" />
                <div className="preview-meta"><span>{file?.name}</span><span>{file ? formatBytes(file.size) : ""}</span></div>
                <button className="icon-button" type="button" aria-label="移除商品图" onClick={() => { if (preview) URL.revokeObjectURL(preview); setFile(null); setPreview(""); }} disabled={busy}><Icon name="close" /></button>
              </div>
            ) : (
              <button
                className={`upload-zone ${dragging ? "is-dragging" : ""}`}
                type="button"
                onClick={() => fileInput.current?.click()}
                onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => { event.preventDefault(); setDragging(false); void selectFile(event.dataTransfer.files[0]); }}
              >
                <span className="upload-icon"><Icon name="upload" /></span>
                <strong>{compressing ? `正在压缩 ${compressProgress}%` : "点击或拖入照片"}</strong>
                <span>JPG、PNG、WebP、HEIC · 自动压缩到 3 MB</span>
              </button>
            )}
            <input ref={fileInput} id="product-image" className="visually-hidden" type="file" accept="image/*,.heic,.heif" onChange={(event) => void selectFile(event.target.files?.[0])} />
          </div>

          <fieldset className="field-group">
            <legend className="field-label">尺寸</legend>
            <div className="choice-grid choice-grid--ratio">
              {ratios.map((item) => <button key={item} type="button" className={ratio === item ? "is-selected" : ""} onClick={() => setRatio(item)} disabled={busy} aria-pressed={ratio === item}>{item}</button>)}
            </div>
          </fieldset>

          <fieldset className="field-group">
            <legend className="field-label">场景类型</legend>
            <div className="scene-list">
              {scenes.map((item) => <label key={item} className={scene === item ? "is-selected" : ""}><input type="radio" name="scene" value={item} checked={scene === item} onChange={() => setScene(item)} disabled={busy} /><span>{item}</span><i>{scene === item && <Icon name="check" />}</i></label>)}
            </div>
          </fieldset>

          <fieldset className="field-group count-row">
            <legend className="field-label">生成数量</legend>
            <div className="count-control">
              {[1, 2, 3, 4].map((item) => <button key={item} type="button" className={count === item ? "is-selected" : ""} onClick={() => setCount(item)} disabled={busy} aria-pressed={count === item}>{item}</button>)}
            </div>
          </fieldset>

          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="generate-button" type="button" onClick={() => void generate()} disabled={busy || compressing}>
            {busy ? <span className="spinner" /> : <Icon name="spark" />}
            {busy ? "正在生成" : "生成商品图"}
          </button>
        </aside>

        <section className="chat" aria-label="生成对话" aria-live="polite">
          <div className="chat-inner">
            <div className="assistant-message welcome-message">
              <div className="agent-avatar"><Icon name="spark" /></div>
              <div className="message-body">
                <div className="message-meta"><strong>商品图 Agent</strong><span>现在</span></div>
                <p>发给我一张商品照。我会保留商品主体，按你选的比例和场景生成一组可下载的图片。</p>
                <div className="capability-row"><span>尺寸适配</span><span>场景生成</span><span>最多 4 张</span></div>
              </div>
            </div>

            {submitted && (
              <div className="user-message">
                <div className="user-card">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={submitted.preview} alt="本次生成的商品原图" />
                  <div><strong>生成 {submitted.count} 张商品图</strong><p>{submitted.ratio} · {submitted.scene}</p></div>
                </div>
              </div>
            )}

            {submitted && (
              <div className="assistant-message progress-message">
                <div className="agent-avatar"><Icon name="spark" /></div>
                <div className="message-body">
                  <div className="message-meta"><strong>{status.title}</strong><span>{status.progress}%</span></div>
                  <p>{status.detail}</p>
                  <div className="progress-track"><span style={{ width: `${status.progress}%` }} /></div>
                  <ol className="step-list">
                    {[{ at: 6, label: "压缩图片" }, { at: 18, label: "上传到 Dify" }, { at: 36, label: "分析商品" }, { at: 60, label: "生成场景" }, { at: 92, label: "整理结果" }].map((step) => (
                      <li key={step.label} className={status.progress >= step.at ? "is-done" : ""}><span>{status.progress >= step.at ? <Icon name="check" /> : ""}</span>{step.label}</li>
                    ))}
                  </ol>
                </div>
              </div>
            )}

            {results.length > 0 && (
              <div className="result-block">
                <div className="result-head"><div><h2>生成结果</h2><p>{results.length} 张图片已准备好</p></div><Icon name="image" /></div>
                <div className={`image-wall image-wall--${Math.min(results.length, 4)}`}>
                  {results.map((image, index) => (
                    <figure key={`${image.url}-${index}`}>
                      <a href={image.url} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={image.url} alt={`生成的商品图 ${index + 1}`} />
                      </a>
                      <a className="download-button" href={image.downloadUrl} download={image.name}><Icon name="download" /><span>下载第 {index + 1} 张</span></a>
                    </figure>
                  ))}
                </div>
              </div>
            )}
            <div ref={chatEnd} />
          </div>
        </section>
      </main>
    </div>
  );
}
