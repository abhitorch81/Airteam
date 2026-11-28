/**
 * 3D Home Air Lab: an interactive cutaway house showing where smog gets in and what each choice changes.
 * Pure rendering; the room-level model lives in `engine.roomLevels`.
 * @module lab
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { aqiFromPm25, catFor, roomLevels } from './engine.js';
import { particleGeometry, particleMaterial, particleVertexShader, pointScale, randomInBox } from './gfx/particles.js';

const gsap = window.gsap;

/** Clickable hotspots: copy for the side panel and which lab toggle each one drives. */
export const HOT = {
  stove: {
    title: 'Cooking',
    body: 'Cooking adds roughly 10–30 µg/m³ around meals. Lid on, hood on and medium heat cut it sharply; induction or clean LPG removes most of it.',
    toggle: 'clean',
    cta: 'Cook cleaner',
  },
  heater: {
    title: 'Wood / coal fire',
    body: 'Burning solid fuel indoors adds roughly 15–25 µg/m³ in the evening and feeds neighbourhood smog. An electric heater or heat pump removes that source.',
    toggle: 'noburn',
    cta: 'Stop indoor burning',
  },
  purifier: {
    title: 'HEPA / DIY filter',
    body: 'A purifier in the bedroom typically cuts room PM2.5 by 50–80%. Keep the door closed and run it 30 minutes before bed.',
    toggle: 'purifier',
    cta: 'Run a filter',
  },
  window: {
    title: 'Windows & leaks',
    body: 'Shut windows at peak hours, air out only in the cleanest hour, and seal gaps. Indoor levels fall from ~85% to ~50% of outdoor levels.',
    toggle: 'sealed',
    cta: 'Seal up',
  },
};

/** Camera target per hotspot (world units). */
const FOCUS = { stove: [-5.8, 1, -3.8], heater: [-7.2, 1, 2], purifier: [6.2, 1, -2.8], window: [-8, 2.2, -0.5] };

const HOUSE = { halfWidth: 8.6, halfDepth: 5, height: 4.3 };
const CAMERA = { fov: 48, start: { x: 3, y: 8.5, z: 18 }, flyFrom: { x: 6, y: 16, z: 32 }, target: { x: 0, y: 1.8, z: 0 } };
const PLUME_HEIGHT = 2.7;
const MAX_PIXEL_RATIO = 1.75;
const PANEL_OFFSET_PX = 190; // keep the house centred in the space left of the side panel
const TAG_ANCHORS = { out: [-13.5, 4.2, 3], living: [-4, 4.8, 0], bed: [4, 4.8, 0] };

const PARTICLE_VS = particleVertexShader({ wobble: [0.25, 0.2, 0.25], speed: [0.4, 0.5, 0.35], alpha: [0.25, 0.5] });

/** Visible particle fraction for a PM2.5 level. */
const density = (pm) => THREE.MathUtils.clamp(0.04 + (pm / 260) * 0.92, 0.04, 1);

/** Particle tint: cool blue when clean, amber then pink as the AQI climbs. */
function smogColor(aqi) {
  const clean = new THREE.Color('#9fd8ff');
  const moderate = new THREE.Color('#ffb27a');
  const severe = new THREE.Color('#ff6b8b');
  return aqi <= 100 ? clean.lerp(moderate, aqi / 100) : moderate.lerp(severe, Math.min(1, (aqi - 100) / 200));
}

/**
 * @typedef {object} LabState
 * @property {number} out outdoor PM2.5 (µg/m³)
 * @property {boolean} [sealed]
 * @property {boolean} [purifier]
 * @property {boolean} [clean]
 * @property {boolean} [noburn]
 * @property {'biomass'|'gas'|'none'} cookType
 * @property {boolean} burnPossible
 */

/**
 * Create the lab scene on a canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {HTMLElement} tagsEl container for the floating room labels
 * @param {{ onSelect?: (hotspot: keyof typeof HOT) => void }} [callbacks]
 */
