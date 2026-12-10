import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import ts from 'typescript';

const font = await readFile(new URL('../public/fonts/ibm-plex-sans-bold.woff2', import.meta.url));
const outline = await readFile(new URL('../world/adventure/title-wordmark-shape.json', import.meta.url), 'utf8');
const wordmark = JSON.parse(outline);
const nameSource = await readFile(new URL('../world/scenes/name.ts', import.meta.url), 'utf8');
const {outputText} = ts.transpileModule(nameSource, {
  compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext},
});
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64');
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.ADVENTURE_WORDMARK_CHROME_PATH,
  args: ['--mute-audio', '--no-proxy-server', '--disable-notifications', '--noerrdialogs'],
});
try {
  const page = await browser.newPage();
  // The stacked outline keeps its existing bundled font.
  const {horizontal, vertical} = await page.evaluate(async ({fontData, moduleUrl, wordmark}) => {
    const bytes = Uint8Array.from(atob(fontData), character => character.charCodeAt(0));
    const face = new FontFace('IBM Plex Sans', bytes, {weight: '700'});
    document.fonts.add(await face.load());
    const {loadNameFont, makeHomes} = await import(moduleUrl);
    await loadNameFont();
    if (face.status !== 'loaded' || !document.fonts.check('700 450px "IBM Plex Sans"', 'ZACK SHI')) {
      throw new Error('Bundled IBM Plex Sans Bold failed to load');
    }
    function readMask(image) {
      const {width, height, data} = image;
      const rows = [];
      let coveredPixels = 0;
      for (let y = 0; y < height; y++) {
        const row = [y];
        let x = 0;
        while (x < width) {
          while (x < width && data[(y * width + x) * 4 + 3] <= 128) x++;
          const start = x;
          while (x < width && data[(y * width + x) * 4 + 3] > 128) x++;
          if (x > start) {
            row.push(start, x - start);
            coveredPixels += x - start;
          }
        }
        if (row.length > 1) rows.push(row);
      }
      return {width, height, coveredPixels, rows};
    }

    const masks = [];
    const getImageData = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function (...args) {
      const image = getImageData.apply(this, args);
      masks.push(readMask(image));
      return image;
    };
    try { makeHomes(1); }
    finally { CanvasRenderingContext2D.prototype.getImageData = getImageData; }
    if (masks.length !== 2 || masks.some(mask => !mask.coveredPixels)) throw new Error('Missing wordmark outline');
    const [, vertical] = masks;

    // Paint the exact title paths into the wide particle frame. The camera
    // projects x and y with different extents, corrected by the baker scale.
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 900;
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    if (!ctx) throw new Error('Cannot sample title outline');
    const scale = 1560 / wordmark.width;
    const height = wordmark.height * scale;
    ctx.translate((canvas.width - wordmark.width * scale) / 2, 428 - height / 2);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#fff';
    for (const path of wordmark.paths) ctx.fill(new Path2D(path));
    const horizontal = readMask(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (!horizontal.coveredPixels) throw new Error('Missing title outline');
    return {horizontal, vertical};
  }, {fontData: font.toString('base64'), moduleUrl, wordmark});

  const asset = {desktopReferenceSha256: createHash('sha256').update(outline).digest('hex'),
    portraitFontSha256: createHash('sha256').update(font).digest('hex'), horizontal, vertical};
  // One scanline per line of JSON. Each pair after y is an x and a length.
  const text = JSON.stringify(asset, null, 2).replace(/\[\s*(\d[\d,\s]*)\]/g,
    (_, row) => '[' + row.replace(/\s/g, '') + ']');
  await writeFile(new URL('../world/adventure/wordmark-outline.json', import.meta.url), text + '\n');
} finally { await browser.close(); }
