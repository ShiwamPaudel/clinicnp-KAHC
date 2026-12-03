/**
 * signature-trim.ts — cut the empty paper from around a signature image, so
 * every signature on a report fills the same height (owner, 2083-08-17: one
 * photo was half white paper and printed visibly smaller than the other).
 *
 * `inkBox` is the arithmetic, on raw RGBA pixels; `trimSignature` runs it in
 * the browser on a data URL and gives back the cropped image (or the original
 * when there is nothing to gain or anything goes wrong).
 */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A pixel counts as ink when it is dark enough and not see-through. */
const INK_BELOW = 200;
const OPAQUE_FROM = 40;

/**
 * The smallest box (right and bottom exclusive) holding every ink pixel,
 * grown by `padFraction` of the larger side, kept inside the image. Null when
 * there is no ink at all.
 */
export function inkBox(data: Uint8ClampedArray | number[], width: number, height: number, padFraction = 0.03): Box | null {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = data[i + 3]!;
      if (a < OPAQUE_FROM) continue;
      const lum = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
      if (lum >= INK_BELOW) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return null;
  const pad = Math.round(Math.max(right - left + 1, bottom - top + 1) * padFraction);
  return {
    left: Math.max(0, left - pad),
    top: Math.max(0, top - pad),
    right: Math.min(width, right + 1 + pad),
    bottom: Math.min(height, bottom + 1 + pad),
  };
}

/** Whether cropping to `box` is worth doing: it takes off at least 5% of a side. */
export function worthTrimming(box: Box, width: number, height: number): boolean {
  return box.right - box.left < width * 0.95 || box.bottom - box.top < height * 0.95;
}

/** The signature image cropped to its ink, as a data URL; the original when not worth it or on any failure. */
export async function trimSignature(src: string): Promise<string> {
  if (!src || typeof document === "undefined") return src;
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    if (!width || !height) return src;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return src;
    ctx.drawImage(img, 0, 0);
    const box = inkBox(ctx.getImageData(0, 0, width, height).data, width, height);
    if (!box || !worthTrimming(box, width, height)) return src;
    const out = document.createElement("canvas");
    out.width = box.right - box.left;
    out.height = box.bottom - box.top;
    const octx = out.getContext("2d");
    if (!octx) return src;
    octx.drawImage(canvas, box.left, box.top, out.width, out.height, 0, 0, out.width, out.height);
    // a photo stays a JPEG (small); anything else, PNG keeps its transparency
    return /^data:image\/jpe?g/i.test(src) ? out.toDataURL("image/jpeg", 0.92) : out.toDataURL("image/png");
  } catch {
    return src;
  }
}
