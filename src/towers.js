// [2026-12-29] Criado: torres futuristas — prisma de cantos arredondados + fachadas neon procedurais — Rafael Brito
// Decisões:
//  - UMA geometria e UM InstancedMesh: o vertex shader monta a forma a partir da escala e do raio de cada
//    instância (raio em metros, sem virar elipse quando a escala é desigual). É a mesma forma de collision.js.
//  - A coordenada horizontal da fachada é o comprimento de arco: janelas contornam a curva sem emenda.
import * as THREE from 'three';

const SEG = 5;   // segmentos por canto

/** Prisma unitário (y de -0.5 a 0.5): paredes + tampa. A posição XZ final é calculada no shader. */
function prismGeometry() {
  const corner = [], arc = [], nrm = [], pos = [], idx = [];
  const SIGN = [[1, 1], [-1, 1], [-1, -1], [1, -1], [1, 1]];
  const ring = [];
  for (let q = 0; q < 4; q++) for (let k = 0; k <= SEG; k++) ring.push({ q, s: SIGN[q], th: (q + k / SEG) * (Math.PI / 2) });
  ring.push({ q: 4, s: SIGN[4], th: Math.PI * 2 });   // fecha a volta com u = perímetro
  const push = (p, y, top) => {
    const c = Math.cos(p.th), s = Math.sin(p.th);
    corner.push(p.s[0], p.s[1], p.q, p.rim ?? 1); arc.push(p.th);
    nrm.push(...(top ? [0, 1, 0] : [c, 0, s])); pos.push(p.s[0] * 0.5, y, p.s[1] * 0.5);
    return pos.length / 3 - 1;
  };
  const bot = ring.map((p) => push(p, -0.5, false)), up = ring.map((p) => push(p, 0.5, false));
  for (let i = 0; i < ring.length - 1; i++) idx.push(bot[i], up[i], bot[i + 1], up[i], up[i + 1], bot[i + 1]);
  const cap = ring.map((p) => push(p, 0.5, true));
  const center = push({ q: 0, s: [0, 0], th: 0, rim: 0 }, 0.5, true);
  for (let i = 0; i < ring.length - 1; i++) idx.push(center, cap[i + 1], cap[i]);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 4));
  g.setAttribute('aArc', new THREE.Float32BufferAttribute(arc, 1));
  g.setIndex(idx);
  return g;
}

const SHAPE_PARS = /* glsl */ `
  attribute vec4 aCorner; attribute float aArc; attribute vec2 aShape;   // aShape = (raio m, tipo)
`;
const SHAPE_POS = /* glsl */ `
  vec3 sz_ = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  float r_ = aShape.x;
  transformed.x = aCorner.x * (0.5 - r_ / sz_.x) + cos(aArc) * r_ / sz_.x * aCorner.w;
  transformed.z = aCorner.y * (0.5 - r_ / sz_.z) + sin(aArc) * r_ / sz_.z * aCorner.w;
`;

