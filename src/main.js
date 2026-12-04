// Petalwake — boot, frame loop, game state, debug hooks.
import * as THREE from '../vendor/three-wx/three.module.js';
import { U, World, applyEnv } from './core/ctx.js';
import { Pipeline } from './core/pipeline.js';
import { Terrain, makeNoiseTexture } from './world/terrain.js';
import { Sky } from './world/sky.js';
import { Water } from './world/water.js';
import { CloudBaker } from './world/clouds.js';
import { Meadow } from './world/meadow.js';
import { Input, isTouchDevice } from './player/input.js';
import { Flight, SPEEDS } from './player/flight.js';
import { Rider } from './player/rider.js';
import { ChaseCamera } from './player/camera.js';
import { Wake } from './fx/wake.js';
import { VortexWake } from './fx/vortex.js';
import { Strip } from './fx/strip.js';
import { WindFX } from './fx/windfx.js';
import { Seeds } from './world/seeds.js';
import { River } from './world/river.js';
import { Props } from './world/props.js';
import { Town } from './world/town.js';
import { Places } from './world/places.js';
import { Sound } from './audio/audio.js';
import { Gameplay } from './game/index.js';
import { WxUI } from './wx/ui.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const params = new URLSearchParams(location.search);

// Mobile / tunnel: retry flaky fetches (large assets often drop once on slow links).
if (!window.__WX__) {
  const _fetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    let last;
    for (let i = 0; i < 5; i++) {
      try {
        const r = await _fetch(input, init);
        if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429)) return r;
        last = new Error(`HTTP ${r.status} for ${typeof input === 'string' ? input : input.url}`);
      } catch (e) {
        last = e;
      }
      await new Promise((r) => setTimeout(r, 400 * (i + 1) * (i + 1)));
    }
    throw last;
  };
}

const mobile = isTouchDevice() || params.has('mobile') || !!window.__WX__;
const useWxUI = Boolean(window.__WX__ || params.has('wxui'));
const renderer = new THREE.WebGLRenderer({
  canvas, antialias: false, alpha: false, depth: false, stencil: false,
  powerPreference: 'high-performance', reversedDepthBuffer: !mobile,
});
renderer.autoClear = true;
renderer.setClearColor(0x000000, 1);
renderer.toneMapping = THREE.NoToneMapping;
renderer.info.autoReset = false;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  const el = $('bootErr');
  if (el) {
    $('title')?.classList.remove('gone');
    el.style.display = 'block';
    el.textContent = 'WebGL 渲染上下文中断（手机显存不足），请刷新页面或切换低画质重试';
  }
});

const camera = new THREE.PerspectiveCamera(64, 1, 0.3, 60000);
const world = new THREE.Scene();
const pipeline = new Pipeline(renderer);
// without a reversed depth buffer (no EXT_clip_control) pull the planes in to keep distant water stable
if (!pipeline.reversed) { camera.near = 1.2; camera.far = 40000; camera.updateProjectionMatrix(); }
const game = {
  renderer, camera, world, pipeline, U, World,
  time: 0, paused: false, ready: false, state: 'title', fov: 64,
  mobile,
  quality: 'medium',
  wantReflection: false,
  protectScale: false,
};
window.PW = game;
const wxui = useWxUI ? new WxUI(game, {
  onStart: () => start(),
  onQuality: (q) => applyQuality(q, { toastMsg: true }),
}) : null;
if (wxui) {
  pipeline.uiTex = wxui.tex;
  if (!window.__WX__) {
    for (const id of ['title', 'hud', 'touch', 'settingsBtn', 'settingsPanel']) {
      const el = $(id);
      if (el) el.style.display = 'none';
    }
  }
}

