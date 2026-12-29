// [2026-12-29] Criado: monta um mapa do Recife e expõe a mesma interface de "mundo" da cidade futurista — Rafael Brito
// [2026-12-29] Alterado: o Recife INTEIRO, em blocos de 500 m carregados em volta dos jogadores — Rafael Brito
// [2026-12-29] Removido: mapas separados "centro" e "boaviagem" — viraram pontos de partida do mesmo mundo.
// Fluxo: stream() pede os blocos próximos ao worker → build() sobe UM por quadro para a GPU → blocos distantes saem.
import * as THREE from 'three';
import { TiledCollision } from '../collision.js';
import { buildingMaterial, buildingMesh } from './buildings.js';
import { groundTile, farWorld, waterfront, waveHeight, WATER_Y, SEA_FLOOR } from './ground.js';
import { createLandmarks } from './landmarks.js';
import { createLife } from './life.js';
import { roadMeshes } from './roads.js';
import { createParks } from './parks.js';
import { createBridges } from './bridges.js';
import { createStadiums } from './stadiums.js';
import { createUrban } from './urban.js';

const LOAD = 750, UNLOAD = 1050;   // m, do jogador até a borda do bloco (histerese evita recarregar na divisa)
const GRID = 64;                   // lado da textura "bloco carregado" (cobre 32 km)

// Pontos de partida. Cada anel é um cartão-postal real (lat, lon, altura do anel, nome, curiosidade).
export const PLACES = {
  centro: {
    label: 'Marco Zero', spawn: [-8.06318, -34.87150], look: [-8.06400, -34.86915],
    rings: [
      [-8.06370, -34.87000, 30, 'Marco Zero', 'Daqui se medem as distâncias de Pernambuco'],
      [-8.06400, -34.86935, 48, 'Parque das Esculturas', 'Obras de Francisco Brennand sobre o arrecife'],
      [-8.06090, -34.87090, 48, 'Torre Malakoff', 'Um antigo observatório com relógio'],
      [-8.06185, -34.87130, 30, 'Rua do Bom Jesus', 'Aqui fica a primeira sinagoga das Américas'],
      [-8.06440, -34.87420, 36, 'Igreja Madre de Deus', 'Uma joia do barroco'],
      [-8.06430, -34.87640, 30, 'Ponte Maurício de Nassau', 'No lugar da primeira grande ponte do Brasil'],
      [-8.06080, -34.87860, 44, 'Teatro de Santa Isabel', 'Inaugurado em 1850'],
      [-8.06070, -34.87700, 40, 'Palácio do Campo das Princesas', 'A sede do Governo de Pernambuco'],
      [-8.05835, -34.87895, 26, 'Rua da Aurora', 'Olha o caranguejo do manguebeat!'],
      [-8.06720, -34.87940, 46, 'São Pedro dos Clérigos', 'O pátio das festas e do frevo'],
      [-8.06870, -34.87820, 34, 'Mercado de São José', 'Mercado de ferro de 1875'],
      [-8.07180, -34.88090, 34, 'Forte das Cinco Pontas', 'Construído pelos holandeses'],
    ],
  },
  boaviagem: { label: 'Boa Viagem', spawn: [-8.12100, -34.89920], look: [-8.11000, -34.89500], orla: true },
  casaforte: { label: 'Casa Forte', spawn: [-8.03520, -34.91870], look: [-8.04000, -34.91300] },
  varzea: { label: 'Várzea', spawn: [-8.04750, -34.95900], look: [-8.05100, -34.95100] },
};

