// 3D Home Air Lab — interactive cutaway house showing where smog gets in and what each choice changes.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { catFor, aqiFromPm25 } from './engine.js';

const gsap = window.gsap;

export const HOT = {
  stove: { title: 'Cooking', body: 'Cooking adds roughly 10–30 µg/m³ around meals. Lid on, hood on and medium heat cut it sharply; induction or clean LPG removes most of it.', toggle: 'clean', cta: 'Cook cleaner' },
  heater: { title: 'Wood / coal fire', body: 'Burning solid fuel indoors adds roughly 15–25 µg/m³ in the evening and feeds neighbourhood smog. An electric heater or heat pump removes that source.', toggle: 'noburn', cta: 'Stop indoor burning' },
  purifier: { title: 'HEPA / DIY filter', body: 'A purifier in the bedroom typically cuts room PM2.5 by 50–80%. Keep the door closed and run it 30 minutes before bed.', toggle: 'purifier', cta: 'Run a filter' },
  window: { title: 'Windows & leaks', body: 'Shut windows at peak hours, air out only in the cleanest hour, and seal gaps. Indoor levels fall from ~85% to ~50% of outdoor levels.', toggle: 'sealed', cta: 'Seal up' },
};
const FOCUS = { stove: [-5.8, 1, -3.8], heater: [-7.2, 1, 2], purifier: [6.2, 1, -2.8], window: [-8, 2.2, -0.5] };

// Estimated PM2.5 (µg/m³) per room from outdoor level + choices. Same factors as the main exposure model.
export function rooms(out, s) {
  const inf = s.sealed ? 0.5 : 0.85;
  const cook = s.cookType === 'biomass' ? (s.clean ? 8 : 28) : s.cookType === 'gas' ? (s.clean ? 3 : 10) : 0;
  const burn = s.burnPossible && !s.noburn ? 18 : 0;
  const living = out * inf + cook + burn;
  let bed = out * inf * 0.97 + 0.3 * (cook + burn);
  if (s.purifier) bed *= 0.45;
  return { out, living, bed, cook, burn };
}

const VS = `uniform float uSize,uDensity,uPx,uTime; attribute float aRand; attribute float aSeed; varying float vA;
void main(){ vec3 p=position; p.x+=sin(uTime*.4+aSeed*20.)*.25; p.y+=sin(uTime*.5+aSeed*30.)*.2; p.z+=cos(uTime*.35+aSeed*10.)*.25;
 vec4 mv=modelViewMatrix*vec4(p,1.); float on=step(aRand,uDensity); gl_PointSize=uSize*(.5+aSeed)*on*uPx/(-mv.z); gl_Position=projectionMatrix*mv; vA=on*(.25+.5*aSeed); }`;
const FS = `uniform vec3 uColor; varying float vA; void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,.05,d)*vA; if(a<.01) discard; gl_FragColor=vec4(uColor,a); }`;

const dens = (c) => THREE.MathUtils.clamp(0.04 + (c / 260) * 0.92, 0.04, 1);
function smogColor(aqi) {
  const a = new THREE.Color('#9fd8ff'); const b = new THREE.Color('#ffb27a'); const c = new THREE.Color('#ff6b8b');
  return aqi <= 100 ? a.lerp(b, aqi / 100) : b.lerp(c, Math.min(1, (aqi - 100) / 200));
}