// User-selectable graphics. URL ?dpr= still caps pixel ratio on top.
const QUALITY_PRESETS = {
  low: {
    label: '低画质',
    maxDpr: 1,
    scale: 0.68,
    scales: [0.78, 0.68, 0.58],
    scaleIndex: 1,
    samples: 0,
    lite: true,
    meadow: 'mobile',
    reflection: false,
    shadows: false,
    protectScale: false,
    fastTerrain: true,
    params: { blur: 0, bloom: 0.04, rays: 0, distortion: 0, fringe: 0, vignette: 0.22 },
  },
  medium: {
    label: '中画质',
    maxDpr: 1.35,
    scale: 0.85,
    scales: [0.95, 0.85, 0.72],
    scaleIndex: 1,
    samples: 0,
    lite: true,
    meadow: 'low',
    reflection: false,
    shadows: false,
    protectScale: false,
    fastTerrain: true,
    params: { blur: 0, bloom: 0.06, rays: 0, distortion: 0, fringe: 0, vignette: 0.22 },
  },
  // “原版观感”: keep sharpness + meadow/wake; drop reflection / heavy lens (biggest mobile killers)
  original: {
    label: '原版观感',
    maxDpr: window.__WX__ ? 1.5 : 2,
    scale: 1,
    scales: [1, 0.9],
    scaleIndex: 0,
    samples: 0,
    lite: true,          // quarter-res 3-level bloom + direct overlay pass (no compRT)
    meadow: window.__WX__ ? 'wx' : 'original',
    reflection: false,   // planar reflection ≈ second terrain pass
    shadows: false,
    protectScale: true,  // resist auto downscale so it stays sharp
    fastTerrain: true,   // single-tap sharp terrain sampling (3x faster on cliffs/meadows)
    params: { blur: 0, bloom: 0.07, rays: 0, distortion: 0, fringe: 0, vignette: 0.2 },
  },
  high: {
    label: '高画质',
    maxDpr: 2,
    scale: 1,
    scales: [1, 0.9, 0.8],
    scaleIndex: 0,
    samples: 0,
    lite: false,
    meadow: 'high',
    reflection: !mobile, // desktop can try reflection; phones skip
    shadows: false,
    protectScale: false,
    fastTerrain: mobile,
    params: { blur: 0, bloom: 0.085, rays: mobile ? 0 : 0.35, distortion: mobile ? 0 : 0.06, fringe: mobile ? 0 : 0.001, vignette: 0.24 },
  },
};

function readStoredQuality() {
  const fromUrl = params.get('quality');
  if (fromUrl === 'high' && mobile) return 'original'; // old “high” on phones → original look
  if (fromUrl && QUALITY_PRESETS[fromUrl]) return fromUrl;
  try {
    let s = localStorage.getItem('pw-quality');
    if (s === 'high' && mobile) s = 'original';
    if (s && QUALITY_PRESETS[s]) return s;
  } catch { /* private mode */ }
  return mobile ? 'original' : 'high';
}

let maxDpr = 1.35;
let SCALES = QUALITY_PRESETS.medium.scales.slice();
const auto = {
  i: 1, acc: 0, n: 0, hold: 2, good: 0,
  on: !params.has('noscale') && !params.has('debug'),
};

function applyQuality(name, { resizeNow = true, toastMsg = false } = {}) {
  const preset = QUALITY_PRESETS[name] || QUALITY_PRESETS.medium;
  game.quality = name in QUALITY_PRESETS ? name : 'medium';
  try { localStorage.setItem('pw-quality', game.quality); } catch { /* ignore */ }

  const urlDpr = Number(params.get('dpr'));
  maxDpr = Number.isFinite(urlDpr) && urlDpr > 0 ? urlDpr : preset.maxDpr;
  pipeline.samples = preset.samples;
  pipeline.lite = preset.lite;
  pipeline.scale = preset.scale;
  Object.assign(pipeline.params, preset.params);
  renderer.shadowMap.enabled = !!preset.shadows;
  game.wantReflection = !!preset.reflection;

  SCALES = preset.scales.slice();
  auto.i = Math.min(preset.scaleIndex, SCALES.length - 1);
  auto.hold = 2;
  auto.good = 0;
  auto.acc = 0;
  auto.n = 0;
  pipeline.scale = SCALES[auto.i];

  game.protectScale = !!preset.protectScale;
  auto.hold = preset.protectScale ? 4 : 2;

  if (game.terrain?.setFast) game.terrain.setFast(!!preset.fastTerrain);
  if (game.meadow) {
    const meadowQ = params.get('q') || preset.meadow;
    if (game.meadow.quality !== meadowQ) game.meadow.setQuality(meadowQ);
  }
  if (game.fx?.setQuality) game.fx.setQuality(game.quality);
  if (preset.reflection && game.water && game.terrain && !game.water.reflRT) {
    try { game.water.setupReflection(renderer, game.terrain); } catch (e) { console.warn(e); }
  }
  if (!preset.reflection && game.water?.reflOn) game.water.reflOn.value = 0;

  document.querySelectorAll('.settings-opt').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.quality === game.quality);
  });

  if (resizeNow) resize();
  if (toastMsg) toast(`${preset.label} · 已应用`);
}

