/** The same face is used for the wide and stacked particle silhouettes. */
export function loadNameFont() {
  if (typeof document === "undefined" || !document.fonts) return Promise.resolve();
  return document.fonts.load('700 450px "IBM Plex Sans"', "ZACK SHI").then(() => undefined, () => undefined);
}

/** Interleaved x/y samples retain the original row-major pixel order without
 * allocating one short-lived two-element array per filled pixel. Float64 is
 * intentional: the original arrays held JS Numbers, and the final home
 * buffer must remain the first place where values are quantized to Float32. */
function sampleWord(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): Float64Array {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Cannot sample name outlines");
  ctx.fillStyle = "#fff";
  draw(ctx);
  const alpha = ctx.getImageData(0, 0, width, height).data;
  let pointCount = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (alpha[(y * width + x) * 4 + 3] > 128) pointCount += 1;
    }
  }
  const points = new Float64Array(pointCount * 2);
  let offset = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (alpha[(y * width + x) * 4 + 3] <= 128) continue;
      points[offset++] = x / width * 2 - 1;
      points[offset++] = 1 - y / height * 2;
    }
  }
  return points;
}

/** The original gravity study uses a heavy wordmark, with a stacked ZACK / SHI
 * composition on portrait screens. IBM Plex Sans Bold is self-hosted and
 * loaded before this function runs; both homes live in one texture so the
 * shader can crossfade without resampling during resize. */
export function makeHomes(COUNT: number) {
  const horizontal = sampleWord(1600, 900, (ctx) => {
    let size = 450;
    ctx.font = `700 ${size}px "IBM Plex Sans", sans-serif`;
    const measured = ctx.measureText("ZACK SHI").width;
    size *= 1600 * 0.86 / measured;
    ctx.font = `700 ${size}px "IBM Plex Sans", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("ZACK SHI", 800, 450);
  });
  const vertical = sampleWord(900, 900, (ctx) => {
    let size = 360;
    ctx.font = `700 ${size}px "IBM Plex Sans", sans-serif`;
    const lineWidth = Math.max(ctx.measureText("ZACK").width, ctx.measureText("SHI").width);
    size *= 900 * 0.84 / lineWidth;
    ctx.font = `700 ${size}px "IBM Plex Sans", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("ZACK", 450, 450 - size * 0.52);
    ctx.fillText("SHI", 450, 450 + size * 0.52);
  });
  const home = new Float32Array(COUNT * 4);
  let seed = 61723;
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  for (let i = 0; i < COUNT; i += 1) {
    const h = Math.floor(random() * (horizontal.length / 2)) * 2;
    const v = Math.floor(random() * (vertical.length / 2)) * 2;
    const j = i * 4;
    home[j] = horizontal[h] * 8.0;
    home[j + 1] = horizontal[h + 1] * 4.5 + 0.6;
    home[j + 2] = vertical[v] * 5.2;
    home[j + 3] = vertical[v + 1] * 5.2 + 0.6;
  }
  return home;
}
