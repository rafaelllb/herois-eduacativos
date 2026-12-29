// [2026-12-29] Criado: shoppings, edifícios-garagem, pátios com carros, muros, cercas, sebes e meio-fios — Rafael Brito
// Dados: tools/recife_urban.py (OpenStreetMap). Contorno e posição são reais; cores e desenho da fachada são suposições.
// Desempenho: peças repetidas viram InstancedMesh por região de 500 m, escondida quando fica longe.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const REGION = 500, FAR = 900;
const BAY = 6, FLOOR = 5, SHOPFRONT = 4.6, DECK_FLOOR = 3;

const std = (opts) => new THREE.MeshStandardMaterial({ roughness: 0.8, ...opts });
const pairs = (flat) => { const r = []; for (let i = 0; i < flat.length; i += 2) r.push([flat[i], flat[i + 1]]); return r; };
const inRing = (x, z, r) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > z) !== (r[j][1] > z) && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  }
  return c;
};

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

/** Faixa vertical ao longo de todo o contorno, com UV em módulos (largura bay, altura tile). */
function band(ring, y0, y1, bay, tile) {
  const pos = [], uv = [];
  let run = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), u0 = run / bay, u1 = (run + L) / bay, v1 = (y1 - y0) / tile;
    pos.push(a[0], y0, a[1], b[0], y0, b[1], a[0], y1, a[1], a[0], y1, a[1], b[0], y0, b[1], b[0], y1, b[1]);
    uv.push(u0, 0, u1, 0, u0, v1, u0, v1, u1, 0, u1, v1);
    run += L;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** Tampa horizontal do contorno (com vãos) na altura y. */
function cap(ring, y, holes = []) {
  const flat = (r) => r.map(([x, z]) => new THREE.Vector2(x, -z));
  const shape = new THREE.Shape(flat(ring));
  shape.holes = holes.map((h) => new THREE.Path(flat(h)));
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, y, 0);
}

function add(group, geometry, material, shadow = true) {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = shadow; m.receiveShadow = true; group.add(m);
  return m;
}

// ---------- Shopping ----------
/**
 * [2026-12-29] Criado: volumetria (pilares de fachada, claraboias e bloco elevado) — Rafael Brito
 * O OSM só dá contorno e pavimentos. Claraboias e salas de cinema existem no Shopping Recife; posição e
 * tamanho delas são suposições.
 */
function relief(group, data, ring, trim) {
  const h = data.h, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const pylons = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.floor(L / 24);
    const yaw = Math.atan2(b[1] - a[1], b[0] - a[0]);
    for (let k = 1; k <= n; k++) pylons.push([a[0] + ((b[0] - a[0]) * (k - 0.5)) / n, a[1] + ((b[1] - a[1]) * (k - 0.5)) / n, yaw]);
  });
  if (pylons.length) {
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, h + 2.4, 1.3).translate(0, (h + 2.4) / 2, 0), trim, pylons.length);
    pylons.forEach(([x, z, a], i) => inst.setMatrixAt(i, m4.compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, -a), one)));
    inst.castShadow = true; inst.computeBoundingSphere(); group.add(inst);
  }
  const block = data.block;
  if (block) {
    const [x, z, hx, hz, a, extra] = block;
    const m = add(group, new THREE.BoxGeometry(hx * 2, extra, hz * 2), std({ color: data.wall }));
    m.position.set(x, h + extra / 2, z); m.rotation.y = -a;
    const lid = add(group, new THREE.BoxGeometry(hx * 2 + 0.8, 0.5, hz * 2 + 0.8), trim);
    lid.position.set(x, h + extra + 0.25, z); lid.rotation.y = -a;
  }
  // Claraboias: telhado de vidro de duas águas no eixo maior de cada ala
  const glass = std({ color: 0x9fd0e2, roughness: 0.08, metalness: 0.7, side: THREE.DoubleSide });
  for (const [x, z, hx, hz, a] of data.r) {
    const long = Math.max(hx, hz), short = Math.min(hx, hz);
    if (long < 12 || short < 6 || (block && x === block[0] && z === block[1])) continue;
    const prism = new THREE.CylinderGeometry(3.4, 3.4, long * 1.5, 3).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2);
    const m = add(group, prism, glass);
    m.position.set(x, h + 1.5, z); m.rotation.y = -a + (hz > hx ? Math.PI / 2 : 0); m.scale.y = 0.75;
  }
}

