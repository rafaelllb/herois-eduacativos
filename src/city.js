// [2026-12-17] Criado: geração procedural da cidade (prédios instanciados, ruas, parques, postes, antenas) — Rafael Brito
// Decisões de arquitetura:
//  - TODA a geometria de prédio é UM InstancedMesh de cubo unitário (1 draw call p/ milhares de caixas).
//  - Janelas/fachadas são 100% procedurais no fragment shader (injetado no MeshStandardMaterial via onBeforeCompile),
//    mantendo PBR, sombras, fog e reflexo de ambiente (IBL) do three, sem nenhuma textura.
//  - A mesma lista de caixas alimenta a colisão (collision.js): visual e física nunca divergem.
import * as THREE from 'three';
import { mulberry32, clamp } from './util.js';
import { CityCollision } from './collision.js';
// [2026-12-29] Alterado: cenário futurista — formas curvas, fachadas neon, arcologias com halo, hologramas — Rafael Brito
import { facadeMeshes } from './towers.js';
import { createProps } from './props.js';

export const PITCH = 108;   // distância entre eixos de rua
export const STREET = 24;   // largura da rua (calçada inclusa)
export const N = 20;        // quarteirões por lado
export const HALF = (N * PITCH) / 2;

// ---------- GLSL compartilhado ----------
const GLSL_HASH = /* glsl */ `
float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x), mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x), f.y); }
`;

// [2026-12-29] Removido: buildingMaterial() (caixas com janelas quadradas) — substituído por towers.js

function groundMaterial(parkTex) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tPark = { value: parkTex };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWP;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWP; uniform sampler2D tPark;
        ${GLSL_HASH}
        float gRough; float gMetal; vec3 gEmit;
        const float PITCH = ${PITCH.toFixed(1)}; const float STREET = ${STREET.toFixed(1)}; const float HALF = ${HALF.toFixed(1)};`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 p = vWP.xz;
          gEmit = vec3(0.0); gMetal = 0.0;
          bool inCity = abs(p.x) < HALF && abs(p.y) < HALF;
          if (!inCity) {
            // Água ao redor da ilha.
            float w = vnoise(p * 0.05 + vec2(0.0, 0.0)) * 0.5 + vnoise(p * 0.21) * 0.5;
            diffuseColor.rgb = mix(vec3(0.015, 0.04, 0.07), vec3(0.04, 0.09, 0.13), w);
            gRough = 0.07 + 0.06 * w; gMetal = 0.0;
          } else {
            vec2 u = mod(p + HALF, PITCH);               // posição dentro da célula (0 = eixo de rua)
            vec2 d = min(u, PITCH - u);                  // distância ao eixo de rua mais próximo
            float dm = min(d.x, d.y);                    // rua mais próxima
            bool street = dm < STREET * 0.5;
            vec2 blk = floor((p + HALF) / PITCH);
            float park = texture2D(tPark, (blk + 0.5) / ${N.toFixed(1)}).r;
            float n = vnoise(p * 0.9) * 0.5 + vnoise(p * 4.0) * 0.5;
            if (street) {
              float roadHalf = 8.6;
              bool inter = d.x < STREET * 0.5 && d.y < STREET * 0.5;
              if (dm < roadHalf || inter) {
                vec3 asph = vec3(0.045) + 0.02 * n;
                diffuseColor.rgb = asph; gRough = 0.38 + 0.3 * n;
                // marcações: eixo duplo amarelo e pontilhado branco
                float along = d.x < d.y ? p.y : p.x;     // coordenada ao longo da rua
                float dc = min(d.x, d.y);
                float dash = step(0.5, fract(along / 9.0));
                if (!inter) {
                  // [2026-12-29] Alterado: pintura viária virou guias de luz (eixo ciano, faixas violeta).
                  float aw = fwidth(dc) + 0.02;
                  float axis = 1.0 - smoothstep(0.12, 0.12 + aw, abs(dc - 0.3));
                  float laneL = (1.0 - smoothstep(0.08, 0.08 + aw, abs(dc - 4.3))) * step(0.3, fract(along / 9.0));
                  float edgeL = 1.0 - smoothstep(0.1, 0.1 + aw, abs(dc - 8.4));
                  gEmit = vec3(0.1, 0.9, 1.0) * axis * 1.6 + vec3(0.6, 0.25, 1.0) * laneL * 1.1 + vec3(1.0, 0.2, 0.6) * edgeL * 0.9;
                }
                // faixa de pedestre ao redor dos cruzamentos
                vec2 ca = max(d.x, d.y) > roadHalf ? vec2(0.0) : vec2(0.0);
                float nearInt = max(d.x, d.y);
                if (!inter) {
                  float other = d.x < d.y ? d.y : d.x;          // distância ao eixo da rua cruzada
                  float alongStreet = other;
                  if (alongStreet > 12.5 && alongStreet < 15.5 && fract((d.x < d.y ? p.y : p.x) / 1.4) > 0.5) diffuseColor.rgb = vec3(0.55);
                }
              } else {
                // calçada
                diffuseColor.rgb = vec3(0.16, 0.17, 0.22) * (0.8 + 0.4 * n);
                float joint = step(0.96, fract(p.x / 2.0)) + step(0.96, fract(p.y / 2.0));
                diffuseColor.rgb *= 1.0 - 0.3 * min(joint, 1.0);
                gRough = 0.8;
              }
            } else if (park > 0.5) {
              diffuseColor.rgb = mix(vec3(0.05, 0.13, 0.04), vec3(0.09, 0.2, 0.05), n);
              gRough = 0.95;
            } else {
              diffuseColor.rgb = vec3(0.17, 0.16, 0.16) * (0.8 + 0.4 * n); gRough = 0.9;
            }
          }
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = gRough;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = gMetal;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += gEmit;`);
  };
  return mat;
}

