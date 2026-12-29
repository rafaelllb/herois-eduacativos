// [2026-12-29] Alterado: ruído do shader dobrado em 289 — a km da origem ele perdia precisão e listrava o chão.
// [2026-12-29] Criado: ruas como geometria própria (asfalto, faixas, faixa de pedestres, calçada e meio-fio) — Rafael Brito
// A textura do chão tem 0,5 m/px: faixas e meio-fio borravam. Aqui cada rua vira uma fita e o desenho é calculado
// no shader (nítido em qualquer distância). A geometria é montada no worker; o material, na thread principal.
import * as THREE from 'three';

const CAR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'service', 'living_street',
  'trunk_link', 'primary_link', 'secondary_link']);
const SIDEWALK = 2.2, Y_WALK = 0.02, Y_ROAD = 0.035;
// flag: 0 liso · 1 com faixas · 2 faixa de pedestres
// kind: 0 asfalto · 1 paralelepípedo · 2 piso de pedestre · 3 ciclovia · 4 calçada

const key = (x, z) => `${Math.round(x * 2)},${Math.round(z * 2)}`;

/** @returns {{road: Object, walk: Object}} arrays prontos para BufferGeometry */
export function buildRoads(roads, x0, z0, size, skip) {
  const nodes = new Map();                                   // vértices compartilhados => cruzamentos
  for (const r of roads) {
    if (!CAR.has(r.k)) continue;
    for (let i = 0; i < r.p.length; i += 2) {
      const k = key(r.p[i], r.p[i + 1]), n = nodes.get(k) ?? { deg: 0, rad: 0 };
      n.deg += i === 0 || i === r.p.length - 2 ? 1 : 2; n.rad = Math.max(n.rad, r.w / 2);
      nodes.set(k, n);
    }
  }
  const out = { road: { pos: [], r: [], k: [] }, walk: { pos: [], r: [], k: [] } };
  const tri = (m, pts, kind) => {                            // ordena o triângulo para a face olhar para cima
    const [a, b, c] = pts;
    const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0;
    for (const v of up ? [a, b, c] : [a, c, b]) { m.pos.push(v[0], v[1], v[2]); m.r.push(v[3], v[4], v[5], v[6]); m.k.push(kind); }
  };
  const quad = (m, a, b, c, d, kind) => { tri(m, [a, b, c], kind); tri(m, [c, b, d], kind); };
  const disc = (m, x, z, rad, y, kind) => {
    for (let i = 0; i < 10; i++) {
      const a0 = (i / 10) * Math.PI * 2, a1 = ((i + 1) / 10) * Math.PI * 2;
      tri(m, [[x, y, z, 0, 0, rad * 2, 0], [x + Math.cos(a0) * rad, y, z + Math.sin(a0) * rad, 0, 0, rad * 2, 0],
        [x + Math.cos(a1) * rad, y, z + Math.sin(a1) * rad, 0, 0, rad * 2, 0]], kind);
    }
  };
  const owns = (x, z) => x >= x0 && x < x0 + size && z >= z0 && z < z0 + size;

  for (const r of roads) {
    if (r.e) continue;                                        // ponte elevada: o piso é de bridges.js
    const car = CAR.has(r.k), pts = [];
    for (let i = 0; i < r.p.length; i += 2) pts.push([r.p[i], r.p[i + 1]]);
    const kind = r.c ? 1 : car ? 0 : r.k === 'cycleway' ? 3 : 2;
    const half = r.w / 2, yRoad = Y_ROAD + (car ? r.w * 0.0002 : -0.004);   // via larga por cima: sem tremulação no cruzamento
    let along = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.2) continue;
      const s0 = along; along += L;
      if (!owns((ax + bx) / 2, (az + bz) / 2) || skip((ax + bx) / 2, (az + bz) / 2)) continue;
      const dx = (bx - ax) / L, dz = (bz - az) / L, nx = -dz, nz = dx;
      const na = nodes.get(key(ax, az)), nb = nodes.get(key(bx, bz));
      const ja = car && na?.deg >= 3 ? na.rad + 0.5 : 0, jb = car && nb?.deg >= 3 ? nb.rad + 0.5 : 0;
      const zebra = car && r.w >= 9 ? 3 : 0;
      // Cortes ao longo do trecho: [início, fim, flag]
      const marks = car && !r.c && r.w >= 7 ? 1 : kind === 3 ? 1 : 0;
      const a1 = Math.min(ja, L), a2 = Math.min(ja ? ja + zebra : 0, L);
      const b1 = Math.max(a2, L - (jb ? jb + zebra : 0)), b2 = Math.max(b1, L - jb);
      for (const [t0, t1, flag] of [[0, a1, 0], [a1, a2, 2], [a2, b1, marks], [b1, b2, 2], [b2, L, 0]]) {
        if (t1 - t0 < 0.05) continue;
        const v = (t, o, y, rel) => [ax + dx * t + nx * o, y, az + dz * t + nz * o, o, s0 + t + (rel ?? 0), r.w, flag];
        quad(out.road, v(t0, -half, yRoad), v(t0, half, yRoad), v(t1, -half, yRoad), v(t1, half, yRoad), kind);
        if (car && r.w >= 6 && flag !== 0) {                 // calçadas param no cruzamento
          for (const side of [-1, 1]) {
            quad(out.walk, v(t0, side * half, Y_WALK), v(t0, side * (half + SIDEWALK), Y_WALK),
              v(t1, side * half, Y_WALK), v(t1, side * (half + SIDEWALK), Y_WALK), 4);
          }
        }
      }
      if (i > 1) disc(out.road, ax, az, half * 0.995, yRoad - 0.001, kind);   // fecha a fresta da curva
    }
    for (const [x, z] of [pts[0], pts[pts.length - 1]]) if (owns(x, z) && !skip(x, z)) disc(out.road, x, z, half * 0.995, yRoad - 0.001, kind);
  }
  const pack = (m) => ({ position: new Float32Array(m.pos), aR: new Float32Array(m.r), aKind: new Float32Array(m.k) });
  return { road: pack(out.road), walk: pack(out.walk) };
}

