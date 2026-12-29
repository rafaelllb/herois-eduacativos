// [2026-12-29] Criado: mobiliário de praças e parques nas posições do OpenStreetMap — Rafael Brito
// Bancos, fontes, monumentos, coretos, abrigos, lixeiras, academias, parquinhos e traves de quadra.
// Fidelidade: a POSIÇÃO vem do mapa; a aparência é genérica (o OSM não descreve o desenho de cada peça).
// TODO [ESTIGMERGIA]: modelos próprios dos monumentos e coretos mais famosos (ex.: Praça do Derby, da República)
// - Pendente porque exige foto/modelo de cada um com licença livre.
// - Sugestão: tabela por nome -> .glb em public/models, trocando a peça genérica aqui.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Pinta uma geometria com uma cor por vértice (um material só para toda a mobília). */
function tint(geometry, color) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, c = new THREE.Color(color), n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
const box = (w, h, d, x, y, z, color) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
const cyl = (r0, r1, h, x, y, z, color, seg = 10) => tint(new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y, z), color);
const rod = (from, to, r, color) => {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), 6);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return tint(g, color);
};
const WOOD = '#8a5a2e', IRON = '#2f3a36', STONE = '#cfc6b2', BRONZE = '#4f6b5a', WATER = '#4fa9c9', RED = '#d8432f', BLUE = '#2b6fd0', YELLOW = '#f1b928', WHITE = '#f2f0ea';

const GEOMETRY = {
  bench: () => [box(1.8, 0.08, 0.5, 0, 0.45, 0, WOOD), box(1.8, 0.35, 0.06, 0, 0.75, -0.24, WOOD), box(0.08, 0.45, 0.45, -0.8, 0.22, 0, IRON), box(0.08, 0.45, 0.45, 0.8, 0.22, 0, IRON)],
  bin: () => [cyl(0.24, 0.2, 0.8, 0, 0.5, 0, BLUE), cyl(0.27, 0.27, 0.08, 0, 0.94, 0, IRON)],
  fountain: () => [cyl(2.2, 2.4, 0.5, 0, 0.25, 0, STONE, 20), cyl(1.95, 1.95, 0.06, 0, 0.51, 0, WATER, 20), cyl(0.25, 0.4, 1.4, 0, 1.0, 0, STONE),
    cyl(0.85, 0.3, 0.25, 0, 1.8, 0, STONE, 14), cyl(0.75, 0.75, 0.04, 0, 1.94, 0, WATER, 14), tint(new THREE.ConeGeometry(0.18, 0.9, 8).translate(0, 2.4, 0), '#cfefff')],
  monument: () => [box(2.6, 0.4, 2.6, 0, 0.2, 0, STONE), box(1.6, 2.2, 1.6, 0, 1.5, 0, STONE), box(1.9, 0.25, 1.9, 0, 2.72, 0, STONE),
    cyl(0.24, 0.38, 1.3, 0, 3.5, 0, BRONZE), tint(new THREE.SphereGeometry(0.24, 10, 8).translate(0, 4.4, 0), BRONZE), rod([0.2, 3.9, 0], [0.75, 4.55, 0], 0.08, BRONZE)],
  memorial: () => [box(0.9, 1.5, 0.9, 0, 0.75, 0, STONE), cyl(0.2, 0.34, 0.45, 0, 1.72, 0, BRONZE), tint(new THREE.SphereGeometry(0.26, 10, 8).translate(0, 2.18, 0), BRONZE)],
  artwork: () => [box(1.2, 0.5, 1.2, 0, 0.25, 0, STONE), tint(new THREE.TorusKnotGeometry(0.55, 0.16, 48, 8).translate(0, 1.5, 0), '#b5493c')],
  bandstand: () => [cyl(3.6, 3.8, 0.7, 0, 0.35, 0, STONE, 8), cyl(4.0, 4.0, 0.25, 0, 4.0, 0, WHITE, 8), tint(new THREE.ConeGeometry(4.3, 1.8, 8).translate(0, 5.0, 0), '#2f6f5a'),
    ...Array.from({ length: 8 }, (_, i) => cyl(0.11, 0.11, 3.2, Math.cos(i * 0.785) * 3.2, 2.3, Math.sin(i * 0.785) * 3.2, WHITE, 8))],
  shelter: () => [box(1, 0.14, 1, 0, 3.0, 0, '#a4552f'), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => box(0.03, 3, 0.03, x * 0.45, 1.5, z * 0.45, WHITE))],
  fitness: () => [rod([-1.4, 0, 0], [-1.4, 2.3, 0], 0.06, YELLOW), rod([0, 0, 0], [0, 2.3, 0], 0.06, YELLOW), rod([1.4, 0, 0], [1.4, 1.3, 0], 0.06, BLUE),
    rod([-1.4, 2.25, 0], [0, 2.25, 0], 0.05, IRON), rod([0, 1.25, 0], [1.4, 1.25, 0], 0.05, IRON)],
  swing: () => [...[-1.6, 1.6].flatMap((x) => [rod([x, 0, -0.8], [x, 2.6, 0], 0.07, RED), rod([x, 0, 0.8], [x, 2.6, 0], 0.07, RED)]), rod([-1.6, 2.6, 0], [1.6, 2.6, 0], 0.08, RED),
    ...[-0.6, 0.6].flatMap((x) => [rod([x - 0.25, 2.6, 0], [x - 0.25, 0.6, 0], 0.02, IRON), rod([x + 0.25, 2.6, 0], [x + 0.25, 0.6, 0], 0.02, IRON), box(0.6, 0.07, 0.25, x, 0.58, 0, WOOD)])],
  slide: () => [rod([0, 0.3, 1.9], [0, 1.7, -0.3], 0.09, IRON), box(0.7, 0.1, 0.8, 0, 1.7, -0.7, BLUE),
    tint(new THREE.BoxGeometry(0.7, 0.07, 2.7).rotateX(0.55).translate(0, 1.0, 0.85), YELLOW),
    ...[-0.3, 0.3].flatMap((x) => [rod([x, 0, -1.6], [x, 1.7, -1.0], 0.05, RED), rod([x, 0, -0.5], [x, 1.7, -0.5], 0.05, RED)])],
  seesaw: () => [cyl(0.12, 0.2, 0.5, 0, 0.25, 0, IRON), tint(new THREE.BoxGeometry(3.2, 0.09, 0.3).rotateZ(0.2).translate(0, 0.55, 0), RED)],
  goal: () => [rod([0, 0, -1.5], [0, 2, -1.5], 0.06, WHITE), rod([0, 0, 1.5], [0, 2, 1.5], 0.06, WHITE), rod([0, 2, -1.5], [0, 2, 1.5], 0.06, WHITE)],
  hoop: () => [rod([0, 0, 0], [0, 3, 0], 0.08, IRON), box(0.08, 0.8, 1.2, 0.2, 3.1, 0, WHITE), tint(new THREE.TorusGeometry(0.25, 0.03, 6, 16).rotateX(Math.PI / 2).translate(0.5, 2.9, 0), RED)],
  net: () => [rod([0, 0, -1], [0, 2.4, -1], 0.05, IRON), rod([0, 0, 1], [0, 2.4, 1], 0.05, IRON), box(0.02, 0.8, 2, 0, 1.9, 0, WHITE)],
};

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
const cache = new Map();
function shared(kind) {
  if (!cache.has(kind)) {
    const g = mergeGeometries(GEOMETRY[kind]());
    g.userData.shared = true; g.computeVertexNormals();
    cache.set(kind, g);
  }
  return cache.get(kind);
}

