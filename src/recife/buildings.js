// [2026-12-29] Alterado: ruído do shader dobrado em 289 — a km da origem ele perdia precisão e listrava o chão.
// [2026-12-29] Criado: prédios do Recife extrudados do contorno real (OSM) + fachadas procedurais — Rafael Brito
// Um único material para tudo (parede/telhado são atributos), malhas unidas por quadrante para o frustum culling.
// Colisão: caixas 'c' calculadas em tools/recife_build.py, coincidentes com o contorno desenhado.
import * as THREE from 'three';
import { mulberry32 } from '../util.js';

export const STYLE = { SOBRADO: 0, MODERNO: 1, IGREJA: 2, ARMAZEM: 3, FORTE: 4, MERCADO: 5, NOBRE: 6, CASA: 7 };
const PALETTES = {
  0: ['#e8798a', '#f2c14e', '#7fc4e8', '#9ed8b4', '#f6f1e6', '#e2734b', '#c9a3d9', '#f4e3a1', '#f6b8c4', '#5fa8a0'],   // sobrados (Bom Jesus)
  1: ['#eeeae2', '#dcd2c0', '#c9d2da', '#f4efe6', '#c7a58a', '#b9c4c0'],
  2: ['#f3ead2', '#f7f4ec', '#f0d9a8'],
  3: ['#d9cdb4', '#e07a4f', '#cfd3cf'],
  4: ['#b5a78c'],
  5: ['#8fb89a'],
  6: ['#f2d9c4', '#f4ead0', '#e9b7a4'],
  7: ['#f2e2c4', '#e59f72', '#a9cbe0', '#f4f1ea', '#c8d9a0', '#e8b4b8'],
};