export function createLab(canvas, tagsEl, { onSelect } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const pr = Math.min(devicePixelRatio || 1, 1.75); renderer.setPixelRatio(pr);
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#0a0d14'); scene.fog = new THREE.FogExp2('#0a0d14', 0.012);
  const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 200); camera.position.set(3, 8.5, 18);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.07, minDistance: 8, maxDistance: 42, maxPolarAngle: 1.5, autoRotate: true, autoRotateSpeed: 0.5 });
  controls.target.set(0, 1.8, 0); controls.addEventListener('start', () => { controls.autoRotate = false; });

  scene.add(new THREE.AmbientLight(0xa9b8d8, 1.25));
  scene.add(new THREE.HemisphereLight(0xaac4ff, 0x553a30, 0.9));
  const sun = new THREE.DirectionalLight(0xffe2c0, 1.7); sun.position.set(-10, 18, 14); scene.add(sun);
  const lamp = new THREE.PointLight(0xffb866, 18, 14); lamp.position.set(-3, 3.2, -1); scene.add(lamp);
  const lamp2 = new THREE.PointLight(0xffb866, 10, 12); lamp2.position.set(4, 3, 0); scene.add(lamp2);

  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05, ...o });
  const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); scene.add(m); return m; };

  // ground + house shell (front open = cutaway)
  const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 64), std(0x10141d)); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.31; scene.add(ground);
  box(16.6, 0.3, 9.6, std(0x3a4258), 0, -0.15, 0);
  const wallMat = std(0x2b3446, { transparent: true, opacity: 0.9 });
  box(16.4, 4, 0.25, wallMat, 0, 2, -4.6);
  box(0.25, 4, 9.2, wallMat, -8.2, 2, 0); box(0.25, 4, 9.2, wallMat, 8.2, 2, 0);
  box(0.2, 4, 6.6, std(0x39425a), 0, 2, -1.3); // partition (door gap at the front)
  const trim = std(0x596486); box(16.6, 0.15, 0.3, trim, 0, 4.05, -4.6); box(0.3, 0.15, 9.4, trim, -8.2, 4.05, 0); box(0.3, 0.15, 9.4, trim, 8.2, 4.05, 0);
  box(0.25, 0.15, 3, trim, 0, 4.05, 3.1);

  // furniture
  box(3.2, 0.7, 1.2, std(0x5a4a6a), -3, 0.35, -3.6); box(3.2, 0.5, 0.3, std(0x4a3c58), -3, 1, -4.1);
  box(1.6, 0.08, 1, std(0x6b4a34), -3, 0.5, -0.5); box(0.1, 0.5, 0.1, std(0x40342a), -3.6, 0.25, -0.2); box(0.1, 0.5, 0.1, std(0x40342a), -2.4, 0.25, -0.8);
  box(3.2, 0.6, 2.2, std(0x35506b), 4.4, 0.3, -3.1); box(1.2, 0.18, 0.7, std(0xe6e1d6), 3.4, 0.7, -3.7); box(3.2, 0.25, 2.2, std(0xd9d4ca), 4.6, 0.7, -3.1);
  box(4.4, 0.04, 3, std(0x4a3640), 4, 0.02, 1);

  // windows (sash slides up when open)
  const hotMeshes = [];
  function makeWindow(x, y, z, ry) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; scene.add(g);
    const fm = std(0xc9d2e8);
    [[2.3, 0.1, 0, 0.8], [2.3, 0.1, 0, -0.8], [0.1, 1.7, 1.1, 0], [0.1, 1.7, -1.1, 0]].forEach(([w, h, px, py]) => { const f = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.18), fm); f.position.set(px, py, 0); g.add(f); });
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.5), new THREE.MeshStandardMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.35, emissive: 0x3a6a8a, emissiveIntensity: 0.4, side: THREE.DoubleSide }));
    pane.userData.hot = 'window'; g.add(pane); hotMeshes.push(pane); return { g, pane };
  }
  const wins = [makeWindow(-8.2, 2.2, -0.5, Math.PI / 2), makeWindow(-4, 2.3, -4.6, 0), makeWindow(4, 2.3, -4.6, 0)];

  // stove + hood
  const stove = new THREE.Group(); stove.position.set(-5.8, 0, -3.9); scene.add(stove);
  const sb = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1, 1), std(0x2a2f3a, { metalness: 0.4 })); sb.position.y = 0.5; sb.userData.hot = 'stove'; stove.add(sb); hotMeshes.push(sb);
  const coilMat = new THREE.MeshStandardMaterial({ color: 0x331a10, emissive: 0xff6a1a, emissiveIntensity: 1.4 });
  [-0.4, 0.4].forEach((x) => { const c = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.05, 8, 24), coilMat); c.rotation.x = Math.PI / 2; c.position.set(x, 1.04, 0); stove.add(c); });
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.5, 1.1), new THREE.MeshStandardMaterial({ color: 0x9aa7bd, emissive: 0x2a7fff, emissiveIntensity: 0.6 })); hood.position.set(0, 3, 0); hood.userData.hot = 'stove'; stove.add(hood); hotMeshes.push(hood);

  // fireplace / heater
  const heater = new THREE.Group(); heater.position.set(-7.3, 0, 2); scene.add(heater);
  const hb = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.6, 1.7), std(0x2a2020)); hb.position.y = 0.8; hb.userData.hot = 'heater'; heater.add(hb); hotMeshes.push(hb);
  const fireMat = new THREE.MeshStandardMaterial({ color: 0x220f08, emissive: 0xff5a14, emissiveIntensity: 2 });
  const fire = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, 1.1), fireMat); fire.position.set(0.62, 0.6, 0); heater.add(fire);

  // purifier (+ ghost when off)
  const pur = new THREE.Group(); pur.position.set(6.3, 0, -2.6); scene.add(pur);
  const pb = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 1.3, 24), std(0xe9f4f1)); pb.position.y = 0.65; pb.userData.hot = 'purifier'; pur.add(pb);
  const pring = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.04, 8, 32), new THREE.MeshStandardMaterial({ color: 0x5cf2c3, emissive: 0x5cf2c3, emissiveIntensity: 2 })); pring.rotation.x = Math.PI / 2; pring.position.y = 1.3; pur.add(pring);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(2.6, 24, 16), new THREE.MeshBasicMaterial({ color: 0x5cf2c3, transparent: true, opacity: 0.06, depthWrite: false })); halo.position.y = 1; pur.add(halo);
  const ghost = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 1.3, 16), new THREE.MeshBasicMaterial({ color: 0x5cf2c3, wireframe: true, transparent: true, opacity: 0.45 })); ghost.position.set(6.3, 0.65, -2.6); ghost.userData.hot = 'purifier'; scene.add(ghost);
  hotMeshes.push(pb, ghost);

  // particles
  const matFor = (size) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, uniforms: { uSize: { value: size }, uDensity: { value: 0.5 }, uPx: { value: 1 }, uTime: { value: 0 }, uColor: { value: new THREE.Color('#ffb27a') } } });
  function field(n, min, max, size, reject) {
    const pos = new Float32Array(n * 3); const rnd = new Float32Array(n); const seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let p; do { p = [min[0] + Math.random() * (max[0] - min[0]), min[1] + Math.random() * (max[1] - min[1]), min[2] + Math.random() * (max[2] - min[2])]; } while (reject && reject(p));
      pos.set(p, i * 3); rnd[i] = Math.random(); seed[i] = Math.random();
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aRand', new THREE.BufferAttribute(rnd, 1)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const pts = new THREE.Points(g, matFor(size)); pts.frustumCulled = false; scene.add(pts); return pts;
  }
  const inside = (p) => Math.abs(p[0]) < 8.6 && Math.abs(p[2]) < 5 && p[1] < 4.3;
  const outer = field(5200, [-36, 0.2, -24], [36, 16, 24], 70, inside);
  const living = field(900, [-7.9, 0.3, -4.4], [-0.2, 3.8, 4.4], 150);
  const bedroom = field(900, [0.2, 0.3, -4.4], [7.9, 3.8, 4.4], 150);
  const flow = field(110, [-16, 1, -2], [-2, 3, 1], 90); flow.material.uniforms.uDensity.value = 0.2;
  const fl = flow.geometry.attributes.position; const flT = Array.from({ length: 110 }, () => Math.random());
  function plume(x, y, z, n) {
    const p = field(n, [-0.3, 0, -0.3], [0.3, 0, 0.3], 60); const a = p.geometry.attributes.position;
    for (let i = 0; i < n; i++) a.setXYZ(i, x + (Math.random() - 0.5) * 0.7, y + Math.random() * 2.6, z + (Math.random() - 0.5) * 0.7);
    p.material.uniforms.uDensity.value = 0; p.userData = { x, y, z, n }; return p;
  }
  const stovePlume = plume(-5.8, 1.1, -3.9, 70); const firePlume = plume(-7.3, 1.7, 2, 70);
  function riseUpdate(p, dt) {
    const a = p.geometry.attributes.position; const { x, y, z, n } = p.userData;
    for (let i = 0; i < n; i++) { let py = a.getY(i) + dt * 0.7; let px = a.getX(i) + (Math.random() - 0.5) * 0.01; if (py > y + 2.7) { py = y; px = x + (Math.random() - 0.5) * 0.7; } a.setXYZ(i, px, py, a.getZ(i)); }
    a.needsUpdate = true;
  }

  // state
  const cur = { out: 100, living: 80, bed: 60 }; let st = null; let hovering = null; let running = false; let raf = 0;
  const tags = { out: mkTag('Outside'), living: mkTag('Living room'), bed: mkTag('Bedroom') };
  function mkTag(label) { const d = document.createElement('div'); d.className = 'tag3d'; d.innerHTML = `<small>${label}</small><b></b>`; tagsEl.appendChild(d); return d; }
  const anchors = { out: new THREE.Vector3(-13.5, 4.2, 3), living: new THREE.Vector3(-4, 4.8, 0), bed: new THREE.Vector3(4, 4.8, 0) };

  function apply(state) {
    st = state; const r = rooms(state.out, state);
    const col = smogColor(aqiFromPm25(state.out)); [outer, living, bedroom, flow].forEach((p) => p.material.uniforms.uColor.value.copy(col));
    gsap.to(cur, { out: r.out, living: r.living, bed: r.bed, duration: 0.9, ease: 'power2.out' });
    const d = { o: outer.material.uniforms.uDensity.value, l: living.material.uniforms.uDensity.value, b: bedroom.material.uniforms.uDensity.value, f: flow.material.uniforms.uDensity.value };
    gsap.to(d, { o: dens(r.out), l: dens(r.living), b: dens(r.bed), f: (state.sealed ? 0.06 : 0.55) * dens(r.out) + 0.04, duration: 0.9, ease: 'power2.out', onUpdate: () => { outer.material.uniforms.uDensity.value = d.o; living.material.uniforms.uDensity.value = d.l; bedroom.material.uniforms.uDensity.value = d.b; flow.material.uniforms.uDensity.value = d.f; } });
    wins.forEach((w) => gsap.to(w.pane.position, { y: state.sealed ? 0 : 0.7, duration: 0.7, ease: 'power2.inOut' }));
    stovePlume.material.uniforms.uDensity.value = r.cook ? (state.clean ? 0.12 : 0.7) : 0; stovePlume.material.uniforms.uColor.value.set(0xb9a48c);
    firePlume.material.uniforms.uDensity.value = r.burn ? 0.7 : 0; firePlume.material.uniforms.uColor.value.set(0xa08a78);
    gsap.to(hood.scale, { y: state.clean ? 1 : 0.001, x: state.clean ? 1 : 0.001, z: state.clean ? 1 : 0.001, duration: 0.5 });
    coilMat.emissiveIntensity = state.clean ? 0.6 : 1.6;
    fireMat.color.set(r.burn ? 0x220f08 : 0x0a2a33); fireMat.emissive.set(r.burn ? 0xff5a14 : 0x2ad4ff); fireMat.emissiveIntensity = r.burn ? 2.2 : 0.9;
    gsap.to(pur.scale, { x: state.purifier ? 1 : 0.001, y: state.purifier ? 1 : 0.001, z: state.purifier ? 1 : 0.001, duration: 0.6, ease: 'back.out(1.6)' });
    ghost.visible = !state.purifier;
    return r;
  }

  function size() {
    const p = canvas.parentElement; const w = p.clientWidth || innerWidth; const h = p.clientHeight || innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    if (w > 900) camera.setViewOffset(w, h, 190, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    const px = pr * (h / 900) * 1.6; [outer, living, bedroom, flow, stovePlume, firePlume].forEach((p2) => { p2.material.uniforms.uPx.value = px; });
  }
  new ResizeObserver(size).observe(canvas.parentElement); size();

  const clock = new THREE.Clock(); const v = new THREE.Vector3();
  function frame() {
    if (!running) return; raf = requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05); const t = clock.elapsedTime;
    [outer, living, bedroom, stovePlume, firePlume, flow].forEach((p) => { p.material.uniforms.uTime.value = t; });
    // inflow stream through the left window
    for (let i = 0; i < flT.length; i++) {
      flT[i] += dt * 0.12; if (flT[i] > 1) flT[i] = 0; const k = flT[i];
      const y = 1.4 + (i % 7) * 0.22; const z = -1.2 + ((i * 13) % 11) * 0.12;
      fl.setXYZ(i, -17 + k * 15, y + Math.sin(k * 6 + i) * 0.15, z + (k > 0.55 ? (k - 0.55) * ((i % 5) - 2) * 1.4 : 0));
    }
    fl.needsUpdate = true; riseUpdate(stovePlume, dt); riseUpdate(firePlume, dt);
    pring.rotation.z += dt * 2; halo.scale.setScalar(1 + Math.sin(t * 2) * 0.03);
    controls.update();
    renderer.render(scene, camera);
    const cw = canvas.clientWidth; const ch = canvas.clientHeight;
    for (const k of ['out', 'living', 'bed']) {
      v.copy(anchors[k]).project(camera); const el = tags[k];
      if (v.z > 1) { el.style.opacity = 0; continue; }
      el.style.opacity = 1; el.style.transform = `translate(${(v.x * 0.5 + 0.5) * cw}px,${(-v.y * 0.5 + 0.5) * ch}px) translate(-50%,-100%)`;
      const val = cur[k]; const c = catFor(aqiFromPm25(val)).color; const b = el.querySelector('b'); b.textContent = `${Math.round(val)} µg/m³`; b.style.color = c; el.style.borderColor = c;
    }
  }

  // picking
  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2(); let down = null;
  const pick = (e) => { const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); const h = ray.intersectObjects(hotMeshes, false)[0]; return h?.object.userData.hot || null; };
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) { const k = pick(e); if (k) select(k); } down = null; });
  canvas.addEventListener('pointermove', (e) => { const k = pick(e); if (k !== hovering) { hovering = k; canvas.style.cursor = k ? 'pointer' : 'grab'; } });

  function select(key) {
    const f = FOCUS[key]; controls.autoRotate = false;
    if (f) gsap.to(controls.target, { x: f[0] * 0.5, y: f[1] + 0.8, z: f[2] * 0.5, duration: 0.9, ease: 'power2.inOut' });
    const g = { stove, heater, purifier: pur, window: wins[0].g }[key];
    if (g && key !== 'purifier') gsap.fromTo(g.scale, { x: 1, y: 1, z: 1 }, { x: 1.12, y: 1.12, z: 1.12, duration: 0.18, yoyo: true, repeat: 1 });
    onSelect?.(key);
  }

  return {
    apply, select, rooms,
    open() { if (running) return; running = true; size(); clock.getDelta(); frame(); gsap.fromTo(camera.position, { x: 6, y: 16, z: 32 }, { x: 3, y: 8.5, z: 18, duration: 1.6, ease: 'power3.out' }); controls.autoRotate = true; },
    close() { running = false; cancelAnimationFrame(raf); },
    resetView() { gsap.to(controls.target, { x: 0, y: 1.8, z: 0, duration: 0.8 }); controls.autoRotate = true; },
  };
}