const inPolygon = (x, z, p) => {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if ((p[i + 1] > z) !== (p[j + 1] > z) && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) inside = !inside;
  }
  return inside;
};

/** Meia-largura, meia-profundidade e altura do que é sólido. */
const SOLID = { monument: [1.1, 1.1, 2.8], memorial: [0.45, 0.45, 2], bandstand: [2.8, 2.8, 0.7], fountain: [1.8, 1.8, 0.55] };

/**
 * @param data {items, play, courts} do bloco
 * @returns {{boxes: number[][]}} caixas de colisão no formato [x, y0, z, hx, y1, hz, ângulo]
 */
export function createParks(group, data, { owns, isLand }) {
  const lists = new Map(), boxes = [];
  const put = (kind, x, z, angle = 0, sx = 1, sz = 1) => {
    if (!owns(x, z) || !isLand(x, z)) return;
    if (!lists.has(kind)) lists.set(kind, []);
    lists.get(kind).push({ x, z, angle, sx, sz });
    const s = SOLID[kind];
    if (s) boxes.push([x, 0, z, s[0], s[2], s[1], angle]);
  };

  for (const [kind, x, z, angle, size] of data.items) {
    if (kind === 'lamp') continue;                                  // postes: life.js
    if (kind === 'shelter') put(kind, x, z, angle, Math.max(2.5, size * 1.4), Math.max(2.5, size));
    else put(kind, x, z, -angle);
  }

  for (const polygon of data.play) {                                // brinquedos dentro do parquinho mapeado
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < polygon.length; i += 2) {
      x0 = Math.min(x0, polygon[i]); x1 = Math.max(x1, polygon[i]); z0 = Math.min(z0, polygon[i + 1]); z1 = Math.max(z1, polygon[i + 1]);
    }
    const toys = ['swing', 'slide', 'seesaw'];
    let n = 0;
    for (let x = x0 + 2.5; x < x1 - 1.5 && n < 6; x += 5) {
      for (let z = z0 + 2.5; z < z1 - 1.5 && n < 6; z += 5) if (inPolygon(x, z, polygon)) put(toys[n++ % 3], x, z, (n % 4) * 1.57);
    }
  }

  for (const [x, z, w, d, ang, sport] of data.courts) {             // traves, tabelas e rede conforme o esporte
    const kind = sport.includes('basket') ? 'hoop' : sport.includes('volley') || sport.includes('tennis') ? 'net' : sport.includes('soccer') || sport.includes('futsal') || sport === 'multi' ? 'goal' : null;
    if (!kind) continue;
    const c = Math.cos(ang), s = Math.sin(ang);
    if (kind === 'net') put(kind, x, z, -ang, 1, d / 2.2);
    else for (const k of [-1, 1]) put(kind, x + c * k * w * 0.46, z + s * k * w * 0.46, -ang + (k > 0 ? Math.PI : 0), 1, Math.min(2, d / 14 + 0.4));
  }

  const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (const [kind, list] of lists) {
    const mesh = new THREE.InstancedMesh(shared(kind), material, list.length);
    list.forEach((it, i) => mesh.setMatrixAt(i, m4.compose(p.set(it.x, 0, it.z), q.setFromAxisAngle(up, it.angle), s.set(it.sx, 1, it.sz))));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return { boxes };
}
