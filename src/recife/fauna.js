// [2026-12-29] Criado: tubarões do mar do Recife e vira-latas pelas ruas — Rafael Brito
// Modelos: Quaternius, CC0 (public/models/LICENSE.txt). O tubarão é um só; as duas espécies ligadas aos
// incidentes no Grande Recife (cabeça-chata e tigre) saem de proporção e pintura por shader. O cão é o husky
// do pacote, repintado em tons de caramelo.
// Decisão: população FIXA reciclada em volta dos jogadores (custo constante, seja qual for o tamanho do mapa).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { damp, mulberry32 } from '../util.js';

const SPECIES = {
  chata: { name: 'Tubarão-cabeça-chata', length: 3.0, girth: 1.3, back: '#6d747a', belly: '#e8e6df', stripes: 0 },
  tigre: { name: 'Tubarão-tigre', length: 4.0, girth: 1.0, back: '#6f7560', belly: '#e9e4d0', stripes: 1 },
};
const SHARKS = ['chata', 'tigre', 'chata', 'tigre'];
const DOGS = 14;
const DOG_HEIGHT = 0.72;
const COATS = [['#b9772f', '#7a4a1c', '#e9cf9f'], ['#c78a3d', '#8a5520', '#f0dcb4'], ['#2b2520', '#171310', '#cbbba0'], ['#e8ddc6', '#b59b72', '#f7f1e4']];

