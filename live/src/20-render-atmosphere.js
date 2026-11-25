// 20-render-atmosphere.js: CX.render, real-world daylight for the city (see CONTRACT.md, "CX.render").
// A late-afternoon sun with soft shadows, sky and ground light, a gradient sky dome with a sun glow that follows the
// camera, aerial haze (fog matched to the horizon), and an environment map made from the sky so glass and metal reflect
// it. During the sales party the whole sky warms toward a sunset.
const CX = window.CX = window.CX || {};
const R = CX.render = CX.render || {};

// Palettes as sRGB hex, the way a colour picker shows them. The dome turns them linear; fog and the clear colour are
// mixed in display space by three r128, so they take the hex as it is and match the dome's horizon exactly.
const DAY = { zenith: 0x2a5fb4, mid: 0x7ba3d6, horizon: 0xd8d6cc, ground: 0xb3ab9a, glow: 0xffd7a0, sun: 0xfff3dc,
  light: 0xfff0d8, sky: 0xbcd7ff, bounce: 0x5b4a36 };
const DUSK = { zenith: 0x34417e, mid: 0xb07f86, horizon: 0xf2b88a, ground: 0x8f7a68, glow: 0xff9a55, sun: 0xffcf96,
  light: 0xffd2a0, sky: 0xead3b2, bounce: 0x5e4636 };
// Late afternoon: the sun stands in the west-south-west (x is east, z is south), 26 degrees up.
const SUN_ELEV = 26 * Math.PI / 180, SUN_BEARING = 247.5 * Math.PI / 180;
const SUN_DIST = 260, SHADOW_HALF = 140, DOME_R = 850;
const LIGHT = { sun: 2.3, hemi: 0.3, exposure: 0.88 };

let S = null;   // state of the one city this page has

const VERT = [
  "varying vec3 vDir;",
  "void main() {",
  "  vDir = position;",
  "  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );",
  "}"].join("\n");
const FRAG = [
  "uniform vec3 uZenith;", "uniform vec3 uMid;", "uniform vec3 uHorizon;", "uniform vec3 uGround;",
  "uniform vec3 uGlow;", "uniform vec3 uSun;", "uniform vec3 uSunDir;", "uniform float uSunI;", "uniform float uDither;",
  "varying vec3 vDir;",
  "void main() {",
  "  vec3 d = normalize( vDir );",
  "  float up = max( d.y, 0.0 );",
  // haze sits on the horizon, the blue deepens quickly above it
  "  vec3 col = mix( uHorizon, uMid, smoothstep( 0.0, 0.16, up ) );",
  "  col = mix( col, uZenith, smoothstep( 0.1, 0.9, up ) );",
  // below the horizon the haze thickens into a pale, dusty ground
  "  col = mix( col, uGround, smoothstep( 0.0, 0.25, - d.y ) );",
  // the sun: a broad warm glow, strongest low on the sky, a tighter halo and a soft disc
  "  float c = max( dot( d, normalize( uSunDir ) ), 0.0 );",
  "  float low = 1.0 - smoothstep( 0.0, 0.55, up );",
  "  col += uGlow * ( pow( c, 5.0 ) * ( 0.10 + 0.28 * low ) + pow( c, 48.0 ) * 0.38 + pow( c, 900.0 ) * 0.9 );",
  "  col += uSun * smoothstep( 0.99990, 0.99996, c ) * uSunI;",
  "  gl_FragColor = vec4( col, 1.0 );",
  "  #include <tonemapping_fragment>",
  "  #include <encodings_fragment>",
  // a whisper of noise in display space so the long gradient does not band (screen pass only)
  "  gl_FragColor.rgb += uDither * ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5 ) / 255.0;",
  "}"].join("\n");

const lin = hex => new THREE.Color(hex).convertSRGBToLinear();

function skyMaterial(sunI, dither) {
  const u = { uZenith: { value: lin(DAY.zenith) }, uMid: { value: lin(DAY.mid) }, uHorizon: { value: lin(DAY.horizon) },
    uGround: { value: lin(DAY.ground) }, uGlow: { value: lin(DAY.glow) }, uSun: { value: lin(DAY.sun) },
    uSunDir: { value: new THREE.Vector3() }, uSunI: { value: sunI }, uDither: { value: dither } };
  const m = new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide,
    depthWrite: false, depthTest: false, fog: false });
  m.toneMapped = false;   // the sky is drawn as graded; ACES would shift its horizon away from the fog colour
  m.userData.cx = true;
  return m;
}

function sunDirection() {
  const h = Math.cos(SUN_ELEV);
  return new THREE.Vector3(Math.sin(SUN_BEARING) * h, Math.sin(SUN_ELEV), -Math.cos(SUN_BEARING) * h).normalize();
}

