// [2026-12-29] Criado: pontes 3D elevadas — rampas, arcos, pilares, guarda-corpos, luminárias e estilos próprios — Rafael Brito
// Eram só o chão pintado no nível zero. Agora o tabuleiro sobe (dá para nadar por baixo) e a física usa deckAt().
// Detalhes conferidos: Maurício de Nassau tem 4 grandes estátuas nas cabeceiras; a Boa Vista é de ferro, com 4 pilares
// de cantaria. Alturas são exageradas em relação às reais, para aparecerem no jogo.
// TODO [ESTIGMERGIA]: modelar as estátuas e a treliça a partir de fotos com licença livre (hoje são figuras genéricas).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { roadMeshes } from './roads.js';
import { WATER_Y } from './ground.js';

export const THICK = 0.7;                        // espessura do tabuleiro
const CELL = 32, STEP = 2.5, SPAN = 24;
const smooth = (t) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

const std = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, side: THREE.DoubleSide, ...extra });
const MAT = {
  nassau: { wall: std(0xcdbfa0), rail: std(0xe9e0c8), post: std(0x2e3b34, { metalness: 0.6 }) },
  boavista: { wall: std(0x8a8578), rail: std(0x56655f, { metalness: 0.55, roughness: 0.5 }), post: std(0x3c4743, { metalness: 0.6 }) },
  classic: { wall: std(0xe4dccb), rail: std(0xf3eee0), post: std(0x2f3438, { metalness: 0.6 }) },
  modern: { wall: std(0xb9b4a8), rail: std(0xd6d2c8), post: std(0x565b60, { metalness: 0.5 }) },
};
const stone = std(0xbfb29a), bronze = std(0x55705f, { metalness: 0.65, roughness: 0.45 });
const globe = std(0xfff2c8, { emissive: 0xffd98a, emissiveIntensity: 0.55 });

const merge = (list) => { const g = mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x))); g.userData.shared = true; return g; };
const cyl = (r0, r1, h, y, seg = 8) => new THREE.CylinderGeometry(r0, r1, h, seg).translate(0, y, 0);
const GEO = {
  baluster: merge([cyl(0.05, 0.11, 0.35, 0.22), cyl(0.11, 0.05, 0.4, 0.6), new THREE.BoxGeometry(0.16, 0.08, 0.16).translate(0, 0.04, 0)]),
  bar: merge([cyl(0.025, 0.025, 1.0, 0.5, 5)]),
  lampPost: merge([cyl(0.22, 0.28, 0.5, 0.25), cyl(0.07, 0.11, 3.2, 2.1), new THREE.BoxGeometry(1.0, 0.07, 0.07).translate(0, 3.45, 0), cyl(0.16, 0.02, 0.25, 3.85)]),
  globes: merge([-0.5, 0, 0.5].map((x) => new THREE.SphereGeometry(0.17, 8, 6).translate(x, x ? 3.65 : 4.1, 0))),
  pedestal: merge([new THREE.BoxGeometry(1.7, 0.35, 1.7).translate(0, 0.17, 0), new THREE.BoxGeometry(1.2, 2.0, 1.2).translate(0, 1.3, 0), new THREE.BoxGeometry(1.5, 0.25, 1.5).translate(0, 2.42, 0)]),
  statue: merge([cyl(0.26, 0.52, 1.6, 3.35, 10), cyl(0.2, 0.28, 0.55, 4.35), new THREE.SphereGeometry(0.22, 10, 8).translate(0, 4.86, 0),
    cyl(0.07, 0.07, 1.0, 0).rotateZ(-0.7).translate(0.45, 4.55, 0), new THREE.SphereGeometry(0.14, 8, 6).translate(0.8, 4.98, 0)]),
  pylon: merge([new THREE.BoxGeometry(1.8, 0.4, 1.8).translate(0, 0.2, 0), new THREE.BoxGeometry(1.3, 3.8, 1.3).translate(0, 2.3, 0),
    new THREE.BoxGeometry(1.7, 0.3, 1.7).translate(0, 4.35, 0), new THREE.ConeGeometry(0.9, 1.3, 4).rotateY(Math.PI / 4).translate(0, 5.15, 0)]),
};