/** Pinta dorso/ventre (e listras do tigre) a partir da posição no espaço de bind. */
function sharkMaterial(spec, geo) {
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox;
  const size = max.clone().sub(min).toArray();
  const axes = [0, 1, 2].sort((a, b) => size[b] - size[a]);
  const L = axes[0];                                            // comprimento
  const lo = min.toArray(), hi = max.toArray();
  const [u, w] = [axes[1], axes[2]];
  const H = Math.abs(lo[u] + hi[u]) >= Math.abs(lo[w] + hi[w]) ? u : w;   // "cima" é o eixo assimétrico (barbatana dorsal)
  const xyz = 'xyz';
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.15 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uBack: { value: new THREE.Color(spec.back) }, uBelly: { value: new THREE.Color(spec.belly) },
      uMin: { value: min.clone() }, uSize: { value: max.clone().sub(min) },
      uMid: { value: -lo[H] / size[H] },                        // linha lateral (a barbatana dorsal desloca o meio da caixa)
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind; uniform vec3 uBack, uBelly, uMin, uSize; uniform float uMid;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 n = (vBind - uMin) / uSize;
          float up = n.${xyz[H]}, len = n.${xyz[L]};
          vec3 col = mix(uBelly, uBack, smoothstep(uMid - 0.09, uMid + 0.03, up));
          float stripe = smoothstep(0.35, 0.75, sin(len * 62.0 + sin(up * 14.0) * 1.3)) * smoothstep(uMid - 0.07, uMid + 0.08, up);
          col *= 1.0 - 0.55 * stripe * ${spec.stripes.toFixed(1)};
          diffuseColor.rgb = col;
        }`);
  };
  mat.customProgramCacheKey = () => `shark-${spec.stripes}-${L}${H}`;
  return mat;
}

/** Escala o modelo para a medida pedida e centraliza. */
function fit(object, target, axis) {
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object, true), size = box.getSize(new THREE.Vector3());
  const k = target / (axis === 'y' ? size.y : Math.max(size.x, size.z));
  const c = box.getCenter(new THREE.Vector3());
  object.scale.multiplyScalar(k);
  object.position.set(-c.x * k, axis === 'y' ? -box.min.y * k : -c.y * k, -c.z * k);
}

function animated(gltf, names) {
  const model = cloneSkinned(gltf.scene);
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const [key, suffix] of Object.entries(names)) {
    const clip = gltf.animations.find((a) => a.name === suffix || a.name.endsWith(`|${suffix}`));
    if (!clip) throw new Error(`clipe ausente: ${suffix}`);
    actions[key] = mixer.clipAction(clip);
  }
  return { model, mixer, actions, current: null };
}

function play(a, key, speed = 1) {
  if (a.current !== key) {
    a.actions[key].reset().fadeIn(0.25).play();
    if (a.current) a.actions[a.current].fadeOut(0.25);
    a.current = key;
  }
  a.actions[key].timeScale = speed;
}

/**
 * @param city mundo do Recife (isLand, streetNear, hw, floorY)
 * @returns {{update(dt, players, t): Array<{type: string, player: number, name?: string}>}}
 */
export function createFauna(scene, city) {
  const sharks = [], dogs = [], rnd = mulberry32(1987);
  const loader = new GLTFLoader(), base = `${import.meta.env.BASE_URL}models/`;

  loader.loadAsync(`${base}shark.glb`).then((gltf) => {
    for (const kind of SHARKS) {
      const spec = SPECIES[kind];
      const a = animated(gltf, { swim: 'Swim', fast: 'Swim_Fast', bite: 'Swim_Bite' });
      a.model.traverse((o) => { if (o.isMesh) { o.material = sharkMaterial(spec, o.geometry); o.frustumCulled = false; } });
      const holder = new THREE.Group();
      fit(a.model, spec.length, 'z');
      holder.add(a.model); holder.scale.set(spec.girth, spec.girth, 1); holder.visible = false;
      scene.add(holder);
      play(a, 'swim');
      sharks.push({ ...a, holder, spec, heading: rnd() * 6.28, depth: -3, cool: 0, turnT: 0 });
    }
  }).catch((err) => console.error('[fauna] tubarão não carregou:', err));

  loader.loadAsync(`${base}dog.glb`).then((gltf) => {
    for (let i = 0; i < DOGS; i++) {
      const a = animated(gltf, { walk: 'Walk', idle: 'Idle', run: 'Gallop' });
      const coat = COATS[i % 3 === 0 ? 1 + (i % COATS.length === 2 ? 1 : 0) : 0];
      const paint = { Material: coat[1], 'Material.001': coat[0], 'Material.003': coat[2] };
      a.model.traverse((o) => {
        if (!o.isMesh) return;
        const name = o.material.name;
        o.material = o.material.clone();
        if (paint[name]) o.material.color.set(paint[name]);
        o.castShadow = true;
      });
      const holder = new THREE.Group();
      fit(a.model, DOG_HEIGHT * (0.85 + rnd() * 0.3), 'y');
      holder.add(a.model); holder.visible = false;
      scene.add(holder);
      play(a, 'walk');
      dogs.push({ ...a, holder, street: null, s: 0, dir: 1, rest: 0 });
    }
  }).catch((err) => console.error('[fauna] cachorro não carregou:', err));

  /** Mar aberto = só água indo para leste até bem longe (exclui rios e canais). */
  const openSea = (x, z) => {
    for (const d of [0, 120, 260, 450, 700]) if (city.isLand(x + d, z)) return false;
    return true;
  };

  function spawnShark(s, near) {
    for (let k = 0; k < 8; k++) {
      const a = rnd() * 6.28, d = 30 + rnd() * 90;
      const x = near.x + Math.cos(a) * d, z = near.z + Math.sin(a) * d;
      if (!openSea(x, z)) continue;
      s.holder.position.set(x, -3, z); s.holder.visible = true; s.cool = 0;
      return;
    }
  }

  function updateShark(s, i, dt, players, events) {
    const p = s.holder.position;
    let near = null, nd = Infinity;
    for (let k = 0; k < players.length; k++) {
      const d = Math.hypot(players[k].pos.x - p.x, players[k].pos.z - p.z);
      if (d < nd) { nd = d; near = k; }
    }
    if (!s.holder.visible || nd > 180) { s.holder.visible = false; spawnShark(s, players[i % players.length].pos); return; }
    const pl = players[near];
    s.cool = Math.max(0, s.cool - dt); s.turnT -= dt;
    const hunting = !s.cool && pl.state === 'swim' && nd < 40 && openSea(pl.pos.x, pl.pos.z);
    let want = s.heading, speed = 2.2, depth = s.depth;
    if (hunting) {
      want = Math.atan2(pl.pos.x - p.x, pl.pos.z - p.z);
      speed = nd < 10 ? 6.8 : 4.6; depth = Math.min(-1.7, pl.pos.y);    // nadando rápido (Shift) dá para escapar
      if (!s.alerted) { s.alerted = true; events.push({ type: 'sharkNear', player: near, name: s.spec.name }); }
    } else {
      if (s.cool > 0) want = Math.atan2(p.x - pl.pos.x, p.z - pl.pos.z);
      if (s.turnT <= 0) { s.turnT = 3 + rnd() * 6; s.heading += (rnd() - 0.5) * 1.8; s.depth = rnd() < 0.25 ? -1.75 : -2.5 - rnd() * 3.5; }   // raso = barbatana de fora
      s.alerted = false;
    }
    const turn = Math.atan2(Math.sin(want - s.holder.rotation.y), Math.cos(want - s.holder.rotation.y));
    s.holder.rotation.y += Math.max(-2 * dt, Math.min(2 * dt, turn));
    const nx = p.x + Math.sin(s.holder.rotation.y) * speed * dt, nz = p.z + Math.cos(s.holder.rotation.y) * speed * dt;
    if (city.isLand(nx + Math.sin(s.holder.rotation.y) * 4, nz + Math.cos(s.holder.rotation.y) * 4)) { s.heading = s.holder.rotation.y + Math.PI; s.holder.rotation.y += 3 * dt; }
    else { p.x = nx; p.z = nz; }
    p.y = damp(p.y, Math.max(city.floorY + 1, depth), 1.2, dt);

    const d3 = p.distanceTo(pl.pos);
    if (hunting && d3 < s.spec.length * 0.5 + 0.7) { events.push({ type: 'bite', player: near, name: s.spec.name }); s.cool = 12; play(s, 'bite'); s.biteT = 0.9; }
    s.biteT = Math.max(0, (s.biteT ?? 0) - dt);
    if (!s.biteT) play(s, hunting && nd < 14 ? 'fast' : 'swim', hunting ? 1.3 : 0.9);
    s.mixer.update(dt);
  }

  function updateDog(d, i, dt, players) {
    const p = d.holder.position, pl = players[i % players.length];
    if (!d.holder.visible || Math.hypot(pl.pos.x - p.x, pl.pos.z - p.z) > 130) {
      d.holder.visible = false;
      const street = city.streetNear(pl.pos.x, pl.pos.z, 12, 90, rnd);
      if (!street) return;
      d.street = street; d.s = rnd() * street.len; d.dir = rnd() < 0.5 ? 1 : -1; d.holder.visible = true;
    }
    const st = d.street, dist = Math.hypot(pl.pos.x - p.x, pl.pos.z - p.z);
    const excited = dist < 8 && pl.pos.y < 2.5 && pl.speed > 4;      // o herói passou correndo: o cão corre junto
    d.rest -= dt;
    if (d.rest < -12) d.rest = 2 + rnd() * 4;
    const resting = d.rest > 0 && !excited;
    const v = resting ? 0 : excited ? 4.5 : 1.25;
    d.s += d.dir * v * dt;
    if (d.s > st.len || d.s < 0) { d.dir = -d.dir; d.s = Math.max(0, Math.min(st.len, d.s)); }
    const u = d.s / st.len;
    const x = st.ax + (st.bx - st.ax) * u, z = st.az + (st.bz - st.az) * u;
    p.set(x, 0, z);
    const yaw = Math.atan2((st.bx - st.ax) * d.dir, (st.bz - st.az) * d.dir);
    d.holder.rotation.y += Math.atan2(Math.sin(yaw - d.holder.rotation.y), Math.cos(yaw - d.holder.rotation.y)) * Math.min(1, 8 * dt);
    play(d, resting ? 'idle' : excited ? 'run' : 'walk', 1);
    d.mixer.update(dt);
  }

  return {
    sharks, dogs,
    update(dt, players) {
      const events = [];
      sharks.forEach((s, i) => updateShark(s, i, dt, players, events));
      dogs.forEach((d, i) => updateDog(d, i, dt, players));
      return events;
    },
  };
}