function mall(data) {
  const ring = pairs(data.p), group = new THREE.Group(), h = data.h;
  const front = canvasTexture(256, 196, (g, w, height) => {            // térreo: vitrines
    g.fillStyle = '#2b4350'; g.fillRect(0, 0, w, height);
    const sky = g.createLinearGradient(0, 0, w, height);
    sky.addColorStop(0, 'rgba(190,225,240,.55)'); sky.addColorStop(0.5, 'rgba(60,100,120,.15)'); sky.addColorStop(1, 'rgba(190,225,240,.3)');
    g.fillStyle = sky; g.fillRect(0, 26, w, height);
    g.fillStyle = data.accent; g.fillRect(0, 0, w, 26);
    g.fillStyle = '#c9cdd0'; for (let x = 0; x < w; x += 64) g.fillRect(x, 26, 5, height);
    g.fillRect(0, 70, w, 4); g.fillStyle = '#7d776d'; g.fillRect(0, height - 12, w, 12);
  });
  const upper = canvasTexture(256, 214, (g, w, height) => {            // pavimentos: painéis e faixa de janelas
    g.fillStyle = data.wall; g.fillRect(0, 0, w, height);
    g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(0, 0, 3, height); g.fillRect(128, 0, 2, height);
    g.fillStyle = '#3c6074'; g.fillRect(22, 70, w - 44, 66);
    g.fillStyle = 'rgba(210,235,245,.35)'; g.fillRect(22, 70, w - 44, 22);
    g.fillStyle = data.wall; for (let x = 70; x < w - 22; x += 48) g.fillRect(x, 70, 4, 66);
    g.fillStyle = data.accent; g.fillRect(0, height - 16, w, 16);
  });
  const holes = data.holes.map(pairs);
  const shop = std({ map: front, roughness: 0.25, metalness: 0.35, side: THREE.DoubleSide }), panel = std({ map: upper, side: THREE.DoubleSide });
  const trim = std({ color: data.accent, side: THREE.DoubleSide });
  for (const r of [ring, ...holes]) {
    add(group, band(r, 0, SHOPFRONT, BAY, SHOPFRONT), shop);
    add(group, band(r, SHOPFRONT, h, BAY, FLOOR), panel);
    add(group, band(r, h, h + 1.1, BAY, 1.1), trim);      // platibanda
  }
  add(group, cap(ring, h, holes), std({ color: 0x8f8d88, roughness: 0.95, side: THREE.DoubleSide }), false);
  relief(group, data, ring, trim);
  // Máquinas de ar-condicionado na cobertura
  const units = data.r.filter(([, , hx, hz]) => hx > 5 && hz > 5);
  if (units.length) {
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(5, 1.8, 3.4), std({ color: 0xb8bcbf, roughness: 0.5, metalness: 0.4 }), units.length);
    const m4 = new THREE.Matrix4();
    units.forEach(([x, z, , , a], i) => inst.setMatrixAt(i, m4.makeRotationY(-a).setPosition(x, h + 0.9, z)));
    inst.castShadow = true; inst.computeBoundingSphere(); group.add(inst);
  }
  // Entradas: portal de vidro, marquise, pilares e letreiro
  const glass = std({ color: 0x8fc4d8, roughness: 0.1, metalness: 0.6 }), frame = std({ color: data.accent, roughness: 0.5 });
  const white = std({ color: 0xf2f0ea });
  const letters = canvasTexture(1024, 192, (g, w, height) => {
    g.fillStyle = data.accent; g.fillRect(0, 0, w, height);
    g.strokeStyle = '#fff'; g.lineWidth = 8; g.strokeRect(10, 10, w - 20, height - 20);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let size = 112; do { g.font = `bold ${size}px Segoe UI`; size -= 4; } while (g.measureText(data.n).width > w - 70 && size > 40);
    g.fillText(data.n, w / 2, height / 2 + 4);
  });
  const sign = new THREE.MeshBasicMaterial({ map: letters });
  for (const [x, z, yaw, edge] of data.doors) {
    const door = new THREE.Group(); door.position.set(x, 0, z); door.rotation.y = yaw;   // +Z local = para fora
    const box = (w, ht, d, px, py, pz, mat) => { const m = add(door, new THREE.BoxGeometry(w, ht, d), mat); m.position.set(px, py, pz); return m; };
    box(9, 5.4, 1.2, 0, 2.7, 0.4, glass);
    for (let k = -4.5; k <= 4.5; k += 2.25) box(0.14, 5.4, 0.1, k, 2.7, 1.04, white);
    box(12.5, 0.35, 4.6, 0, 5.7, 2.1, frame);
    for (const s of [-5.6, 5.6]) box(0.35, 5.6, 0.35, s, 2.8, 4.0, white);
    const width = Math.min(Math.max(edge * 0.8, 9), 22);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(width, width * 0.1875), sign);
    plate.position.set(0, Math.max(SHOPFRONT + 3.2, h * 0.72), 0.3); door.add(plate);
    group.add(door);
  }
  return group;
}

