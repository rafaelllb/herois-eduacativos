// [2026-12-29] Criado: vida da cidade — árvores, coqueiros, carros nas ruas reais, barcos e horizonte — Rafael Brito
// [2026-12-29] Alterado: tudo por bloco (geometrias compartilhadas); carros sólidos; barcos flutuam na onda — Rafael Brito
// [2026-12-29] Removido: horizonte de caixas aleatórias — o horizonte agora são os prédios reais (world.js).
// TODO [ESTIGMERGIA]: pedestres e maracatu
// - Ficaram de fora: pessoas exigem malha com pele instanciada (o modelo do herói é caro demais para multidão).
// - Caminho sugerido: instanciar figuras low-poly animadas por vertex shader nas ruas 'pedestrian'.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../util.js';
import { WATER_Y, waveHeight } from './ground.js';

const UP = new THREE.Vector3(0, 1, 0);
const std = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });

function palmGeometries() {
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.5, 3.5, 0), new THREE.Vector3(0.4, 7, 0.2), new THREE.Vector3(0, 9.5, 0.3)]);
  const trunk = new THREE.TubeGeometry(curve, 8, 0.24, 6);
  const fronds = [];
  for (let i = 0; i < 9; i++) {
    const f = new THREE.PlaneGeometry(1.1, 4.6, 1, 5).translate(0, 2.3, 0).rotateX(Math.PI / 2);
    const p = f.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const t = p.getZ(k) / 4.6;
      p.setXYZ(k, p.getX(k) * Math.sin(Math.PI * Math.min(0.95, t + 0.12)), p.getY(k) + 1.5 * t - 2.6 * t * t - Math.abs(p.getX(k)) * 0.5, p.getZ(k));
    }
    fronds.push(f.rotateY((i / 9) * Math.PI * 2).translate(0, 9.5, 0.3));
  }
  const crown = mergeGeometries(fronds); crown.computeVertexNormals();
  return { trunk, crown };
}

// ---------- Geometrias e materiais compartilhados por todos os blocos ----------
const SHARED = (() => {
  const palm = palmGeometries();
  const hull = new THREE.SphereGeometry(1, 16, 10), hp = hull.attributes.position;
  for (let i = 0; i < hp.count; i++) {                           // hatch arredondado
    const x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i), sq = (v) => Math.sign(v) * Math.abs(v) ** 0.6;
    hp.setXYZ(i, sq(x) * 0.95, Math.max(-0.45, sq(y) * 0.55) + 0.7, sq(z) * 2.05);
  }
  hull.computeVertexNormals();
  const wheel = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 10).rotateZ(Math.PI / 2);
  const g = {
    palmTrunk: palm.trunk, palmCrown: palm.crown,
    trunk: new THREE.CylinderGeometry(0.22, 0.32, 3.4, 6).translate(0, 1.7, 0),
    canopy: new THREE.IcosahedronGeometry(2.6, 3).scale(1, 0.8, 1).translate(0, 4.8, 0),
    hull,
    cabin: new THREE.SphereGeometry(1, 14, 8).scale(0.86, 0.62, 1.15).translate(0, 1.12, -0.25),
    wheels: mergeGeometries([[-0.85, 1.3], [0.85, 1.3], [-0.85, -1.3], [0.85, -1.3]].map(([x, z]) => wheel.clone().translate(x, 0.36, z))),
    // [2026-12-29] Criado: postes de luz (braço voltado para a rua em +X).
    pole: mergeGeometries([new THREE.CylinderGeometry(0.08, 0.13, 6.4, 6).translate(0, 3.2, 0), new THREE.BoxGeometry(1.3, 0.08, 0.08).translate(0.65, 6.35, 0)]),
    lamp: new THREE.BoxGeometry(0.5, 0.14, 0.26).translate(1.3, 6.28, 0),
    boat: mergeGeometries([new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1.4, 0.9, 4).translate(0, 0.6, 0),
      new THREE.CylinderGeometry(1.35, 1.35, 0.1, 14).scale(1, 1, 2.9).translate(0, 0.62, 0),
      new THREE.CylinderGeometry(0.07, 0.07, 6, 6).translate(0, 3.6, 0), new THREE.ConeGeometry(1.7, 4.6, 3).scale(0.08, 1, 1).translate(0, 4, -0.9)]),
  };
  // Copa irregular (folhagem) em vez de esfera lisa.
  const c = g.canopy.attributes.position;
  for (let i = 0; i < c.count; i++) {
    const x = c.getX(i), y = c.getY(i) - 4.8, z = c.getZ(i), k = 1 + 0.16 * Math.sin(x * 3.7 + y * 2.1) * Math.sin(z * 3.1 - y * 4.3);
    c.setXYZ(i, x * k, y * k + 4.8, z * k);
  }
  for (const geo of Object.values(g)) geo.userData.shared = true;
  return {
    g,
    m: {
      palmTrunk: std(0x9b8364), palmCrown: std(0x3f8a35, { side: THREE.DoubleSide }), trunk: std(0x5e4630), canopy: std(0xffffff, { flatShading: true }),
      hull: std(0xffffff, { roughness: 0.3, metalness: 0.4 }), cabin: std(0x1b2a3a, { roughness: 0.1, metalness: 0.8 }), wheels: std(0x17171a),
      boat: std(0xffffff, { side: THREE.DoubleSide }), pole: std(0x4a4f55, { metalness: 0.5 }), lamp: std(0xf4f0dc, { roughness: 0.4 }),
    },
  };
})();

