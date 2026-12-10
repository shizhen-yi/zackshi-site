import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {gzipSync} from 'node:zlib';
import {chromium} from 'playwright';

const root = new URL('../', import.meta.url);
const input = 'public/textures/landscape.hdr';
const artifact = 'public/textures/landscape-pmrem-v1.bin.gz';
const HEADER_BYTES = 12;
const paths = new Map([
  ['/landscape.hdr', [input, 'application/octet-stream']],
  ['/three.module.js', ['node_modules/three/build/three.module.js', 'text/javascript']],
  ['/three.core.js', ['node_modules/three/build/three.core.js', 'text/javascript']],
  ['/HDRLoader.js', ['node_modules/three/examples/jsm/loaders/HDRLoader.js', 'text/javascript']],
]);
const html = '<script type="importmap">{"imports":{"three":"/three.module.js"}}</script>';
const server = createServer(async (request, response) => {
  try {
    if (request.url === '/') {
      response.writeHead(200, {'Content-Type':'text/html'}).end(html);
      return;
    }
    const route = paths.get(request.url);
    if (!route) {
      response.writeHead(404).end();
      return;
    }
    const [file, type] = route;
    response.writeHead(200, {'Content-Type':type}).end(await readFile(new URL(file,root)));
  } catch {
    response.end();
  }
});
const base = await new Promise((resolve,reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:'+server.address().port));
});
let browser;
try {
  browser = await chromium.launch({channel:'chrome',headless:true,args:[
    '--enable-gpu','--use-angle=metal','--no-proxy-server','--mute-audio','--disable-notifications',
  ]});
  const page=await browser.newPage();
  await page.goto(base);
  const receipt=await page.evaluate(async () => {
    const THREE=await import('/three.module.js');
    const {HDRLoader}=await import('/HDRLoader.js');
    const renderer=new THREE.WebGLRenderer({antialias:false});
    const gl=renderer.getContext();
    const debug=gl.getExtension('WEBGL_debug_renderer_info');
    const driver=debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):null;
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=.98;

    const hdr=await new HDRLoader().loadAsync('/landscape.hdr');
    hdr.mapping=THREE.EquirectangularReflectionMapping;
    const generator=new THREE.PMREMGenerator(renderer);
    const atlas=generator.fromEquirectangular(hdr);
    const {width,height}=atlas;
    const pixels=new Uint16Array(width*height*4);
    renderer.readRenderTargetPixels(atlas,0,0,width,height,pixels);
    if (!pixels.some(value=>value!==0)) throw new Error('The PMREM readback was empty');

    const baked=new THREE.DataTexture(pixels,width,height,THREE.RGBAFormat,THREE.HalfFloatType);
    baked.mapping=THREE.CubeUVReflectionMapping;
    baked.colorSpace=THREE.LinearSRGBColorSpace;
    baked.minFilter=baked.magFilter=THREE.LinearFilter;
    baked.needsUpdate=true;

    const scene=new THREE.Scene();
    scene.environmentIntensity=.26;
    scene.environmentRotation.y=1.2;
    const camera=new THREE.PerspectiveCamera(40,3,0.1,20);
    camera.position.set(0,.28,5);
    camera.lookAt(0,0,0);
    const geometry=new THREE.SphereGeometry(.7,48,24);
    const materials=[.12,.38,.77].map(roughness=>new THREE.MeshStandardMaterial({
      color:'#d3a65d',metalness:.9,roughness,
    }));
    for (const [index, material] of materials.entries()) {
      const sphere=new THREE.Mesh(geometry,material);
      sphere.position.x=(index-1)*1.63;
      scene.add(sphere);
    }
    const test=new THREE.WebGLRenderTarget(480,160);
    const read=environment=>{
      scene.environment=environment;
      renderer.setRenderTarget(test);
      renderer.render(scene,camera);
      const values=new Uint8Array(test.width*test.height*4);
      renderer.readRenderTargetPixels(test,0,0,test.width,test.height,values);
      return values;
    };
    const original=read(hdr);
    const stored=read(baked);
    let changed=0,maxDelta=0,visibleSamples=0;
    for (let i=0;i<original.length;i++) {
      const delta=Math.abs(original[i]-stored[i]);
      if (delta) changed++;
      maxDelta=Math.max(maxDelta,delta);
      if (i%4!==3&&original[i]>0) visibleSamples++;
    }
    const rgba=new Uint8Array(pixels.buffer);
    let binary='';
    for (let offset=0;offset<rgba.length;offset+=16384) {
      binary+=String.fromCharCode(...rgba.subarray(offset,offset+16384));
    }
    renderer.setRenderTarget(null);
    for (const resource of [test,geometry,...materials,baked,atlas,generator,hdr,renderer]) resource.dispose();
    return {width,height,driver,revision:THREE.REVISION,changed,maxDelta,visibleSamples,
      glError:gl.getError(),rgba:btoa(binary)};
  });
  const {rgba,...report}=receipt;
  assert.equal(report.glError,0);
  assert(report.visibleSamples>10000);
  assert(report.maxDelta<=1,'The test material differs from the source PMREM');
  const payload=Buffer.from(rgba,'base64');
  assert.equal(payload.length,report.width*report.height*8);
  const header=Buffer.alloc(HEADER_BYTES);
  header.write('PMR1',0,'ascii');
  header.writeUInt16LE(report.width,4);
  header.writeUInt16LE(report.height,6);
  header.writeUInt16LE(Number(report.revision),8);
  header.writeUInt16LE(1,10);
  const pixelCount=report.width*report.height;
  const bits=new DataView(payload.buffer,payload.byteOffset,payload.byteLength);
  const packed=Buffer.allocUnsafe(payload.length);
  // Predict from the previous row in each half-float channel, then store
  // low and high byte planes. The integer differences are reversible.
  for(let channel=0;channel<4;channel++) {
    const low=channel*pixelCount, high=(channel+4)*pixelCount;
    for(let pixel=0;pixel<pixelCount;pixel++) {
      const offset=(pixel*4+channel)*2;
      const above=pixel<report.width?0:bits.getUint16(offset-report.width*8,true);
      const difference=(bits.getUint16(offset,true)-above)&0xffff;
      packed[low+pixel]=difference&0xff;
      packed[high+pixel]=difference>>>8;
    }
  }
  const file=gzipSync(Buffer.concat([header,packed]),{level:9});
  await writeFile(new URL(artifact,root),file);
  const source=await readFile(new URL(input,root));
  console.log(JSON.stringify({...report,bytes:file.length,sourceBytes:source.length,
    sourceSHA256:createHash('sha256').update(source).digest('hex'),
    atlasSHA256:createHash('sha256').update(payload).digest('hex'),
    outputSHA256:createHash('sha256').update(file).digest('hex')},null,2));
} finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
