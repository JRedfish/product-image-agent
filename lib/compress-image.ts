const MAX_BYTES = 3 * 1024 * 1024;
const MAX_EDGE = 4096;

function isHeic(file: File) {
  return /heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);
}

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("无法读取这张图片，请换一张 JPG、PNG 或 HEIC 照片。"));
    };
    image.src = url;
  });
}

function canvasBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("图片压缩失败，请重试。"))),
      "image/jpeg",
      quality,
    );
  });
}

export async function compressImage(
  original: File,
  onProgress?: (value: number) => void,
): Promise<File> {
  onProgress?.(8);
  let source: Blob = original;

  if (isHeic(original)) {
    const heic2any = (await import("heic2any")).default;
    const converted = await heic2any({ blob: original, toType: "image/jpeg", quality: 0.94 });
    source = Array.isArray(converted) ? converted[0] : converted;
  } else if (original.size <= MAX_BYTES) {
    onProgress?.(100);
    return original;
  }

  onProgress?.(24);
  const image = await loadImage(source);
  const longest = Math.max(image.naturalWidth, image.naturalHeight);
  let scale = Math.min(1, MAX_EDGE / longest);
  let quality = 0.9;
  let result: Blob | null = null;

  for (let attempt = 0; attempt < 9; attempt += 1) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("当前浏览器无法压缩图片。");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    result = await canvasBlob(canvas, quality);
    onProgress?.(30 + Math.round(((attempt + 1) / 9) * 65));

    if (result.size <= MAX_BYTES) break;
    if (quality > 0.64) quality -= 0.08;
    else scale *= 0.82;
  }

  if (!result || result.size > MAX_BYTES) {
    throw new Error("照片压缩后仍超过 3 MB，请先裁剪后重试。");
  }

  const baseName = original.name.replace(/\.[^.]+$/, "") || "product";
  onProgress?.(100);
  return new File([result], `${baseName}-compressed.jpg`, {
    type: "image/jpeg",
    lastModified: Date.now(),
  });
}
