import * as THREE from 'three';

const gsap = window.gsap;
const STOPS = [
  [0, '#0b2a40', '#4cc9f0'],
  [100, '#2a2118', '#ff9a4d'],
  [250, '#2b0f1a', '#ff4d6d'],
];
const col = (h) => new THREE.Color(h);
function palette(aqi) {
  let a = STOPS[0]; let b = STOPS[1];
  if (aqi >= STOPS[1][0]) { a = STOPS[1]; b = STOPS[2]; }
  const t = THREE.MathUtils.clamp((aqi - a[0]) / (b[0] - a[0]), 0, 1);
  return { bg: col(a[1]).lerp(col(b[1]), t), glow: col(a[2]).lerp(col(b[2]), t) };
}
const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

const PARTICLE_VS = `
uniform float uTime, uDensity, uSize, uPx, uWrap; uniform vec3 uBox;
attribute float aRand; attribute float aSeed; varying float vA;
void main(){
  vec3 p = position;
  p.x += sin(uTime*0.15+aSeed*20.)*2.5; p.y += sin(uTime*0.2+aSeed*30.)*1.2; p.z += cos(uTime*0.12+aSeed*10.)*2.5;
  if(uWrap>0.5){ p.x = mod(p.x + uTime*(aSeed-0.5)*2.0 + uBox.x*0.5, uBox.x) - uBox.x*0.5; }
  vec4 mv = modelViewMatrix*vec4(p,1.);
  float on = step(aRand, uDensity);
  gl_PointSize = uSize*(0.5+aSeed)*on*uPx/(-mv.z);
  gl_Position = projectionMatrix*mv;
  vA = on*(0.2+0.45*aSeed);
}`;
const PARTICLE_FS = `
uniform vec3 uColor; varying float vA;
void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,.05,d)*vA; if(a<.01) discard; gl_FragColor=vec4(uColor,a); }`;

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

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,255,255,.85)'); r.addColorStop(0.5, 'rgba(255,255,255,.2)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const px = Math.min(window.devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(px);
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x2a2118, 0.01);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 700);
  const cam = { px: 0, py: 14, pz: 52, tx: 0, ty: 13, tz: -40 };
  const st = { aqi: 80, protect: 0, inner: 1 };
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  window.addEventListener('pointermove', (e) => { mouse.x = e.clientX / innerWidth - 0.5; mouse.y = e.clientY / innerHeight - 0.5; });

  // ground + road
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshBasicMaterial({ color: 0x0b0d12 }));
  ground.rotation.x = -Math.PI / 2; scene.add(ground);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(11, 900), new THREE.MeshBasicMaterial({ color: 0x14161d }));
  road.rotation.x = -Math.PI / 2; road.position.y = 0.03; scene.add(road);

  // buildings
  const mats = []; const items = [];
  for (let x = -130; x <= 130; x += 9) for (let z = 44; z >= -200; z -= 9) {
    const n = x * 31 + z * 17;
    if (Math.abs(x) < 8) continue;
    if (z > -20 && x > -9 && x < 27) continue;
    if (hash(n) < 0.14) continue;
    const near = 1 - Math.min(1, Math.abs(x) / 150);
    const h = 7 + Math.pow(hash(n + 3), 2) * 40 * (0.4 + near) + (z < -60 ? 8 * hash(n + 9) : 0);
    items.push({ x: x + (hash(n + 5) - 0.5) * 2, z: z + (hash(n + 7) - 0.5) * 2, w: 4.5 + hash(n + 1) * 3, d: 4.5 + hash(n + 2) * 3, h });
  }
  const bg = new THREE.BoxGeometry(1, 1, 1); bg.translate(0, 0.5, 0);
  const bmat = new THREE.ShaderMaterial({
    vertexShader: BUILD_VS, fragmentShader: BUILD_FS,
    uniforms: { uFog: { value: new THREE.Color() }, uFogD: { value: 0.01 }, uGlow: { value: new THREE.Color() }, uLit: { value: 0.35 } },
  });
  mats.push(bmat);
  const city = new THREE.InstancedMesh(bg, bmat, items.length);
  const m4 = new THREE.Matrix4();
  items.forEach((b, i) => { m4.compose(new THREE.Vector3(b.x, 0, b.z), new THREE.Quaternion(), new THREE.Vector3(b.w, b.h, b.d)); city.setMatrixAt(i, m4); });
  city.frustumCulled = false; scene.add(city);

  // sun / haze glow
  const sunMat = new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, fog: false, opacity: 0.9 });
  const sun = new THREE.Sprite(sunMat); sun.position.set(-50, 34, -240); sun.scale.set(190, 190, 1); scene.add(sun);

  // smog field
  function makeField(count, box, size, wrap, radialDome) {
    const pos = new Float32Array(count * 3); const rnd = new Float32Array(count); const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      if (radialDome) {
        const r = radialDome * Math.cbrt(Math.random()); const th = Math.random() * Math.PI * 2; const ph = Math.acos(Math.random());
        pos.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th)], i * 3);
      } else pos.set([(Math.random() - 0.5) * box.x, (Math.random() - 0.5) * box.y, (Math.random() - 0.5) * box.z], i * 3);
      rnd[i] = Math.random(); seed[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aRand', new THREE.BufferAttribute(rnd, 1)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VS, fragmentShader: PARTICLE_FS, transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uDensity: { value: 0.5 }, uSize: { value: size }, uPx: { value: px * (innerHeight / 900) * 1.6 }, uWrap: { value: wrap ? 1 : 0 }, uBox: { value: new THREE.Vector3(box.x, box.y, box.z) }, uColor: { value: new THREE.Color('#d9c4a8') } },
    });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; return pts;
  }
  const box = { x: 240, y: 48, z: 260 };
  const field = makeField(9000, box, 300, true); field.position.set(0, 24, -60); scene.add(field);

  // traffic lights
  const TN = 140; const tpos = new Float32Array(TN * 3); const tcol = new Float32Array(TN * 3); const tz = [];
  for (let i = 0; i < TN; i++) {
    const dir = i % 2 ? 1 : -1; const lane = (1.2 + Math.random() * 3.4) * dir;
    tpos.set([lane, 0.5, 60 - Math.random() * 280], i * 3); tz.push({ v: (6 + Math.random() * 10) * -dir });
    tcol.set(dir > 0 ? [1, 0.2, 0.15] : [1, 0.95, 0.8], i * 3);
  }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(tpos, 3)); tg.setAttribute('color', new THREE.BufferAttribute(tcol, 3));
  const traffic = new THREE.Points(tg, new THREE.PointsMaterial({ size: 0.8, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
  traffic.frustumCulled = false; scene.add(traffic);

  // house + protective dome
  const home = new THREE.Group(); home.position.set(14, 0, 18); scene.add(home);
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.8, 3.6), new THREE.MeshBasicMaterial({ color: 0x232b3b }));
  body.position.y = 1.4; home.add(body);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.6, 1.8, 4), new THREE.MeshBasicMaterial({ color: 0x5a3434 }));
  roof.position.y = 3.7; roof.rotation.y = Math.PI / 4; home.add(roof);
  const winMat = new THREE.MeshBasicMaterial({ color: 0xffc766 });
  [[-1.1, 1.7], [1.1, 1.7]].forEach(([x, y]) => { const w = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), winMat); w.position.set(x, y, 1.81); home.add(w); });
  const door = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.5), new THREE.MeshBasicMaterial({ color: 0x0e1117 })); door.position.set(0, 0.75, 1.81); home.add(door);

  const R = 6.6;
  const domeGeo = new THREE.SphereGeometry(R, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2);
  const domeMat = new THREE.MeshBasicMaterial({ color: 0x5cf2c3, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, fog: false });
  const dome = new THREE.Mesh(domeGeo, domeMat); home.add(dome);
  const wireMat = new THREE.MeshBasicMaterial({ color: 0x5cf2c3, wireframe: true, transparent: true, opacity: 0.1, depthWrite: false, fog: false });
  const wire = new THREE.Mesh(new THREE.SphereGeometry(R * 1.002, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), wireMat); home.add(wire);
  const inner = makeField(650, box, 170, false, R - 0.4); home.add(inner);
  const ring = new THREE.Mesh(new THREE.RingGeometry(R - 0.15, R, 64), new THREE.MeshBasicMaterial({ color: 0x5cf2c3, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, fog: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; home.add(ring);

  function apply() {
    const { bg, glow } = palette(st.aqi);
    const t = THREE.MathUtils.clamp(st.aqi / 300, 0, 1);
    const fogD = 0.0055 + t * 0.026;
    scene.fog.color.copy(bg); scene.fog.density = fogD; renderer.setClearColor(bg);
    ground.material.color.copy(bg).multiplyScalar(0.35); road.material.color.copy(bg).multiplyScalar(0.55);
    bmat.uniforms.uFog.value.copy(bg); bmat.uniforms.uFogD.value = fogD; bmat.uniforms.uGlow.value.copy(glow);
    sunMat.color.copy(glow); sunMat.opacity = 0.55 + t * 0.4; sun.scale.setScalar(160 + t * 120);
    const dens = THREE.MathUtils.clamp(0.07 + (st.aqi / 260) * 0.93, 0.07, 1);
    const pc = glow.clone().lerp(col('#d8c7b0'), 0.55);
    for (const f of [field, inner]) { f.material.uniforms.uColor.value.copy(pc); }
    field.material.uniforms.uDensity.value = dens;
    inner.material.uniforms.uDensity.value = dens * st.inner;
    const dc = col('#ff6b6b').lerp(col('#5cf2c3'), st.protect);
    domeMat.color.copy(dc); wireMat.color.copy(dc); ring.material.color.copy(dc);
    domeMat.opacity = 0.07 + st.protect * 0.12; wireMat.opacity = 0.06 + st.protect * 0.16;
    winMat.color.setRGB(1, 0.78 - t * 0.12, 0.4);
  }

  function resize() {
    const w = innerWidth; const h = innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 70 : 55; camera.updateProjectionMatrix();
    for (const f of [field, inner]) f.material.uniforms.uPx.value = px * (h / 900) * 1.6;
  }
  window.addEventListener('resize', resize); resize();

  const clock = new THREE.Clock(); let running = true; let paused = false; let gen = 0;
  function frame(g) {
    if (g !== gen || !running || paused) return;
    const dt = Math.min(clock.getDelta(), 0.05); const t = clock.elapsedTime * (reduceMotion ? 0.2 : 1);
    mouse.sx += (mouse.x - mouse.sx) * 0.04; mouse.sy += (mouse.y - mouse.sy) * 0.04;
    camera.position.set(cam.px + mouse.sx * 4, cam.py - mouse.sy * 2.2, cam.pz);
    camera.lookAt(cam.tx, cam.ty, cam.tz);
    field.material.uniforms.uTime.value = t; inner.material.uniforms.uTime.value = t;
    wire.rotation.y = t * 0.05;
    const p = traffic.geometry.attributes.position;
    if (!reduceMotion) for (let i = 0; i < TN; i++) {
      let z = p.getZ(i) + tz[i].v * dt; if (z > 24) z = -220; if (z < -220) z = 24; p.setZ(i, z);
    }
    p.needsUpdate = true;
    apply(); renderer.render(scene, camera);
    requestAnimationFrame(() => frame(g));
  }
  frame(++gen);
  document.addEventListener('visibilitychange', () => { running = !document.hidden; if (running && !paused) { clock.getDelta(); frame(++gen); } });

  return {
    cam,
    setPaused(p) { paused = p; gen++; if (!p && running) { clock.getDelta(); frame(gen); } },
    setAQI(aqi, instant) { gsap.to(st, { aqi, duration: instant ? 0 : 2, ease: 'power2.inOut' }); },
    setProtection(protect, innerRatio) {
      gsap.to(st, { protect: THREE.MathUtils.clamp(protect, 0, 1), inner: THREE.MathUtils.clamp(innerRatio, 0.04, 1), duration: 1.1, ease: 'power2.out' });
      ring.scale.setScalar(0.35); ring.material.opacity = 0.7;
      gsap.to(ring.scale, { x: 1.7, y: 1.7, z: 1.7, duration: 1.2, ease: 'power2.out' });
      gsap.to(ring.material, { opacity: 0, duration: 1.2, ease: 'power2.out' });
    },
  };
}