// apply before first resize targets are built
applyQuality(readStoredQuality(), { resizeNow: false });
function applyFov() {
  // hold the horizontal field of view on very wide screens instead of letting it balloon
  const baseV = game.fov, hLimit = 122;
  const hFov = 2 * Math.atan(Math.tan((baseV * Math.PI) / 360) * camera.aspect) * 180 / Math.PI;
  camera.fov = hFov > hLimit ? 2 * Math.atan(Math.tan((hLimit * Math.PI) / 360) / camera.aspect) * 180 / Math.PI : baseV;
  camera.updateProjectionMatrix();
}
function resize() {
  // visualViewport fixes mobile browser chrome / WeChat toolbar cropping the canvas
  const vv = window.visualViewport;
  const w = Math.max(1, Math.round(vv?.width || window.innerWidth || 0));
  const h = Math.max(1, Math.round(vv?.height || window.innerHeight || 0));
  if (!w || !h) return;
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  // In WeChat Mini Game, keep the onscreen canvas at fixed native resolution so switching
  // quality presets never shrinks the displayed screen; only pipeline.setSize scales render targets.
  const screenDpr = window.__WX__ ? Math.min(window.devicePixelRatio || 1, 2) : dpr;
  renderer.setPixelRatio(screenDpr);
  renderer.setSize(w, h, false);
  pipeline.setSize(w, h, dpr);
  if (wxui) wxui.resize(w, h, screenDpr);
  camera.aspect = w / h;
  applyFov();
  // keep fixed overlays aligned when the visual viewport shifts
  const ox = Math.round(vv?.offsetLeft || 0);
  const oy = Math.round(vv?.offsetTop || 0);
  canvas.style.left = `${ox}px`;
  canvas.style.top = `${oy}px`;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
}
game.resize = resize;
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', resize);
  window.visualViewport.addEventListener('scroll', resize);
}

let loadFrac = 0;
function setLoad(frac, msg) {
  // only advance — never bounce backwards (and never fight a CSS pulse animation)
  loadFrac = Math.max(loadFrac, Math.min(1, frac));
  const el = $('loadFill');
  el.style.animation = 'none';
  el.style.width = `${Math.round(loadFrac * 100)}%`;
  if (msg) $('loadStatus').textContent = msg;
  if (wxui) {
    wxui.setLoad(loadFrac, msg);
    wxui.draw(0);
    if (game.state === 'title' && !game.ready) {
      pipeline.uiMat.uniforms.tUi.value = wxui.tex;
      pipeline._blit(pipeline.uiMat, null);
    }
  }
}
const tick = () => new Promise((r) => setTimeout(r, 0));

function showFatal(msg) {
  console.error('[PW fatal]', msg);
  if (wxui) {
    wxui.setError(msg);
    wxui.draw(0);
    pipeline.uiMat.uniforms.tUi.value = wxui.tex;
    pipeline._blit(pipeline.uiMat, null);
  }
  if (window.__WX__ && typeof wx !== 'undefined' && typeof wx.showModal === 'function') {
    wx.showModal({ title: 'Petalwake 启动报错', content: String(msg).slice(0, 300), showCancel: false });
  }
}
window.__PW_SHOW_ERR__ = showFatal;

// Ensure initial viewport and loading UI render before async asset fetches begin
resize();

