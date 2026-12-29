// [2026-12-29] Criado: grama de verdade (lâminas 3D com vento) em volta dos jogadores — Rafael Brito
// Só existe perto de quem joga: um retalho por jogador, refeito quando ele anda, sobre a máscara de gramado do mapa.
// Longe, o chão continua com a textura de grama (ground.js).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../util.js';

const RADIUS = 34, STEP = 0.52, MAX = Math.ceil((Math.PI * RADIUS * RADIUS) / (STEP * STEP));

/** Um tufo: 7 lâminas curvas; a cor escurece na raiz. */
function tuft() {
  const rnd = mulberry32(5), blades = [];
  for (let b = 0; b < 7; b++) {
    const h = 0.09 + rnd() * 0.1, w = 0.018 + rnd() * 0.01, lean = 0.04 + rnd() * 0.08;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, -w * 0.6, h * 0.6, lean * 0.4, w * 0.6, h * 0.6, lean * 0.4, 0, h, lean], 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute([0.45, 0.45, 0.45, 0.45, 0.45, 0.45, 0.85, 0.85, 0.85, 0.85, 0.85, 0.85, 1.25, 1.25, 1.1], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));   // ilumina como o chão
    g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
    g.rotateY(rnd() * 6.28).translate((rnd() - 0.5) * 0.4, 0, (rnd() - 0.5) * 0.4);
    blades.push(g);
  }
  return mergeGeometries(blades);
}

const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };

/** @returns {{update(points: {x,y,z}[], t: number): void}} */
export function createGrass(scene, city) {
  const uTime = { value: 0 };
  const geo = tuft();
  const material = () => {
    const uCenter = { value: new THREE.Vector2() };
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uTime, uCenter });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec2 uCenter;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 root = instanceMatrix[3].xyz;
          float edge = 1.0 - smoothstep(${(RADIUS * 0.72).toFixed(1)}, ${RADIUS.toFixed(1)}, distance(root.xz, uCenter));   // some sem "estalo"
          transformed.y *= edge; transformed.xz *= mix(0.4, 1.0, edge);
          float wind = sin(uTime * 2.1 + root.x * 0.7 + root.z * 0.45) + 0.5 * sin(uTime * 3.7 + root.z * 1.3);
          transformed.x += wind * 0.16 * transformed.y; transformed.z += wind * 0.09 * transformed.y;`);
    };
    mat.customProgramCacheKey = () => 'webline-grass';
    return { mat, uCenter };
  };

  const patches = [];
  function patch() {
    const { mat, uCenter } = material();
    const mesh = new THREE.InstancedMesh(geo, mat, MAX);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0;
    scene.add(mesh);
    return { mesh, uCenter, x: Infinity, z: Infinity, version: -1 };
  }

  const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  function fill(patch, cx, cz) {
    const { mesh } = patch;
    let n = 0;
    const i0 = Math.floor((cx - RADIUS) / STEP), i1 = Math.ceil((cx + RADIUS) / STEP), j0 = Math.floor((cz - RADIUS) / STEP), j1 = Math.ceil((cz + RADIUS) / STEP);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1 && n < MAX; j++) {
        const a = hash(i, j), b = hash(j + 57, i - 13);                       // posição fixa no mundo: não "ferve" ao refazer
        const x = (i + a) * STEP, z = (j + b) * STEP;
        if ((x - cx) ** 2 + (z - cz) ** 2 > RADIUS * RADIUS) continue;
        const kind = city.grassAt(x, z);
        if (kind < 100) continue;
        const flower = kind < 170 && a > 0.55;
        s.setScalar(kind > 170 && kind < 230 ? 1.6 : 0.8 + b * 0.55);         // mata tem capim mais alto
        mesh.setMatrixAt(n, m4.compose(p.set(x, 0, z), q.setFromAxisAngle(up, a * 6.283), s));
        if (flower) c.set(['#e8445a', '#f6c431', '#f2f2f2', '#b45ad0'][Math.floor(b * 4)]);
        else c.setHSL(0.23 + 0.07 * a, 0.62, 0.2 + 0.11 * b);
        mesh.setColorAt(n++, c);
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
  }

  return {
    update(points, t) {
      uTime.value = t % 1000;
      const version = city.grassVersion();
      let refilled = false;
      points.forEach((pt, k) => {
        const patchK = (patches[k] ??= patch());
        // Juntos na tela: o segundo retalho seria cópia do primeiro.
        const twin = k > 0 && Math.hypot(pt.x - points[0].x, pt.z - points[0].z) < RADIUS * 0.7;
        patchK.mesh.visible = !twin && pt.y < 30;
        if (!patchK.mesh.visible) return;
        patchK.uCenter.value.set(pt.x, pt.z);
        if (!refilled && (Math.hypot(pt.x - patchK.x, pt.z - patchK.z) > 4 || patchK.version !== version)) {
          fill(patchK, pt.x, pt.z); patchK.x = pt.x; patchK.z = pt.z; patchK.version = version; refilled = true;   // um por quadro
        }
      });
      for (let k = points.length; k < patches.length; k++) patches[k].mesh.visible = false;
    },
  };
}
