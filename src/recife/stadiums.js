// [2026-12-29] Criado: os três estádios do Recife em 3D (Arruda, Ilha do Retiro, Aflitos) — Rafael Brito
// Borda externa = contorno real do OpenStreetMap. Disposição dos setores conforme fontes consultadas em 2026-12-29
// (Wikipédia, guia de estádios, imprensa): Arruda com anel inferior completo e superior em 3 lados, fosso, 4 torres;
// Ilha com tobogãs atrás dos gols; Aflitos com Social, Vermelho (central), Caldeirão (norte) e Hexa (sul).
// SUPOSIÇÕES (nenhuma fonte informa): qual lado do Arruda não tem anel superior (oeste, onde o mapa mostra a grande
// cobertura), alturas, cores exatas das cadeiras (usamos as dos clubes), torres e placar da Ilha e dos Aflitos.
// TODO [ESTIGMERGIA]: conferir com fotos aéreas os itens acima e ajustar a tabela STYLE; nada mais precisa mudar.
import * as THREE from 'three';

const SEGMENTS = 120, ROWS = 14;
const RED = '#c4202c', BLACK = '#17171a', WHITE = '#f1eee8', CONCRETE = '#a9a398', DARK = '#6f6b63';

/** Por setor: N/S = atrás dos gols, E/W = laterais. tiers: [fração inicial, fração final, altura inicial, altura final, cor]. */
const STYLE = {
  arruda: {
    title: 'ARRUDA · SANTA CRUZ', facade: [RED, WHITE, BLACK], moat: true, towers: 20,
    sides: {
      N: { tiers: [[0, 0.46, 1.4, 8, RED], [0.54, 1, 11, 21, BLACK]] },
      E: { tiers: [[0, 0.46, 1.4, 8, WHITE], [0.54, 1, 11, 21, RED]] },
      S: { tiers: [[0, 0.46, 1.4, 8, RED], [0.54, 1, 11, 21, BLACK]] },
      W: { tiers: [[0, 0.8, 1.4, 11, WHITE]], roof: 14.5, seats: RED },
    },
  },
  ilha: {
    title: 'ILHA DO RETIRO · SPORT', facade: [RED, BLACK], moat: false, towers: 24,
    sides: {
      N: { tiers: [[0, 1, 2, 14, BLACK]] },                 // tobogã
      S: { tiers: [[0, 1, 2, 14, RED]] },                   // tobogã
      E: { tiers: [[0, 1, 1.4, 11, RED]] },
      W: { tiers: [[0, 1, 1.4, 12, BLACK]], roof: 16, seats: RED },
    },
  },
  aflitos: {
    title: 'AFLITOS · NÁUTICO', facade: [RED, WHITE], moat: false, towers: 22,
    sides: {
      N: { tiers: [[0, 1, 1.2, 8.5, WHITE]] },              // Caldeirão
      S: { tiers: [[0, 1, 1.2, 8.5, RED]] },                // Hexa
      E: { tiers: [[0, 1, 1.2, 10, RED]] },                 // Vermelho, arquibancada central
      W: { tiers: [[0, 1, 1.4, 9, WHITE]], roof: 13, seats: RED },   // Social, cadeiras
    },
  },
};

const inRing = (x, z, r) => {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if ((r[i + 1] > z) !== (r[j + 1] > z) && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  }
  return c;
};

/** Distância do centro até o contorno na direção (dx, dz). */
function reach(ring, cx, cz, dx, dz) {
  let best = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ex = ring[i] - ring[j], ez = ring[i + 1] - ring[j + 1], den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ring[j] - cx) * ez - (ring[j + 1] - cz) * ex) / den, u = ((ring[j] - cx) * dz - (ring[j + 1] - cz) * dx) / den;
    if (u >= 0 && u <= 1 && t > best) best = t;
  }
  return best;
}