// [2026-12-29] Alterado: material exportado e geometria devolvida como arrays (montada no Web Worker).
// [2026-12-29] Alterado: relevo por derivadas perto da câmera (janelas recuadas, cimalhas e telhas com volume).
export function buildingMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.0, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aWall; attribute vec3 aData;\nvarying vec4 vWall; varying vec3 vData; varying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = aWall; vData = aData; vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vWall; varying vec3 vData; varying vec3 vWP;   // vWall = (u, v, comprimento, estilo) · vData = (altura, semente, telhado)
        float h21(vec2 p){ p = fract(mod(p, 289.0) * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float box(float x, float a, float b){ float w = fwidth(x) + 1e-4; return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x); }
        float gRough; float gMetal; float gBump;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          gRough = 0.85; gMetal = 0.0; gBump = 0.0;
          vec3 base = diffuseColor.rgb, white = vec3(0.86, 0.84, 0.8);
          float u = vWall.x, v = vWall.y, len = vWall.z, st = floor(vWall.w + 0.5), H = vData.x, seed = vData.y;
          if (vData.z > 0.5) {
            if (vData.z < 1.5) {                       // telha cerâmica (canal)
              float row = fract(u * 2.2), line = fract(v * 1.4);
              vec3 clay = mix(vec3(0.42, 0.13, 0.06), vec3(0.62, 0.27, 0.12), h21(floor(vec2(u * 2.2, v * 1.4)) + seed * 31.0));
              diffuseColor.rgb = clay * (0.75 + 0.35 * sin(row * 3.14159)) * (1.0 - 0.2 * step(0.85, line));
              gBump = 0.07 * sin(row * 3.14159) + 0.04 * line;
            } else {                                   // laje
              float n = h21(floor(vWP.xz * 0.6));
              diffuseColor.rgb = vec3(0.34, 0.33, 0.31) * (0.85 + 0.25 * n);
            }
          } else if (st == 4.0) {                      // forte: cantaria
            float row = floor(v / 0.7);
            float joint = max(1.0 - box(fract(v / 0.7), 0.06, 0.94), 1.0 - box(fract(u / 1.4 + row * 0.5), 0.03, 0.97));
            diffuseColor.rgb = base * (0.8 + 0.35 * h21(vec2(floor(u / 1.4 + row * 0.5), row))) * (1.0 - 0.35 * joint);
            gBump = -0.05 * joint;
          } else {
            float spacing = st == 1.0 ? 3.0 : st == 2.0 ? 4.6 : st == 3.0 ? 5.5 : st == 6.0 ? 3.6 : 2.3;
            float fh = st == 1.0 ? 3.1 : st == 2.0 ? 7.0 : st == 3.0 ? 9.0 : st == 6.0 ? 5.0 : 3.6;
            float cols = max(1.0, floor(len / spacing)), cw = len / cols;
            float floors = max(1.0, floor(H / fh + 0.3)); fh = H / floors;
            vec2 g = vec2(u / cw, v / fh), f = fract(g), cell = floor(g);
            float far = smoothstep(0.3, 0.9, max(fwidth(g.x), fwidth(g.y)));
            vec3 col = base; float glass = 0.0, frame = 0.0, door = 0.0;
            if (st == 1.0) {                           // edifício moderno: varandas e faixas de vidro
              float band = box(f.y, 0.34, 0.86);
              glass = band * box(f.x, 0.08, 0.92);
              float balcony = step(0.5, h21(vec2(cell.x, seed * 7.0)));
              col = mix(col, white, box(f.y, 0.2, 0.34) * balcony);
              col *= 1.0 - 0.18 * box(f.y, 0.14, 0.2) * balcony;
              if (seed > 0.6) col = mix(col, base * 0.55, step(mod(cell.x, 4.0), 0.5));   // prumadas de cor
            } else if (st == 3.0) {                    // armazém do porto: grandes portas em arco
              vec2 d = vec2((f.x - 0.5) * cw, v - 4.2);
              float arch = v < 4.2 ? box(f.x, 0.22, 0.78) : (1.0 - smoothstep(cw * 0.28 - 0.05, cw * 0.28 + 0.05, length(d)));
              door = arch; frame = 0.0;
            } else {                                   // coloniais/neoclássicos/igrejas: janelas em arco com moldura
              float hw = st == 2.0 ? 0.17 : 0.23;
              vec2 p = vec2((f.x - 0.5) * cw, (f.y - 0.2) * fh);
              float wH = fh * 0.45, r = hw * cw;
              float inner = max(abs(p.x) - r, max(-p.y, p.y - wH));
              inner = min(inner, max(length(p - vec2(0.0, wH)) - r, wH - p.y));
              float aa = fwidth(inner) + 1e-3;
              float win = 1.0 - smoothstep(-aa, aa, inner);
              frame = (1.0 - smoothstep(0.16 - aa, 0.16 + aa, inner)) * (1.0 - win);
              float ground = step(cell.y, 0.5);
              if (ground > 0.5 && (h21(cell + seed * 9.0) > 0.35 || st == 0.0)) door = max(win, box(f.x, 0.5 - hw, 0.5 + hw) * box(v, 0.0, fh * 0.2));
              else glass = win;
              // Cimalha por pavimento, platibanda e pilastras nos cantos.
              col = mix(col, white, max(box(f.y, 0.0, 0.05) * step(0.5, cell.y), box(v, H - 0.55, H)));
              col = mix(col, white, max(1.0 - smoothstep(0.3, 0.36, u), smoothstep(len - 0.36, len - 0.3, u)));
              if (st == 6.0) col = mix(col, white, box(abs(f.x - 0.5), 0.36, 0.47));       // colunas
              if (st == 0.0 && fract(seed * 13.0) > 0.82) {                                 // azulejo português
                vec2 az = fract(vec2(u, v) * 2.4) - 0.5;
                float motif = 1.0 - smoothstep(0.18, 0.24, abs(length(az) - 0.28));
                col = mix(white, vec3(0.07, 0.16, 0.45), motif * (1.0 - far) * 0.9 + far * 0.3);
              }
            }
            vec3 wood = fract(seed * 5.3) < 0.5 ? vec3(0.05, 0.16, 0.12) : vec3(0.22, 0.09, 0.04);
            vec3 glassCol = mix(vec3(0.04, 0.09, 0.13), vec3(0.12, 0.24, 0.34), h21(cell + seed * 3.0));
            col = mix(col, white, frame);
            col = mix(col, glassCol, glass);
            col = mix(col, wood * (0.85 + 0.3 * step(0.5, fract(u * 6.0))), door);
            gBump = (frame * 0.06 - glass * 0.1 - door * 0.08 + 0.012 * h21(floor(vec2(u, v) * 14.0))) * (1.0 - far);
            vec3 avg = mix(base, glassCol, st == 1.0 ? 0.35 : 0.2);
            diffuseColor.rgb = mix(col, avg, far);
            diffuseColor.rgb *= 0.82 + 0.18 * smoothstep(0.0, 1.2, v);   // rodapé
            gRough = mix(0.85, 0.15, glass * (1.0 - far)); gMetal = glass * 0.7 * (1.0 - far);
          }
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float fade = 1.0 - smoothstep(35.0, 90.0, length(vViewPosition));
          if (fade > 0.0) {
            vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
            float det = dot(sx, r1);
            vec3 grad = sign(det) * (dFdx(gBump) * r1 + dFdy(gBump) * r2) * fade;
            normal = normalize(abs(det) * normal - grad);
          }
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = gMetal;');
  };
  return mat;
}

/** Acumulador de triângulos com os atributos do material. */
class Mesher {
  constructor() { this.pos = []; this.col = []; this.wall = []; this.data = []; }
  tri(pts, wall, color, data) {
    for (let i = 0; i < 3; i++) {
      this.pos.push(...pts[i]); this.col.push(color.r, color.g, color.b); this.wall.push(...wall[i]); this.data.push(...data);
    }
  }
  arrays() {
    return { position: new Float32Array(this.pos), color: new Float32Array(this.col), aWall: new Float32Array(this.wall), aData: new Float32Array(this.data) };
  }
}