// Blend the day and party palettes (k: 0 day .. 1 sunset) into the dome, fog, clear colour and lights.
function applyPalette(k) {
  if (!S) return;
  const mixS = key => S.tmp.setHex(DAY[key]).lerp(S.tmp2.setHex(DUSK[key]), k);   // display-space blend (sRGB)
  const u = S.dome.material.uniforms;
  for (const [name, key] of [["uZenith", "zenith"], ["uMid", "mid"], ["uHorizon", "horizon"], ["uGround", "ground"], ["uGlow", "glow"], ["uSun", "sun"]])
    u[name].value.copy(mixS(key)).convertSRGBToLinear();
  const horizon = mixS("horizon");
  if (S.scene.fog) S.scene.fog.color.copy(horizon);
  if (S.scene.background && S.scene.background.isColor) S.scene.background.copy(horizon);
  const L = S.lights;
  if (L.sun) { L.sun.color.copy(mixS("light")).convertSRGBToLinear(); L.sun.intensity = LIGHT.sun * (1 - 0.22 * k); }
  if (L.hemi) { L.hemi.color.copy(mixS("sky")).convertSRGBToLinear(); if (L.hemi.groundColor) L.hemi.groundColor.copy(mixS("bounce")).convertSRGBToLinear(); }
}

function buildEnvironment(renderer, sunDir) {
  // A small copy of the sky (the PMREM cube camera sees only 0.1 .. 100 m) with a brighter sun for glints.
  const mat = skyMaterial(5.0, 0.0), u = mat.uniforms;
  u.uSunDir.value.copy(sunDir);
  // Lighting from a deep-blue zenith turns every shadow cobalt; real skylight is paler than the sky looks.
  u.uZenith.value.lerp(u.uHorizon.value, 0.4); u.uMid.value.lerp(u.uHorizon.value, 0.25);
  const geo = new THREE.SphereGeometry(10, 32, 16), envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(geo, mat));
  const pm = new THREE.PMREMGenerator(renderer);
  let rt = null;
  try { rt = pm.fromScene(envScene, 0.02); } finally { pm.dispose(); geo.dispose(); mat.dispose(); }
  return rt;
}

R.setup = function setup(HQ) {
  if (!window.THREE || !HQ || !HQ.renderer || !HQ.scene || !HQ.camera) return;
  const renderer = HQ.renderer, scene = HQ.scene, camera = HQ.camera;
  const lights = HQ.lights || (HQ.lights = {});
  S = { HQ, scene, renderer, lights, k: 0, lastRealize: performance.now(), tmp: new THREE.Color(), tmp2: new THREE.Color() };

  // Renderer: linear lighting shown through a filmic curve on an sRGB screen, with soft shadows.
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = LIGHT.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // The sun: warm, low in the west-south-west, casting shadows over the walled camp and its nearest districts.
  const dir = S.sunDir = sunDirection();
  let sun = lights.sun;
  if (!sun || !sun.isDirectionalLight) { sun = new THREE.DirectionalLight(0xffffff, 1); scene.add(sun); lights.sun = sun; }
  if (!sun.target.parent) scene.add(sun.target);
  sun.target.position.set(0, 0, 0);
  sun.position.copy(dir).multiplyScalar(SUN_DIST);
  sun.castShadow = true;
  const narrow = ((HQ.el && HQ.el.clientWidth) || window.innerWidth || 1024) < 700;   // the canvas is not sized yet
  const sh = sun.shadow, sc = sh.camera, mapSize = narrow ? 1024 : 2048;
  if (sh.mapSize.x !== mapSize) { sh.mapSize.set(mapSize, mapSize); if (sh.map) { sh.map.dispose(); sh.map = null; } }
  sc.left = -SHADOW_HALF; sc.right = SHADOW_HALF; sc.top = SHADOW_HALF; sc.bottom = -SHADOW_HALF;
  sc.near = 1; sc.far = SUN_DIST + 260; sc.updateProjectionMatrix();
  // bias is in shadow-depth units (0..1 over ~520 m, so 0.0001 is 5 cm); normalBias is metres along the surface normal
  sh.bias = -0.0001; sh.normalBias = 0.06;

  // Sky and ground light; the old blue fill light is dropped (the sky now does that job).
  let hemi = lights.hemi;
  if (!hemi || !hemi.isHemisphereLight) { hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1); scene.add(hemi); lights.hemi = hemi; }
  hemi.intensity = LIGHT.hemi;
  if (lights.fill) { lights.fill.intensity = 0; lights.fill.visible = false; }
  // The page's coloured glow lights (zones, fountain) are night lighting: invisible in sunshine, yet every lit pixel
  // would pay for them. Switch them off for the day.
  S.glows = [];
  scene.traverse(o => { if ((o.isPointLight || o.isSpotLight) && o.visible) { o.visible = false; S.glows.push(o); } });
  // The city is static and people walk slowly: refresh the shadow map every other frame (every third on phones).
  renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
  S.shadowEvery = narrow ? 3 : 2; S.frame = 0;
  // A guard for slow phones: physically based shading costs more per pixel than the old flat look. If frames stay slow,
  // render fewer pixels (never below 60% of the page's own pixel ratio, and never below 0.75).
  S.pr0 = renderer.getPixelRatio(); S.pr = S.pr0; S.prMin = Math.min(S.pr0, Math.max(0.75, S.pr0 * 0.6));
  S.since = performance.now(); S.prAt = S.since; S.slow = 0; S.ema = 0; S.last = 0;

  // The sky dome: drawn first, never written to depth, always centred on the camera, inside the 900 m far plane.
  const dome = S.dome = new THREE.Mesh(new THREE.SphereGeometry(DOME_R, 48, 24), skyMaterial(1.0, 1.0));
  dome.material.uniforms.uSunDir.value.copy(dir);
  dome.name = "cx-sky-dome"; dome.renderOrder = -1000; dome.frustumCulled = false;
  dome.castShadow = false; dome.receiveShadow = false; dome.userData.noRealize = true;
  dome.position.copy(camera.position);
  scene.add(dome);

  // Aerial haze: the fog takes the horizon colour, and the clear colour stays a THREE.Color (the page checks isColor).
  if (scene.fog && scene.fog.isFog) { scene.fog.near = 160; scene.fog.far = 860; }
  else scene.fog = new THREE.Fog(DAY.horizon, 160, 860);
  if (!(scene.background && scene.background.isColor)) scene.background = new THREE.Color(DAY.horizon);
  applyPalette(0);

  // Reflections: an environment map rendered from the sky, so glass, water and metal pick it up.
  try { const rt = buildEnvironment(renderer, dir); if (rt) { S.envRT = rt; scene.environment = rt.texture; } }
  catch (e) { console.warn("CX render: no environment map", e); }

  if (typeof CX.realize === "function") {
    try { CX.realize(scene, renderer); } catch (e) { S.realizeOff = true; console.warn("CX realize", e); }
  }
};

