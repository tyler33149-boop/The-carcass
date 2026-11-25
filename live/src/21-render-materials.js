// 21-render-materials.js: CX.mat, CX.realize and CX.label (see CONTRACT.md, "CX.mat, CX.realize, CX.label").
// - CX.mat(key, w, d): physically based materials for the ground, streets, stone, glass and the rest, textured from
//   CX.tex when it is loaded and plain colours when it is not.
// - CX.realize(root, renderer): walks the scene and makes the page's own materials physically based. Lambert and Phong
//   become MeshStandardMaterial (one replacement per original, so shared stays shared). Basic, Line, Points and Sprite
//   materials are converted IN PLACE, because the page keeps references to some of them and recolours them every frame.
//   It also hands out shadows.
// - CX.label(text, sub, colour, size): wayfinding signs instead of game labels.
const CX = window.CX = window.CX || {};

// ---------------------------------------------------------------------------------------------------------------- colour
const srgbToLinear = c => c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
const lum = c => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

// Code everywhere writes colours as sRGB hex. Once a material is converted, its colour holds linear values; these
// instance-level setters keep it that way when the page recolours it later (screens, rings, chips every frame).
const SETTERS = ["set", "copy", "setHex", "setRGB", "setHSL", "setStyle", "setColorName", "setScalar"];
let setDepth = 0;
function keepLinear(color) {
  if (!color || color.__cxLinear) return;
  Object.defineProperty(color, "__cxLinear", { value: true });
  for (const k of SETTERS) {
    const f = THREE.Color.prototype[k];
    if (typeof f !== "function") continue;
    Object.defineProperty(color, k, { configurable: true, writable: true, value: function () {
      if (setDepth) return f.apply(this, arguments);   // nested call from another setter: convert once, at the end
      setDepth++;
      try { f.apply(this, arguments); } finally { setDepth--; }
      return this.convertSRGBToLinear();
    } });
  }
}

// Real surfaces are never darker than charcoal (about 3% reflectance); lift the page's near-black paints to that.
function floorAlbedo(c, min = 0.03) {
  const m = Math.max(c.r, c.g, c.b);
  if (m >= min) return c;
  if (m <= 0) return c.setRGB(min, min, min);
  return c.multiplyScalar(min / m);
}

const isCanvasTex = t => !!t && (t.isCanvasTexture === true ||
  (typeof HTMLCanvasElement !== "undefined" && t.image instanceof HTMLCanvasElement) ||
  (typeof OffscreenCanvas !== "undefined" && t.image instanceof OffscreenCanvas));

// --------------------------------------------------------------------------------------------- world-space texturing
// A material asked for without a size (walls, towers, arches of any length) is textured by world position: each face
// takes the two world axes it faces along, divided by the texture's real tile size, so stone blocks are the same size on
// an 85 m wall and on a 3 m gate tower.
const BOX_VERT_DECL = "#include <common>\nvarying vec3 vCxWPos;\nvarying vec3 vCxWNrm;";
const BOX_VERT = ["#include <worldpos_vertex>", "{",
  "  vec4 cxW = vec4( transformed, 1.0 );", "  vec3 cxN = objectNormal;",
  "  #ifdef USE_INSTANCING", "    cxW = instanceMatrix * cxW;", "    cxN = mat3( instanceMatrix ) * cxN;", "  #endif",
  "  cxW = modelMatrix * cxW;", "  vCxWPos = cxW.xyz;", "  vCxWNrm = mat3( modelMatrix ) * cxN;", "}"].join("\n");
const BOX_FRAG_DECL = "#include <common>\nvarying vec3 vCxWPos;\nvarying vec3 vCxWNrm;\nuniform vec2 cxTile;";
const BOX_FRAG_MAP = ["#ifdef USE_MAP",
  "  vec3 cxA = abs( normalize( vCxWNrm ) );",
  "  vec2 cxUv = cxA.y >= max( cxA.x, cxA.z ) ? vCxWPos.xz : ( cxA.x >= cxA.z ? vCxWPos.zy : vCxWPos.xy );",
  "  vec4 texelColor = texture2D( map, cxUv / cxTile );",
  "  texelColor = mapTexelToLinear( texelColor );",
  "  diffuseColor *= texelColor;",
  "#endif"].join("\n");
