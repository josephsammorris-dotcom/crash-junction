/* ------------------------------------------------------------------ photographed surfaces, eight to a stack (CC0, polyhaven.com) */
const PHOTO = { uPhC: { value: null }, uPhD: { value: null }, uPhoto: { value: 0 } };
const PHONE = window.matchMedia && matchMedia('(pointer: coarse)').matches;
function photoStack(size, images, srgb) { // sent to the graphics card straight from the decoded pictures, without a copy in memory
  const gl = renderer.getContext(), n = 8, T = gl.TEXTURE_2D_ARRAY, tx = gl.createTexture(), t = new THREE.DataArrayTexture(null, size, size, n), an = gl.getExtension('EXT_texture_filter_anisotropic');
  renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(T, tx); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texStorage3D(T, Math.log2(size) + 1, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, size, size, n);
  if (images) images.forEach((im, i) => gl.texSubImage3D(T, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, im));
  gl.generateMipmap(T); gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(T, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.REPEAT); if (an) gl.texParameterf(T, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(PHONE ? 6 : 16, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  const P = renderer.properties.get(t); P.__webglTexture = tx; P.__webglInit = true; renderer.state.unbindTexture(); return t;
}
PHOTO.uPhC.value = photoStack(1, null, true); PHOTO.uPhD.value = photoStack(1, null, false);
async function loadPhotos() {
  const size = PHONE ? 1024 : 2048, set = PHONE ? '1k_' : '2k_', one = async (i, k) => { const r = await fetch(new URL(`models/photo/${set}${i}_${k}.jpg`, document.baseURI)); if (!r.ok) throw new Error('photo ' + i + k); return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); };
  try { const L = [0, 1, 2, 3, 4, 5, 6, 7], [c, d] = await Promise.all(['c', 'd'].map((k) => Promise.all(L.map((i) => one(i, k))))); PHOTO.uPhC.value = photoStack(size, c, true); PHOTO.uPhD.value = photoStack(size, d, false); PHOTO.uPhoto.value = 1; for (const b of [...c, ...d]) b.close(); }
  catch (e) { console.warn('photo surfaces', e.message); }
}