function instanced(group, key, list, place, shadow = true) {
  if (!list.length) return null;
  const m = new THREE.InstancedMesh(SHARED.g[key], SHARED.m[key], list.length);
  const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  list.forEach((it, i) => { q.identity(); s.set(1, 1, 1); place(it, p, q, s, m, i); m.setMatrixAt(i, m4.compose(p, q, s)); });
  m.castShadow = shadow; group.add(m);
  return m;
}

/**
 * @param data  {roads, trees, sand} do bloco
 * @param area  {x0, z0, size, owns, isLand, seed}
 * @returns {{cars: Object[], update(dt, t)}}
 */
export function createLife(group, data, { x0, z0, size, owns, isLand, deckAt, seed }) {
  const rnd = mulberry32(seed);

  // ---------- Árvores e coqueiros ----------
  const palms = [], trees = [];
  for (const [x, z] of data.trees) (rnd() < 0.22 ? palms : trees).push([x, z]);
  for (const r of data.roads) {                                  // palmeiras imperiais na Bom Jesus e coqueiros da orla
    const bom = r.n.includes('Bom Jesus'), orla = r.n.includes('Boa Viagem') && r.n.includes('Avenida');
    if (!bom && !orla) continue;
    for (let i = 2; i < r.p.length; i += 2) {
      const ax = r.p[i - 2], az = r.p[i - 1], bx = r.p[i], bz = r.p[i + 1], L = Math.hypot(bx - ax, bz - az);
      for (let s = 4; s < L; s += 13) {
        const nx = -(bz - az) / L, nz = (bx - ax) / L;
        for (const k of [-1, 1]) {
          const x = ax + ((bx - ax) * s) / L + nx * k * (r.w / 2 + 0.6), z = az + ((bz - az) * s) / L + nz * k * (r.w / 2 + 0.6);
          if (owns(x, z) && isLand(x, z)) palms.push([x, z]);
        }
      }
    }
  }
  for (const flat of data.sand) {                                // coqueiral esparso na areia
    for (let i = 0; i < flat.length; i += 2) {
      const x = flat[i] + rnd() * 8 - 4, z = flat[i + 1] + rnd() * 8 - 4;
      if (rnd() < 0.25 && owns(x, z) && isLand(x, z)) palms.push([x, z]);
    }
  }
  const place = ([x, z], p, q, s) => { p.set(x, 0, z); s.setScalar(0.75 + ((x * 7 + z * 3) % 1 + 1) % 1 * 0.5); q.setFromAxisAngle(UP, (x + z) % 6.28); };
  instanced(group, 'palmTrunk', palms, place);
  instanced(group, 'palmCrown', palms, place);
  instanced(group, 'trunk', trees, place);
  instanced(group, 'canopy', trees, (t, p, q, s, m, i) => {
    place(t, p, q, s); m.setColorAt(i, new THREE.Color().setHSL(0.24 + rnd() * 0.09, 0.5, 0.2 + rnd() * 0.09));
  });

  // ---------- Postes ----------
  const posts = [];
  for (const r of data.roads) {
    if (r.b || !['primary', 'secondary', 'tertiary', 'residential'].includes(r.k)) continue;
    let acc = 0;
    for (let i = 2; i < r.p.length && posts.length < 160; i += 2) {
      const ax = r.p[i - 2], az = r.p[i - 1], bx = r.p[i], bz = r.p[i + 1], L = Math.hypot(bx - ax, bz - az);
      for (let s = 34 - acc; s < L; s += 34) {
        const nx = -(bz - az) / L, nz = (bx - ax) / L, o = r.w / 2 + 0.7;
        const x = ax + ((bx - ax) * s) / L + nx * o, z = az + ((bz - az) * s) / L + nz * o;
        if (owns(x, z) && isLand(x, z)) posts.push([x, z, Math.atan2(nz, -nx)]);
      }
      acc = (acc + L) % 34;
    }
  }
  for (const [kind, x, z] of data.items) if (kind === 'lamp' && owns(x, z)) posts.push([x, z, 0]);   // postes mapeados
  const atPost = ([x, z, a], p, q) => { p.set(x, 0, z); q.setFromAxisAngle(UP, a); };
  instanced(group, 'pole', posts, atPost);
  instanced(group, 'lamp', posts, atPost, false);

  // ---------- Carros: vão e voltam no trecho da rua que pertence ao bloco ----------
  const lanes = [];
  for (const r of data.roads) {
    if (!['motorway', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'trunk'].includes(r.k) || r.c) continue;
    const pts = [];
    for (let i = 0; i < r.p.length; i += 2) if (owns(r.p[i], r.p[i + 1])) pts.push([r.p[i], r.p[i + 1]]);
    const acc = [0];
    for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    if (pts.length > 1 && acc[acc.length - 1] > 30) lanes.push({ pts, acc, len: acc[acc.length - 1], w: r.w });
  }
  const cars = [];
  for (const r of [...lanes].sort((a, b) => b.w - a.w).slice(0, 18)) cars.push({ r, s: rnd() * r.len, dir: rnd() < 0.5 ? 1 : -1, v: 6 + rnd() * 7, seg: 1, x: 0, y: 0, z: 0, fx: 0, fz: 1, stop: 0 });
  const paints = ['#f1f1f1', '#c9ccd1', '#22242a', '#c8342b', '#2f66c4', '#f2b631', '#f1f1f1'];
  const hide = (c, p) => p.set(0, -50, 0);
  const carMeshes = [
    instanced(group, 'hull', cars, (c, p, q, s, m, i) => { p.set(0, -50, 0); m.setColorAt(i, new THREE.Color(paints[Math.floor(rnd() * paints.length)])); }),
    instanced(group, 'cabin', cars, hide, false),
    instanced(group, 'wheels', cars, hide, false),
  ].filter(Boolean);
  for (const m of carMeshes) m.frustumCulled = false;

  // ---------- Barcos ----------
  const boats = [];
  for (let tries = 0; tries < 60 && boats.length < 2; tries++) {
    const x = x0 + rnd() * size, z = z0 + rnd() * size;
    if ([[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12]].every(([a, b]) => !isLand(x + a, z + b))) boats.push([x, z, rnd() * 6.28]);
  }
  const boatMesh = instanced(group, 'boat', boats, ([x, z, a], p, q, s, m, i) => {
    p.set(x, WATER_Y, z); q.setFromAxisAngle(UP, a); m.setColorAt(i, new THREE.Color(['#ffffff', '#e0523c', '#2f79c2', '#f0c23a'][i % 4]));
  });

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), e = new THREE.Euler();
  return {
    cars,
    update(dt, t) {
      cars.forEach((c, i) => {
        const { r } = c;
        c.stop = Math.max(0, c.stop - dt);                       // freado após bater no herói
        if (!c.stop) c.s += c.dir * c.v * dt;
        if (c.s > r.len) { c.s = r.len; c.dir = -1; } else if (c.s < 0) { c.s = 0; c.dir = 1; }
        while (c.seg < r.acc.length - 1 && r.acc[c.seg] < c.s) c.seg++;
        while (c.seg > 1 && r.acc[c.seg - 1] > c.s) c.seg--;
        const a = r.pts[c.seg - 1], b = r.pts[c.seg], L = r.acc[c.seg] - r.acc[c.seg - 1] || 1, u = (c.s - r.acc[c.seg - 1]) / L;
        c.fx = ((b[0] - a[0]) / L) * c.dir; c.fz = ((b[1] - a[1]) / L) * c.dir;
        const lane = r.w * 0.24;
        c.x = a[0] + (b[0] - a[0]) * u - c.fz * lane; c.z = a[1] + (b[1] - a[1]) * u + c.fx * lane;   // mão direita
        c.y = deckAt(c.x, c.z) ?? 0;                             // sobem e descem as pontes
        m4.compose(pos.set(c.x, c.y, c.z), q.setFromAxisAngle(UP, Math.atan2(c.fx, c.fz)), one);
        for (const m of carMeshes) m.setMatrixAt(i, m4);
      });
      for (const m of carMeshes) m.instanceMatrix.needsUpdate = true;
      if (boatMesh) {                                            // empuxo: acompanham altura e inclinação da onda
        boats.forEach(([x, z, a], i) => {
          const h = waveHeight(x, z, t), sx = waveHeight(x + 2, z, t) - h, sz = waveHeight(x, z + 2, t) - h;
          m4.compose(pos.set(x, WATER_Y + h, z), q.setFromEuler(e.set(sz * 0.35, a, -sx * 0.35, 'YXZ')), one);
          boatMesh.setMatrixAt(i, m4);
        });
        boatMesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
