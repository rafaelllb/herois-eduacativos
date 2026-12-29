// [2026-12-29] Alterado: ruído do shader dobrado em 289 — a km da origem ele perdia precisão e listrava o chão.
// [2026-12-29] Criado: chão, água, cais e pontes do Recife — Rafael Brito
// [2026-12-29] Alterado: cidade em blocos — chão por bloco, água única que segue a câmera, chão distante — Rafael Brito
// [2026-12-29] Removido: paint() (foi para paint.js, roda no worker) e loadMask() do mapa inteiro.
// TODO [ESTIGMERGIA]: relevo é a segunda etapa (ver o roteiro em tools/recife_city.py). Tudo aqui assume y = 0.
import * as THREE from 'three';
import { mulberry32 } from '../util.js';

export const WATER_Y = -1.4;
export const SEA_FLOOR = -11;

const pairs = (flat) => { const r = []; for (let i = 0; i < flat.length; i += 2) r.push([flat[i], flat[i + 1]]); return r; };

/** Altura da onda (m, relativa a WATER_Y). Mesma função para física (nadar, barcos) e visual. */
export function waveHeight(x, z, t) {
  return 0.16 * Math.sin(x * 0.21 + t * 1.3) + 0.11 * Math.sin(z * 0.34 - t * 1.7) + 0.06 * Math.sin((x + z) * 0.57 + t * 2.6);
}

const NOISE_GLSL = `
  float h21(vec2 p){ p = fract(mod(p, 289.0) * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }`;

/** Injeta a posição de mundo no shader padrão. */
function withWorldPos(sh) {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
}