// [2026-12-29] Alterado: paleta futurista (cerâmica clara, grafite, vidro azul, bronze).
const PALETTE = [
  [0.7, 0.72, 0.78], [0.12, 0.13, 0.18], [0.1, 0.22, 0.38], [0.55, 0.42, 0.34],
  [0.2, 0.3, 0.42], [0.82, 0.8, 0.84], [0.22, 0.14, 0.34], [0.08, 0.2, 0.24],
];

export function createCity(scene) {
  const rnd = mulberry32(20261217);
  const inst = [];          // {cx,cy,cz,sx,sy,sz,r,kind,col}
  const boxes = [], radii = [];   // formas p/ colisão (as mesmas que são desenhadas)
  const beaconPos = [], spires = [], halos = [], holos = [];
  const parks = new Uint8Array(N * N);
  const roofs = [];         // candidatos a spawn: {x,y,z,w,d}

  /** kind: 0 = fachada · 1 = anel neon · 2 = cápsula metálica. r = raio dos cantos (m). */
  const addBody = (x0, y0, z0, x1, y1, z1, r, col, kind = 0, solid = true) => {
    r = Math.min(r, (x1 - x0) / 2, (z1 - z0) / 2);
    inst.push({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, cz: (z0 + z1) / 2, sx: x1 - x0, sy: y1 - y0, sz: z1 - z0, r, kind, col });
    if (solid) { boxes.push(x0, y0, z0, x1, y1, z1); radii.push(r); }
  };

  const buildLot = (x0, z0, x1, z1) => {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const dN = Math.hypot(cx, cz) / HALF;
    const core = Math.pow(clamp(1 - dN * 1.15, 0, 1), 1.7);
    let h = 20 + rnd() * 30 + core * (50 + rnd() * 190);
    if (core > 0.25 && rnd() < 0.05) h = 300 + rnd() * 90;       // arranha-céus marcantes
    h = Math.min(h, 400);
    const col = PALETTE[Math.floor(rnd() * PALETTE.length)];
    const tint = 0.85 + rnd() * 0.3;
    const color = new THREE.Color(col[0] * tint, col[1] * tint, col[2] * tint);

    // Silhueta: cápsula/cilindro (45%), bloco de cantos amplos (40%), lâmina quase reta (15%).
    const style = rnd();
    const round = style < 0.45 ? 0.5 : style < 0.85 ? 0.22 + rnd() * 0.14 : 0.09;

    const tiers = h > 80 ? (rnd() < 0.3 ? 1 : rnd() < 0.55 ? 2 : 3) : 1;
    const shares = tiers === 1 ? [1] : tiers === 2 ? [0.68, 0.32] : [0.55, 0.28, 0.17];
    let y = 0, ax0 = x0, az0 = z0, ax1 = x1, az1 = z1, r = 0;
    for (let t = 0; t < tiers; t++) {
      const th = h * shares[t];
      r = Math.min(ax1 - ax0, az1 - az0) * round;
      addBody(ax0, y, az0, ax1, y + th, az1, r, color);
      y += th;
      // Anel de luz rente ao topo de cada volume (decorativo; não altera o piso do telhado).
      addBody(ax0 - 0.35, y - 1.5, az0 - 0.35, ax1 + 0.35, y - 0.5, az1 + 0.35, r + 0.35, color, 1, false);
      if (t < tiers - 1) {
        const ix = (ax1 - ax0) * (0.1 + rnd() * 0.08), iz = (az1 - az0) * (0.1 + rnd() * 0.08);
        ax0 += ix; ax1 -= ix; az0 += iz; az1 -= iz;
      }
    }
    // Telhado: cápsulas técnicas cilíndricas (dentro da área útil, fora dos cantos curvos).
    const inset = 2 + r * 0.45;
    const w = ax1 - ax0, d = az1 - az0;
    const props = 1 + Math.floor(rnd() * 3);
    for (let k = 0; k < props && w > 12 && d > 12; k++) {
      const pw = 3 + rnd() * 3, ph = 1.6 + rnd() * 2.4;
      const px = ax0 + inset + rnd() * Math.max(0, w - pw - inset * 2), pz = az0 + inset + rnd() * Math.max(0, d - pw - inset * 2);
      addBody(px, y, pz, px + pw, y + ph, pz + pw, pw / 2, color, 2);
    }
    const mx = (ax0 + ax1) / 2, mz = (az0 + az1) / 2;
    if (h > 110 && rnd() < 0.7) {
      const ah = 18 + rnd() * 40;
      spires.push([mx, y, mz, ah, Math.min(2.2, w * 0.08)]);
      beaconPos.push([mx, y + ah + 0.6, mz]);
    } else if (h > 90) beaconPos.push([mx, y + 1.2, mz]);
    if (h > 190) halos.push([mx, y * (0.82 + rnd() * 0.12), mz, Math.hypot(x1 - x0, z1 - z0) * 0.5 + 2]);
    if (h > 55 && round < 0.45 && rnd() < 0.2) {
      // Holograma na face plana do 1º volume (afastado 0.8 m da parede).
      const face = Math.floor(rnd() * 4), alongX = face < 2, sgn = face % 2 ? -1 : 1;
      const flat = (alongX ? x1 - x0 : z1 - z0) - Math.min(x1 - x0, z1 - z0) * round * 2;
      const hw = Math.min(14, flat * 0.9), hh = 8 + rnd() * 14, hy = 16 + rnd() * Math.max(1, h * shares[0] - hh - 22);
      if (hw > 6) {
        holos.push({ x: alongX ? cx : (sgn > 0 ? x1 : x0) + sgn * 0.8, y: hy + hh / 2, z: alongX ? (sgn > 0 ? z1 : z0) + sgn * 0.8 : cz, w: hw, h: hh, yaw: alongX ? (sgn > 0 ? 0 : Math.PI) : sgn * Math.PI / 2 });
      }
    }
    if (tiers === 1 && h > 85 && h < 150 && w > 30 && d > 30) roofs.push({ x: mx, y, z: mz, w, d, dN });
  };

  const split = (x0, z0, x1, z1, depth) => {
    const w = x1 - x0, d = z1 - z0;
    if (depth >= 2 || (depth > 0 && rnd() < 0.22) || Math.max(w, d) < 36) {
      const gap = 1.8;
      buildLot(x0 + gap, z0 + gap, x1 - gap, z1 - gap);
      return;
    }
    const f = 0.38 + rnd() * 0.24;
    if (w >= d) { const m = x0 + w * f; split(x0, z0, m, z1, depth + 1); split(m, z0, x1, z1, depth + 1); }
    else { const m = z0 + d * f; split(x0, z0, x1, m, depth + 1); split(x0, m, x1, z1, depth + 1); }
  };

  const treeSpots = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x0 = (i - N / 2) * PITCH + STREET / 2, x1 = (i - N / 2 + 1) * PITCH - STREET / 2;
      const z0 = (j - N / 2) * PITCH + STREET / 2, z1 = (j - N / 2 + 1) * PITCH - STREET / 2;
      const dN = Math.hypot((x0 + x1) / 2, (z0 + z1) / 2) / HALF;
      const isPark = rnd() < 0.07 && dN > 0.12;
      if (isPark) {
        parks[j * N + i] = 255;
        const nt = 26 + Math.floor(rnd() * 14);
        for (let k = 0; k < nt; k++) treeSpots.push([x0 + 4 + rnd() * (x1 - x0 - 8), z0 + 4 + rnd() * (z1 - z0 - 8), 0.8 + rnd() * 0.7]);
        continue;
      }
      split(x0, z0, x1, z1, 0);
    }
  }

  // ---------- Malha dos prédios ----------
  scene.add(facadeMeshes(inst));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();

  // ---------- Chão ----------
  const parkTex = new THREE.DataTexture(parks, N, N, THREE.RedFormat);
  parkTex.magFilter = THREE.NearestFilter; parkTex.minFilter = THREE.NearestFilter; parkTex.needsUpdate = true;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), groundMaterial(parkTex));
  ground.receiveShadow = true;
  scene.add(ground);

  // [2026-12-29] Alterado: árvores, postes, flechas, halos e hologramas movidos para props.js.
  // [2026-12-29] Removido: árvores icosaédricas facetadas e postes em forma de caixa.
  const lampPos = [];
  for (let k = 0; k <= N; k++) {
    const line = (k - N / 2) * PITCH;
    for (let s = -HALF + 20; s < HALF; s += 38) {
      const near = ((s + HALF) % PITCH);
      if (near < 16 || near > PITCH - 16) continue;           // não colocar nos cruzamentos
      for (const side of [-1, 1]) {
        lampPos.push([line + side * (STREET / 2 - 1.2), s, 0]);  // rua paralela a Z
        lampPos.push([s, line + side * (STREET / 2 - 1.2), 1]);  // rua paralela a X
      }
    }
  }
  // [2026-12-29] Alterado: sem luminárias fora da ilha (as das ruas de borda flutuavam sobre a água).
  const onLand = lampPos.filter(([x, z]) => Math.abs(x) < HALF && Math.abs(z) < HALF);
  const props = createProps(scene, { treeSpots, lampPos: onLand, spires, halos, holos, rnd });

  const collision = new CityCollision(new Float32Array(boxes), HALF, new Float32Array(radii));

  // Spawn: prédio médio-alto perto do centro. [2026-12-17] Alterado: procura ponto livre no telhado
  // (props de telhado são aleatórios e podiam cair exatamente no centro) — Rafael Brito
  roofs.sort((a, b) => a.dN - b.dN);
  const sp = roofs[0] || { x: 0, y: 100, z: 0, w: 20, d: 20 };
  let sx = sp.x, sz = sp.z;
  search: for (let r = 0; r <= 12; r += 3) {
    for (let k = 0; k < 8; k++) {
      const x = sp.x + Math.cos(k * 0.785) * r, z = sp.z + Math.sin(k * 0.785) * r;
      if (!collision.pointInside(x, sp.y + 1.5, z, 3.5)) { sx = x; sz = z; break search; }
    }
  }
  const spawn = new THREE.Vector3(sx, sp.y + 1.2, sz);
  // Sem luz de aviação sobre o ponto de spawn.
  for (let i = beaconPos.length - 1; i >= 0; i--) if (Math.hypot(beaconPos[i][0] - sp.x, beaconPos[i][2] - sp.z) < 6) beaconPos.splice(i, 1);

  // ---------- Luzes de aviação nos topos ----------
  const beaconGeo = new THREE.SphereGeometry(0.9, 8, 6);
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.9, 1).multiplyScalar(2.5), toneMapped: false });
  const beacons = new THREE.InstancedMesh(beaconGeo, beaconMat, beaconPos.length);
  beaconPos.forEach((p, i) => { m4.compose(v3.set(p[0], p[1], p[2]), q, s3.set(1, 1, 1)); beacons.setMatrixAt(i, m4); });
  beacons.frustumCulled = false;
  scene.add(beacons);


  return {
    collision, spawn, boxCount: boxes.length / 6, beaconMat,
    update(t) {
      // Pisca das luzes de aviação (~1 Hz), brilho > 1 p/ passar do threshold do bloom.
      const k = 0.15 + 0.85 * Math.max(0, Math.sin(t * 2.4));
      beaconMat.color.setRGB(0.1, 0.9, 1).multiplyScalar(3 * k);
      props.update(t);
    },
  };
}