/** Eixo da ponte reamostrado, com altura, normal e distância em cada ponto. */
function axisOf(b) {
  const raw = [];
  for (let i = 0; i < b.p.length; i += 2) raw.push([b.p[i], b.p[i + 1]]);
  let L = 0;
  for (let i = 1; i < raw.length; i++) L += Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]);
  const n = Math.max(4, Math.ceil(L / STEP)), pts = [];
  let seg = 1, acc = 0;
  for (let k = 0; k <= n; k++) {
    const s = (L * k) / n;
    let len = Math.hypot(raw[seg][0] - raw[seg - 1][0], raw[seg][1] - raw[seg - 1][1]);
    while (seg < raw.length - 1 && acc + len < s) { acc += len; seg++; len = Math.hypot(raw[seg][0] - raw[seg - 1][0], raw[seg][1] - raw[seg - 1][1]); }
    const u = len ? Math.min(1, (s - acc) / len) : 0;
    pts.push({ s, x: raw[seg - 1][0] + (raw[seg][0] - raw[seg - 1][0]) * u, z: raw[seg - 1][1] + (raw[seg][1] - raw[seg - 1][1]) * u,
      y: 0.05 + b.H * smooth(s / b.R) * smooth((L - s) / b.R) });
  }
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(n, i + 1)], l = Math.hypot(c.x - a.x, c.z - a.z) || 1;
    p.tx = (c.x - a.x) / l; p.tz = (c.z - a.z) / l; p.nx = -p.tz; p.nz = p.tx;
  });
  return { pts, L };
}

const meshOf = (positions, mat) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = m.receiveShadow = true;
  return m;
};

/** Faixa entre duas curvas (cada uma: ponto do eixo -> [deslocamento lateral, altura]). */
function ribbon(out, pts, a, b) {
  const at = (p, f) => { const [o, y] = f(p); return [p.x + p.nx * o, y, p.z + p.nz * o]; };
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i];
    const a0 = at(p, a), b0 = at(p, b), a1 = at(q, a), b1 = at(q, b);
    out.push(...a0, ...a1, ...b0, ...b0, ...a1, ...b1);
  }
}

/** Piso do tabuleiro com o mesmo material das ruas (atributos de roads.js). */
function surface(b, pts) {
  const road = { position: [], aR: [], aKind: [] }, walk = { position: [], aR: [], aKind: [] };
  const strip = (m, o0, o1, width, kind, flag, lift) => {
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i];
      const v = (c, o) => [c.x + c.nx * o, c.y + lift, c.z + c.nz * o, o, c.s, width, flag];
      const A = v(p, o0), B = v(p, o1), C = v(q, o0), D = v(q, o1);
      for (const t of [[A, B, C], [C, B, D]]) {
        const [u, w, z] = t, up = (w[2] - u[2]) * (z[0] - u[0]) - (w[0] - u[0]) * (z[2] - u[2]) > 0;
        for (const vert of up ? t : [u, z, w]) { m.position.push(vert[0], vert[1], vert[2]); m.aR.push(vert[3], vert[4], vert[5], vert[6]); m.aKind.push(kind); }
      }
    }
  };
  if (b.car) {
    const half = b.road / 2;
    strip(road, -half, half, b.road, 0, b.road >= 7 ? 1 : 0, 0.03);
    for (const k of [-1, 1]) strip(walk, k * half, k * b.w, b.road, 4, 0, 0.04);
  } else strip(road, -b.w, b.w, b.w * 2, 2, 0, 0.03);
  const typed = (m) => ({ position: new Float32Array(m.position), aR: new Float32Array(m.aR), aKind: new Float32Array(m.aKind) });
  return roadMeshes({ road: typed(road), walk: typed(walk) });
}