/** Raios ao redor do gramado: borda interna (retângulo arredondado) e externa (contorno real), com o setor de cada um. */
function frame(s) {
  const a = (s.angle * Math.PI) / 180, u = [Math.cos(a), Math.sin(a)], v = [-u[1], u[0]];   // u aponta para o sul, v para o oeste
  const spokes = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const f = (i / SEGMENTS) * Math.PI * 2, c = Math.cos(f), n = Math.sin(f);
    const inner = 1 / (Math.abs(c / 59) ** 6 + Math.abs(n / 41) ** 6) ** (1 / 6);
    const dx = u[0] * c + v[0] * n, dz = u[1] * c + v[1] * n;
    const side = Math.abs(c * inner) / 59 > Math.abs(n * inner) / 41 ? (c > 0 ? 'S' : 'N') : n > 0 ? 'W' : 'E';
    spokes.push({ dx, dz, inner, raw: reach(s.ring, s.x, s.z, dx, dz), side });
  }
  spokes.forEach((p, i) => {                                   // suaviza reentrâncias de portaria
    let sum = 0;
    for (let k = -3; k <= 3; k++) sum += spokes[(i + k + SEGMENTS) % SEGMENTS].raw;
    p.outer = Math.min(p.inner + 40, Math.max(p.inner + 8, sum / 7));
  });
  return { u, v, spokes };
}

const color = new THREE.Color();
function builder() {
  const pos = [], col = [];
  return {
    quad(a, b, c, d, hex) {                                    // a-b é uma borda, c-d a oposta (mesma ordem)
      color.set(hex);
      for (const p of [a, b, c, c, b, d]) { pos.push(p[0], p[1], p[2]); col.push(color.r, color.g, color.b); }
    },
    mesh() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
      m.castShadow = m.receiveShadow = true;
      return m;
    },
  };
}

function pitchMesh(s) {
  const cv = document.createElement('canvas'); cv.width = 1190; cv.height = 820;   // 10 px por metro (119 x 82 m)
  const g = cv.getContext('2d');
  g.fillStyle = '#3f7d2f'; g.fillRect(0, 0, 1190, 820);
  for (let i = 0; i < 18; i++) { g.fillStyle = i % 2 ? '#4a8f37' : '#3f7d2f'; g.fillRect(70 + i * (1050 / 18), 70, 1050 / 18 + 1, 680); }   // faixas do corte
  g.translate(595, 410); g.strokeStyle = g.fillStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 2.4;
  const box = (x, y, w, h) => g.strokeRect(x, y, w, h), arc = (x, y, r, a0, a1) => { g.beginPath(); g.arc(x, y, r, a0, a1); g.stroke(); };
  box(-525, -340, 1050, 680); g.beginPath(); g.moveTo(0, -340); g.lineTo(0, 340); g.stroke(); arc(0, 0, 91.5, 0, Math.PI * 2);
  for (const k of [-1, 1]) {                                   // medidas oficiais: áreas, marca do pênalti e meia-lua
    box(k > 0 ? 360 : -525, -201.6, 165, 403.2); box(k > 0 ? 470 : -525, -91.6, 55, 183.2);
    g.beginPath(); g.arc(k * 415, 0, 4, 0, Math.PI * 2); g.fill();
    arc(k * 415, 0, 91.5, k > 0 ? Math.PI - 0.93 : -0.93, k > 0 ? Math.PI + 0.93 : 0.93);
    for (const j of [-1, 1]) arc(k * 525, j * 340, 10, 0, Math.PI * 2);
  }
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 16;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(119, 82).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
  m.position.set(s.x, 0.06, s.z); m.rotation.y = -(s.angle * Math.PI) / 180;
  m.receiveShadow = true;
  return m;
}

function banner(text, bg) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 1024, 128); g.lineWidth = 8; g.strokeStyle = '#fff'; g.strokeRect(8, 8, 1008, 112);
  g.fillStyle = '#fff'; g.font = 'bold 66px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 512, 68, 970);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(34, 4.25), new THREE.MeshBasicMaterial({ map: t }));
}