export async function createRecife(scene, placeName) {
  const base = `${import.meta.env.BASE_URL}recife/city/`;
  const res = await fetch(`${base}index.json`);
  if (!res.ok) throw new Error(`mapa do Recife: HTTP ${res.status}`);
  const index = await res.json();
  const { tile: SIZE, hw, hh, half } = index;
  const [lat0, lon0] = index.origin, KX = 111320 * Math.cos((lat0 * Math.PI) / 180), KZ = 110600;
  const project = (lat, lon) => [(lon - lon0) * KX, (lat0 - lat) * KZ];
  const marcoZero = project(-8.06310, -34.87115);
  const place = PLACES[placeName] ?? PLACES.centro;

  // ---------- Máscara grossa da cidade ----------
  const img = new Image(); img.src = `${base}land.png`; await img.decode();
  const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
  const cg = cv.getContext('2d', { willReadFrequently: true }); cg.drawImage(img, 0, 0);
  const cpx = cg.getImageData(0, 0, cv.width, cv.height).data;
  const coarseData = new Uint8Array(cv.width * cv.height);
  for (let i = 0; i < coarseData.length; i++) coarseData[i] = cpx[i * 4] > 127 ? 255 : 0;
  const coarse = new THREE.DataTexture(coarseData, cv.width, cv.height, THREE.RedFormat);
  coarse.magFilter = coarse.minFilter = THREE.LinearFilter; coarse.unpackAlignment = 1; coarse.needsUpdate = true;

  const loadedData = new Uint8Array(GRID * GRID);
  const loadedTex = new THREE.DataTexture(loadedData, GRID, GRID, THREE.RedFormat);
  loadedTex.needsUpdate = true;

  const tiles = new Map();                        // chave -> {group, land, n, x0, z0, life}
  const pending = new Set(), ready = [];
  const known = new Map(index.tiles.map(([i, j], k) => [`${i},${j}`, { i, j, k }]));
  const collision = new TiledCollision(SIZE);
  const mat = buildingMaterial();

  const isLand = (x, z) => {
    const t = tiles.get(`${Math.floor(x / SIZE)},${Math.floor(z / SIZE)}`);
    if (t) {
      const i = Math.min(t.n - 1, Math.floor(((x - t.x0) / SIZE) * t.n)), j = Math.min(t.n - 1, Math.floor(((z - t.z0) / SIZE) * t.n));
      return t.land[j * t.n + i] > 127;
    }
    const i = Math.min(cv.width - 1, Math.max(0, Math.floor(((x + hw) / (2 * hw)) * cv.width)));
    const j = Math.min(cv.height - 1, Math.max(0, Math.floor(((z + hh) / (2 * hh)) * cv.height)));
    return coarseData[j * cv.width + i] > 127;
  };

  /** Valor do gramado num ponto (0 = sem grama). Só blocos carregados. */
  let grassVersion = 0;
  const grassAt = (x, z) => {
    const t = tiles.get(`${Math.floor(x / SIZE)},${Math.floor(z / SIZE)}`);
    if (!t) return 0;
    const n = t.grassN, i = Math.min(n - 1, Math.floor(((x - t.x0) / SIZE) * n)), j = Math.min(n - 1, Math.floor(((z - t.z0) / SIZE) * n));
    return t.grass[j * n + i];
  };

  const far = farWorld(scene, coarse, hw, hh, SIZE, loadedTex, GRID);

  // ---------- Horizonte: os maiores prédios reais de cada bloco, escondidos quando o bloco detalhado entra ----------
  const skyline = (() => {
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), sm = new THREE.MeshStandardMaterial({ color: 0xd8cfc2, roughness: 0.9 });
    const regions = new Map(), slot = new Map(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    index.tiles.forEach(([i, j], k) => {
      const key = `${Math.floor(i / 6)},${Math.floor(j / 6)}`;
      if (!regions.has(key)) regions.set(key, []);
      regions.get(key).push([`${i},${j}`, index.skyline[k]]);
    });
    for (const list of regions.values()) {
      const n = list.reduce((a, [, b]) => a + b.length, 0);
      if (!n) continue;
      const mesh = new THREE.InstancedMesh(geo, sm, n);
      let c = 0;
      for (const [key, boxes] of list) {
        const mats = boxes.map(([x, z, w, d, h, ang]) => new THREE.Matrix4().compose(new THREE.Vector3(x, -0.3, z), q.setFromAxisAngle(up, -ang), new THREE.Vector3(w, h, d)));
        slot.set(key, { mesh, start: c, mats });
        for (const m of mats) mesh.setMatrixAt(c++, m);
      }
      mesh.computeBoundingSphere();
      scene.add(mesh);
    }
    const zero = m4.makeScale(0, 0, 0);
    return (key, visible) => {
      const s = slot.get(key); if (!s) return;
      s.mats.forEach((m, i) => s.mesh.setMatrixAt(s.start + i, visible ? m : zero));
      s.mesh.instanceMatrix.needsUpdate = true;
    };
  })();

  // ---------- Pontes elevadas (cidade inteira, montadas uma vez) ----------
  const spans = createBridges(scene, await fetch(`${base}bridges.json`).then((r) => r.json()));

  const arenas = createStadiums(scene, await fetch(`${base}stadiums.json`).then((r) => r.json()));

  // [2026-12-29] Criado: shoppings, cercas, muros, meio-fios e estacionamentos — Rafael Brito
  const urban = createUrban(scene, await fetch(`${base}urban.json`).then((r) => r.json()));

  // ---------- Carga e descarga ----------
  const worker = new Worker(new URL('./tile.worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.error) { console.error(`[mapa] bloco ${data.key}: ${data.error}`); setTimeout(() => pending.delete(data.key), 3000); return; }
    ready.push(data);
  };

  /** Sobe para a GPU um bloco preparado pelo worker. */
  function build(d) {
    const { i, j } = known.get(d.key), x0 = i * SIZE, z0 = j * SIZE;
    const owns = (x, z) => x >= x0 && x < x0 + SIZE && z >= z0 && z < z0 + SIZE;
    const tile = { group: new THREE.Group(), land: d.land, n: d.n, x0, z0, life: null, grass: d.grass, grassN: d.grassN };
    tiles.set(d.key, tile);                       // antes de cais/vida: isLand já usa a máscara fina
    tile.group.add(groundTile(x0, z0, SIZE, d.color, d.land, d.n, d.grass, d.grassN));
    if (d.arrays.position.length) tile.group.add(buildingMesh(d.arrays, mat));
    const streetMeshes = roadMeshes(d.streets);
    if (streetMeshes.length) tile.group.add(...streetMeshes);
    waterfront(tile.group, d, isLand, owns);
    const marks = createLandmarks(tile.group, d, project, isLand, owns);
    tile.life = createLife(tile.group, d, { x0, z0, size: SIZE, owns, isLand, deckAt: spans.deckAt, seed: (known.get(d.key).k + 1) * 2026 });
    tile.streets = streetsOf(d.roads, owns);
    const parks = createParks(tile.group, d, { owns, isLand });
    collision.add(d.key, x0 + SIZE / 2, z0 + SIZE / 2, d.boxes.concat(marks.boxes, parks.boxes, spans.boxesIn(owns), arenas.boxesIn(owns), urban.boxesIn(owns)));
    grassVersion++;
    scene.add(tile.group);
    skyline(d.key, false);
    loadedData[(j + GRID / 2) * GRID + (i + GRID / 2)] = 255; loadedTex.needsUpdate = true;
  }

  /** Trechos de calçada do bloco (para os cães). */
  function streetsOf(roads, owns) {
    const out = [];
    for (const r of roads) {
      if (r.b || !['residential', 'living_street', 'pedestrian', 'tertiary', 'unclassified', 'footway', 'secondary'].includes(r.k)) continue;
      for (let i = 2; i < r.p.length; i += 2) {
        let ax = r.p[i - 2], az = r.p[i - 1], bx = r.p[i], bz = r.p[i + 1];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 8 || !owns(ax, az)) continue;
        const off = r.w < 4 ? 0 : r.w / 2 + 1.1, nx = -(bz - az) / len, nz = (bx - ax) / len;
        ax += nx * off; az += nz * off; bx += nx * off; bz += nz * off;
        if (isLand(ax, az) && isLand(bx, bz)) out.push({ ax, az, bx, bz, len });
      }
    }
    return out;
  }

  function streetNear(x, z, min, max, rnd) {
    const t = tiles.get(`${Math.floor((x + (rnd() - 0.5) * max) / SIZE)},${Math.floor((z + (rnd() - 0.5) * max) / SIZE)}`);
    if (!t?.streets.length) return null;
    for (let k = 0; k < 20; k++) {
      const s = t.streets[Math.floor(rnd() * t.streets.length)], d = Math.hypot(s.ax - x, s.az - z);
      if (d > min && d < max) return s;
    }
    return null;
  }

  function drop(key) {
    const tile = tiles.get(key), { i, j } = known.get(key);
    scene.remove(tile.group);
    tile.group.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData.textures) { for (const t of o.userData.textures) t.dispose(); o.userData.textures[0].image?.close?.(); o.material.dispose(); }
      if (o.isInstancedMesh) o.dispose();
      if (!o.geometry.userData.shared) o.geometry.dispose();
    });
    tiles.delete(key); collision.remove(key); skyline(key, true); grassVersion++;
    loadedData[(j + GRID / 2) * GRID + (i + GRID / 2)] = 0; loadedTex.needsUpdate = true;
  }

  const distTo = (i, j, p) => Math.hypot(Math.max(i * SIZE - p.x, 0, p.x - (i + 1) * SIZE), Math.max(j * SIZE - p.z, 0, p.z - (j + 1) * SIZE));

  /** Chamado todo quadro com os pontos de interesse (posições dos jogadores). */
  function stream(points) {
    const wanted = [];
    for (const p of points) {
      const r = Math.ceil(LOAD / SIZE), ci = Math.floor(p.x / SIZE), cj = Math.floor(p.z / SIZE);
      for (let i = ci - r; i <= ci + r; i++) {
        for (let j = cj - r; j <= cj + r; j++) {
          const key = `${i},${j}`;
          if (!known.has(key) || tiles.has(key) || pending.has(key)) continue;
          const d = distTo(i, j, p);
          if (d < LOAD) wanted.push({ key, i, j, d });
        }
      }
    }
    wanted.sort((a, b) => a.d - b.d);
    for (const w of wanted) {
      if (pending.size >= 3) break;
      if (pending.has(w.key)) continue;
      pending.add(w.key);
      const mz = distTo(w.i, w.j, { x: marcoZero[0], z: marcoZero[1] }) < 60 ? marcoZero : null;
      worker.postMessage({ key: w.key, i: w.i, j: w.j, size: SIZE, marcoZero: mz, plaza: marcoZero, base: new URL(base, location.href).href });
    }
    if (ready.length) { const d = ready.shift(); pending.delete(d.key); build(d); }
    for (const key of tiles.keys()) {
      const { i, j } = known.get(key);
      if (points.every((p) => distTo(i, j, p) > UNLOAD)) { drop(key); break; }   // um por quadro
    }
  }

  /** O chão onde se pisa já está carregado? */
  const isReady = (x, z, radius = 60) => {
    for (const [dx, dz] of [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]]) {
      const key = `${Math.floor((x + dx) / SIZE)},${Math.floor((z + dz) / SIZE)}`;
      if (known.has(key) && !tiles.has(key)) return false;
    }
    return true;
  };

  /** Carrega o entorno de um ponto antes de soltar o jogador ali. */
  const ensure = (p, radius = 200) => new Promise((resolve) => {
    const tick = () => { stream([p]); isReady(p.x, p.z, radius) ? resolve() : setTimeout(tick, 16); };
    tick();
  });

  // ---------- Partida ----------
  const [sx, sz] = project(...place.spawn), [lx, lz] = project(...place.look);
  const spawn = new THREE.Vector3(sx, 0.8, sz), startYaw = Math.atan2(-(lx - sx), -(lz - sz));
  await ensure(spawn);
  // Laços LIMITADOS: um erro nos dados não pode travar a aba.
  for (let n = 0; n < 400 && !isLand(spawn.x, spawn.z); n++) spawn.x -= 5;   // ponto marcado sobre a água: recua p/ terra
  for (let n = 0; n < 200 && collision.pointInside(spawn.x, spawn.y, spawn.z, 1); n++) spawn.x -= 3;

  let rings = (place.rings ?? []).map(([lat, lon, y, name, fact]) => { const [x, z] = project(lat, lon); return { x, y, z, name, fact }; });
  if (!rings.length) {
    const facts = place.orla
      ? [['Praia de Boa Viagem', 'Cerca de 8 km de praia'], ['Arrecifes', 'São eles que dão nome ao Recife'], ['Orla', 'Água de coco gelada!'],
        ['Atenção', 'Respeite as placas sobre tubarões'], ['Piscinas naturais', 'Aparecem na maré baixa']]
      : [[place.label, 'Explore o bairro'], [place.label, 'Aperte M para ver o mapa']];
    /** Borda leste da terra numa latitude (orla), pela máscara grossa. */
    const shoreX = (z) => { let x = spawn.x; while (x < hw && isLand(x, z)) x += 8; return x; };
    rings = Array.from({ length: 12 }, (_, i) => {
      const [name, fact] = facts[i % facts.length];
      const y = 28 + (i % 4) * 12;
      if (place.orla) { const z = spawn.z - 80 - i * 130; return { x: shoreX(z) + (i % 2 ? 8 : -34), y, z, name, fact }; }
      const a = i * 0.9, r = 80 + i * 35;
      return { x: spawn.x + Math.cos(a) * r, y, z: spawn.z + Math.sin(a) * r, name, fact };
    });
  }

  const bairroAt = (x, z) => {
    let best = '', d = Infinity;
    for (const [name, bx, bz] of index.bairros) { const k = (bx - x) ** 2 + (bz - z) ** 2; if (k < d) { d = k; best = name; } }
    return best;
  };

  /** Carros são sólidos: empurram o herói e transferem parte da velocidade (física de impacto). */
  function carPhysics(pl) {
    const p = pl.pos;
    if (p.y > 6 || p.y < -0.5) return 0;
    const t = tiles.get(`${Math.floor(p.x / SIZE)},${Math.floor(p.z / SIZE)}`);
    if (!t) return 0;
    for (const c of t.life.cars) {
      const dx = p.x - c.x, dz = p.z - c.z, along = dx * c.fx + dz * c.fz, side = -dx * c.fz + dz * c.fx;
      const px = 2.7 - Math.abs(along), ps = 1.6 - Math.abs(side), rise = p.y - c.y;
      if (px <= 0 || ps <= 0 || rise > 2.4 || rise < -0.5) continue;
      if (rise > 1.7 && pl.vel.y <= 0) { p.y = c.y + 2.4; pl.vel.y = 0; pl.grounded = true; return 0; }   // em cima do teto
      const sg = Math.sign(side) || 1, nx = -c.fz * sg, nz = c.fx * sg;
      const speed = c.stop ? 0 : c.v;
      if (px < ps) { const s = Math.sign(along) || 1; p.x += c.fx * s * px; p.z += c.fz * s * px; }
      else { p.x += nx * ps; p.z += nz * ps; }
      if (speed > 0) {
        pl.vel.x = c.fx * speed * 1.2 + nx * 4; pl.vel.z = c.fz * speed * 1.2 + nz * 4; pl.vel.y = 6; p.y += 0.15;
        c.stop = 2.5;
        return speed;
      }
    }
    return 0;
  }

  return {
    collision, spawn, startYaw, rings, half, hw, hh, isLand, splashY: WATER_Y, kites: true, floorY: SEA_FLOOR,
    index, project, bairroAt, malls: urban.malls, grassAt, deckAt: spans.deckAt, stadiums: arenas, grassVersion: () => grassVersion, isReady, ensure, stream, carPhysics, streetNear, coarseImage: cv,
    waterAt: (x, z, t) => WATER_Y + waveHeight(x, z, t),
    loadedTiles: () => tiles.size,
    update(t, dt, focus) {
      far.update(t, focus);
      spans.update(focus);
      arenas.update(focus);
      urban.update(focus);
      for (const tile of tiles.values()) tile.life.update(dt, t);
    },
  };
}