/** Monta uma ponte: devolve o grupo 3D e as caixas sólidas [x, y0, z, hx, y1, hz, ângulo]. */
function assemble(b, axis) {
  const { pts, L } = axis, group = new THREE.Group(), boxes = [];
  const mat = MAT[b.s] ?? MAT.modern;
  group.add(...surface(b, pts));
  const at = (s) => pts[Math.max(0, Math.min(pts.length - 1, Math.round((s / L) * (pts.length - 1))))];
  const solid = (p, o, hx, hz, y0, y1) => boxes.push([p.x + p.nx * o, y0, p.z + p.nz * o, hx, y1, hz, Math.atan2(p.tz, p.tx)]);

  // ---------- Vãos em arco, pilares e laterais ----------
  const spans = Math.max(1, Math.round(L / SPAN)), span = L / spans;
  const soffit = (p) => {
    const u = (p.s % span) / span, crown = p.y - THICK - 0.1, spring = WATER_Y - 0.2;
    return Math.min(crown, spring + (crown - spring) * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)));
  };
  const wall = [];
  for (const k of [-1, 1]) {
    ribbon(wall, pts, (p) => [k * b.w, p.y + 0.02], (p) => [k * b.w, soffit(p)]);          // tímpano com o arco
    ribbon(wall, pts, (p) => [k * (b.w + 0.25), p.y + 0.05], (p) => [k * (b.w + 0.25), p.y - 0.3]);   // cornija
    ribbon(wall, pts, (p) => [k * b.w, p.y + 0.05], (p) => [k * (b.w + 0.25), p.y + 0.05]);
  }
  ribbon(wall, pts, (p) => [-b.w, soffit(p)], (p) => [b.w, soffit(p)]);                    // fundo do arco
  group.add(meshOf(wall, mat.wall));

  const piers = [];
  for (let i = 0; i <= spans; i++) {
    const p = at(i * span), top = Math.min(p.y - THICK, 1.2), ang = Math.atan2(p.tz, p.tx);
    piers.push(new THREE.BoxGeometry(2.2, top + 4, b.w * 2 + 1).rotateY(-ang).translate(p.x, (top - 4) / 2, p.z));
    for (const k of [-1, 1]) {                                     // talha-mar pontudo que corta a correnteza
      piers.push(new THREE.CylinderGeometry(1.15, 1.15, top + 4, 4).rotateY(-ang).translate(p.x + p.nx * k * (b.w + 0.5), (top - 4) / 2, p.z + p.nz * k * (b.w + 0.5)));
    }
    if (i > 0 && i < spans) solid(p, 0, 1.1, b.w + 0.5, -5, top);
  }
  const pierMesh = new THREE.Mesh(mergeGeometries(piers.map((g) => g.toNonIndexed())), stone);
  pierMesh.castShadow = pierMesh.receiveShadow = true;
  group.add(pierMesh);

  // ---------- Guarda-corpo ----------
  const inset = b.w - 0.15, rails = [];
  const lattice = b.s === 'boavista';
  const height = lattice ? 2.3 : 1.05;
  for (const k of [-1, 1]) {
    for (const [y, t] of [[height, 0.16], ...(lattice ? [[0.15, 0.2]] : [])]) {
      ribbon(rails, pts, (p) => [k * (inset - 0.12), p.y + y], (p) => [k * (inset + 0.12), p.y + y]);
      ribbon(rails, pts, (p) => [k * inset, p.y + y], (p) => [k * inset, p.y + y - t]);
    }
    for (let i = 2; i < pts.length; i += 2) {                      // sólido: ninguém cai andando
      const p = pts[i - 1];
      solid(p, k * inset, (pts[i].s - pts[i - 2].s) / 2 + 0.1, 0.15, Math.min(pts[i].y, pts[i - 2].y) - 0.1, Math.max(pts[i].y, pts[i - 2].y) + height);
    }
  }
  if (lattice) {                                                   // treliça de ferro: montantes e diagonais em X
    for (const k of [-1, 1]) {
      for (let s = 0; s + 2 <= L; s += 2) {
        const p = at(s), q = at(s + 2), o = k * inset;
        const bar = (x0, y0, z0, x1, y1, z1, th) => {
          const d = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0);
          const g = new THREE.BoxGeometry(th, d.length(), th).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
          return g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).toNonIndexed();
        };
        const x0 = p.x + p.nx * o, z0 = p.z + p.nz * o, x1 = q.x + q.nx * o, z1 = q.z + q.nz * o;
        for (const g of [bar(x0, p.y, z0, x0, p.y + height, z0, 0.12), bar(x0, p.y + 0.1, z0, x1, q.y + height - 0.1, z1, 0.07), bar(x0, p.y + height - 0.1, z0, x1, q.y + 0.1, z1, 0.07)]) rails.push(...g.attributes.position.array);
      }
    }
  }
  group.add(meshOf(rails, mat.rail));

  const m4 = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const instanced = (geo, material, list, shadow = true) => {
    if (!list.length) return;
    const m = new THREE.InstancedMesh(geo, material, list.length);
    list.forEach(([x, y, z, a], i) => m.setMatrixAt(i, m4.compose(v.set(x, y, z), q.setFromAxisAngle(up, a), one)));
    m.castShadow = shadow; m.computeBoundingSphere();
    group.add(m);
  };
  const place = (s, o) => { const p = at(s); return [p.x + p.nx * o, p.y, p.z + p.nz * o, -Math.atan2(p.tz, p.tx) + Math.PI / 2]; };

  if (!lattice) {                                                  // balaústres (pedra) ou barras (ferro)
    const balusters = [], gap = b.s === 'modern' ? 1.6 : 0.55;
    for (let s = 0.3; s < L; s += gap) for (const k of [-1, 1]) balusters.push(place(s, k * inset));
    instanced(b.s === 'modern' ? GEO.bar : GEO.baluster, mat.rail, balusters, false);
  }
  const lamps = [];
  for (let s = 8; s < L - 6; s += b.s === 'modern' ? 30 : 16) for (const k of [-1, 1]) lamps.push(place(s, k * (b.w - 0.55)));
  instanced(GEO.lampPost, mat.post, lamps);
  instanced(GEO.globes, globe, lamps, false);

  // ---------- Cabeceiras ----------
  if (b.s === 'nassau' || b.s === 'boavista') {
    const corners = [];
    for (const s of [2.5, L - 2.5]) for (const k of [-1, 1]) corners.push(place(s, k * (b.w + 0.9)));
    if (b.s === 'nassau') { instanced(GEO.pedestal, stone, corners); instanced(GEO.statue, bronze, corners); }
    else instanced(GEO.pylon, stone, corners);
    for (const s of [2.5, L - 2.5]) for (const k of [-1, 1]) { const p = at(s); solid(p, k * (b.w + 0.9), 0.7, 0.7, -1, p.y + (b.s === 'nassau' ? 4.9 : 5.6)); }
  }
  return { group, boxes };
}