// ---------------------------------------------------------------------------------- boot
async function boot() {
  $('title').classList.add('loading');
  applyEnv('afternoon');
  const noise = makeNoiseTexture();
  U.uNoiseTex.value = noise.texture;
  game.noise = noise;
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  blank.needsUpdate = true;
  U.uWakeTex.value = blank;
  U.uStripTex.value = blank;
  U.uShadowTex.value = blank;
  U.uTownSh0.value = blank;
  U.uTownSh1.value = blank;
  U.uTownMask0.value = blank;
  U.uTownMask1.value = blank;

  setLoad(0.04, '正在加载当前区域地形…');
  // Stage 0 (instant boot): load ONLY terrain (compact 3.3 MB on mobile), compressed rider (5.7 MB),
  // and tiny town index/masks (~90 KB). Towns, props, hidden places and shore stream in the background
  // and by flight distance so you can take off immediately.
  const riderLoad = Rider.load(renderer, './assets/models', { mobile }).catch((e) => { console.error(e); throw e; });
  const townInit = Town.initStream(renderer, './assets', { mobile }).catch((e) => (console.warn('town init skipped', e), new Town(renderer, { mobile })));
  const terrain = (game.terrain = await Terrain.load(renderer, './assets', (p) => {
    const pct = Math.round(p * 100);
    setLoad(0.04 + 0.44 * p, `正在加载当前区域地形… ${pct}%`);
  }, { mobile }));
  terrain.setFast(!!QUALITY_PRESETS[game.quality]?.fastTerrain);
  terrain.mainView.mesh.renderOrder = 500;
  world.add(terrain.mainView.mesh);
  await tick();

  setLoad(0.5, '正在铺设草地与花田…');
  const meadowQ = params.get('q') || (QUALITY_PRESETS[game.quality]?.meadow || 'low');
  const meadow = (game.meadow = new Meadow(terrain, meadowQ));
  world.add(meadow.group);

  const sky = (game.sky = new Sky());
  world.add(sky.mesh);
  const clouds = (game.clouds = new CloudBaker(renderer, mobile ? 2048 : 4096, mobile ? 512 : 1024, { mobile }));
  clouds.begin();
  while (!clouds.done) {
    setLoad(0.54 + 0.24 * clouds.step(2), '正在绘制天空与云层…');
    await tick();
  }
  sky.cloudTex.value = clouds.texture;
  sky.cloudOn.value = 1;

  const water = (game.water = new Water(sky, { mobile }));
  // planar reflection is expensive; only when the chosen quality asks for it
  if (game.wantReflection) {
    try { water.setupReflection(renderer, terrain); } catch (e) { console.warn(e); }
  }
  world.add(water.mesh);
  const river = (game.river = new River(terrain, terrain.meta, sky));
  world.add(river.group);
  water.material.uniforms.uFallBase.value.set(river.fall.base.x, river.fall.base.z, river.fall.hw * 1.6);

  const town = (game.town = await townInit);
  world.add(town.group);

  setLoad(0.82, '正在唤醒扫帚…');
  const rider = (game.rider = await riderLoad);
  pipeline.overlay.add(rider.group, rider.lights);
  pipeline.overlay.environment = sky.bakeEnvironment(renderer);
  const vortex = (game.vortex = new VortexWake(terrain));
  vortex.river = river;
  game.wake = new Wake(renderer, vortex, mobile ? 512 : 1024);
  game.strip = new Strip(renderer, vortex, mobile ? 2048 : 4096);
  const fx = (game.fx = new WindFX(terrain, noise, pipeline.uDepth, pipeline.uSoftDepth));
  fx.vortex = vortex;
  fx.strip = game.strip;
  pipeline.overlay.add(fx.group);
  const seeds = (game.seeds = new Seeds(terrain, terrain.meta));
  pipeline.overlay.add(seeds.group);
  $('seedTotal').textContent = seeds.total;
  game.sound = new Sound();

  game.input = new Input(canvas);
  const flight = (game.flight = new Flight(terrain));
  flight.river = river;
  flight.props = null;
  fx.river = river;
  { const c = titleCircuit(); flight.place(c.x - c.r, c.z, c.agl, 0); }
  game.chase = new ChaseCamera(camera, flight);
  game.chase.mode = 2;                       // the title screen watches from further back
  game.chase.dist = 14; game.chase.height = 4.2;
  game.gameplay = new Gameplay(game);        // landing pads, deliveries, the kickflip (activates as towns stream in)

  // Stage 1 (non-blocking distributed background streaming): props, hidden places, and shore
  // stream in silently while the player explores, without blocking startup.
  (async () => {
    try {
      const props = await Props.load();
      if (props) {
        game.props = props;
        flight.props = props;
        world.add(props.group);
        if (props.overlay) pipeline.overlay.add(props.overlay);
      }
    } catch (e) { console.warn('props stream skipped', e); }
    try {
      const places = await Places.load(renderer, terrain);
      if (places) {
        game.places = places;
        world.add(places.group);
        pipeline.overlay.add(places.overlay);
        places.bind(game);
      }
    } catch (e) { console.warn('places stream skipped', e); }
    try {
      const shore = await import('./world/shore.js').then((m) => m.Shore.load(renderer, terrain));
      if (shore) {
        game.shore = shore;
        world.add(shore.attach({ camera, fx, water, town, overlay: pipeline.overlay }).group);
      }
    } catch (e) { console.warn('shore stream skipped', e); }
  })();

  resize();
  setLoad(1);
  $('loadStatus').hidden = true;
  $('title').querySelector('.bar').hidden = true;
  game.ready = true;
  $('title').classList.remove('loading');
  $('start').hidden = false;
  $('keys').hidden = false;
  // always show touch control blurb (keyboard/mouse flight is disabled)
  {
    const desk = $('keys')?.querySelector('.keys-desk');
    const touch = $('keys')?.querySelector('.keys-touch');
    if (desk) desk.hidden = true;
    if (touch) touch.hidden = false;
  }
  const onStart = (e) => {
    e?.preventDefault?.();
    start();
  };
  $('start').addEventListener('click', onStart);
  // WeChat / iOS sometimes swallow the synthetic click after touch
  $('start').addEventListener('touchend', onStart, { passive: false });
  bindSettingsUI();
  $('settingsBtn').hidden = false;
  if (params.has('debug')) $('title').classList.add('gone');
  if (params.has('play')) start();
  requestAnimationFrame(frame);
  resize();
}

