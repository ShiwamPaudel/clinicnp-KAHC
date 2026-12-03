/**
 * Signatures cropped to their ink (owner, 2083-08-17): a photo that is half
 * white paper printed visibly smaller than the other signature.
 */
import { describe, it, expect } from "vitest";
import { inkBox, worthTrimming } from "@/lib/signature-trim";

/** A white RGBA image with black pixels where `ink(x, y)` says. */
function image(width: number, height: number, ink: (x: number, y: number) => boolean, alpha = 255): number[] {
  const data: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = ink(x, y) ? 0 : 255;
      data.push(v, v, v, alpha);
    }
  }
  return data;
}

describe("the ink in a signature image", () => {
  it("is boxed tightly, with a small border, inside the image", () => {
    // 100 x 100, ink only in rows 40..59 and columns 10..89
    const box = inkBox(image(100, 100, (x, y) => x >= 10 && x <= 89 && y >= 40 && y <= 59), 100, 100, 0);
    expect(box).toEqual({ left: 10, top: 40, right: 90, bottom: 60 });
    const padded = inkBox(image(100, 100, (x, y) => x >= 10 && x <= 89 && y >= 40 && y <= 59), 100, 100, 0.05);
    // 5% of the longer side of the ink (80) is 4
    expect(padded).toEqual({ left: 6, top: 36, right: 94, bottom: 64 });
    // a border never leaves the image
    const edge = inkBox(image(50, 50, (x) => x < 3), 50, 50, 0.5);
    expect(edge).toEqual({ left: 0, top: 0, right: 28, bottom: 50 });
  });

  it("ignores light paper texture and see-through pixels", () => {
    const grey = image(10, 10, () => false).map((v, i) => (i % 4 === 3 ? v : 230));
    expect(inkBox(grey, 10, 10)).toBeNull();
    expect(inkBox(image(10, 10, () => true, 0), 10, 10)).toBeNull();
  });

  it("is worth cropping only when the paper around it is more than a sliver", () => {
    expect(worthTrimming({ left: 0, top: 0, right: 100, bottom: 98 }, 100, 100)).toBe(false);
    // like the half-white photo: ink in 53% of the height
    expect(worthTrimming({ left: 18, top: 118, right: 679, bottom: 441 }, 691, 606)).toBe(true);
  });
});
