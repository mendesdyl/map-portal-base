// The exact pixel values of a PNG from a CORS host (browser only).
import type { Tiling } from "../../core/types";
import { tileSizeOf } from "../../services/tiling";

/** Fetch a picture and read its RGBA values, with no colour management or scaling. */
export async function fetchPixels(
  url: string,
  signal?: AbortSignal,
): Promise<{ data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }> {
  const res = await fetch(url, signal ? { signal } : {});
  if (!res.ok) throw new HttpError(res.status, await res.text().catch(() => ""));
  const bitmap = await createImageBitmap(await res.blob(), {
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  const { width, height } = bitmap;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no canvas");
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { data: ctx.getImageData(0, 0, width, height).data, width, height };
}

/** The picture as a tile of a service that cuts them like this. Of another size it is none, whatever it shows. */
export function asTile<P extends { width: number; height: number }>(picture: P, tiling: Tiling): P {
  const size = tileSizeOf(tiling);
  const { width, height } = picture;
  if (width !== size || height !== size)
    throw new Error(`a picture of ${width} by ${height}, not a map tile of ${size}`);
  return picture;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`HTTP ${status}`);
  }
}
