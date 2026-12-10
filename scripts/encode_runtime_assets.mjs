import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {mkdir, readFile, stat, unlink, writeFile} from 'node:fs/promises';
import path from 'node:path';

const repo = process.cwd();
const specs = [
  {
    dir: 'public/models/adventure/rock-scans/rock_face_01/textures',
    files: ['rock_face_01_diff_2k.jpg', 'rock_face_01_nor_gl_2k.jpg', 'rock_face_01_arm_2k.jpg'],
  },
  {
    dir: 'public/textures/alpine-ground',
    files: ['aerial_grass_rock_diff_2k.jpg', 'aerial_grass_rock_nor_gl_2k.jpg', 'aerial_grass_rock_arm_2k.jpg'],
  },
];

const sha256 = async file => createHash('sha256').update(await readFile(file)).digest('hex');
const report = [];
for (const spec of specs) {
  const dir = path.join(repo, spec.dir);
  await mkdir(dir, {recursive: true});
  for (const sourceName of spec.files) {
    const source = path.join(dir, sourceName);
    const suffix = sourceName.replace(/\.jpg$/, '');
    const output = path.join(dir, `${suffix}_runtime.webp`);
    const isDiffuse = sourceName.includes('_diff_');
    const inputMeta = await sharp(source).metadata();
    const pipeline = sharp(source);
    if (isDiffuse) await pipeline.webp({quality: 90, effort: 6}).toFile(output);
    else await pipeline.webp({lossless: true, effort: 6}).toFile(output);
    const sourceBytes = (await stat(source)).size;
    const outputBytes = (await stat(output)).size;
    const keepWebp = outputBytes < sourceBytes;
    if (!keepWebp) await unlink(output);
    report.push({
      directory: spec.dir,
      source: sourceName,
      sourceBytes,
      output: keepWebp ? path.basename(output) : sourceName,
      outputBytes: keepWebp ? outputBytes : sourceBytes,
      encoding: keepWebp ? (isDiffuse ? 'webp quality=90 effort=6' : 'webp lossless effort=6') : 'original jpg retained (webp larger)',
      width: inputMeta.width,
      height: inputMeta.height,
      sourceSha256: await sha256(source),
      outputSha256: await sha256(keepWebp ? output : source),
      keptWebp: keepWebp,
    });
  }
}
await writeFile('/tmp/zackshi-runtime-assets.json', `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
