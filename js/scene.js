/**
 * Smog-city background: an instanced skyline, drifting particle haze, traffic lights and a
 * home under a protective dome. The palette and haze density follow the live AQI; the dome
 * colour follows how much of the plan the user has switched on.
 * @module scene
 */
import * as THREE from 'three';
import { particleGeometry, particleMaterial, particleVertexShader, pointScale, randomInBox, randomInSphere } from './gfx/particles.js';
import { prefersReducedMotion } from './utils.js';

const gsap = window.gsap;

/** Colour stops by AQI: [aqi, background, glow]. @type {[number, string, string][]} */
const STOPS = [
  [0, '#0b2a40', '#4cc9f0'],
  [100, '#2a2118', '#ff9a4d'],
  [250, '#2b0f1a', '#ff4d6d'],
];
const MAX_PIXEL_RATIO = 1.75;
const CITY = { span: 130, step: 9, nearZ: 44, farZ: -200, skipChance: 0.14 };
const HAZE = { box: new THREE.Vector3(240, 48, 260), count: 9000, size: 300 };
const TRAFFIC = { count: 140, nearZ: 24, farZ: -220 };
const HOME = { position: [14, 0, 18], domeRadius: 6.6 };
const CAMERA = { fov: 55, portraitFov: 70, start: { px: 0, py: 14, pz: 52, tx: 0, ty: 13, tz: -40 } };

const color = (hex) => new THREE.Color(hex);

/** Background and glow colours for an AQI, interpolated between stops. */
function palette(aqi) {
  let a = STOPS[0];
  let b = STOPS[1];
  if (aqi >= STOPS[1][0]) {
    a = STOPS[1];
    b = STOPS[2];
  }
  const t = THREE.MathUtils.clamp((aqi - a[0]) / (b[0] - a[0]), 0, 1);
  return { bg: color(a[1]).lerp(color(b[1]), t), glow: color(a[2]).lerp(color(b[2]), t) };
}

/** Deterministic pseudo-random in [0, 1) so the skyline is the same on every load. */
const hash = (n) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

const PARTICLE_VS = particleVertexShader({ wobble: [2.5, 1.2, 2.5], speed: [0.15, 0.2, 0.12], alpha: [0.2, 0.45], wrap: true });

const BUILD_VS = `
varying vec3 vW; varying vec3 vN; varying float vId; varying float vH;
void main(){
  vec4 w = modelMatrix*instanceMatrix*vec4(position,1.);
  vW = w.xyz; vN = normalize(mat3(modelMatrix*instanceMatrix)*normal);
  vId = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898,78.233)))*43758.5453);
  vH = instanceMatrix[1][1];
  gl_Position = projectionMatrix*viewMatrix*w;
}`;
const BUILD_FS = `
uniform vec3 uFog; uniform float uFogD; uniform vec3 uGlow; uniform float uLit;
varying vec3 vW; varying vec3 vN; varying float vId; varying float vH;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
void main(){
  vec3 base = mix(vec3(0.07,0.09,0.13), vec3(0.13,0.12,0.15), vId);
  float up = clamp(vN.y,0.,1.);
  base += up*0.04 + (0.5+0.5*vN.x)*0.03;
  base += uGlow*0.06*clamp(vW.y/40.,0.,1.);
  float side = 1.-step(0.5,abs(vN.y));
  float u = abs(vN.x)>0.5 ? vW.z : vW.x;
  vec2 cell = vec2(u/1.7, vW.y/2.3);
  vec2 id = floor(cell); vec2 f = fract(cell);
  float win = step(.22,f.x)*step(f.x,.78)*step(.28,f.y)*step(f.y,.74);
  float lit = step(1.-uLit, h21(id+vId*91.));
  vec3 wc = mix(vec3(1.,.72,.38), vec3(.7,.85,1.), h21(id+3.));
  float dist = length(cameraPosition - vW);
  base += side*win*lit*wc*1.15*step(2.0, vW.y)*smoothstep(28.,70.,dist);
  float fog = 1.-exp(-pow(uFogD*dist,2.));
  gl_FragColor = vec4(mix(base, uFog, clamp(fog,0.,1.)), 1.);
}`;