function material() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.2 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        ${SHAPE_PARS}
        varying vec3 vWP; varying float vU; varying vec3 vN; flat varying float vPer; flat varying float vSeed; flat varying float vKind; flat varying float vTop;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        // Compensa a divisão por escala² que o three aplica a normais de instância.
        if (normal.y < 0.5) objectNormal = vec3(normal.x * length(instanceMatrix[0].xyz), 0.0, normal.z * length(instanceMatrix[2].xyz));`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${SHAPE_POS}
        float hx_ = sz_.x - 2.0 * r_, hz_ = sz_.z - 2.0 * r_;
        float q_ = aCorner.z;
        float straight_ = q_ < 0.5 ? 0.0 : q_ < 1.5 ? hx_ : q_ < 2.5 ? hx_ + hz_ : q_ < 3.5 ? 2.0 * hx_ + hz_ : 2.0 * (hx_ + hz_);
        vU = aArc * r_ + straight_;
        vPer = 2.0 * (hx_ + hz_) + 6.2831853 * r_;
        vN = normal;
        vKind = aShape.y;
        vWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        vTop = instanceMatrix[3].y + 0.5 * sz_.y;
        vSeed = floor(fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453) * 4096.0) / 4096.0;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWP; varying float vU; varying vec3 vN; flat varying float vPer; flat varying float vSeed; flat varying float vKind; flat varying float vTop;
        float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        // Cobertura antialiasada de uma linha de meia-largura w em torno de d = 0.
        float lineAA(float d, float w){ float a = fwidth(d) + 1e-4; return (1.0 - smoothstep(w - a, w + a, abs(d))) * min(1.0, 2.0 * w / a); }
        vec3 neon(float s){ float k = floor(s * 5.0);
          return k < 1.0 ? vec3(0.1,0.9,1.0) : k < 2.0 ? vec3(1.0,0.15,0.65) : k < 3.0 ? vec3(0.55,0.3,1.0) : k < 4.0 ? vec3(1.0,0.6,0.15) : vec3(0.15,1.0,0.6); }
        float gRough; float gMetal; vec3 gEmit;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 base = diffuseColor.rgb;
          vec3 acc = neon(fract(vSeed * 3.77));
          gRough = 0.5; gMetal = 0.3; gEmit = vec3(0.0);
          float y = vWP.y;
          if (vKind > 0.5 && vKind < 1.5) {                 // anel de luz
            diffuseColor.rgb = acc * 0.25; gEmit = acc * 1.9;
          } else if (vN.y > 0.5) {                          // telhado: placas lisas com guia circular
            vec2 tg = vWP.xz / 6.0;
            float joint = max(lineAA(fract(tg.x) - 0.5, 0.008), lineAA(fract(tg.y) - 0.5, 0.008));
            diffuseColor.rgb = mix(base, vec3(0.2, 0.22, 0.3), 0.7) * (1.0 - 0.45 * joint);
            gEmit = acc * joint * 0.06; gRough = 0.6;
          } else if (vKind > 1.5) {                         // cápsula técnica
            diffuseColor.rgb = vec3(0.45, 0.48, 0.56); gRough = 0.3; gMetal = 0.85;
            gEmit = acc * lineAA(vTop - y - 0.45, 0.12) * 2.0;
          } else {
            float style = floor(fract(vSeed * 7.31) * 3.0);
            float fh = 4.2;
            float cols = max(3.0, floor(vPer / 3.2)), cw = vPer / cols;
            vec2 g = vec2(vU / cw, y / fh);
            vec2 cell = floor(g), f = fract(g);
            vec2 aa = fwidth(g);
            float far = smoothstep(0.25, 0.8, max(aa.x, aa.y));
            float h = hash21(cell + vSeed * 91.7), h2 = hash21(cell.yx + vSeed * 17.3);
            vec3 light = mix(vec3(1.0, 0.78, 0.5), mix(vec3(0.5, 0.85, 1.0), acc, 0.5), step(0.6, h2));
            vec3 glass = mix(vec3(0.03, 0.05, 0.1), base * 0.45, 0.35);
            float mask; vec3 wall = base; float trim = 0.0;
            if (style < 0.5) {                              // faixas horizontais contínuas
              mask = smoothstep(0.26 - aa.y, 0.26 + aa.y, f.y) * (1.0 - smoothstep(0.86 - aa.y, 0.86 + aa.y, f.y));
              mask *= 1.0 - lineAA(f.x - 0.5, 0.015);
              mask = mix(mask, 0.6, far);
              float floorOn = step(0.62, hash21(vec2(cell.y, vSeed * 40.0)));   // andar inteiro aceso
              h = mix(h, h * 0.45, floorOn);
              trim = lineAA(mod(y, fh * 7.0) - 0.5, 0.18);
            } else if (style < 1.5) {                       // aletas verticais
              mask = smoothstep(0.2 - aa.x, 0.2 + aa.x, f.x) * (1.0 - smoothstep(0.8 - aa.x, 0.8 + aa.x, f.x));
              mask *= 1.0 - lineAA(f.y - 0.04, 0.03);
              mask = mix(mask, 0.58, far);
              wall = mix(base, vec3(0.75, 0.78, 0.86), 0.35);
              float every = mod(cell.x, max(3.0, floor(cols / 4.0)));
              trim = step(every, 0.5) * lineAA(f.x - 0.08, 0.05);
            } else {                                        // vidro com malha diagonal
              float per = vPer / max(3.0, floor(vPer / 11.0));
              float a1 = fract((vU + y * 0.75) / per) - 0.5, a2 = fract((vU - y * 0.75) / per) - 0.5;
              float lat = max(lineAA(a1, 0.022), lineAA(a2, 0.022));
              mask = (1.0 - lat) * (1.0 - lineAA(f.y - 0.04, 0.025));
              wall = mix(base, vec3(0.7, 0.74, 0.85), 0.5);
              trim = lat * step(0.55, fract(vSeed * 19.3)) * 0.35;
              glass = mix(glass, vec3(0.08, 0.16, 0.3), 0.4);
            }
            if (y < 0.5) mask = 0.0;
            float lit = step(0.72 - 0.2 * fract(vSeed * 13.7), h);
            if (y < 5.0) { lit = step(0.2, h); light = acc; }           // térreo iluminado na cor do prédio
            diffuseColor.rgb = mix(wall, glass, mask);
            gRough = mix(0.45, 0.07, mask);
            gMetal = mix(0.35, 0.92, mask);
            float litAmt = mix(lit, 0.3, far);
            gEmit = light * litAmt * mask * (0.35 + 0.8 * h2) * (1.0 - 0.45 * far) + acc * trim * 1.7;
          }
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = gMetal;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gEmit;');
  };
  return mat;
}

/** A sombra precisa da mesma deformação, senão projetaria caixas. */
function depthMaterial() {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${SHAPE_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SHAPE_POS}`);
  };
  return mat;
}

/** @param {{cx,cy,cz,sx,sy,sz,r,kind,col}[]} inst */
export function facadeMeshes(inst) {
  const geo = prismGeometry();
  const shape = new Float32Array(inst.length * 2);
  const mesh = new THREE.InstancedMesh(geo, material(), inst.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  inst.forEach((b, i) => {
    mesh.setMatrixAt(i, m4.compose(p.set(b.cx, b.cy, b.cz), q, s.set(b.sx, b.sy, b.sz)));
    mesh.setColorAt(i, b.col);
    shape[i * 2] = b.r; shape[i * 2 + 1] = b.kind;
  });
  geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(shape, 2));
  mesh.customDepthMaterial = depthMaterial();
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}
