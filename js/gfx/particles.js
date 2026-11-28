/**
 * GPU point-sprite particle helpers shared by the smog-city background and the 3D Home Air Lab.
 * Each particle has a random threshold (`aRand`) so the visible count can be animated by
 * moving `uDensity` without touching buffers, plus a seed for per-particle drift.
 * @module gfx/particles
 */
import * as THREE from 'three';

/** Fragment shader: soft round sprite, alpha from the vertex stage. */
export const PARTICLE_FS = `
uniform vec3 uColor; varying float vA;
void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,.05,d)*vA; if(a<.01) discard; gl_FragColor=vec4(uColor,a); }`;

/**
 * Build a vertex shader with a given drift amplitude.
 * @param {{ wobble: [number, number, number], speed: [number, number, number], alpha: [number, number], wrap?: boolean }} options
 */
export function particleVertexShader({ wobble, speed, alpha, wrap = false }) {
  const f = (n) => n.toFixed(3);
  return `
uniform float uTime, uDensity, uSize, uPx; uniform float uWrap; uniform vec3 uBox;
attribute float aRand; attribute float aSeed; varying float vA;
void main(){
  vec3 p = position;
  p.x += sin(uTime*${f(speed[0])}+aSeed*20.)*${f(wobble[0])};
  p.y += sin(uTime*${f(speed[1])}+aSeed*30.)*${f(wobble[1])};
  p.z += cos(uTime*${f(speed[2])}+aSeed*10.)*${f(wobble[2])};
  ${wrap ? 'if(uWrap>0.5){ p.x = mod(p.x + uTime*(aSeed-0.5)*2.0 + uBox.x*0.5, uBox.x) - uBox.x*0.5; }' : ''}
  vec4 mv = modelViewMatrix*vec4(p,1.);
  float on = step(aRand, uDensity);
  gl_PointSize = uSize*(0.5+aSeed)*on*uPx/(-mv.z);
  gl_Position = projectionMatrix*mv;
  vA = on*(${f(alpha[0])}+${f(alpha[1])}*aSeed);
}`;
}

/**
 * Geometry with `count` particles positioned by `positionAt(i) -> [x, y, z]`.
 * @param {number} count
 * @param {(i: number) => [number, number, number]} positionAt
 */
export function particleGeometry(count, positionAt) {
  const pos = new Float32Array(count * 3);
  const rnd = new Float32Array(count);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos.set(positionAt(i), i * 3);
    rnd[i] = Math.random();
    seed[i] = Math.random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('aRand', new THREE.BufferAttribute(rnd, 1));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  return geometry;
}

/**
 * Shader material for a particle field.
 * @param {string} vertexShader
 * @param {{ size: number, px?: number, density?: number, color?: THREE.ColorRepresentation, wrap?: boolean, box?: THREE.Vector3 }} options
 */
export function particleMaterial(vertexShader, { size, px = 1, density = 0.5, color = '#ffb27a', wrap = false, box = new THREE.Vector3(1, 1, 1) }) {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: PARTICLE_FS,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uDensity: { value: density },
      uSize: { value: size },
      uPx: { value: px },
      uWrap: { value: wrap ? 1 : 0 },
      uBox: { value: box },
      uColor: { value: new THREE.Color(color) },
    },
  });
}

/** Uniform random point inside an axis-aligned box given as [min, max] corners. */
export const randomInBox = (min, max) => () =>
  /** @type {[number, number, number]} */ ([
    min[0] + Math.random() * (max[0] - min[0]),
    min[1] + Math.random() * (max[1] - min[1]),
    min[2] + Math.random() * (max[2] - min[2]),
  ]);

/** Random point inside a sphere of radius `r`, roughly uniform by volume. */
export const randomInSphere = (r) => () => {
  const radius = r * Math.cbrt(Math.random());
  const theta = Math.random() * Math.PI * 2;
  const phi = Math.acos(Math.random());
  return /** @type {[number, number, number]} */ ([radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(theta)]);
};

/** Pixel-ratio-aware point size scale so particles look the same at any viewport height. */
export const pointScale = (pixelRatio, viewportHeight) => pixelRatio * (viewportHeight / 900) * 1.6;