function material(offset) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -offset, polygonOffsetUnits: -offset * 2 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aR; attribute float aKind; varying vec4 vR; varying float vKind; varying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = aR; vKind = aKind; vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vR; varying float vKind; varying vec3 vWP; float gBump;
        float h21(vec2 p){ p = fract(mod(p, 289.0) * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
        /* faixa antisserrilhada: 1 dentro de [a,b] */
        float bar(float x, float a, float b){ float w = fwidth(x) + 1e-4; return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x); }
        /* some antes de virar moiré: detalhe de 'freq' por metro */
        float keep(float freq){ return 1.0 - smoothstep(0.25, 0.7, max(fwidth(vWP.x), fwidth(vWP.z)) * freq); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float u = vR.x, v = vR.y, w = vR.z, flag = floor(vR.w + 0.5), kind = floor(vKind + 0.5);
          float au = abs(u), half_ = w * 0.5;
          float grain = (vn(vWP.xz * 11.0) - 0.5) * keep(11.0), patch_ = vn(vWP.xz * 0.22) - 0.5, stain = vn(vWP.xz * 1.7) - 0.5;
          vec3 col; gBump = 0.0;
          if (kind == 0.0) {                                       // asfalto
            col = vec3(0.075, 0.078, 0.085) * (1.0 + grain * 0.7 + patch_ * 0.45 + stain * 0.2);
            col *= 1.0 - 0.18 * bar(abs(au - half_ * 0.5), -0.1, 0.45) * keep(1.0);   // trilho dos pneus
            gBump = grain * 0.006;
            float paint = 0.0; vec3 ink = vec3(0.72, 0.72, 0.68);
            if (flag == 1.0) {
              float dash = step(fract(v / 8.0), 0.5);
              if (w >= 12.0) {                                     // avenida: eixo amarelo duplo + faixas brancas
                paint = bar(au, 0.08, 0.22); ink = vec3(0.75, 0.48, 0.04);
                float lanes = bar(au, half_ * 0.5 - 0.07, half_ * 0.5 + 0.07) * dash;
                if (lanes > paint) { paint = lanes; ink = vec3(0.72, 0.72, 0.68); }
              } else paint = bar(au, -0.07, 0.07) * dash;
              if (w >= 9.0) paint = max(paint, bar(au, half_ - 0.45, half_ - 0.3));
            } else if (flag == 2.0) paint = step(fract(u / 1.1), 0.55) * bar(au, -1.0, half_ - 0.6);
            col = mix(col, ink * (0.9 + grain * 0.3), paint * 0.92);
            col = mix(col, vec3(0.16, 0.15, 0.14), bar(au, half_ - 0.22, half_ + 1.0));       // sarjeta
          } else if (kind == 1.0 || kind == 2.0) {                 // paralelepípedo / piso de pedestre
            vec2 cell = kind == 1.0 ? vec2(0.28, 0.18) : vec2(0.6, 0.6);
            vec2 g = vec2(u, v) / cell; g.x += step(1.0, mod(floor(g.y), 2.0)) * 0.5;
            vec2 f = fract(g); float near = keep(3.0);
            float joint = max(1.0 - bar(f.x, 0.07, 0.93), 1.0 - bar(f.y, 0.08, 0.92)) * near;
            vec3 base = kind == 1.0 ? vec3(0.17, 0.155, 0.14) : vec3(0.42, 0.36, 0.27);
            col = base * (1.0 + (h21(floor(g)) - 0.5) * 0.4 * near + patch_ * 0.3) * (1.0 - 0.45 * joint);
            gBump = -joint * 0.012;
          } else if (kind == 3.0) {                                // ciclovia
            col = vec3(0.42, 0.09, 0.05) * (1.0 + grain * 0.4 + patch_ * 0.2);
            col = mix(col, vec3(0.75), max(bar(au, half_ - 0.18, half_ - 0.06), bar(au, -0.05, 0.05) * step(fract(v / 3.0), 0.5) * step(0.5, flag)));
          } else {                                                 // calçada com meio-fio
            float inner = au - half_;
            vec2 g = vec2(inner, v) / vec2(0.55, 0.55), f = fract(g); float near = keep(3.0);
            float joint = max(1.0 - bar(f.x, 0.05, 0.95), 1.0 - bar(f.y, 0.05, 0.95)) * near;
            col = vec3(0.42, 0.39, 0.34) * (1.0 + (h21(floor(g)) - 0.5) * 0.22 * near + patch_ * 0.25 + grain * 0.2) * (1.0 - 0.3 * joint);
            float curb = bar(inner, -0.05, 0.28);
            col = mix(col, vec3(0.62, 0.6, 0.55), curb);
            col *= 1.0 - 0.35 * bar(inner, 0.28, 0.36);
            gBump = curb * 0.05 - joint * 0.008;
          }
          diffuseColor.rgb = col;
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float fade = 1.0 - smoothstep(20.0, 60.0, length(vViewPosition));
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(gBump) * r1 + dFdy(gBump) * r2) * fade);
        }`);
  };
  mat.customProgramCacheKey = () => 'webline-road';
  return mat;
}

let mats = null;
/** Malhas de um bloco a partir dos arrays do worker. */
export function roadMeshes(arrays) {
  mats ??= { road: material(3), walk: material(1) };
  return ['walk', 'road'].filter((k) => arrays[k].position.length).map((k) => {
    const a = arrays[k], g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(a.position, 3));
    const normals = new Float32Array(a.position.length);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    g.setAttribute('aR', new THREE.BufferAttribute(a.aR, 4));
    g.setAttribute('aKind', new THREE.BufferAttribute(a.aKind, 1));
    const m = new THREE.Mesh(g, mats[k]);
    m.receiveShadow = true;
    return m;
  });
}