// Frame pacing: an average of the real gap between frames (the page clamps dt, so measure it here). Two slow checks in
// a row (under about 36 fps for 5 s) step the pixel ratio down by 15%. It only ever steps down, so a device that
// keeps up with its display is never touched.
function adaptResolution(renderer, now) {
  if (R.adaptive === false) return;   // switched off (tests, kiosks)
  const gap = S.last ? now - S.last : 0; S.last = now;
  if (gap > 0 && gap < 2000) S.ema = S.ema ? S.ema * 0.94 + gap * 0.06 : gap;   // longer gaps are tab switches
  if (now - S.since < 5000 || now - S.prAt < 2500) return;
  S.prAt = now;
  S.slow = S.ema > 28 ? S.slow + 1 : 0;
  if (S.slow >= 2 && S.pr > S.prMin + 1e-3) {
    S.pr = Math.max(S.prMin, S.pr * 0.85); S.slow = 0;
    renderer.setPixelRatio(S.pr);
  }
}

R.tick = function tick(HQ, t, dt) {
  if (!S || S.HQ !== HQ) return;
  // Never throw: the page switches CX.render.tick off for good after one exception.
  try {
    if (S.dome) S.dome.position.copy(HQ.camera.position);
    if (++S.frame % S.shadowEvery === 0) HQ.renderer.shadowMap.needsUpdate = true;
    const B = CX.backdrop;
    if (!S.backdropOff && B && typeof B.tick === "function") {
      try { B.tick(HQ, t, dt); } catch (e) { S.backdropOff = true; console.warn("CX backdrop tick", e); }
    }
    const now = performance.now(), kids = HQ.scene.children.length;
    // every 1.5 s, and at once when the page adds or removes something (offices, builds), so nothing pops later
    if (now - S.lastRealize > 1500 || (kids !== S.kids && now - S.lastRealize > 100)) {
      S.lastRealize = now; S.kids = kids;
      if (!S.realizeOff && typeof CX.realize === "function") {
        try { CX.realize(HQ.scene, HQ.renderer); } catch (e) { S.realizeOff = true; console.warn("CX realize", e); }
      }
    }
    adaptResolution(HQ.renderer, now);
    // The sales party: warm toward a sunset while it lasts, then ease back to the afternoon.
    const want = now < (HQ.partyUntil || 0) ? 1 : 0;
    if (S.k !== want) {
      const step = Math.max(0.001, dt || 1 / 60) * 1.4;
      S.k = want > S.k ? Math.min(want, S.k + step) : Math.max(want, S.k - step);
      applyPalette(S.k * S.k * (3 - 2 * S.k));
    }
  } catch (e) {
    HQ.renderer.shadowMap.autoUpdate = true;   // keep shadows live even if this tick is broken
    if (!S.tickWarned) { S.tickWarned = true; console.warn("CX render tick", e); }
  }
};