/** Radial gradient sprite used for the hazy sun. */
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const gradient = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.18, 'rgba(255,255,255,.85)');
  gradient.addColorStop(0.5, 'rgba(255,255,255,.2)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

/** Lay out the skyline: a deterministic grid with gaps for the road and the home. */
function skylineLayout() {
  const items = [];
  for (let x = -CITY.span; x <= CITY.span; x += CITY.step) {
    for (let z = CITY.nearZ; z >= CITY.farZ; z -= CITY.step) {
      const n = x * 31 + z * 17;
      if (Math.abs(x) < 8) continue; // road
      if (z > -20 && x > -9 && x < 27) continue; // clearing around the home
      if (hash(n) < CITY.skipChance) continue;
      const near = 1 - Math.min(1, Math.abs(x) / 150);
      const h = 7 + Math.pow(hash(n + 3), 2) * 40 * (0.4 + near) + (z < -60 ? 8 * hash(n + 9) : 0);
      items.push({ x: x + (hash(n + 5) - 0.5) * 2, z: z + (hash(n + 7) - 0.5) * 2, w: 4.5 + hash(n + 1) * 3, d: 4.5 + hash(n + 2) * 3, h });
    }
  }
  return items;
}

/**
 * Create the background scene on a full-viewport canvas.
 * @param {HTMLCanvasElement} canvas
 */
export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  renderer.setPixelRatio(pixelRatio);
  const scene = new THREE.Scene();
  const fog = new THREE.FogExp2(0x2a2118, 0.01);
  scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.5, 700);
  /** Camera rig driven by ScrollTrigger (position p*, look-at t*). */
  const cam = { ...CAMERA.start };
  const target = { aqi: 80, protect: 0, inner: 1 };
  const reduceMotion = prefersReducedMotion();
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  window.addEventListener('pointermove', (event) => {
    mouse.x = event.clientX / innerWidth - 0.5;
    mouse.y = event.clientY / innerHeight - 0.5;
  });

  // ---- ground + road ------------------------------------------------------
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshBasicMaterial({ color: 0x0b0d12 }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(11, 900), new THREE.MeshBasicMaterial({ color: 0x14161d }));
  road.rotation.x = -Math.PI / 2;
  road.position.y = 0.03;
  scene.add(road);

  // ---- skyline (one instanced mesh) ---------------------------------------
  const items = skylineLayout();
  const buildingGeo = new THREE.BoxGeometry(1, 1, 1);
  buildingGeo.translate(0, 0.5, 0);
  const buildingMat = new THREE.ShaderMaterial({
    vertexShader: BUILD_VS,
    fragmentShader: BUILD_FS,
    uniforms: { uFog: { value: new THREE.Color() }, uFogD: { value: 0.01 }, uGlow: { value: new THREE.Color() }, uLit: { value: 0.35 } },
  });
  const city = new THREE.InstancedMesh(buildingGeo, buildingMat, items.length);
  const m4 = new THREE.Matrix4();
  items.forEach((b, i) => {
    m4.compose(new THREE.Vector3(b.x, 0, b.z), new THREE.Quaternion(), new THREE.Vector3(b.w, b.h, b.d));
    city.setMatrixAt(i, m4);
  });
  city.frustumCulled = false;
  scene.add(city);

  // ---- sun / haze glow ----------------------------------------------------
  const sunMat = new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, fog: false, opacity: 0.9 });
  const sun = new THREE.Sprite(sunMat);
  sun.position.set(-50, 34, -240);
  sun.scale.set(190, 190, 1);
  scene.add(sun);

  // ---- smog particles -----------------------------------------------------
  const px = () => pointScale(pixelRatio, innerHeight);
  function makeField(count, size, positionAt, wrap) {
    const points = new THREE.Points(
      particleGeometry(count, positionAt),
      particleMaterial(PARTICLE_VS, { size, px: px(), wrap, box: HAZE.box, color: '#d9c4a8' }),
    );
    points.frustumCulled = false;
    return points;
  }
  const half = HAZE.box.clone().multiplyScalar(0.5);
  const haze = makeField(HAZE.count, HAZE.size, randomInBox([-half.x, -half.y, -half.z], [half.x, half.y, half.z]), true);
  haze.position.set(0, 24, -60);
  scene.add(haze);

  // ---- traffic lights -----------------------------------------------------
  const trafficPos = new Float32Array(TRAFFIC.count * 3);
  const trafficCol = new Float32Array(TRAFFIC.count * 3);
  const trafficSpeed = [];
  for (let i = 0; i < TRAFFIC.count; i++) {
    const dir = i % 2 ? 1 : -1;
    const lane = (1.2 + Math.random() * 3.4) * dir;
    trafficPos.set([lane, 0.5, 60 - Math.random() * 280], i * 3);
    trafficSpeed.push((6 + Math.random() * 10) * -dir);
    trafficCol.set(dir > 0 ? [1, 0.2, 0.15] : [1, 0.95, 0.8], i * 3); // tail lights vs headlights
  }
  const trafficGeo = new THREE.BufferGeometry();
  trafficGeo.setAttribute('position', new THREE.BufferAttribute(trafficPos, 3));
  trafficGeo.setAttribute('color', new THREE.BufferAttribute(trafficCol, 3));
  const traffic = new THREE.Points(trafficGeo, new THREE.PointsMaterial({ size: 0.8, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
  traffic.frustumCulled = false;
  scene.add(traffic);

  // ---- home + protective dome ---------------------------------------------
  const home = new THREE.Group();
  home.position.set(HOME.position[0], HOME.position[1], HOME.position[2]);
  scene.add(home);
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.8, 3.6), new THREE.MeshBasicMaterial({ color: 0x232b3b }));
  body.position.y = 1.4;
  home.add(body);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.6, 1.8, 4), new THREE.MeshBasicMaterial({ color: 0x5a3434 }));
  roof.position.y = 3.7;
  roof.rotation.y = Math.PI / 4;
  home.add(roof);
  const windowMat = new THREE.MeshBasicMaterial({ color: 0xffc766 });
  [
    [-1.1, 1.7],
    [1.1, 1.7],
  ].forEach(([x, y]) => {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), windowMat);
    w.position.set(x, y, 1.81);
    home.add(w);
  });
  const door = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.5), new THREE.MeshBasicMaterial({ color: 0x0e1117 }));
  door.position.set(0, 0.75, 1.81);
  home.add(door);

  const R = HOME.domeRadius;
  const domeMat = new THREE.MeshBasicMaterial({ color: 0x5cf2c3, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, fog: false });
  home.add(new THREE.Mesh(new THREE.SphereGeometry(R, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), domeMat));
  const wireMat = new THREE.MeshBasicMaterial({ color: 0x5cf2c3, wireframe: true, transparent: true, opacity: 0.1, depthWrite: false, fog: false });
  const wire = new THREE.Mesh(new THREE.SphereGeometry(R * 1.002, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), wireMat);
  home.add(wire);
  const inner = makeField(650, 170, randomInSphere(R - 0.4), false);
  home.add(inner);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x5cf2c3, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, fog: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(R - 0.15, R, 64), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  home.add(ring);

  /** Push the current AQI / protection targets into every material. */
  function applyLook() {
    const { bg, glow } = palette(target.aqi);
    const t = THREE.MathUtils.clamp(target.aqi / 300, 0, 1);
    const fogDensity = 0.0055 + t * 0.026;
    fog.color.copy(bg);
    fog.density = fogDensity;
    renderer.setClearColor(bg);
    ground.material.color.copy(bg).multiplyScalar(0.35);
    road.material.color.copy(bg).multiplyScalar(0.55);
    buildingMat.uniforms.uFog.value.copy(bg);
    buildingMat.uniforms.uFogD.value = fogDensity;
    buildingMat.uniforms.uGlow.value.copy(glow);
    sunMat.color.copy(glow);
    sunMat.opacity = 0.55 + t * 0.4;
    sun.scale.setScalar(160 + t * 120);
    const density = THREE.MathUtils.clamp(0.07 + (target.aqi / 260) * 0.93, 0.07, 1);
    const particleColor = glow.clone().lerp(color('#d8c7b0'), 0.55);
    haze.material.uniforms.uColor.value.copy(particleColor);
    inner.material.uniforms.uColor.value.copy(particleColor);
    haze.material.uniforms.uDensity.value = density;
    inner.material.uniforms.uDensity.value = density * target.inner;
    const domeColor = color('#ff6b6b').lerp(color('#5cf2c3'), target.protect);
    domeMat.color.copy(domeColor);
    wireMat.color.copy(domeColor);
    ringMat.color.copy(domeColor);
    domeMat.opacity = 0.07 + target.protect * 0.12;
    wireMat.opacity = 0.06 + target.protect * 0.16;
    windowMat.color.setRGB(1, 0.78 - t * 0.12, 0.4);
  }

  function resize() {
    const w = innerWidth;
    const h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? CAMERA.portraitFov : CAMERA.fov;
    camera.updateProjectionMatrix();
    haze.material.uniforms.uPx.value = px();
    inner.material.uniforms.uPx.value = px();
  }
  window.addEventListener('resize', resize);
  resize();

  // ---- render loop (generation counter cancels stale rAF chains) ----------
  const clock = new THREE.Clock();
  let visible = true;
  let paused = false;
  let generation = 0;

  function moveTraffic(dt) {
    const pos = traffic.geometry.attributes.position;
    for (let i = 0; i < TRAFFIC.count; i++) {
      let z = pos.getZ(i) + trafficSpeed[i] * dt;
      if (z > TRAFFIC.nearZ) z = TRAFFIC.farZ;
      if (z < TRAFFIC.farZ) z = TRAFFIC.nearZ;
      pos.setZ(i, z);
    }
    pos.needsUpdate = true;
  }

  function frame(gen) {
    if (gen !== generation || !visible || paused) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime * (reduceMotion ? 0.2 : 1);
    mouse.sx += (mouse.x - mouse.sx) * 0.04;
    mouse.sy += (mouse.y - mouse.sy) * 0.04;
    camera.position.set(cam.px + mouse.sx * 4, cam.py - mouse.sy * 2.2, cam.pz);
    camera.lookAt(cam.tx, cam.ty, cam.tz);
    haze.material.uniforms.uTime.value = t;
    inner.material.uniforms.uTime.value = t;
    wire.rotation.y = t * 0.05;
    if (!reduceMotion) moveTraffic(dt);
    applyLook();
    renderer.render(scene, camera);
    requestAnimationFrame(() => frame(gen));
  }
  const restart = () => {
    clock.getDelta();
    frame(++generation);
  };
  restart();
  document.addEventListener('visibilitychange', () => {
    visible = !document.hidden;
    if (visible && !paused) restart();
  });

  return {
    cam,
    /** Pause rendering (used while the 3D Lab covers the page). */
    setPaused(flag) {
      paused = flag;
      generation++;
      if (!flag && visible) restart();
    },
    /** Animate palette and haze to a new AQI. */
    setAQI(aqi, instant) {
      gsap.to(target, { aqi, duration: instant ? 0 : 2, ease: 'power2.inOut' });
    },
    /** Animate dome colour (0–1 protection) and haze inside the dome (ratio of outdoor). */
    setProtection(protect, innerRatio) {
      gsap.to(target, { protect: THREE.MathUtils.clamp(protect, 0, 1), inner: THREE.MathUtils.clamp(innerRatio, 0.04, 1), duration: 1.1, ease: 'power2.out' });
      ring.scale.setScalar(0.35);
      ringMat.opacity = 0.7;
      gsap.to(ring.scale, { x: 1.7, y: 1.7, z: 1.7, duration: 1.2, ease: 'power2.out' });
      gsap.to(ringMat, { opacity: 0, duration: 1.2, ease: 'power2.out' });
    },
  };
}