function bindSettingsUI() {
  const btn = $('settingsBtn');
  const panel = $('settingsPanel');
  const close = $('settingsClose');
  if (!btn || !panel) return;
  const open = (e) => {
    e?.preventDefault?.();
    panel.hidden = false;
    document.querySelectorAll('.settings-opt').forEach((el) => {
      el.classList.toggle('active', el.dataset.quality === game.quality);
    });
  };
  const hide = (e) => {
    e?.preventDefault?.();
    panel.hidden = true;
  };
  btn.addEventListener('click', open);
  btn.addEventListener('touchend', open, { passive: false });
  close?.addEventListener('click', hide);
  close?.addEventListener('touchend', hide, { passive: false });
  panel.addEventListener('click', (e) => {
    if (e.target === panel) hide(e);
  });
  panel.querySelectorAll('.settings-opt').forEach((el) => {
    const pick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      applyQuality(el.dataset.quality, { toastMsg: true });
    };
    el.addEventListener('click', pick);
    el.addEventListener('touchend', pick, { passive: false });
  });
}

function start() {
  if (game.state === 'play') return;
  game.state = 'play';
  game.input.enabled = true;
  game.input.setTouchVisible(true);
  game.chase.mode = 0;
  game.chase.orbit = 0;                      // (the title's sidelong view swings round behind her)
  game.sound.start();
  $('title').classList.add('gone');
  $('hud').hidden = false;
  // stick + buttons only — never pointer-lock
  if (document.pointerLockElement) document.exitPointerLock?.();
}

// ---------------------------------------------------------------------------------- loop
let last = 0;
// Adaptive resolution within the selected quality ladder.
function autoScale(rawDt) {
  if (!auto.on || rawDt > 0.25) return;          // ignore hitches (tab switches, loading)
  auto.acc += rawDt; auto.n++;
  const windowSec = game.protectScale ? 1.4 : (mobile ? 0.8 : 1.5);
  if (auto.acc < windowSec) return;
  const avg = auto.acc / auto.n;
  auto.acc = 0; auto.n = 0;
  if (auto.hold > 0) { auto.hold--; return; }
  let next = auto.i;
  // original-look: only drop when clearly stuttering (<~28fps); recover when >40fps
  const slow = game.protectScale ? 1 / 28 : (mobile ? 1 / 40 : 1 / 48);
  const fast = game.protectScale ? 1 / 40 : (mobile ? 1 / 52 : 1 / 58);
  const needGood = game.protectScale ? 5 : (mobile ? 2 : 4);
  if (avg > slow && auto.i < SCALES.length - 1) next++;
  else if (avg < fast && auto.i > 0 && auto.good++ > needGood) next--;
  if (avg >= fast) auto.good = 0;
  if (next !== auto.i) {
    auto.i = next; auto.hold = game.protectScale ? 5 : (mobile ? 1 : 2); auto.good = 0;
    pipeline.scale = SCALES[next];
    resize();
  }
}
game.auto = auto;
function frame(now) {
  requestAnimationFrame(frame);
  if (game.capturing) return;
  const raw = (now - last) / 1000 || 0.016;
  const dt = Math.min(raw, 0.05);
  last = now;
  autoScale(raw);
  if (!game.paused) step(dt);
  render(dt);
}

/** Where the title screen's broom circles: round the main town when there is one. */
function titleCircuit() {
  const t = (game.terrain.meta.towns || []).find((q) => q.id === 'larkhaven');
  return t && game.town && game.town.towns.length ? { x: t.x, z: t.z + 30, r: 235, agl: 30 } : { x: 120, z: -820, r: 420, agl: 9 };
}