// ---------- Edifício-garagem (lajes abertas em que se pode pisar) ----------
function deck(data, boxes, car, carMaterial) {
  const ring = pairs(data.p), group = new THREE.Group();
  const slab = std({ color: 0xbdb8ad, side: THREE.DoubleSide }), wall = std({ color: 0xd9d3c6, side: THREE.DoubleSide });
  const slabs = [], walls = [];
  for (let k = 1; k <= data.levels; k++) {
    const y = k * DECK_FLOOR;
    slabs.push(cap(ring, y), cap(ring, y - 0.3));
    walls.push(band(ring, y - 0.3, y, BAY, 1), band(ring, y, y + 1, BAY, 1));      // borda da laje + guarda-corpo
    for (const [x, z, hx, hz, a] of data.r) boxes.push([x, y - 0.3, z, hx, y, hz, a]);
  }
  add(group, mergeGeometries(slabs), slab);
  add(group, mergeGeometries(walls), wall);
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]), columns = [];
  for (let x = Math.min(...xs) + 2; x < Math.max(...xs); x += 8) {
    for (let z = Math.min(...zs) + 2; z < Math.max(...zs); z += 8) if (inRing(x, z, ring)) columns.push([x, z]);
  }
  if (columns.length) {
    const height = data.levels * DECK_FLOOR;
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, height, 0.45).translate(0, height / 2, 0), wall, columns.length);
    const m4 = new THREE.Matrix4();
    columns.forEach(([x, z], i) => { inst.setMatrixAt(i, m4.makeTranslation(x, 0, z)); boxes.push([x, 0, z, 0.23, height, 0.23, 0]); });
    inst.castShadow = true; inst.computeBoundingSphere(); group.add(inst);
  }
  // Carros no último pavimento (ocupação fixa): sem eles a garagem lia como um bloco branco
  const parked = [];
  for (let x = Math.min(...xs) + 4; x < Math.max(...xs) && parked.length < 140; x += 3.4) {
    for (let z = Math.min(...zs) + 4; z < Math.max(...zs) && parked.length < 140; z += 9) {
      const seed = (Math.abs(Math.round(x * 7) * 31 + Math.round(z * 7) * 17)) % 100;
      if (seed < 55 && [[-1.2, -2.4], [1.2, -2.4], [-1.2, 2.4], [1.2, 2.4]].every(([dx, dz]) => inRing(x + dx, z + dz, ring))) parked.push([x, z, seed]);
    }
  }
  if (parked.length) {
    const inst = new THREE.InstancedMesh(car, carMaterial, parked.length), top = data.levels * DECK_FLOOR;
    const m4 = new THREE.Matrix4(), color = new THREE.Color();
    parked.forEach(([x, z, seed], i) => {
      inst.setMatrixAt(i, m4.makeRotationY(Math.PI / 2).setPosition(x, top, z));
      inst.setColorAt(i, color.set(CAR_COLORS[seed % CAR_COLORS.length]));
      boxes.push([x, top, z, 0.9, top + 1.6, 2.1, 0]);
    });
    inst.castShadow = true; inst.computeBoundingSphere(); group.add(inst);
  }
  return group;
}

