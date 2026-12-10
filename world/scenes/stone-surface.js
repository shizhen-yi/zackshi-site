// Optional physical rock maps. The world can render immediately from complete
// neutral fallbacks while these same-origin assets load in the background.
const ASSETS = [
  ["albedo", "/textures/rock-01/rock_01_diff_1k.jpg", [118, 112, 100, 255], true],
  ["normal", "/textures/rock-01/rock_01_nor_gl_1k.jpg", [128, 128, 255, 255], false],
  ["arm", "/textures/rock-01/rock_01_arm_1k.jpg", [255, 128, 0, 255], false],
];

function makeTexture(gl, pixel, srgb) {
  const texture = gl.createTexture();
  if (!texture) throw new Error("Unable to create stone texture");
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixel));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.generateMipmap(gl.TEXTURE_2D);
  return texture;
}

function setQuality(gl) {
  const extension = gl.getExtension("EXT_texture_filter_anisotropic") || gl.getExtension("WEBKIT_EXT_texture_filter_anisotropic") || gl.getExtension("MOZ_EXT_texture_filter_anisotropic");
  if (!extension) return;
  const limit = gl.getParameter(extension.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
  gl.texParameterf(gl.TEXTURE_2D, extension.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, Number(limit) || 1));
}

function upload(gl, texture, bitmap, srgb) {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
  gl.generateMipmap(gl.TEXTURE_2D);
  setQuality(gl);
}

export function createStoneSurface(gl) {
  const textures = new Map();
  const locations = new WeakMap();
  const controller = new AbortController();
  let destroyed = false;
  let loadedState = false;
  let fadeStart = 0;

  for (const [name, , pixel, srgb] of ASSETS) {
    const texture = makeTexture(gl, pixel, Boolean(srgb));
    textures.set(name, texture);
  }

  const ready = (async () => {
    const timeout = setTimeout(() => controller.abort(), 3000);
    const tasks = ASSETS.map(async ([name, url]) => {
      try {
        const response = await fetch(url, { signal: controller.signal, credentials: "same-origin" });
        if (!response.ok) throw new Error(`stone texture ${name} HTTP ${response.status}`);
        const bitmap = await createImageBitmap(await response.blob(), {
          imageOrientation: "flipY",
          premultiplyAlpha: "none",
          colorSpaceConversion: "none",
        });
        return [name, bitmap];
      } catch (error) {
        if (!destroyed) controller.abort();
        throw error;
      }
    });
    let results = [];
    try {
      results = await Promise.allSettled(tasks);
      const loaded = results.filter((result) => result.status === "fulfilled").map((result) => result.value);
      if (destroyed || results.some((result) => result.status === "rejected")) return false;
      for (const [name, bitmap] of loaded) {
        const asset = ASSETS.find((item) => item[0] === name);
        upload(gl, textures.get(name), bitmap, Boolean(asset?.[3]));
      }
      loadedState = true;
      fadeStart = typeof performance === "undefined" ? Date.now() : performance.now();
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timeout);
      for (const result of results) {
        if (result.status === "fulfilled") result.value[1].close();
      }
    }
  })();

  function bind(program) {
    if (destroyed) return;
    let location = locations.get(program);
    if (!location) {
      location = {
        albedo: gl.getUniformLocation(program, "stoneAlbedo"),
        normal: gl.getUniformLocation(program, "stoneNormal"),
        arm: gl.getUniformLocation(program, "stoneArm"),
        strength: gl.getUniformLocation(program, "stoneStrength"),
      };
      locations.set(program, location);
    }
    const units = [["albedo", 3], ["normal", 4], ["arm", 5]];
    for (const [name, unit] of units) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, textures.get(name));
      if (location[name]) gl.uniform1i(location[name], unit);
    }
    const now = typeof performance === "undefined" ? Date.now() : performance.now();
    const strength = loadedState ? Math.min(1, Math.max(0, (now - fadeStart) / 450)) : 0;
    if (location.strength) gl.uniform1f(location.strength, strength);
  }

  function dispose() {
    if (destroyed) return;
    destroyed = true;
    controller.abort();
    for (const texture of textures.values()) gl.deleteTexture(texture);
    textures.clear();
  }

  return { ready, get loaded() { return loadedState; }, bind, dispose };
}