/** Title screen: the broom flies itself in a lazy circuit over the meadows. */
const pilot = { turn: 0, pitch: 0, boost: false, brake: false };
function autopilot() {
  const f = game.flight, t = game.time;
  const wantAgl = titleCircuit().agl * (1 + 0.3 * Math.sin(t * 0.21));
  pilot.pitch = THREE.MathUtils.clamp((wantAgl - f.agl) * 0.09 - f.pitch * 1.6, -1, 1);
  // circle the harbour town (or, with no town, a point on the north plateau), breathing in and out
  const c = titleCircuit();
  const cx = c.x, cz = c.z, R = c.r * (1 + 0.22 * Math.sin(t * 0.13));
  const dx = f.pos.x - cx, dz = f.pos.z - cz;
  const r = Math.hypot(dx, dz) || 1;
  // clockwise tangent (seen from above), corrected toward the ring
  const tx = -dz / r, tz = dx / r;
  const k = THREE.MathUtils.clamp((r - R) / 140, -1, 1);
  const wx = tx - (dx / r) * k, wz = tz - (dz / r) * k;
  let d = Math.atan2(wx, -wz) - f.yaw;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  pilot.turn = THREE.MathUtils.clamp(d * 1.3, -0.7, 0.7);
  // the camera rides on her outside shoulder and looks in across her, so the town is the backdrop
  if (c.r < 300) game.chase.orbit = 1.78 + 0.16 * Math.sin(t * 0.09);
  return pilot;
}

const _bl = new THREE.Vector3(), _br = new THREE.Vector3();
const _sp = [0, 0, 0, 0];
function advance(dt, ctl) {
  const t = game.time;
  const { flight, rider, chase, terrain, wake, fx, vortex } = game;
  game.gameplay.update(dt, ctl);             // may take the broom over (flight.auto) to land it
  flight.update(dt, ctl, t);
  rider.update(dt, t, flight, terrain);
  if (flight.touchdown > 0) fx.slam(flight, flight.touchdown, rider.sunVis);
  // the wake: step the vortex simulation, then let it blow over the ground field
  vortex.update(dt, flight, t, fx.env.wind);
  wake.update(dt, flight);
  // (the title screen's self-flying broom leaves the meadow as it found it)
  if (game.state === 'play' || params.has('debug')) game.strip.update(dt);
  if (!game.freeCam) {
    chase.update(dt, t, (x, z) => flight.surfaceAt(x, z, t));
    game.fov = chase.fovOut;
  }
  if (game.rig && !game.freeCam) {
    // debug rig: camera offset in the rider's frame (right, up, back), looking at the rider
    const r = game.rig, f = flight.fwd, hl = Math.hypot(f.x, f.z) || 1;
    const rx = -f.z / hl, rz = f.x / hl;
    camera.position.set(flight.pos.x + rx * r[0] - (f.x / hl) * r[2], flight.pos.y + r[1], flight.pos.z + rz * r[0] - (f.z / hl) * r[2]);
    camera.up.set(0, 1, 0);
    camera.lookAt(flight.pos.x + (f.x / hl) * (r[3] || 0), flight.pos.y + (r[4] || 0), flight.pos.z + (f.z / hl) * (r[3] || 0));
    game.fov = r[5] || 60;
  }
  fx.update(dt, t, flight, camera, rider.sunVis, pipeline.size, pipeline.reversed);
  // trails off the two edges of the bristle head
  rider.group.updateMatrixWorld(true);
  _bl.set(-0.17, -0.02, 1.16).applyMatrix4(rider.group.matrixWorld);
  _br.set(0.17, -0.02, 1.16).applyMatrix4(rider.group.matrixWorld);
  const trail = THREE.MathUtils.clamp((flight.speed - 34) / 26, 0, 1) * 0.42 + flight.boosting * 0.5;
  fx.updateRibbons(dt, _bl, _br, camera.position, trail);
  game.river.update(dt, fx.sprites, camera.position, fx.sunTint(rider.sunVis));
  // wind seeds
  const got = game.seeds.update(dt, flight.pos);
  if (got) {
    const n = game.seeds.count, total = game.seeds.total;
    game.sound.chime(n - 1);
    terrain.splatAt(got.x, got.z, _sp);
    fx.burst(got.x, got.y, got.z, 90, _sp[1], 0.3 + 0.7 * rider.sunVis, 9);
    flight.gust = Math.min(1, flight.gust + 0.4);
    $('seedCount').textContent = n;
    if (n === total) toast('every seed caught — the whole island is on the wind');
    else if (n === 1) toast('a wind seed — there are more out there');
    else if (n % 6 === 0) toast(`${total - n} seeds still adrift`);
  }
  game.places?.update(dt, flight, t);
  game.town?.streamUpdate?.(flight.pos, (tw) => { if (game.state === 'play') toast(`前方区域已加载 · ${tw.name}`); });
  game.town?.ambient?.(dt, fx, camera);
  game.shore?.update(dt, flight, t);
  U.uRider.value.set(flight.pos.x, flight.pos.y, flight.pos.z, flight.speed);
  U.uRiderVel.value.copy(flight.vel);
  pipeline.params.speed = THREE.MathUtils.clamp((flight.speed - 30) / 45, 0, 1);
  game.onStep?.(dt);
}

