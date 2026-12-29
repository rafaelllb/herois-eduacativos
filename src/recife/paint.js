// [2026-12-29] Criado (extraído de ground.js): pinta o chão de um bloco a partir do OSM — Rafael Brito
// Roda no worker (OffscreenCanvas). 1024 px por bloco de 500 m ≈ 0,5 m/px, o dobro da nitidez do mapa antigo.
import { mulberry32 } from '../util.js';

const TEX = 1024;

/** @returns {ImageBitmap} textura do bloco cujo canto noroeste é (x0, z0). */
export function paintGround(data, x0, z0, size, marcoZero) {
  const cv = new OffscreenCanvas(TEX, TEX);
  const g = cv.getContext('2d'), k = TEX / size, rnd = mulberry32((x0 * 31 + z0) >>> 0);
  g.setTransform(k, 0, 0, k, -x0 * k, -z0 * k);              // desenha direto em metros do mundo
  const path = (flat, close) => {
    g.beginPath();
    for (let i = 0; i < flat.length; i += 2) i ? g.lineTo(flat[i], flat[i + 1]) : g.moveTo(flat[0], flat[1]);
    if (close) g.closePath();
  };
  const fill = (list, color) => { g.fillStyle = color; for (const p of list) { path(p, true); g.fill(); } };
  g.fillStyle = '#b9ab95'; g.fillRect(x0, z0, size, size);
  for (let i = 0; i < 2600; i++) {                           // textura do piso
    g.fillStyle = rnd() < 0.5 ? 'rgba(90,70,50,.10)' : 'rgba(255,245,225,.10)';
    g.fillRect(x0 + rnd() * size, z0 + rnd() * size, 2 + rnd() * 7, 2 + rnd() * 7);
  }
  fill(data.sand, '#ecd9a6');
  fill(data.plazas, '#d8c9ae');          // praça calçada primeiro: os canteiros ficam por cima
  fill(data.green, '#5f9140');
  fill(data.wood, '#3f6b30');
  fill(data.flower, '#6d8a3c');
  fill(data.play, '#dcc48c');            // caixa de areia do parquinho
  g.lineJoin = 'round'; g.lineCap = 'round';
  const roads = data.roads.filter((r) => !r.e).sort((a, b) => a.w - b.w);
  for (const r of roads) {                                   // calçadas
    if (r.w < 4) continue;
    path(r.p); g.strokeStyle = '#d3c7b2'; g.lineWidth = r.w + 4; g.stroke();
  }
  for (const r of roads) {
    const walk = r.k === 'footway' || r.k === 'path' || r.k === 'pedestrian' || r.k === 'cycleway';
    path(r.p);
    g.strokeStyle = r.c ? '#7d726a' : walk ? (r.k === 'cycleway' ? '#c06a55' : '#cbbda4') : '#55555a';
    g.lineWidth = r.w; g.stroke();
    if (r.c) { g.setLineDash([0.9, 0.5]); g.strokeStyle = 'rgba(40,34,30,.45)'; g.lineWidth = r.w * 0.9; g.stroke(); g.setLineDash([]); }
    // [2026-12-29] Removido: tracejado pintado na textura (borrava); as faixas agora são geometria (roads.js).
  }
  // [2026-12-29] Criado: quadras e campos mapeados, com as linhas — Rafael Brito
  for (const [x, z, w, d, ang, sport] of data.courts) {
    const field = sport.includes('soccer') && w > 45, clay = sport.includes('volley') || sport.includes('beach');
    g.save(); g.translate(x, z); g.rotate(ang);
    g.fillStyle = field ? '#4f8a3a' : clay ? '#d9bd84' : '#a9553f'; g.fillRect(-w / 2, -d / 2, w, d);
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = Math.max(0.18, w / 200);
    g.strokeRect(-w * 0.47, -d * 0.45, w * 0.94, d * 0.9);
    g.beginPath(); g.moveTo(0, -d * 0.45); g.lineTo(0, d * 0.45); g.stroke();
    if (!sport.includes('volley')) {
      g.beginPath(); g.arc(0, 0, Math.min(w, d) * 0.14, 0, Math.PI * 2); g.stroke();
      for (const k of [-1, 1]) g.strokeRect(k > 0 ? w * 0.47 - w * 0.13 : -w * 0.47, -d * 0.24, w * 0.13, d * 0.48);
    }
    g.restore();
  }
  if (marcoZero) {                                           // praça e rosa dos ventos (piso de Cícero Dias)
    const [x, z] = marcoZero;
    const disc = (r, c) => { g.beginPath(); g.arc(x, z, r, 0, Math.PI * 2); g.fillStyle = c; g.fill(); };
    disc(36, '#e5d8bd'); disc(31, '#b5493c'); disc(28.5, '#e9dfc6'); disc(17, '#2f6f8f'); disc(14.5, '#f0e6cc');
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, len = i % 4 === 0 ? 27 : i % 2 === 0 ? 20 : 12;
      g.beginPath(); g.moveTo(x, z); g.lineTo(x + Math.cos(a - 0.17) * 6, z + Math.sin(a - 0.17) * 6);
      g.lineTo(x + Math.cos(a) * len, z + Math.sin(a) * len); g.lineTo(x + Math.cos(a + 0.17) * 6, z + Math.sin(a + 0.17) * 6);
      g.fillStyle = ['#c8372d', '#1f4f8a', '#e0a526', '#2f7d4f'][i % 4]; g.fill();
    }
    disc(4, '#f4ecd6'); disc(1.6, '#b5493c');
  }
  return cv.transferToImageBitmap();
}

