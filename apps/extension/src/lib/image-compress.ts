const MAX_DIMENSION_PX = 1600;
const TARGET_MAX_DATA_URL_CHARS = 1_600_000; // ~1.2 MB binary, well under Vercel's 4.5 MB body cap

/**
 * Downscales and compresses an image data URL in the browser if it is large,
 * preserving visual detail while avoiding HTTP 413 payload limits on serverless APIs.
 */
export async function compressImageDataUrl(
  dataUrl: string,
  mimeType: "image/png" | "image/jpeg" | "image/webp",
): Promise<{ dataUrl: string; mimeType: "image/png" | "image/jpeg" | "image/webp" }> {
  if (dataUrl.length <= TARGET_MAX_DATA_URL_CHARS) {
    return { dataUrl, mimeType };
  }

  if (typeof Image === "undefined" || typeof document === "undefined") {
    return { dataUrl, mimeType };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not decode image for compression."));
    el.src = dataUrl;
  });

  const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(img.width || 1, img.height || 1));
  const targetWidth = Math.max(1, Math.round(img.width * scale));
  const targetHeight = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { dataUrl, mimeType };
  }
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const outMime: "image/jpeg" | "image/webp" =
    mimeType === "image/webp" ? "image/webp" : "image/jpeg";
  for (const quality of [0.86, 0.76, 0.64]) {
    const compressed = canvas.toDataURL(outMime, quality);
    if (compressed.length <= TARGET_MAX_DATA_URL_CHARS) {
      return { dataUrl: compressed, mimeType: outMime };
    }
  }

  return {
    dataUrl: canvas.toDataURL("image/jpeg", 0.55),
    mimeType: "image/jpeg",
  };
}