function step(dt) {
  game.time += dt;
  U.uTime.value = game.time;
  const { input, chase } = game;
  input.update(dt);
  if (game.state === 'play') {
    if (input.take('KeyC')) toast(`camera · ${chase.next()}`);
    if (input.take('KeyI')) { input.invert = !input.invert; toast(input.invert ? 'pitch inverted' : 'pitch normal'); }
    if (input.take('KeyP')) $('hud').classList.toggle('quiet');
    if (input.take('KeyM')) toast(game.sound.toggleMute() ? 'sound off' : 'sound on');
  }
  advance(dt, game.override || (game.state === 'play' ? input : autopilot()));
  applyFov();
  const f = game.flight;
  game.sound.update(dt, { speed: f.speed, boosting: f.boosting, contact: game.fx.contact, surface: game.fx.surface, roll: f.roll, shore: Math.max(shoreNear(dt), (game.river.near || 0) * 1.6), agl: f.agl * (game.river.near > 0.2 ? 0.2 : 1) });
  hud(dt);
}

function render(dt) {
  // a window with no size yet (hidden, minimised) has no render targets: wait for one
  if (!pipeline.sceneRT) { resize(); if (!pipeline.sceneRT) return; }
  camera.updateMatrixWorld();
  U.uCamPos.value.copy(camera.position);
  game.rider.renderShadow(pipeline.reversed, game.flight.agl);
  if (game.wantReflection) game.water.renderReflection(camera, pipeline.size);
  else if (game.water?.reflOn) game.water.reflOn.value = 0;
  game.terrain.select(game.terrain.mainView, camera);
  game.meadow.update(camera);
  game.town.update(dt, U.uTime.value, camera);
  game.water.update(camera);
  renderer.info.reset();
  if (wxui) wxui.draw(dt);
  pipeline.render(world, camera, dt);
  game.stats = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, nodes: game.terrain.mainView.count, ...game.meadow.stats, flakes: game.fx.flakes.count, sprites: game.fx.sprites.count };
}
game.step = step;
game.renderOnce = (dt = 1 / 60) => render(dt);

// ---------------------------------------------------------------------------------- hud
let toastTimer = 0;
function toast(msg) {
  if (wxui) wxui.toast(msg);
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  toastTimer = 2.2;
}
game.toast = toast;
let hudAcc = 0, placeNow = '', placeShown = '', placeHold = 0, shoreK = 0, shoreAcc = 0;
/** 0..1: how close the sea is (drives the surf sound). */
function shoreNear(dt) {
  shoreAcc += dt;
  if (shoreAcc > 0.4) {
    shoreAcc = 0;
    const p = game.flight.pos, T = game.terrain;
    let sea = T.heightAt(p.x, p.z) < 0.5 ? 1 : 0;
    for (let i = 0; i < 6 && !sea; i++) { const a = i * 1.047; if (T.heightAt(p.x + Math.cos(a) * 170, p.z + Math.sin(a) * 170) < 0) sea = 0.6; }
    shoreK += (sea - shoreK) * 0.25;
  }
  return shoreK;
}
function placeName() {
  const p = game.flight.pos, m = game.terrain.meta, T = game.terrain;
  const ground = T.heightAt(p.x, p.z);
  const town = game.town.nameAt(p.x, p.z);
  if (town) return town;
  if (Math.hypot(p.x - m.peak[0], p.z - m.peak[2]) < 240 && p.y > m.peak[1] - 110) return "Wren's Crown";
  for (let i = 0; i < m.fjord.length - 1; i++) {
    const a = m.fjord[i], b = m.fjord[i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / (dx * dx + dz * dz)));
    if (Math.hypot(p.x - a[0] - dx * t, p.z - a[1] - dz * t) < a[2] + 30 && p.y < 170) return 'Hollowmere Sound';
  }
  if (ground < 0.5) {
    if (Math.hypot(p.x - m.lagoon[0], p.z - m.lagoon[1]) < m.lagoon[2] + 120) return 'Lace Bay';
    for (const s of m.stacks) if (Math.hypot(p.x - s[0], p.z - s[1]) < 190) return 'The Sisters';
    return p.z < -900 ? 'The Shale Coast' : 'The Open Blue';
  }
  if (Math.hypot(p.x - m.mountain[0], p.z - m.mountain[1]) < 950 && ground > 165) return 'Mount Wren';
  if (ground < 5) return 'Longstrand';
  if (p.x < -950 && p.z < -500) return 'Lantern Head';
  if (p.z < -330) return 'Cosmos Down';
  if (p.x < -700) return 'The Westbowl';
  return 'Southmeadow';
}
function hud(dt) {
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) $('toast').classList.remove('show');
  hudAcc += dt;
  if (hudAcc < 0.066) return;
  const step = hudAcc;
  hudAcc = 0;
  const f = game.flight;
  $('speed').textContent = Math.round(f.speed * 3.6);
  $('gustFill').style.width = `${Math.round(f.gust * 100)}%`;
  // compass to the nearest seed, relative to our heading
  const near = game.seeds.nearest(f.pos);
  const comp = $('compass');
  if (near) {
    const brg = Math.atan2(near.seed.x - f.pos.x, -(near.seed.z - f.pos.z)) - f.yaw;
    comp.firstElementChild.style.transform = `rotate(${(brg * 180) / Math.PI}deg)`;
    $('seedDist').textContent = `${Math.round(near.dist / 10) * 10} m`;
  } else comp.style.display = 'none';
  // place names: announce a new region once we have clearly settled into it
  if (game.state === 'play') {
    const name = placeName();
    if (name !== placeNow) { placeNow = name; placeHold = 0; }
    placeHold += step;
    if (placeHold > 1.2 && placeShown !== placeNow) {
      placeShown = placeNow;
      const el = $('place');
      el.classList.remove('show');
      setTimeout(() => { el.textContent = placeShown; el.classList.add('show'); }, 350);
    }
  }
}