/** Chão detalhado de um bloco: textura do OSM + grão e relevo perto da câmera. */
export function groundTile(x0, z0, size, color, land, n, grass, grassN) {
  const map = new THREE.Texture(color);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 16; map.flipY = false; map.needsUpdate = true;
  const mask = new THREE.DataTexture(land, n, n, THREE.RedFormat);
  mask.magFilter = mask.minFilter = THREE.LinearFilter; mask.needsUpdate = true;
  const lawn = new THREE.DataTexture(grass, grassN, grassN, THREE.RedFormat);
  lawn.magFilter = THREE.LinearFilter; lawn.minFilter = THREE.LinearMipmapLinearFilter; lawn.generateMipmaps = true; lawn.needsUpdate = true;
  const geo = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2).translate(x0 + size / 2, 0, z0 + size / 2);
  const uv = geo.attributes.uv, p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - x0) / size, (p.getZ(i) - z0) / size);
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.92 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tLand = { value: mask };
    sh.uniforms.tLawn = { value: lawn };
    withWorldPos(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D tLand, tLawn; varying vec3 vWP; float gBump;${NOISE_GLSL}`)
      .replace('#include <map_fragment>', `if (texture2D(tLand, vMapUv).r < 0.5) discard;
        #include <map_fragment>
        {
          float fade = 1.0 - smoothstep(25.0, 80.0, length(vViewPosition));
          // [2026-12-29] Alterado: o grão some antes de virar moiré (aparecia como malha de pontos no chão).
          float crisp = 1.0 - smoothstep(0.25, 0.7, max(fwidth(vWP.x), fwidth(vWP.z)) * 9.0);
          float grain = mix(0.5, vn(vWP.xz * 9.0), crisp), stain = vn(vWP.xz * 0.45);
          // [2026-12-29] Alterado: gramado vem da máscara do mapa (antes: adivinhado pela cor) — Rafael Brito
          float m = texture2D(tLawn, vMapUv).r;
          float grass = smoothstep(0.3, 0.55, m + (vn(vWP.xz * 2.7) - 0.5) * 0.35);   // borda irregular, sem serrilhado
          if (grass > 0.0) {
            float patchy = vn(vWP.xz * 0.23), clump = vn(vWP.xz * 1.9), fine = mix(0.5, vn(vWP.xz * vec2(23.0, 7.0)) * vn(vWP.zx * vec2(19.0, 6.0)) * 2.0, crisp);
            vec3 lawnColor = mix(vec3(0.075, 0.17, 0.022), vec3(0.17, 0.29, 0.045), patchy);   // linear
            lawnColor = mix(lawnColor, vec3(0.27, 0.23, 0.09), smoothstep(0.66, 0.9, vn(vWP.xz * 0.11 + 7.0)) * 0.6);   // falhas secas
            if (m < 0.85 && m > 0.65) lawnColor *= 0.6;                                        // sombra da mata
            diffuseColor.rgb = mix(diffuseColor.rgb, lawnColor * (0.6 + 0.45 * clump + 0.45 * fine), grass);
          }
          diffuseColor.rgb *= 1.0 + fade * ((grain - 0.5) * mix(0.28, 0.6, grass) + (stain - 0.5) * 0.18);
          gBump = fade * crisp * (grain * mix(0.006, 0.03, grass) + stain * 0.006);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(gBump) * r1 + dFdy(gBump) * r2));
        }`);
  };
  const m = new THREE.Mesh(geo, mat); m.receiveShadow = true;
  m.userData.textures = [map, mask, lawn];
  return m;
}

/**
 * Chão distante e água, ambos a partir da máscara grossa da cidade.
 * @param loaded DataTexture 1 px por bloco (255 = bloco detalhado presente: o chão distante some ali)
 */
export function farWorld(scene, coarse, hw, hh, tileSize, loaded, loadedN) {
  const uniforms = { uTime: { value: 0 } };
  const area = new THREE.Vector4(-hw, -hh, 2 * hw, 2 * hh);

  const geo = new THREE.PlaneGeometry(2 * hw, 2 * hh).rotateX(-Math.PI / 2).translate(0, -0.3, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x9d9678, roughness: 1 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { tLand: { value: coarse }, uArea: { value: area }, tLoaded: { value: loaded }, uGrid: { value: new THREE.Vector2(tileSize, loadedN) } });
    withWorldPos(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWP; uniform sampler2D tLand, tLoaded; uniform vec4 uArea; uniform vec2 uGrid;${NOISE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 cell = floor(vWP.xz / uGrid.x) + uGrid.y * 0.5;
        if (texture2D(tLoaded, (cell + 0.5) / uGrid.y).r > 0.5) discard;
        if (texture2D(tLand, (vWP.xz - uArea.xy) / uArea.zw).r < 0.5) discard;
        diffuseColor.rgb *= 0.75 + 0.5 * vn(vWP.xz * 0.03);`);
  };
  const far = new THREE.Mesh(geo, mat); far.frustumCulled = false;

  const wgeo = new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2).translate(0, WATER_Y, 0);
  const wmat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.14, metalness: 0.0, side: THREE.DoubleSide, transparent: true });
  wmat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, { tLand: { value: coarse }, uArea: { value: area } });
    withWorldPos(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWP; uniform float uTime; uniform sampler2D tLand; uniform vec4 uArea;${NOISE_GLSL}
        float wave(vec2 p){ return vn(p * 0.12 + uTime * vec2(0.25, 0.1)) + 0.5 * vn(p * 0.41 - uTime * vec2(0.3, 0.45))
          + 0.18 * vn(p * 1.7 + uTime * vec2(0.7, -0.5)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 uv = (vWP.xz - uArea.xy) / uArea.zw;
          float near = 0.0;                                    // quanta terra há em volta (raso + espuma)
          for (int i = 0; i < 8; i++) { float a = float(i) * 0.785; near += texture2D(tLand, uv + vec2(cos(a), sin(a)) * 18.0 / uArea.zw).r; }
          near /= 8.0;
          float w = wave(vWP.xz);
          vec3 deep = vec3(0.012, 0.11, 0.15), shallow = vec3(0.05, 0.3, 0.28);
          diffuseColor.rgb = mix(deep, shallow, clamp(near * 1.8 + (w - 0.85) * 0.25, 0.0, 1.0));
          float foam = smoothstep(0.12, 0.45, near) * smoothstep(0.7, 1.05, vn(vWP.xz * 0.7 + uTime * 0.6) + 0.3 * sin(uTime * 1.6 - near * 14.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.82, 0.8), foam);
          // Perto e olhando de cima, a água deixa ver o que nada embaixo.
          vec3 toCam = normalize(cameraPosition - vWP);
          diffuseColor.a = mix(0.97, 0.72, clamp(abs(toCam.y), 0.0, 1.0));
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float w0 = wave(vWP.xz), wx = wave(vWP.xz + vec2(0.6, 0.0)), wz = wave(vWP.xz + vec2(0.0, 0.6));
          vec3 nw = normalize(vec3((w0 - wx) * 0.55, 1.0, (w0 - wz) * 0.55));
          normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz) * (gl_FrontFacing ? 1.0 : -1.0);
        }`);
  };
  const water = new THREE.Mesh(wgeo, wmat); water.receiveShadow = true; water.frustumCulled = false;

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2).translate(0, SEA_FLOOR, 0),
    new THREE.MeshStandardMaterial({ color: 0x8a7d58, roughness: 1 }));
  floor.frustumCulled = false;
  scene.add(far, water, floor);

  return {
    update(t, focus) {
      uniforms.uTime.value = t % 1000;
      water.position.set(focus.x, 0, focus.z); floor.position.set(focus.x, 0, focus.z);
    },
  };
}

/** Faixa vertical ao longo de um segmento (cais, muretas, guarda-corpos). */
function strip(out, ax, az, bx, bz, y0, y1) {
  out.push(ax, y0, az, bx, y0, bz, ax, y1, az, ax, y1, az, bx, y0, bz, bx, y1, bz);
}

const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8d8272, roughness: 0.9, side: THREE.DoubleSide });
const railMat = new THREE.MeshStandardMaterial({ color: 0xe6dcc4, roughness: 0.7, side: THREE.DoubleSide });
const pillarMat = new THREE.MeshStandardMaterial({ color: 0x9a8f7c, roughness: 0.9 });
const rockMat = new THREE.MeshStandardMaterial({ color: 0x6f665a, roughness: 1, flatShading: true });
const boxGeo = new THREE.BoxGeometry(1, 1.4, 1), rockGeo = new THREE.DodecahedronGeometry(1, 0);
boxGeo.userData.shared = rockGeo.userData.shared = true;

function meshOf(positions, mat) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}

/** Cais, pontes e arrecifes de um bloco. `owns` evita que linhas partilhadas sejam desenhadas duas vezes. */
export function waterfront(group, { shores, roads, stone }, isLand, owns) {
  const quay = [];
  for (const s of shores) {
    const pts = pairs(s);
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      if (owns((ax + bx) / 2, (az + bz) / 2)) strip(quay, ax, az, bx, bz, WATER_Y - 2.5, 0.02);
    }
  }
  if (quay.length) group.add(meshOf(quay, stoneMat));

  const rail = [], pillars = [];                             // guarda-corpo dos dois lados (só sobre a água) e pilares
  for (const r of roads) {
    if (!r.b || r.e || r.w < 4) continue;             // e: ponte elevada (bridges.js)
    const pts = pairs(r.p);
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L, o = r.w / 2 + 1.6;
      for (let s = 0; s < L; s += 3) {
        const t0 = s / L, t1 = Math.min(L, s + 3) / L;
        const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
        acc += 3;
        if (!owns(x0, z0)) continue;
        const wet = [-1, 1].map((k) => !isLand(x0 + nx * k * (o + 4), z0 + nz * k * (o + 4)));
        [-1, 1].forEach((k, q) => { if (wet[q]) strip(rail, x0 + nx * o * k, z0 + nz * o * k, x1 + nx * o * k, z1 + nz * o * k, -0.5, 1.0); });
        if (acc >= 18 && (wet[0] || wet[1])) { acc = 0; pillars.push([x0, z0, Math.atan2(nx, nz), r.w]); }
      }
    }
  }
  if (rail.length) group.add(meshOf(rail, railMat));

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const instanced = (geo, mat, list, place) => {
    if (!list.length) return;
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => m.setMatrixAt(i, place(it)));
    group.add(m);
  };
  instanced(boxGeo, pillarMat, pillars, ([x, z, a, w]) => m4.compose(new THREE.Vector3(x, -0.75, z), q.setFromAxisAngle(up, a), new THREE.Vector3(2.4, 2.2, w * 0.9)));

  const rocks = [], rnd = mulberry32(11);                    // molhes e arrecifes: pedras ao longo das linhas
  for (const l of stone) {
    const pts = pairs(l);
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az);
      for (let s = 0; s < L; s += 2.6) {
        const x = ax + ((bx - ax) * s) / L + rnd() * 3 - 1.5, z = az + ((bz - az) * s) / L + rnd() * 3 - 1.5;
        if (owns(x, z)) rocks.push([x, z, 0.7 + rnd() * 1.3, rnd() * 6]);
      }
    }
  }
  instanced(rockGeo, rockMat, rocks, ([x, z, s, a]) => m4.compose(new THREE.Vector3(x, isLand(x, z) ? -0.2 : -1.1, z), q.setFromAxisAngle(up, a), new THREE.Vector3(s, s * 0.6, s)));
}