/** Monta a malha (thread principal) a partir dos arrays do worker. */
export function buildingMesh(a, mat) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.position, 3));
  g.setAttribute('color', new THREE.BufferAttribute(a.color, 3));
  g.setAttribute('aWall', new THREE.BufferAttribute(a.aWall, 4));
  g.setAttribute('aData', new THREE.BufferAttribute(a.aData, 3));
  g.computeVertexNormals();                   // não indexado => normais planas
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = m.receiveShadow = true;
  return m;
}

function addPrism(ms, ring, y0, y1, color, style, seed) {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const L = Math.hypot(b.x - a.x, b.y - a.y), H = y1 - y0;
    const w = (u, v) => [u, v, L, style], d = [H, seed, 0];
    ms.tri([[a.x, y0, a.y], [a.x, y1, a.y], [b.x, y0, b.y]], [w(0, 0), w(0, H), w(L, 0)], color, d);
    ms.tri([[a.x, y1, a.y], [b.x, y1, b.y], [b.x, y0, b.y]], [w(0, H), w(L, H), w(L, 0)], color, d);
  }
}

function addCap(ms, ring, y, color, kind, seed) {
  for (const t of THREE.ShapeUtils.triangulateShape(ring, [])) {
    const p = t.map((i) => ring[i]);
    ms.tri(p.map((q) => [q.x, y, q.y]), p.map((q) => [q.x, q.y, 0, 0]), color, [0, seed, kind]);
  }
}

/** Telhado de quatro águas: anel do beiral -> anel recolhido e elevado. */
function addHipRoof(ms, ring, y, rise, color, seed) {
  const c = ring.reduce((s, p) => s.add(p), new THREE.Vector2()).divideScalar(ring.length);
  const eave = ring.map((p) => p.clone().sub(c).multiplyScalar(1.04).add(c));
  const top = ring.map((p) => p.clone().sub(c).multiplyScalar(0.42).add(c));
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length, a = eave[i], b = eave[j], a2 = top[i], b2 = top[j];
    const L = a.distanceTo(b), S = Math.hypot(a.distanceTo(a2), rise);
    ms.tri([[a.x, y, a.y], [a2.x, y + rise, a2.y], [b.x, y, b.y]], [[0, 0, 0, 0], [0, S, 0, 0], [L, 0, 0, 0]], color, [0, seed, 1]);
    ms.tri([[a2.x, y + rise, a2.y], [b2.x, y + rise, b2.y], [b.x, y, b.y]], [[0, S, 0, 0], [L, S, 0, 0], [L, 0, 0, 0]], color, [0, seed, 1]);
  }
  addCap(ms, top, y + rise, color, 1, seed);
}

function hullArea(pts) {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list) => { const h = []; for (const q of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  return Math.abs(THREE.ShapeUtils.area([...half(p), ...half([...p].reverse())]));
}

/**
 * [2026-12-29] Alterado: um bloco = uma malha (o culling vem do bloco) — roda no worker.
 * @returns {{arrays: Object, boxes: number[][]}} boxes = [cx, y0, cz, hx, y1, hz, ang]
 */
export function buildBlock(list, seed0) {
  const ms = new Mesher(), boxes = [], rnd = mulberry32(seed0);
  const white = new THREE.Color(0.8, 0.8, 0.8);
  for (const b of list) {
    const ring = [];
    for (let i = 0; i < b.p.length; i += 2) ring.push(new THREE.Vector2(b.p[i], b.p[i + 1]));
    const pal = PALETTES[b.s], color = new THREE.Color(pal[Math.floor(rnd() * pal.length)]);
    const seed = rnd(), area = Math.abs(THREE.ShapeUtils.area(ring));
    addPrism(ms, ring, 0, b.h, color, b.s, seed);
    const tiled = [STYLE.SOBRADO, STYLE.IGREJA, STYLE.NOBRE, STYLE.CASA, STYLE.MERCADO, STYLE.ARMAZEM].includes(b.s) && b.h < 24;
    let top = b.h;
    if (tiled && area < 1400 && area / hullArea(ring) > 0.86) {
      const rise = Math.min(4.2, Math.sqrt(area) * 0.2);
      addHipRoof(ms, ring, b.h, rise, white, seed);
      top += rise * 0.55;
    } else {
      addCap(ms, ring, b.h, white, tiled ? 1 : 2, seed);
      if (b.s === STYLE.MODERNO && b.r[0][2] > 4 && b.r[0][3] > 4) {   // caixa-d'água / casa de máquinas
        const [cx, cz] = b.r[0];
        const t = [[-2, -2], [2, -2], [2, 2], [-2, 2]].map(([x, z]) => new THREE.Vector2(cx + x, cz + z));
        addPrism(ms, t, b.h, b.h + 3, color, STYLE.FORTE, seed); addCap(ms, t, b.h + 3, white, 2, seed);
        boxes.push([cx, b.h, cz, 2, b.h + 3, 2, 0]);
      }
    }
    for (const [cx, cz, hx, hz, ang, roof] of b.c) boxes.push([cx, 0, cz, hx, roof ? top : b.h, hz, ang]);
  }
  return { arrays: ms.arrays(), boxes };
}