function boxProjection(shader) {
  shader.uniforms.cxTile = this.userData.cxTile;
  shader.vertexShader = shader.vertexShader.replace("#include <common>", BOX_VERT_DECL).replace("#include <worldpos_vertex>", BOX_VERT);
  shader.fragmentShader = shader.fragmentShader.replace("#include <common>", BOX_FRAG_DECL).replace("#include <map_fragment>", BOX_FRAG_MAP);
}
const boxKey = () => "cx-box-map";

// ------------------------------------------------------------------------------------------------------------ CX.mat
// tex: the CX.tex texture; col: sRGB colour without a texture; rough / metal: the surface. Textured materials stay
// white so the texture carries the colour.
const SPEC = {
  grass:      { tex: "grass",      col: 0x667f43, rough: 1.0 },
  plaza:      { tex: "paving",     col: 0xa39d90, rough: 0.85 },
  asphalt:    { tex: "asphalt",    col: 0x3d3f42, rough: 0.95 },
  lane:       { tex: null,         col: 0xe4dfcf, rough: 0.65 },
  stone:      { tex: "stone",      col: 0x8f897d, rough: 0.85 },
  stoneLight: { tex: "stoneLight", col: 0xbcb5a5, rough: 0.85 },
  stoneDark:  { tex: "stoneDark",  col: 0x6b655c, rough: 0.85 },
  concrete:   { tex: "concrete",   col: 0x9c9a94, rough: 0.9 },
  metal:      { tex: null,         col: 0x8d949c, rough: 0.4, metal: 0.9 },
  glass:      { tex: null,         col: 0xa7bccb, rough: 0.05, metal: 0.6, glass: 0.25 },
  roof:       { tex: "roof",       col: 0x56534f, rough: 0.9 },
  sidewalk:   { tex: "sidewalk",   col: 0xa9a49a, rough: 0.9 },
  wood:       { tex: null,         col: 0x7a5a3d, rough: 0.75 },
  foliage:    { tex: "leaves",     col: 0x4b6b36, rough: 0.9 },
  bark:       { tex: "bark",       col: 0x5b4737, rough: 0.95 },
};
const matCache = new Map();

function cxTexture(name) {
  const T = CX.tex;
  if (!name || !T || typeof T.get !== "function") return null;
  try { const t = T.get(name); return t && t.isTexture ? t : null; } catch (e) { return null; }
}
function sized(tex, w, d) {
  const T = CX.tex;
  try { if (typeof T.repeat === "function") { const r = T.repeat(tex, w, d); if (r && r.isTexture) return r; } } catch (e) { /* fall through */ }
  const tile = tex.userData && tex.userData.tile;
  if (!tile) return tex;
  const c = tex.clone(); c.needsUpdate = true; c.repeat.set(w / tile[0], d / tile[1]);
  return c;
}

CX.mat = function mat(key, w, d) {
  const spec = SPEC[key];
  if (!spec || !window.THREE) return null;
  const hasSize = w > 0 && d > 0, ck = key + "|" + (hasSize ? (+w).toFixed(2) + "x" + (+d).toFixed(2) : "");
  const hit = matCache.get(ck);
  if (hit) return hit;
  const m = new THREE.MeshStandardMaterial({ roughness: spec.rough, metalness: spec.metal || 0 });
  m.name = "cx:" + key;
  const base = cxTexture(spec.tex);
  if (base) {
    if (base.encoding !== THREE.sRGBEncoding) base.encoding = THREE.sRGBEncoding;
    m.color.setRGB(1, 1, 1);
    if (hasSize) m.map = sized(base, w, d);
    else {   // no size: texture by world position at the texture's real scale
      const tile = (base.userData && base.userData.tile) || [4, 4];
      m.map = base;
      m.userData.cxTile = { value: new THREE.Vector2(tile[0], tile[1]) };
      m.onBeforeCompile = boxProjection;
      m.customProgramCacheKey = boxKey;
    }
  } else m.color.setHex(spec.col).convertSRGBToLinear();
  if (spec.glass) { m.transparent = true; m.opacity = spec.glass; m.depthWrite = false; m.side = THREE.DoubleSide; m.envMapIntensity = 1.3; }
  else if (spec.rough >= 0.8) m.envMapIntensity = 0.8;   // rough ground and stone: less sky fill in the shade
  m.userData.cx = true;
  matCache.set(ck, m);
  return m;
};