function assemble(s) {
  const style = STYLE[s.id], { u, spokes } = frame(s), group = new THREE.Group(), b = builder(), boxes = [], seats = [];
  const at = (p, f, y) => { const r = p.inner + (p.outer - p.inner) * f; return [s.x + p.dx * r, y, s.z + p.dz * r]; };

  for (let i = 0; i < SEGMENTS; i++) {
    const p = spokes[i], q = spokes[(i + 1) % SEGMENTS], side = style.sides[p.side];
    const stairs = i % 6 === 0;                                // corredor de escada entre blocos de cadeiras
    let top = 0;
    side.tiers.forEach(([f0, f1, y0, y1, paint], tier) => {
      for (let r = 0; r < ROWS; r++) {
        const fa = f0 + ((f1 - f0) * r) / ROWS, fb = f0 + ((f1 - f0) * (r + 1)) / ROWS;
        const ya = y0 + ((y1 - y0) * r) / ROWS, yb = y0 + ((y1 - y0) * (r + 1)) / ROWS;
        const tread = stairs ? '#d8d4ca' : r % 7 === 6 ? CONCRETE : paint;
        b.quad(at(p, fa, ya), at(q, fa, ya), at(p, fb, ya), at(q, fb, ya), tread);
        b.quad(at(p, fb, ya), at(q, fb, ya), at(p, fb, yb), at(q, fb, yb), stairs ? DARK : side.seats ? CONCRETE : paint);   // do gramado só se vê o espelho do degrau
        if (side.seats && tier === 0 && !stairs) for (const k of [0.17, 0.5, 0.83]) {
          const m = at(p, (fa + fb) / 2, ya), n = at(q, (fa + fb) / 2, ya);
          seats.push([m[0] + (n[0] - m[0]) * k, ya + 0.3, m[2] + (n[2] - m[2]) * k, Math.atan2(p.dx, p.dz)]);
        }
        top = yb;
      }
      // frente de cada anel: no Arruda, escamas de cobra-coral
      const scale = s.id === 'arruda' ? style.facade[(i + tier) % 3] : style.facade[tier % style.facade.length];
      b.quad(at(p, f0, tier ? y0 - 2.6 : 0), at(q, f0, tier ? y0 - 2.6 : 0), at(p, f0, y0), at(q, f0, y0), scale);
      if (tier) b.quad(at(p, side.tiers[tier - 1][1], y0 - 2.6), at(q, side.tiers[tier - 1][1], y0 - 2.6), at(p, f0, y0 - 2.6), at(q, f0, y0 - 2.6), DARK);
    });
    const end = side.tiers[side.tiers.length - 1][1];
    // fachada externa: concreto, faixas nas cores do clube e pilares
    const bands = [[0, top * 0.55, CONCRETE], [top * 0.55, top * 0.55 + 1.4, style.facade[0]], [top * 0.55 + 1.4, top * 0.55 + 2.4, style.facade[1]], [top * 0.55 + 2.4, top + 1.1, i % 3 ? CONCRETE : '#8d877c']];
    for (const [lo, hi, c] of bands) b.quad(at(p, end, lo), at(q, end, lo), at(p, end, hi), at(q, end, hi), c);
    if (i % 3 === 0) b.quad(at(p, end + 0.02, 0), at(q, end + 0.02, 0), at(p, end + 0.02, 3.2), at(q, end + 0.02, 3.2), BLACK);   // portões
    if (side.roof) {
      b.quad(at(p, end * 0.3, side.roof - 1.2), at(q, end * 0.3, side.roof - 1.2), at(p, end + 0.05, side.roof), at(q, end + 0.05, side.roof), '#d9d9d4');
      b.quad(at(p, end * 0.3, side.roof - 1.8), at(q, end * 0.3, side.roof - 1.8), at(p, end * 0.3, side.roof - 1.2), at(q, end * 0.3, side.roof - 1.2), style.facade[0]);
      if (i % 4 === 0) {                                       // coluna de apoio no fundo
        const c0 = at(p, end * 0.97, 0), c1 = at(p, end * 0.99, 0);
        for (const w of [0, 0.5]) b.quad([c0[0] + w, top, c0[2]], [c1[0] + w, top, c1[2]], [c0[0] + w, side.roof, c0[2]], [c1[0] + w, side.roof, c1[2]], '#d9d9d4');
      }
    }
    if (style.moat) b.quad(at(p, -0.001 - 3.2 / (p.outer - p.inner), 0.09), at(q, -3.2 / (q.outer - q.inner), 0.09), at(p, -0.001, 0.09), at(q, -0.001, 0.09), '#2c2a27');

    // sólido em degraus: dá para subir pulando ou escalando, sem atravessar
    for (const [f0, f1, y0, y1] of side.tiers) {
      for (let k = 0; k < 3; k++) {
        const fa = f0 + ((f1 - f0) * k) / 3, fb = f0 + ((f1 - f0) * (k + 1)) / 3;
        const a = at(p, (fa + fb) / 2, 0), c = at(q, (fa + fb) / 2, 0), hw = Math.hypot(c[0] - a[0], c[2] - a[2]) / 2 + 0.2;
        const depth = ((fb - fa) * (p.outer - p.inner)) / 2;
        boxes.push([(a[0] + c[0]) / 2, y0 > 6 ? y0 - 2.6 : 0, (a[2] + c[2]) / 2, hw, y0 + ((y1 - y0) * (k + 0.5)) / 3, depth, Math.atan2(c[2] - a[2], c[0] - a[0])]);
      }
    }
  }
  group.add(b.mesh(), pitchMesh(s));

  if (seats.length) {
    const seat = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.5, 0.45), new THREE.MeshStandardMaterial({ color: style.sides.W.seats, roughness: 0.6 }), seats.length);
    const m4 = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    seats.forEach(([x, y, z, a], i) => seat.setMatrixAt(i, m4.compose(v.set(x, y, z), q.setFromAxisAngle(up, a), one)));
    seat.computeBoundingSphere();
    group.add(seat);
  }

  // ---------- Traves, torres de luz, placar e nome ----------
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.4 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8c9197, metalness: 0.6, roughness: 0.4 });
  const glow = new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xfff0c0, emissiveIntensity: 0.7 });
  const net = new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.35 });
  const add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; group.add(m); return m; };
  const yaw = -(s.angle * Math.PI) / 180, v = [-u[1], u[0]];
  const local = (a, c) => [s.x + u[0] * a + v[0] * c, s.z + u[1] * a + v[1] * c];
  for (const k of [-1, 1]) {
    for (const j of [-1, 1]) { const [x, z] = local(k * 52.5, j * 3.66); add(new THREE.CylinderGeometry(0.08, 0.08, 2.44, 8), white, x, 1.22, z); boxes.push([x, 0, z, 0.1, 2.44, 0.1, 0]); }
    const [x, z] = local(k * 52.5, 0); add(new THREE.BoxGeometry(0.12, 0.12, 7.44), white, x, 2.44, z, yaw);   // travessão ao longo da largura do campo
    const [nx, nz] = local(k * 53.5, 0); add(new THREE.BoxGeometry(2, 2.4, 7.32, 6, 7, 20), net, nx, 1.2, nz, yaw).castShadow = false;
  }
  for (const corner of [15, 45, 75, 105]) {                    // 4 torres de iluminação nos cantos
    const p = spokes[corner], r = p.outer + 3, x = s.x + p.dx * r, z = s.z + p.dz * r, h = style.towers + 12;
    add(new THREE.CylinderGeometry(0.35, 0.7, h, 8), steel, x, h / 2, z);
    add(new THREE.BoxGeometry(6, 3.4, 0.6), glow, x, h + 1, z, Math.atan2(s.x - x, s.z - z));
    boxes.push([x, 0, z, 0.6, h, 0.6, 0]);
  }
  const north = spokes[SEGMENTS / 2], tall = style.sides.N.tiers.at(-1)[3];
  const facing = Math.atan2(u[0], u[1]);                       // olhando para o sul, de dentro do estádio
  const [px, , pz] = at(north, 1, 0);
  const board = banner('PLACAR  0 x 0', '#0c0c10'); board.scale.set(0.5, 1.6, 1); board.position.set(px, tall + 6, pz); board.rotation.y = facing; group.add(board);
  for (const k of [-1, 1]) add(new THREE.CylinderGeometry(0.25, 0.25, 5, 6), steel, px + v[0] * k * 6, tall + 2, pz + v[1] * k * 6);
  for (const corner of [0, 30, 60, 90]) {                      // nome do estádio nas quatro faces
    const p = spokes[corner], end = style.sides[p.side].tiers.at(-1)[1], r = p.inner + (p.outer - p.inner) * end + 0.6;
    const sign = banner(style.title, style.facade[0]);
    sign.position.set(s.x + p.dx * r, 6, s.z + p.dz * r); sign.rotation.y = Math.atan2(p.dx, p.dz); group.add(sign);
  }
  return { group, boxes };
}

/** @returns {{boxesIn(owns), inside(x, z): boolean, update(focus), list: Object[]}} */
export function createStadiums(scene, list) {
  const solids = [], groups = [];
  for (const s of list) {
    if (!STYLE[s.id]) continue;
    const { group, boxes } = assemble(s);
    group.userData = { x: s.x, z: s.z };
    scene.add(group); groups.push(group); solids.push(...boxes);
  }
  return {
    list,
    boxesIn: (owns) => solids.filter((b) => owns(b[0], b[2])),
    inside: (x, z) => list.some((s) => inRing(x, z, s.ring)),
    update(focus) { for (const g of groups) g.visible = Math.hypot(g.userData.x - focus.x, g.userData.z - focus.z) < 1900; },
  };
}