// ---------- Peças repetidas ----------
function paint(geometry, hex) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, c = new THREE.Color(hex), n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const box = (w, h, d, x, y, z, hex) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);

/** Peças com comprimento 1 m no eixo X (esticadas até o trecho real). */
function pieces() {
  const iron = '#26332f';
  const fence = [box(1, 0.07, 0.07, 0, 1.85, 0, iron), box(1, 0.07, 0.07, 0, 0.3, 0, iron)];
  for (let k = 0; k < 8; k++) fence.push(box(0.014, 2.05, 0.05, -0.5 + (k + 0.5) / 8, 1.02, 0, iron));
  const car = [box(4.2, 0.65, 1.75, 0, 0.68, 0, '#ffffff'), box(2.2, 0.6, 1.62, -0.2, 1.28, 0, '#2b3a44'), box(1.7, 0.08, 1.66, -0.25, 1.62, 0, '#ffffff')];
  for (const [x, z] of [[-1.35, -0.85], [1.35, -0.85], [-1.35, 0.85], [1.35, 0.85]]) car.push(paint(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 10).rotateX(Math.PI / 2).translate(x, 0.33, z), '#141414'));
  return {
    wall: mergeGeometries([box(1, 2.3, 0.24, 0, 1.15, 0, '#d9cfbd'), box(1, 0.14, 0.34, 0, 2.36, 0, '#a5553a')]),
    fence: mergeGeometries(fence),
    hedge: box(1, 1.1, 0.7, 0, 0.55, 0, '#3f6b30'),
    curb: mergeGeometries([box(1, 0.24, 0.34, 0, 0.12, 0, '#e8e2d4')]),
    post: mergeGeometries([box(0.5, 2.6, 0.5, 0, 1.3, 0, '#d9cfbd'), box(0.66, 0.2, 0.66, 0, 2.7, 0, '#a5553a')]),
    car: mergeGeometries(car),
    stripe: box(0.1, 0.01, 4.6, 0, 0.05, 0, '#e8e8e4'),
  };
}

/** Meia-altura sólida de cada tipo linear: [altura, meia-espessura]. */
const SOLID = { wall: [2.4, 0.14], fence: [2.05, 0.08], hedge: [1.1, 0.35] };
const CAR_COLORS = ['#c0392b', '#1f5fa8', '#e8e8e8', '#2b2b30', '#8a8f94', '#d9a21b', '#2f7d4f', '#f4f1ea'];

/**
 * @param data urban.json
 * @returns {{boxesIn(owns): number[][], update(focus): void, malls: Object[]}}
 */