// -------------------------------------------------------------------------------------------------------- CX.realize
const swapped = new WeakMap();   // original Lambert / Phong material -> its MeshStandardMaterial
let tmp = null;
const T3 = () => tmp || (tmp = { v: new THREE.Vector3(), box: new THREE.Box3(), m: new THREE.Matrix4(), c: new THREE.Color() });

function toStandard(m) {
  const s = new THREE.MeshStandardMaterial();
  s.name = m.name;
  floorAlbedo(s.color.copy(m.color).convertSRGBToLinear());
  if (m.map) { s.map = m.map; if (isCanvasTex(m.map)) m.map.encoding = THREE.sRGBEncoding; }
  for (const k of ["alphaMap", "aoMap", "lightMap", "emissiveMap", "normalMap", "bumpMap", "displacementMap"]) if (m[k]) s[k] = m[k];
  if (m.emissive) s.emissive.copy(m.emissive).convertSRGBToLinear();
  if (m.emissiveIntensity !== undefined) s.emissiveIntensity = m.emissiveIntensity;
  for (const k of ["transparent", "opacity", "side", "depthWrite", "depthTest", "vertexColors", "alphaTest", "visible", "wireframe",
    "flatShading", "blending", "fog", "colorWrite", "shadowSide", "polygonOffset", "polygonOffsetFactor", "polygonOffsetUnits",
    "aoMapIntensity", "lightMapIntensity", "bumpScale", "displacementScale", "displacementBias"]) if (m[k] !== undefined) s[k] = m[k];
  if (m.normalScale && s.normalScale) s.normalScale.copy(m.normalScale);
  if (m.isMeshPhongMaterial) {
    const shin = Math.max(0, m.shininess || 0), spec = m.specular ? lum(m.specular) : 0.07;
    s.roughness = Math.min(0.9, Math.max(0.1, Math.sqrt(2 / (shin + 2)) * 1.25));   // Blinn-Phong exponent to GGX
    s.metalness = spec > 0.35 ? 0.95 : 0;                                             // a bright specular means metal
    if (m.transparent && m.opacity < 0.5) {                                           // tinted glass
      s.roughness = 0.08; s.metalness = 0.4; s.envMapIntensity = 1.3;
      if (m.opacity < 0.15) s.opacity = 0.18;                                         // near-invisible panes read as glass
    } else if (m.transparent) { s.roughness = 0.08; }                                 // water and clear plastic
  } else { s.roughness = 0.88; s.metalness = 0; s.envMapIntensity = 0.8; }
  s.userData = Object.assign({}, m.userData, { cx: true, cxFrom: m.type });
  return s;
}

// Unlit paint on big surfaces (roof slabs, trims, gilding) looks like flat cut-outs in daylight. Without replacing the
// material, its shader gets a Lambert term from the scene's own sun and sky light, so roofs, faces in the sun and faces
// away from it read as solid. Colour and opacity stay plain uniforms the page can keep changing.
const SHADE_U = { cxSunDir: { value: null }, cxSun: { value: null }, cxSky: { value: null }, cxGround: { value: null } };
const SHADE_VERT_DECL = "#include <common>\nvarying vec3 vCxN;";
const SHADE_VERT = ["#include <begin_vertex>", "{", "  vec3 cxN = normal;",
  "  #ifdef USE_INSTANCING", "    cxN = mat3( instanceMatrix ) * cxN;", "  #endif", "  vCxN = mat3( modelMatrix ) * cxN;", "}"].join("\n");