/**
 * Todas as pontes são montadas uma vez (são poucas) e escondidas quando longe.
 * @returns {{deckAt(x,z): number|null, boxesIn(owns): number[][], update(focus): void, count: number}}
 */
export function createBridges(scene, list) {
  const grid = new Map(), solids = [], groups = [];
  for (const b of list) {
    const axis = axisOf(b), { group, boxes } = assemble(b, axis);
    const mid = axis.pts[axis.pts.length >> 1];
    group.userData = { x: mid.x, z: mid.z, reach: axis.L / 2 };
    scene.add(group); groups.push(group);
    solids.push(...boxes);
    for (let i = 1; i < axis.pts.length; i++) {
      const p = axis.pts[i - 1], q = axis.pts[i], seg = { p, q, w: b.w };
      for (let cx = Math.floor((Math.min(p.x, q.x) - b.w) / CELL); cx <= Math.floor((Math.max(p.x, q.x) + b.w) / CELL); cx++) {
        for (let cz = Math.floor((Math.min(p.z, q.z) - b.w) / CELL); cz <= Math.floor((Math.max(p.z, q.z) + b.w) / CELL); cz++) {
          const key = `${cx},${cz}`;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(seg);
        }
      }
    }
  }
  return {
    count: list.length,
    /** Altura do piso da ponte em (x, z), ou null fora de qualquer tabuleiro. */
    deckAt(x, z) {
      let best = null;
      for (const { p, q, w } of grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) {
        const dx = q.x - p.x, dz = q.z - p.z, l2 = dx * dx + dz * dz || 1;
        const t = ((x - p.x) * dx + (z - p.z) * dz) / l2;
        if (t < -0.15 || t > 1.15) continue;
        const u = Math.max(0, Math.min(1, t));
        if (Math.hypot(x - p.x - dx * u, z - p.z - dz * u) > w) continue;
        const y = p.y + (q.y - p.y) * u;
        if (best === null || y > best) best = y;
      }
      return best;
    },
    boxesIn: (owns) => solids.filter((s) => owns(s[0], s[2])),
    update(focus) { for (const g of groups) g.visible = Math.hypot(g.userData.x - focus.x, g.userData.z - focus.z) < 1700 + g.userData.reach; },
  };
}