export function createUrban(scene, data) {
  const geo = pieces(), solids = new Map(), regions = new Map(), big = [];
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  const key = (x, z) => `${Math.floor(x / REGION)},${Math.floor(z / REGION)}`;
  const solid = (b) => { const k = key(b[0], b[2]); if (!solids.has(k)) solids.set(k, []); solids.get(k).push(b); };
  const region = (x, z) => {
    const k = key(x, z);
    if (!regions.has(k)) {
      const [i, j] = k.split(',').map(Number);
      regions.set(k, { x: (i + 0.5) * REGION, z: (j + 0.5) * REGION, lists: {} });
    }
    return regions.get(k);
  };
  /** Registra uma instância: posição, giro (rad, plano XZ) e escala no comprimento. */
  const put = (kind, x, z, angle = 0, length = 1, color = null) => (region(x, z).lists[kind] ??= []).push([x, z, angle, length, color]);

  for (const kind of ['wall', 'fence', 'hedge']) {
    const [height, half] = SOLID[kind];
    for (const [x, z, L, a] of data[kind]) { put(kind, x, z, a, L); solid([x, 0, z, L / 2, height, half, a]); }
  }
  // Meio-fio é só visual: como colisor, a esfera do herói tropeçava e perdia metade da velocidade.
  for (const [x, z, L, a] of data.curbs) put('curb', x, z, a, L);
  for (const [x, z] of data.posts) { put('post', x, z); solid([x, 0, z, 0.25, 2.6, 0.25, 0]); }
  for (const [x, z, a, seed] of data.cars) {
    put('car', x, z, a, 1, CAR_COLORS[seed % CAR_COLORS.length]);
    put('stripe', x - Math.sin(a) * 1.4, z + Math.cos(a) * 1.4, a);
    solid([x, 0, z, 2.1, 1.6, 0.9, a]);
  }

  for (const r of regions.values()) {
    r.group = new THREE.Group();
    const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    for (const [kind, list] of Object.entries(r.lists)) {
      const mesh = new THREE.InstancedMesh(geo[kind], material, list.length);
      list.forEach(([x, z, a, L, color], i) => {
        mesh.setMatrixAt(i, m4.compose(p.set(x, 0, z), q.setFromAxisAngle(up, -a), s.set(L, 1, 1)));
        if (color) mesh.setColorAt(i, c.set(color));
      });
      mesh.castShadow = kind !== 'stripe' && kind !== 'curb'; mesh.receiveShadow = true; mesh.computeBoundingSphere();
      r.group.add(mesh);
    }
    r.group.visible = false; delete r.lists;
    scene.add(r.group);
  }

  const asphalt = std({ color: 0x55565c, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  for (const lot of data.lots) {
    const ring = pairs(lot.p), group = new THREE.Group();
    add(group, cap(ring, 0.025), asphalt, false);
    big.push({ group, x: ring[0][0], z: ring[0][1], far: FAR });
  }
  for (const m of data.malls) {
    big.push({ group: mall(m), x: m.p[0], z: m.p[1], far: 2500 });
    for (const [x, z, hx, hz, a] of m.c) solid([x, 0, z, hx, m.h, hz, a]);
    if (m.block) { const [x, z, hx, hz, a, extra] = m.block; solid([x, m.h, z, hx, m.h + extra, hz, a]); }
  }
  for (const d of data.decks) {
    const boxes = [];
    big.push({ group: deck(d, boxes, geo.car, material), x: d.p[0], z: d.p[1], far: 1500 });
    boxes.forEach(solid);
  }
  for (const b of big) { b.group.visible = false; scene.add(b.group); }

  return {
    malls: data.malls,
    /** Caixas de colisão cujo centro pertence ao bloco (`owns`). */
    boxesIn(owns) {
      const out = [];
      for (const [k, list] of solids) {
        const [i, j] = k.split(',').map(Number);           // região e bloco têm os mesmos 500 m
        if (owns((i + 0.5) * REGION, (j + 0.5) * REGION)) out.push(...list);
      }
      return out;
    },
    update(focus) {
      for (const r of regions.values()) r.group.visible = Math.hypot(r.x - focus.x, r.z - focus.z) < FAR;
      for (const b of big) b.group.visible = Math.hypot(b.x - focus.x, b.z - focus.z) < b.far;
    },
  };
}