const SHADE_FRAG_DECL = "#include <common>\nvarying vec3 vCxN;\nuniform vec3 cxSunDir;\nuniform vec3 cxSun;\nuniform vec3 cxSky;\nuniform vec3 cxGround;";
const SHADE_FRAG = ["#include <color_fragment>", "{",
  "  vec3 cxN = normalize( vCxN ) * ( gl_FrontFacing ? 1.0 : -1.0 );",
  "  vec3 cxL = mix( cxGround, cxSky, 0.5 + 0.5 * cxN.y ) + cxSun * max( dot( cxN, cxSunDir ), 0.0 );",
  "  diffuseColor.rgb *= cxL;", "}"].join("\n");
function basicShade(shader) {
  for (const k in SHADE_U) shader.uniforms[k] = SHADE_U[k];
  shader.vertexShader = shader.vertexShader.replace("#include <common>", SHADE_VERT_DECL).replace("#include <begin_vertex>", SHADE_VERT);
  shader.fragmentShader = shader.fragmentShader.replace("#include <common>", SHADE_FRAG_DECL).replace("#include <color_fragment>", SHADE_FRAG);
}
const shadeKey = () => "cx-basic-shade";

// Read the sun and sky from the scene's lights (whoever set them up), plus a share for the sky's own diffuse light,
// which lit materials get from the environment map.
function updateShadeLight(root) {
  if (!SHADE_U.cxSunDir.value) {
    SHADE_U.cxSunDir.value = new THREE.Vector3(-0.75, 0.44, 0.31).normalize();
    SHADE_U.cxSun.value = new THREE.Color(1.6, 1.45, 1.25);
    SHADE_U.cxSky.value = new THREE.Color(0.55, 0.62, 0.75);
    SHADE_U.cxGround.value = new THREE.Color(0.3, 0.28, 0.25);
  }
  let sun = null, hemi = null;
  for (const o of root.children || []) {
    if (o.isDirectionalLight && o.visible && (!sun || o.castShadow)) sun = o;
    else if (o.isHemisphereLight && o.visible && !hemi) hemi = o;
  }
  const env = root.environment ? 0.3 : 0;
  if (sun) {
    SHADE_U.cxSunDir.value.copy(sun.position).sub(sun.target.position).normalize();
    SHADE_U.cxSun.value.copy(sun.color).multiplyScalar(sun.intensity);
  }
  if (hemi) {
    SHADE_U.cxSky.value.copy(hemi.color).multiplyScalar(hemi.intensity).add(T3().c.setRGB(0.75 * env, 0.85 * env, 1.05 * env));
    SHADE_U.cxGround.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity).add(T3().c.setRGB(0.6 * env, 0.57 * env, 0.5 * env));
  }
}

// Basic, Line, Points and Sprite materials stay the same objects: colour to linear once (and on every later set),
// canvas maps to sRGB, and lights, screens and signs out of tone mapping so they keep their colour.
function inPlace(m, o) {
  const was = m.color ? m.color.clone() : null;
  if (m.color) { m.color.convertSRGBToLinear(); keepLinear(m.color); }
  const canvas = isCanvasTex(m.map);
  if (canvas) m.map.encoding = THREE.sRGBEncoding;
  let glow = canvas || m.blending === THREE.AdditiveBlending || !!m.isPointsMaterial || !!m.isLineBasicMaterial;
  if (!glow && m.isMeshBasicMaterial && was && o && o.geometry && o.geometry.type && /Sphere/.test(o.geometry.type)) {
    const r = o.geometry.parameters && o.geometry.parameters.radius;   // a small bright ball is a bulb or a flame
    glow = r !== undefined && r <= 0.5 && Math.max(was.r, was.g, was.b) > 0.85 && lum(was) > 0.5;
  }
  if (glow) m.toneMapped = false;
  else if (m.isMeshBasicMaterial && !m.map && !m.wireframe && !m.envMap && (!m.transparent || m.opacity >= 0.85) &&
    m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile && meshRadius(o) > 0.6) {
    m.onBeforeCompile = basicShade; m.customProgramCacheKey = shadeKey;   // painted architecture, not a light
  }
  if (m.isSpriteMaterial && canvas) m.fog = false;   // signs stay legible through the haze
  m.needsUpdate = true;
  m.userData.cx = true;
}
function meshRadius(o) {
  const g = o && o.isMesh && o.geometry;
  if (!g) return 0;
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (!g.boundingSphere) return 0;
  o.updateWorldMatrix(true, false);
  return g.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis();
}