export function createLab(canvas, tagsEl, { onSelect } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const pixelRatio = Math.min(devicePixelRatio || 1, MAX_PIXEL_RATIO);
  renderer.setPixelRatio(pixelRatio);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0a0d14');
  scene.fog = new THREE.FogExp2('#0a0d14', 0.012);
  const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.5, 200);
  camera.position.set(CAMERA.start.x, CAMERA.start.y, CAMERA.start.z);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, {
    enableDamping: true,
    dampingFactor: 0.07,
    minDistance: 8,
    maxDistance: 42,
    maxPolarAngle: 1.5,
    autoRotate: true,
    autoRotateSpeed: 0.5,
  });
  controls.target.set(CAMERA.target.x, CAMERA.target.y, CAMERA.target.z);
  controls.addEventListener('start', () => {
    controls.autoRotate = false;
  });

  // ---- lighting -----------------------------------------------------------
  scene.add(new THREE.AmbientLight(0xa9b8d8, 1.25));
  scene.add(new THREE.HemisphereLight(0xaac4ff, 0x553a30, 0.9));
  const sun = new THREE.DirectionalLight(0xffe2c0, 1.7);
  sun.position.set(-10, 18, 14);
  scene.add(sun);
  const lamp = new THREE.PointLight(0xffb866, 18, 14);
  lamp.position.set(-3, 3.2, -1);
  scene.add(lamp);
  const lamp2 = new THREE.PointLight(0xffb866, 10, 12);
  lamp2.position.set(4, 3, 0);
  scene.add(lamp2);

  // ---- house shell (front open = cutaway) ---------------------------------
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05, ...extra });
  const box = (w, h, d, material, x, y, z) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  };

  const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 64), std(0x10141d));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.31;
  scene.add(ground);
  box(16.6, 0.3, 9.6, std(0x3a4258), 0, -0.15, 0);
  const wallMat = std(0x2b3446, { transparent: true, opacity: 0.9 });
  box(16.4, 4, 0.25, wallMat, 0, 2, -4.6);
  box(0.25, 4, 9.2, wallMat, -8.2, 2, 0);
  box(0.25, 4, 9.2, wallMat, 8.2, 2, 0);
  box(0.2, 4, 6.6, std(0x39425a), 0, 2, -1.3); // partition with a door gap at the front
  const trim = std(0x596486);
  box(16.6, 0.15, 0.3, trim, 0, 4.05, -4.6);
  box(0.3, 0.15, 9.4, trim, -8.2, 4.05, 0);
  box(0.3, 0.15, 9.4, trim, 8.2, 4.05, 0);
  box(0.25, 0.15, 3, trim, 0, 4.05, 3.1);

  // ---- furniture ----------------------------------------------------------
  box(3.2, 0.7, 1.2, std(0x5a4a6a), -3, 0.35, -3.6); // sofa
  box(3.2, 0.5, 0.3, std(0x4a3c58), -3, 1, -4.1);
  box(1.6, 0.08, 1, std(0x6b4a34), -3, 0.5, -0.5); // coffee table
  box(0.1, 0.5, 0.1, std(0x40342a), -3.6, 0.25, -0.2);
  box(0.1, 0.5, 0.1, std(0x40342a), -2.4, 0.25, -0.8);
  box(3.2, 0.6, 2.2, std(0x35506b), 4.4, 0.3, -3.1); // bed
  box(1.2, 0.18, 0.7, std(0xe6e1d6), 3.4, 0.7, -3.7);
  box(3.2, 0.25, 2.2, std(0xd9d4ca), 4.6, 0.7, -3.1);
  box(4.4, 0.04, 3, std(0x4a3640), 4, 0.02, 1); // rug

  // ---- windows (sash slides up when open) ---------------------------------
  /** @type {THREE.Object3D[]} */
  const hotMeshes = [];
  function makeWindow(x, y, z, rotationY) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = rotationY;
    scene.add(group);
    const frameMat = std(0xc9d2e8);
    [
      [2.3, 0.1, 0, 0.8],
      [2.3, 0.1, 0, -0.8],
      [0.1, 1.7, 1.1, 0],
      [0.1, 1.7, -1.1, 0],
    ].forEach(([w, h, px, py]) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.18), frameMat);
      bar.position.set(px, py, 0);
      group.add(bar);
    });
    const pane = new THREE.Mesh(
      new THREE.PlaneGeometry(2.1, 1.5),
      new THREE.MeshStandardMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.35, emissive: 0x3a6a8a, emissiveIntensity: 0.4, side: THREE.DoubleSide }),
    );
    pane.userData.hot = 'window';
    group.add(pane);
    hotMeshes.push(pane);
    return { group, pane };
  }
  const windows = [makeWindow(-8.2, 2.2, -0.5, Math.PI / 2), makeWindow(-4, 2.3, -4.6, 0), makeWindow(4, 2.3, -4.6, 0)];

  // ---- stove + hood -------------------------------------------------------
  const stove = new THREE.Group();
  stove.position.set(-5.8, 0, -3.9);
  scene.add(stove);
  const stoveBody = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1, 1), std(0x2a2f3a, { metalness: 0.4 }));
  stoveBody.position.y = 0.5;
  stoveBody.userData.hot = 'stove';
  stove.add(stoveBody);
  hotMeshes.push(stoveBody);
  const coilMat = new THREE.MeshStandardMaterial({ color: 0x331a10, emissive: 0xff6a1a, emissiveIntensity: 1.4 });
  [-0.4, 0.4].forEach((x) => {
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.05, 8, 24), coilMat);
    coil.rotation.x = Math.PI / 2;
    coil.position.set(x, 1.04, 0);
    stove.add(coil);
  });
  const hood = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, 0.5, 1.1),
    new THREE.MeshStandardMaterial({ color: 0x9aa7bd, emissive: 0x2a7fff, emissiveIntensity: 0.6 }),
  );
  hood.position.set(0, 3, 0);
  hood.userData.hot = 'stove';
  stove.add(hood);
  hotMeshes.push(hood);

  // ---- fireplace / heater -------------------------------------------------
  const heater = new THREE.Group();
  heater.position.set(-7.3, 0, 2);
  scene.add(heater);
  const heaterBody = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.6, 1.7), std(0x2a2020));
  heaterBody.position.y = 0.8;
  heaterBody.userData.hot = 'heater';
  heater.add(heaterBody);
  hotMeshes.push(heaterBody);
  const fireMat = new THREE.MeshStandardMaterial({ color: 0x220f08, emissive: 0xff5a14, emissiveIntensity: 2 });
  const fire = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, 1.1), fireMat);
  fire.position.set(0.62, 0.6, 0);
  heater.add(fire);

  // ---- purifier (+ wireframe ghost when off) ------------------------------
  const purifier = new THREE.Group();
  purifier.position.set(6.3, 0, -2.6);
  scene.add(purifier);
  const purifierBody = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 1.3, 24), std(0xe9f4f1));
  purifierBody.position.y = 0.65;
  purifierBody.userData.hot = 'purifier';
  purifier.add(purifierBody);
  const purifierRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.44, 0.04, 8, 32),
    new THREE.MeshStandardMaterial({ color: 0x5cf2c3, emissive: 0x5cf2c3, emissiveIntensity: 2 }),
  );
  purifierRing.rotation.x = Math.PI / 2;
  purifierRing.position.y = 1.3;
  purifier.add(purifierRing);
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(2.6, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0x5cf2c3, transparent: true, opacity: 0.06, depthWrite: false }),
  );
  halo.position.y = 1;
  purifier.add(halo);
  const ghost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.46, 1.3, 16),
    new THREE.MeshBasicMaterial({ color: 0x5cf2c3, wireframe: true, transparent: true, opacity: 0.45 }),
  );
  ghost.position.set(6.3, 0.65, -2.6);
  ghost.userData.hot = 'purifier';
  scene.add(ghost);
  hotMeshes.push(purifierBody, ghost);

  // ---- particle fields ----------------------------------------------------
  /** @type {THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>[]} */
  const fields = [];
  function field(count, min, max, size, reject) {
    const inBox = randomInBox(min, max);
    const positionAt = () => {
      let p = inBox();
      while (reject && reject(p)) p = inBox();
      return p;
    };
    const points = new THREE.Points(particleGeometry(count, positionAt), particleMaterial(PARTICLE_VS, { size }));
    points.frustumCulled = false;
    scene.add(points);
    fields.push(points);
    return points;
  }
  const insideHouse = (p) => Math.abs(p[0]) < HOUSE.halfWidth && Math.abs(p[2]) < HOUSE.halfDepth && p[1] < HOUSE.height;
  const outer = field(5200, [-36, 0.2, -24], [36, 16, 24], 70, insideHouse);
  const living = field(900, [-7.9, 0.3, -4.4], [-0.2, 3.8, 4.4], 150);
  const bedroom = field(900, [0.2, 0.3, -4.4], [7.9, 3.8, 4.4], 150);
  const flow = field(110, [-16, 1, -2], [-2, 3, 1], 90);
  flow.material.uniforms.uDensity.value = 0.2;
  const flowPos = flow.geometry.attributes.position;
  const flowPhase = Array.from({ length: 110 }, () => Math.random());

  /** A column of particles rising from (x, y, z): cooking fumes or fireplace smoke. */
  function plume(x, y, z, count) {
    const points = field(count, [-0.3, 0, -0.3], [0.3, 0, 0.3], 60);
    const pos = points.geometry.attributes.position;
    for (let i = 0; i < count; i++) pos.setXYZ(i, x + (Math.random() - 0.5) * 0.7, y + Math.random() * 2.6, z + (Math.random() - 0.5) * 0.7);
    points.material.uniforms.uDensity.value = 0;
    points.userData = { x, y, z, count };
    return points;
  }
  const stovePlume = plume(-5.8, 1.1, -3.9, 70);
  const firePlume = plume(-7.3, 1.7, 2, 70);
  function risePlume(points, dt) {
    const pos = points.geometry.attributes.position;
    const { x, y, count } = points.userData;
    for (let i = 0; i < count; i++) {
      let py = pos.getY(i) + dt * 0.7;
      let px = pos.getX(i) + (Math.random() - 0.5) * 0.01;
      if (py > y + PLUME_HEIGHT) {
        py = y;
        px = x + (Math.random() - 0.5) * 0.7;
      }
      pos.setXYZ(i, px, py, pos.getZ(i));
    }
    pos.needsUpdate = true;
  }

  // ---- floating room labels ----------------------------------------------
  const displayed = { out: 100, living: 80, bed: 60 };
  function makeTag(label) {
    const el = document.createElement('div');
    el.className = 'tag3d';
    const small = document.createElement('small');
    small.textContent = label;
    el.append(small, document.createElement('b'));
    tagsEl.appendChild(el);
    return el;
  }
  const tags = { out: makeTag('Outside'), living: makeTag('Living room'), bed: makeTag('Bedroom') };
  const anchors = Object.fromEntries(Object.entries(TAG_ANCHORS).map(([k, [x, y, z]]) => [k, new THREE.Vector3(x, y, z)]));

  /**
   * Apply a lab state: animates particle densities, window sashes, stove hood, fire and purifier.
   * @param {LabState} state
   */
  function apply(state) {
    const levels = roomLevels(state.out, state);
    const tint = smogColor(aqiFromPm25(state.out));
    [outer, living, bedroom, flow].forEach((p) => p.material.uniforms.uColor.value.copy(tint));
    gsap.to(displayed, { out: levels.out, living: levels.living, bed: levels.bed, duration: 0.9, ease: 'power2.out' });

    const d = {
      o: outer.material.uniforms.uDensity.value,
      l: living.material.uniforms.uDensity.value,
      b: bedroom.material.uniforms.uDensity.value,
      f: flow.material.uniforms.uDensity.value,
    };
    gsap.to(d, {
      o: density(levels.out),
      l: density(levels.living),
      b: density(levels.bed),
      f: (state.sealed ? 0.06 : 0.55) * density(levels.out) + 0.04,
      duration: 0.9,
      ease: 'power2.out',
      onUpdate: () => {
        outer.material.uniforms.uDensity.value = d.o;
        living.material.uniforms.uDensity.value = d.l;
        bedroom.material.uniforms.uDensity.value = d.b;
        flow.material.uniforms.uDensity.value = d.f;
      },
    });
    windows.forEach((w) => gsap.to(w.pane.position, { y: state.sealed ? 0 : 0.7, duration: 0.7, ease: 'power2.inOut' }));

    stovePlume.material.uniforms.uDensity.value = levels.cook ? (state.clean ? 0.12 : 0.7) : 0;
    stovePlume.material.uniforms.uColor.value.set(0xb9a48c);
    firePlume.material.uniforms.uDensity.value = levels.burn ? 0.7 : 0;
    firePlume.material.uniforms.uColor.value.set(0xa08a78);
    const hoodScale = state.clean ? 1 : 0.001;
    gsap.to(hood.scale, { x: hoodScale, y: hoodScale, z: hoodScale, duration: 0.5 });
    coilMat.emissiveIntensity = state.clean ? 0.6 : 1.6;
    fireMat.color.set(levels.burn ? 0x220f08 : 0x0a2a33);
    fireMat.emissive.set(levels.burn ? 0xff5a14 : 0x2ad4ff);
    fireMat.emissiveIntensity = levels.burn ? 2.2 : 0.9;
    const purifierScale = state.purifier ? 1 : 0.001;
    gsap.to(purifier.scale, { x: purifierScale, y: purifierScale, z: purifierScale, duration: 0.6, ease: 'back.out(1.6)' });
    ghost.visible = !state.purifier;
    return levels;
  }

  // ---- sizing -------------------------------------------------------------
  function resize() {
    const parent = canvas.parentElement;
    const w = parent.clientWidth || innerWidth;
    const h = parent.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (w > 900) camera.setViewOffset(w, h, PANEL_OFFSET_PX, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    const px = pointScale(pixelRatio, h);
    fields.forEach((p) => {
      p.material.uniforms.uPx.value = px;
    });
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas.parentElement);
  resize();

  // ---- render loop --------------------------------------------------------
  const clock = new THREE.Clock();
  const projected = new THREE.Vector3();
  let running = false;
  let raf = 0;

  function updateInflow(dt) {
    for (let i = 0; i < flowPhase.length; i++) {
      flowPhase[i] += dt * 0.12;
      if (flowPhase[i] > 1) flowPhase[i] = 0;
      const k = flowPhase[i];
      const y = 1.4 + (i % 7) * 0.22;
      const z = -1.2 + ((i * 13) % 11) * 0.12;
      flowPos.setXYZ(i, -17 + k * 15, y + Math.sin(k * 6 + i) * 0.15, z + (k > 0.55 ? (k - 0.55) * ((i % 5) - 2) * 1.4 : 0));
    }
    flowPos.needsUpdate = true;
  }

  function updateTags() {
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    for (const key of /** @type {const} */ (['out', 'living', 'bed'])) {
      projected.copy(anchors[key]).project(camera);
      const el = tags[key];
      if (projected.z > 1) {
        el.style.opacity = '0';
        continue;
      }
      el.style.opacity = '1';
      el.style.transform = `translate(${(projected.x * 0.5 + 0.5) * cw}px,${(-projected.y * 0.5 + 0.5) * ch}px) translate(-50%,-100%)`;
      const value = displayed[key];
      const color = catFor(aqiFromPm25(value)).color;
      const b = el.querySelector('b');
      b.textContent = `${Math.round(value)} µg/m³`;
      b.style.color = color;
      el.style.borderColor = color;
    }
  }

  function frame() {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    fields.forEach((p) => {
      p.material.uniforms.uTime.value = t;
    });
    updateInflow(dt);
    risePlume(stovePlume, dt);
    risePlume(firePlume, dt);
    purifierRing.rotation.z += dt * 2;
    halo.scale.setScalar(1 + Math.sin(t * 2) * 0.03);
    controls.update();
    renderer.render(scene, camera);
    updateTags();
  }

  // ---- picking ------------------------------------------------------------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let hovering = null;
  let pointerDown = null;
  const pick = (event) => {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(hotMeshes, false)[0];
    return hit?.object.userData.hot || null;
  };
  canvas.addEventListener('pointerdown', (event) => {
    pointerDown = [event.clientX, event.clientY];
  });
  canvas.addEventListener('pointerup', (event) => {
    const isClick = pointerDown && Math.hypot(event.clientX - pointerDown[0], event.clientY - pointerDown[1]) < 5;
    if (isClick) {
      const key = pick(event);
      if (key) select(key);
    }
    pointerDown = null;
  });
  canvas.addEventListener('pointermove', (event) => {
    const key = pick(event);
    if (key !== hovering) {
      hovering = key;
      canvas.style.cursor = key ? 'pointer' : 'grab';
    }
  });

  /** Focus the camera on a hotspot and notify the panel. */
  function select(key) {
    const focus = FOCUS[key];
    controls.autoRotate = false;
    if (focus) gsap.to(controls.target, { x: focus[0] * 0.5, y: focus[1] + 0.8, z: focus[2] * 0.5, duration: 0.9, ease: 'power2.inOut' });
    const group = { stove, heater, purifier, window: windows[0].group }[key];
    if (group && key !== 'purifier') gsap.fromTo(group.scale, { x: 1, y: 1, z: 1 }, { x: 1.12, y: 1.12, z: 1.12, duration: 0.18, yoyo: true, repeat: 1 });
    onSelect?.(key);
  }

  return {
    apply,
    select,
    open() {
      if (running) return;
      running = true;
      resize();
      clock.getDelta();
      frame();
      gsap.fromTo(camera.position, { ...CAMERA.flyFrom }, { ...CAMERA.start, duration: 1.6, ease: 'power3.out' });
      controls.autoRotate = true;
    },
    close() {
      running = false;
      cancelAnimationFrame(raf);
    },
    resetView() {
      gsap.to(controls.target, { ...CAMERA.target, duration: 0.8 });
      controls.autoRotate = true;
    },
    /** Release GPU resources and observers (the lab is normally kept alive between openings). */
    dispose() {
      running = false;
      cancelAnimationFrame(raf);
      observer.disconnect();
      controls.dispose();
      renderer.dispose();
      Object.values(tags).forEach((el) => el.remove());
    },
  };
}
