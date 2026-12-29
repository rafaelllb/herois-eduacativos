// [2026-12-29] Criado: cartões-postais do Recife modelados à mão (referência: fotos do Wikimedia Commons) — Rafael Brito
// Posições reais (lat/lon). Cada peça devolve suas caixas de colisão, então dá para escalar e prender a teia.
// [2026-12-29] Alterado: montagem POR BLOCO — cada peça só entra no bloco que contém sua posição — Rafael Brito
// [2026-12-29] Removido: varredura da orla por coluna de máscara; guarda-sóis e placas agora saem dos polígonos de areia.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../util.js';

const V = THREE.Vector3;

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide });

/**
 * @param data    {special: prédios notáveis, roads, sand} do bloco
 * @param project (lat, lon) -> [x, z]
 * @param owns    (x, z) -> a posição pertence a este bloco
 */
export function createLandmarks(group, data, project, isLand, owns) {
  const parts = [], boxes = [];
  /** Acrescenta uma geometria pintada (todas viram UMA malha no final). */
  const add = (geo, color, x, y, z, ry = 0) => {
    const g = (geo.index ? geo.toNonIndexed() : geo).rotateY(ry).translate(x, y, z);
    const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv');
    parts.push(g);
  };
  const solid = (x, z, hx, hz, y0, y1, ang = 0) => boxes.push([x, y0, z, hx, y1, hz, ang]);
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cyl = (r0, r1, h, s = 20) => new THREE.CylinderGeometry(r0, r1, h, s);
  const ball = (r, s = 16) => new THREE.SphereGeometry(r, s, s * 0.7 | 0);
  const tagged = (t) => data.special.find((b) => b.t === t);
  const center = (b) => { const [x, z, hx, hz, ang] = b.r[0]; return { x, z, hx, hz, ang, h: b.h }; };

  function torreDeBrennand(x, z) {
    add(cyl(4.2, 5, 2.4), '#8a8072', x, 0.2, z);
    add(cyl(1.15, 1.7, 30), '#6f7a5e', x, 16.4, z);
    for (let i = 0; i < 60; i++) { const a = i * 0.62, y = 2 + i * 0.48; add(ball(0.42, 8), '#a8763f', x + Math.cos(a) * 1.45, y, z + Math.sin(a) * 1.45); }
    add(cyl(2.3, 1.2, 1.4), '#a8763f', x, 31.8, z);
    add(new THREE.OctahedronGeometry(2.1).scale(1, 2.1, 1), '#e9f3ff', x, 36.6, z);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; add(new THREE.ConeGeometry(0.55, 3.2, 8), '#c4572f', x + Math.cos(a) * 2.1, 33.6, z + Math.sin(a) * 2.1); }
    solid(x, z, 1.8, 1.8, 0, 38);
    const rnd = mulberry32(3);
    for (let i = 1; i <= 10; i++) {                       // colunas menores ao longo do dique
      const px = x - 0.39 * i * 9 + rnd() * 2, pz = z + 0.92 * i * 9 + rnd() * 2, h = 4 + rnd() * 8;
      add(cyl(0.5, 0.65, h, 10), '#4f6d66', px, h / 2, pz); add(ball(0.75, 10), '#a8763f', px, h + 0.4, pz);
      solid(px, pz, 0.6, 0.6, 0, h);
    }
  }

  function torreMalakoff(b) {
    const { x, z, ang, h } = center(b), ry = -ang, T = 27;
    add(box(8, T - h, 8), '#efd996', x, h + (T - h) / 2, z, ry);
    add(box(9, 0.8, 9), '#fbf6e8', x, T, z, ry);
    for (const [dx, dz] of [[-4, -4], [4, -4], [-4, 4], [4, 4], [0, -4], [0, 4], [-4, 0], [4, 0]]) {
      const c = Math.cos(ang), s = Math.sin(ang);
      add(box(1.1, 1.3, 1.1), '#fbf6e8', x + dx * c - dz * s, T + 1, z + dx * s + dz * c, ry);
    }
    add(cyl(2.8, 2.8, 2), '#fbf6e8', x, T + 1.2, z);
    add(new THREE.SphereGeometry(2.8, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), '#8d99a6', x, T + 2.2, z);
    for (let k = 0; k < 4; k++) {
      const a = ry + (k * Math.PI) / 2, dx = Math.sin(a) * 4.05, dz = Math.cos(a) * 4.05;
      add(cyl(1.5, 1.5, 0.15).rotateX(Math.PI / 2), '#2b2b30', x + dx, T - 2.4, z + dz, a);
      add(cyl(1.25, 1.25, 0.2).rotateX(Math.PI / 2), '#f8f4ea', x + dx * 1.01, T - 2.4, z + dz * 1.01, a);
      add(box(0.12, 1.0, 0.1).translate(0, 0.4, 0), '#1a1a1e', x + dx * 1.05, T - 2.4, z + dz * 1.05, a);
      for (const y of [T - 8, T - 13]) if (y > h + 1) add(box(1.4, 2.8, 0.12), '#3a3f46', x + dx, y, z + dz, a);
    }
    solid(x, z, 4, 4, h, T, ang);
  }

  /** Torres sineiras + cruz no lado menor da igreja. */
  function igreja(b) {
    const { x, z, hx, hz, ang, h } = center(b);
    const long = hx >= hz, L = long ? hx : hz, W = long ? hz : hx;
    if (W < 4 || L < 6) return;
    const c = Math.cos(ang), s = Math.sin(ang);
    const world = (u, v) => { const lx = long ? u : v, lz = long ? v : u; return [x + lx * c - lz * s, z + lx * s + lz * c]; };
    const tw = Math.min(5, W * 0.62), th = Math.min(30, h * 1.55 + 4);
    for (const side of [-1, 1]) {
      const [tx, tz] = world(L - tw / 2, side * (W - tw / 2));
      add(box(tw, th - h + 1, tw), '#f3ead2', tx, (th + h - 1) / 2, tz, -ang);
      add(box(tw + 0.7, 0.6, tw + 0.7), '#c9a15a', tx, th, tz, -ang);
      add(new THREE.SphereGeometry(tw * 0.55, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.25, 1), '#c9762f', tx, th, tz);
      add(box(0.18, 2, 0.18), '#5a4a32', tx, th + tw * 0.7 + 1, tz); add(box(1, 0.18, 0.18), '#5a4a32', tx, th + tw * 0.7 + 1.4, tz, -ang);
      solid(tx, tz, tw / 2, tw / 2, h, th, ang);
    }
    const [fx, fz] = world(L - 0.6, 0);
    add(box(0.3, 3, 0.3), '#5a4a32', fx, h + 5.5, fz); add(box(1.6, 0.3, 0.3), '#5a4a32', fx, h + 6, fz, -ang + (long ? Math.PI / 2 : 0));
  }

  /** Frontão de ferro listrado do Mercado de São José. */
  function mercado(b) {
    const { x, z, hx, hz, ang, h } = center(b);
    const long = hx >= hz, L = long ? hx : hz, W = Math.min(long ? hz : hx, 13);
    const c = Math.cos(ang), s = Math.sin(ang), dir = long ? [c, s] : [-s, c];
    const ry = Math.atan2(dir[0], dir[1]);
    ['#4f8a68', '#efe3b4', '#8ec7c0', '#efe3b4', '#6fae8c', '#efe3b4'].forEach((col, i) => {
      const r = W * (1 - i * 0.15);
      for (const e of [-1, 1]) {
        const d = e * (L + 0.1 + i * 0.05);
        add(new THREE.CircleGeometry(r, 28, 0, Math.PI), col, x + dir[0] * d, h - 1.5, z + dir[1] * d, ry + (e < 0 ? Math.PI : 0));
      }
    });
    add(box(2.4, 1.6, L * 1.6), '#7d5a44', x, h + 4, z, ry);
    solid(x, z, 1.2, L * 0.8, h, h + 4.8, -ry);
  }

  /** Frontão triangular e cúpula dos prédios neoclássicos (Teatro, Palácio). */
  function nobre(b, dome) {
    const { x, z, hx, hz, ang, h } = center(b);
    const w = Math.min(hx, hz) * 1.3;
    add(cyl(w * 0.45, w * 0.45, 3, 3).rotateX(Math.PI / 2).scale(1.6, 0.6, 1), '#fbf3e4', x, h + 1.6, z, -ang + (hx >= hz ? Math.PI / 2 : 0));
    if (dome) {
      add(cyl(5, 5.4, 4), '#f4ead0', x, h + 3, z);
      add(new THREE.SphereGeometry(5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), '#7f9a8c', x, h + 5, z);
      add(cyl(0.25, 0.25, 4, 8), '#d8b45a', x, h + 11, z);
      solid(x, z, 5, 5, h, h + 9);
    }
  }

  /** Sombrinha de frevo gigante. */
  function sombrinha(x, z) {
    const cols = ['#e53935', '#ffca28', '#1e88e5', '#43a047', '#8e24aa', '#fb8c00', '#e53935', '#1e88e5'];
    add(cyl(0.25, 0.25, 12, 8), '#f5f5f5', x, 6, z);
    cols.forEach((c, i) => add(new THREE.SphereGeometry(5.2, 6, 8, (i / 8) * Math.PI * 2, Math.PI / 4, 0, Math.PI * 0.36), c, x, 7.6, z));
    add(ball(0.5), '#ffca28', x, 13, z);
    solid(x, z, 3.2, 3.2, 10, 12.6);
  }

  /** Boneco gigante de carnaval. */
  function boneco(x, z, roupa, cabelo) {
    add(cyl(0.7, 1.7, 4.2), roupa, x, 2.1, z);
    for (const s of [-1, 1]) add(cyl(0.22, 0.28, 2.8, 8).rotateZ(s * 0.25), roupa, x + s * 1.25, 3.2, z);
    add(ball(1.15), '#e8b48c', x, 5.4, z);
    add(new THREE.SphereGeometry(1.22, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), cabelo, x, 5.5, z);
    for (const s of [-1, 1]) add(ball(0.17, 8), '#20150f', x + s * 0.4, 5.55, z + 1.05);
    add(box(0.55, 0.14, 0.1), '#b02a2a', x, 5.0, z + 1.1);
    solid(x, z, 1.4, 1.4, 0, 6.5);
  }

  /** Caranguejo gigante (manguebeat), na Rua da Aurora. */
  function caranguejo(x, z) {
    add(ball(3.6, 20).scale(1.25, 0.55, 1), '#b8442a', x, 3.2, z);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        add(cyl(0.3, 0.3, 3.6, 8).rotateZ(s * 1.05), '#a23a24', x + s * 5.2, 3.3, z - 2.4 + i * 1.6);
        add(cyl(0.25, 0.1, 3.2, 8).rotateZ(-s * 0.3), '#a23a24', x + s * 7.2, 1.5, z - 2.4 + i * 1.6);
      }
      add(cyl(0.4, 0.45, 3.2, 8).rotateX(1.1), '#b8442a', x + s * 2.4, 3.6, z + 3.6);
      add(ball(1.3).scale(1, 0.6, 1.5), '#cf5433', x + s * 2.7, 4.2, z + 5.6);
      add(cyl(0.14, 0.14, 1.6, 6), '#a23a24', x + s * 0.9, 5.2, z + 2.4); add(ball(0.42, 10), '#15100c', x + s * 0.9, 6.1, z + 2.4);
    }
    solid(x, z, 4.5, 3.4, 1.4, 5);
  }

  /** O Galo da Madrugada gigante. */
  function galo(x, z) {
    for (const s of [-1, 1]) add(cyl(0.35, 0.35, 7, 8), '#f2a51f', x + s * 1.3, 3.5, z);
    add(ball(3.4, 20).scale(0.9, 1, 1.25), '#2b59c3', x, 9.5, z);
    add(cyl(1.3, 2.2, 5).rotateX(0.35), '#e53935', x, 13, z + 2.6);
    add(ball(1.8), '#ffca28', x, 15.8, z + 3.7);
    add(new THREE.ConeGeometry(0.7, 2.2, 8).rotateX(Math.PI / 2), '#fb8c00', x, 15.6, z + 6);
    for (let i = 0; i < 4; i++) add(ball(0.55 - Math.abs(i - 1.5) * 0.1, 8), '#d32f2f', x, 17.5 + (i === 1 || i === 2 ? 0.4 : 0), z + 2.7 + i * 0.7);
    for (const s of [-1, 1]) { add(ball(0.32, 8), '#111', x + s * 1.2, 16.2, z + 4.8); add(ball(2.3).scale(0.25, 1, 1.4), '#43a047', x + s * 3.1, 10, z); }
    ['#e53935', '#ffca28', '#43a047', '#8e24aa', '#fb8c00', '#1e88e5', '#ec407a'].forEach((c, i) => {
      const a = -0.7 + i * 0.23;
      add(cyl(0.12, 0.7, 7, 8).translate(0, 3.5, 0).rotateX(-0.75 - Math.abs(a) * 0.3).rotateZ(a), c, x, 10, z - 3);
    });
    solid(x, z, 3, 4, 6, 13);
  }

  function placaTubarao(x, z, ry) {
    add(cyl(0.12, 0.12, 2.4, 8), '#cfcfcf', x, 1.2, z);
    add(box(2.6, 1.7, 0.12), '#d32f2f', x, 3, z, ry);
    add(box(2.3, 1.4, 0.14), '#fff8e1', x, 3, z, ry);
    add(new THREE.ConeGeometry(0.45, 0.8, 3).scale(1, 1, 0.2), '#37474f', x, 3.05, z, ry);
    add(box(1.8, 0.14, 0.16), '#1565c0', x, 2.58, z, ry);
  }

  function guardaSol(x, z, color) {
    add(cyl(0.05, 0.05, 2.2, 6), '#eeeeee', x, 1.1, z);
    add(new THREE.ConeGeometry(1.5, 0.6, 10), color, x, 2.3, z);
  }

  // ---------- Posicionamento ----------
  const at = (lat, lon, fn) => { const [x, z] = project(lat, lon); if (owns(x, z)) fn(x, z); };
  let b;
  if ((b = tagged('malakoff'))) torreMalakoff(b);
  for (const t of ['teatro', 'palacio']) if ((b = tagged(t))) nobre(b, t === 'palacio');
  if ((b = tagged('mercado'))) mercado(b);
  for (const bl of data.special) if (bl.s === 2 && bl.r[0][2] * bl.r[0][3] > 40) igreja(bl);

  at(-8.0640, -34.86915, torreDeBrennand);
  at(-8.06145, -34.87135, sombrinha);
  at(-8.06195, -34.87125, (x, z) => { boneco(x, z, '#2b59c3', '#1b120c'); boneco(x + 4, z + 1, '#e5397a', '#5a2c12'); boneco(x - 4, z - 1, '#f9a825', '#111111'); });
  at(-8.05835, -34.87900, caranguejo);
  at(-8.06290, -34.88050, galo);
  at(-8.06310, -34.87115, (x, z) => { add(box(2.2, 1.1, 2.2), '#c9bda6', x + 9, 0.55, z); add(box(1.4, 0.1, 1.4), '#8a6d3b', x + 9, 1.16, z); });

  // Praia: guarda-sóis e placas de tubarão sobre a areia (posições sorteadas dentro dos polígonos do OSM).
  const rnd = mulberry32(8), cols = ['#e53935', '#ffca28', '#1e88e5', '#43a047', '#ec407a', '#ff7043'];
  let umbrellas = 0, signs = 0;
  for (const flat of data.sand) {
    for (let i = 0; i < flat.length; i += 2) {
      const j = (i + 2) % flat.length, L = Math.hypot(flat[j] - flat[i], flat[j + 1] - flat[i + 1]);
      for (let d = 0; d < L; d += 9) {
        const x = flat[i] + ((flat[j] - flat[i]) * d) / L - 7 + rnd() * 14, z = flat[i + 1] + ((flat[j + 1] - flat[i + 1]) * d) / L - 7 + rnd() * 14;
        if (!owns(x, z) || !isLand(x, z)) continue;
        const wet = [[18, 0], [-18, 0], [0, 18], [0, -18]].some(([a, c]) => !isLand(x + a, z + c));
        if (!wet) continue;
        if (rnd() < 0.3 && umbrellas < 90) { guardaSol(x, z, cols[Math.floor(rnd() * cols.length)]); umbrellas++; }
        else if (rnd() < 0.03 && signs < 4) { placaTubarao(x, z, Math.PI / 2 - 0.35); signs++; }
      }
    }
  }

  if (!parts.length) return { boxes };
  const geo = mergeGeometries(parts);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  return { boxes };
}