// A module's own PBR material that is not marked yet: same colour rule, once.
function standardInPlace(m) {
  if (m.color) { m.color.convertSRGBToLinear(); keepLinear(m.color); }
  if (m.emissive) { m.emissive.convertSRGBToLinear(); keepLinear(m.emissive); }
  for (const k of ["map", "emissiveMap"]) if (isCanvasTex(m[k])) m[k].encoding = THREE.sRGBEncoding;
  m.needsUpdate = true;
  m.userData.cx = true;
}

function convert(m, o) {
  if (!m || (m.userData && m.userData.cx === true)) return m;
  if (!m.userData) m.userData = {};
  const done = swapped.get(m);
  if (done) return done;
  if (m.isMeshLambertMaterial || m.isMeshPhongMaterial) {
    const s = toStandard(m); swapped.set(m, s);
    if (o && o.isInstancedMesh) linearInstanceColours(o);
    return s;
  }
  if (m.isMeshBasicMaterial || m.isLineBasicMaterial || m.isPointsMaterial || m.isSpriteMaterial) { inPlace(m, o); return m; }
  if (m.isMeshStandardMaterial) { standardInPlace(m); if (o && o.isInstancedMesh) linearInstanceColours(o); return m; }
  return m;   // shader materials and the rest are someone else's business
}

function linearInstanceColours(o) {
  const ic = o.instanceColor;
  if (!ic || o.userData.cxInstLinear) return;
  o.userData.cxInstLinear = true;
  const a = ic.array; for (let i = 0; i < a.length; i++) a[i] = srgbToLinear(a[i]);
  ic.needsUpdate = true;
}

// Shadows, decided once per mesh. Only ever switched on, never off, so a module's own choice stands.
function shadows(o) {
  o.userData.cxShadow = true;
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  let lit = false, glow = false;
  for (const m of mats) {
    if (!m) continue;
    if (m.isShaderMaterial || m.isRawShaderMaterial) return;           // sky, clouds and effects
    if (m.transparent && m.opacity < 0.95) return;                      // glass, water, glows: not opaque
    if (m.depthWrite === false || m.alphaTest > 0 || m.wireframe) return;
    if (m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial) lit = true;
    if (m.toneMapped === false) glow = true;                            // bulbs, flames, screens give light
  }
  if (lit) o.receiveShadow = true;
  if (glow || !o.geometry) return;
  const g = o.geometry, t = T3();
  o.updateWorldMatrix(true, false);
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (!g.boundingSphere) return;
  if (o.isInstancedMesh) { if (instancesNear(o, g.boundingSphere.radius)) o.castShadow = true; return; }
  const r = g.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis();
  if (!(r > 0.3)) return;
  const c = t.v.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld);
  if (Math.hypot(c.x, c.z) > 170) return;
  if (!g.boundingBox) g.computeBoundingBox();
  if (g.boundingBox) {   // a slab lying on the ground (roads, carpets, the plaza) has nothing to shade
    t.box.copy(g.boundingBox).applyMatrix4(o.matrixWorld);
    if (t.box.max.y - t.box.min.y < 0.12 && t.box.max.y < 0.3) return;
  }
  o.castShadow = true;
}
function instancesNear(o, radius) {
  const n = o.count || 0, a = o.instanceMatrix && o.instanceMatrix.array, t = T3();
  if (!a) return false;
  for (let i = 0; i < n; i++) {
    t.m.fromArray(a, i * 16).premultiply(o.matrixWorld);
    const e = t.m.elements, sc = Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]));
    if (radius * sc > 0.3 && Math.hypot(e[12], e[14]) <= 170) return true;
  }
  return false;
}