export const MASK = 768;                  // ≈ 0,65 m por texel

/**
 * [2026-12-29] Criado: onde nasce grama (255 gramado · 200 mata · 128 canteiro florido · 0 nada) — Rafael Brito
 * Ruas, calçadas internas, quadras, parquinhos e a praça do Marco Zero são recortados.
 */
export function paintGrass(data, x0, z0, size, marcoZero, land, n) {
  const cv = new OffscreenCanvas(MASK, MASK), g = cv.getContext('2d', { willReadFrequently: true }), k = MASK / size;
  g.fillStyle = '#000'; g.fillRect(0, 0, MASK, MASK);
  g.setTransform(k, 0, 0, k, -x0 * k, -z0 * k);
  const trace = (p) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) i ? g.lineTo(p[i], p[i + 1]) : g.moveTo(p[0], p[1]); };
  for (const [list, v] of [[data.green, 255], [data.wood, 200], [data.flower, 128]]) {
    g.fillStyle = `rgb(${v},${v},${v})`;
    for (const p of list) { trace(p); g.closePath(); g.fill(); }
  }
  g.strokeStyle = g.fillStyle = '#000'; g.lineCap = g.lineJoin = 'round';
  for (const p of data.play) { trace(p); g.closePath(); g.fill(); }
  for (const r of data.roads) { if (r.b) continue; trace(r.p);
    const walks = r.w >= 6 && !['footway', 'path', 'pedestrian', 'cycleway'].includes(r.k);   // mesma regra de roads.js
    g.lineWidth = r.w + (walks ? 4.6 : 0.5); g.stroke(); }
  for (const [x, z, w, d, ang] of data.courts) { g.save(); g.translate(x, z); g.rotate(ang); g.fillRect(-w / 2, -d / 2, w, d); g.restore(); }
  if (marcoZero) { g.beginPath(); g.arc(marcoZero[0], marcoZero[1], 37, 0, Math.PI * 2); g.fill(); }
  const px = g.getImageData(0, 0, MASK, MASK).data, out = new Uint8Array(MASK * MASK);
  for (let j = 0; j < MASK; j++) {
    const row = Math.floor((j * n) / MASK) * n;
    for (let i = 0; i < MASK; i++) {
      // Espelhos d'água, rios e canais dentro de parques não recebem grama (mesma máscara da física de nado).
      out[j * MASK + i] = land[row + Math.floor((i * n) / MASK)] ? px[(j * MASK + i) * 4] : 0;
    }
  }
  return out;
}