// ---------------------------------------------------------------------------------- debug hooks
/** Free camera: position + yaw/pitch in degrees (yaw 0 looks north, +yaw turns east). */
game.view = (x, y, z, yaw = 0, pitch = 0) => {
  game.freeCam = true;
  camera.position.set(x, y, z);
  camera.rotation.set(0, 0, 0);
  camera.rotation.order = 'YXZ';
  camera.rotation.y = (-yaw * Math.PI) / 180;
  camera.rotation.x = (pitch * Math.PI) / 180;
  camera.updateMatrixWorld();
  game.fov = 64;
  pipeline.hasPrev = false;
  return [x, y, z];
};
game.viewAGL = (x, agl, z, yaw = 0, pitch = 0) => game.view(x, Math.max(game.terrain.heightAt(x, z), 0) + agl, z, yaw, pitch);
/** Put the rider somewhere and let the chase camera follow again. */
game.fly = (x, z, agl = 6, yawDeg = 0, speed = SPEEDS.CRUISE, pitchDeg = 0) => {
  game.freeCam = false;
  game.wake.reset();
  game.vortex.reset();
  for (const r of game.fx.ribbons) r.reset();
  const f = game.flight;
  f.place(x, z, agl, yawDeg);
  f.speed = speed;
  f.pitch = (pitchDeg * Math.PI) / 180;
  game.chase.snap();
  pipeline.hasPrev = false;
};
/** Run the sim for a while under a fixed control input (scripted captures). */
game.sim = (seconds, ctl = {}, dt = 1 / 60) => {
  const c = { turn: 0, pitch: 0, boost: false, brake: false, ...ctl };
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) {
    game.time += dt;
    U.uTime.value = game.time;
    advance(dt, c);
  }
  applyFov();
  game.override = c;
  const f = game.flight;
  return { pos: f.pos.toArray().map((v) => +v.toFixed(1)), agl: +f.agl.toFixed(2), speed: +f.speed.toFixed(1), pitch: +f.pitch.toFixed(2) };
};
/**
 * Render at an exact size and save the frame to .shots/<name>.jpg through the dev server.
 * steps > 1 advances the simulation first (so motion blur and particles have history).
 */
game.shot = async (name = 'shot', w = 1920, h = 1080, steps = 2, dt = 1 / 60) => {
  game.capturing = true;
  const keepScale = pipeline.scale;
  pipeline.scale = 1;
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    pipeline.setSize(w, h, 1);
    camera.aspect = w / h;
    applyFov();
    for (let i = 0; i < steps; i++) {
      if (!game.paused) step(dt);
      render(dt);
    }
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.93));
    const res = await fetch(`/__save/${name}.jpg`, { method: 'POST', body: blob });
    return `${name}.jpg ${res.status} ${blob.size}`;
  } finally {
    game.capturing = false;
    pipeline.scale = keepScale;
    resize();
  }
};

boot().catch((e) => {
  const msg = e?.message || String(e);
  $('loadStatus').textContent = `加载失败: ${msg}`;
  const err = $('bootErr');
  if (err) { err.style.display = 'block'; err.textContent = `加载失败: ${msg}`; }
  showFatal(msg);
});