function walk(o) {
  if (o.userData && o.userData.noRealize === true) return;   // the sky dome and anything else that opts out
  const m = o.material;
  if (m) {
    if (Array.isArray(m)) { for (let i = 0; i < m.length; i++) m[i] = convert(m[i], o); }
    else { const n = convert(m, o); if (n !== m) o.material = n; }
  }
  if (o.isMesh && !(o.userData && o.userData.cxShadow)) shadows(o);
  const ch = o.children;
  for (let i = 0; i < ch.length; i++) walk(ch[i]);
}

CX.realize = function realize(root, renderer) {
  if (!root || !window.THREE) return;
  updateShadeLight(root);
  walk(root);
};

// --------------------------------------------------------------------------------------------------------- CX.label
// Wayfinding signage: a slim charcoal plate, crisp white sans-serif, a thin colour tick. Same contract as the page's
// label(): a Sprite with sizeAttenuation off, h = 0.05 * size, scale (h * W / H, h), no depth test, renderOrder 10.
// Identical signs share one texture and material.
const FONT = 'Inter, "Helvetica Neue", Helvetica, Arial, system-ui, sans-serif';
const signs = new Map();

function cssColour(c) {
  if (typeof c === "number" && isFinite(c)) return "#" + (c >>> 0 & 0xffffff).toString(16).padStart(6, "0");
  if (c && c.isColor) return "#" + c.getHexString();
  return typeof c === "string" && c ? c : "#9aa4b2";
}

function drawSign(text, sub, colour) {
  const c = document.createElement("canvas"), g = c.getContext("2d"), k = CX.lite ? 0.5 : 1;   // phones: half-size signs
  const H = 128, caps = /[A-Z]/.test(text) && text === text.toUpperCase();
  const fMain = "600 37px " + FONT, fSub = "500 22px " + FONT, track = caps ? "1.5px" : "0px";
  const measure = (s, f, ls) => { g.font = f; if ("letterSpacing" in g) g.letterSpacing = ls; return g.measureText(s).width; };
  const wMain = measure(text, fMain, track), wSub = sub ? measure(sub, fSub, "0.3px") : 0;
  const plateH = sub ? 82 : 58, y0 = Math.round((H - plateH) / 2), x0 = 2, textX = 30;
  const W = Math.max(H, Math.ceil(textX + Math.max(wMain, wSub) + 20));
  c.width = Math.ceil(W * k); c.height = Math.ceil(H * k); g.scale(k, k);
  const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  // the plate: matte charcoal with a hairline edge, like an enamelled sign
  rr(x0, y0, W - 2 * x0, plateH, 6); g.fillStyle = "rgba(24,27,32,0.93)"; g.fill();
  g.lineWidth = 2; g.strokeStyle = "rgba(255,255,255,0.10)"; g.stroke();
  // the colour tick
  g.fillStyle = colour; g.fillRect(x0 + 12, y0 + 13, 5, plateH - 26);
  // the words
  g.textBaseline = "middle"; g.fillStyle = "#f3f4f6";
  g.font = fMain; if ("letterSpacing" in g) g.letterSpacing = track;
  g.fillText(text, textX, sub ? y0 + 29 : H / 2 + 1);
  if (sub) { g.fillStyle = "#aeb5bf"; g.font = fSub; if ("letterSpacing" in g) g.letterSpacing = "0.3px"; g.fillText(sub, textX, y0 + 60); }
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding; tex.magFilter = THREE.LinearFilter; if (CX.lite) { tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; } else { tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; }
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, fog: false });
  mat.toneMapped = false;
  mat.userData.cx = true;
  return { mat, W, H };
}

CX.label = function label(text, sub, colour, size = 1) {
  const t = String(text == null ? "" : text), s = sub == null || sub === "" ? null : String(sub), col = cssColour(colour);
  const key = t + "\u0001" + (s || "") + "\u0001" + col;
  let sign = signs.get(key);
  if (!sign) { sign = drawSign(t, s, col); signs.set(key, sign); }
  const sprite = new THREE.Sprite(sign.mat);
  const h = 0.05 * (size || 1);
  sprite.scale.set(h * sign.W / sign.H, h, 1);
  sprite.renderOrder = 10;
  return sprite;
};
