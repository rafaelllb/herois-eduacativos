// [2026-12-17] Criado: trânsito ambiente instanciado — Rafael Brito
// [2026-12-29] Alterado: carros viraram veículos flutuantes aerodinâmicos (casco liso, cúpula de vidro, anel de
// sustentação) e ganharam vias aéreas sobre as ruas — pedido: cenário futurista, sem objetos quadrados.
// [2026-12-29] Removido: carrocerias BoxGeometry e faróis/lanternas retangulares.
// Carros seguem as linhas de rua em mão dupla; não colidem com nada (efeito é só de "vida" na cidade).
// TODO [ESTIGMERGIA]: parada em cruzamentos e colisão com o herói
// - Hoje os carros se atravessam nos cruzamentos e o herói atravessa os aéreos.
// - Próximo passo: fase por rua (verde/vermelho); p/ aterrissar em cima, expor AABBs móveis a collision.js.
import * as THREE from 'three';
import { mulberry32 } from './util.js';
import { PITCH, N, HALF } from './city.js';

const GROUND = 720, AIR = 220;
const COUNT = GROUND + AIR;
const LEVELS = [46, 78, 118];       // altitudes das vias aéreas (m)

/** Casco em gota: esfera com nariz afilado, fundo achatado e traseira cheia. Frente = +Z. */
function hullGeometry() {
  const g = new THREE.SphereGeometry(1, 20, 12);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nose = Math.max(0, z);
    p.setXYZ(i, x * 1.1 * (1 - 0.32 * nose * nose), y * (y > 0 ? 0.48 : 0.26) * (1 - 0.45 * nose * nose), z * 2.45);
  }
  g.computeVertexNormals();
  return g;
}

export function createTraffic(scene) {
  const rnd = mulberry32(777);
  const make = (geo, mat) => {
    const m = new THREE.InstancedMesh(geo, mat, COUNT);
    m.frustumCulled = false; scene.add(m);
    return m;
  };
  const glow = (r, g, b, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b).multiplyScalar(k), toneMapped: false });
  const body = make(hullGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.18, metalness: 0.75 }));
  const canopy = make(new THREE.SphereGeometry(1, 14, 8).scale(0.68, 0.42, 1.15).translate(0, 0.3, -0.15),
    new THREE.MeshStandardMaterial({ color: 0x10203a, roughness: 0.05, metalness: 1 }));
  const lift = make(new THREE.TorusGeometry(1, 0.07, 5, 20).rotateX(Math.PI / 2).scale(0.85, 1, 1.6).translate(0, -0.3, -0.1), glow(1, 1, 1, 1));
  const head = make(new THREE.TorusGeometry(0.62, 0.055, 6, 16, Math.PI * 0.8).rotateZ(Math.PI * 0.1).rotateX(Math.PI / 2).translate(0, 0.02, 1.72), glow(0.75, 0.95, 1, 5));
  const tail = make(new THREE.TorusGeometry(0.75, 0.06, 6, 16, Math.PI * 0.8).rotateZ(Math.PI * 1.1).rotateX(Math.PI / 2).translate(0, 0.05, -1.7), glow(1, 0.08, 0.3, 4));
  body.castShadow = true;

  const cars = [];
  const paints = [0xd9dde8, 0x1a1d2b, 0x2a5bd7, 0xb02a6a, 0x16a3a0, 0xe08a2a];
  const glows = [[0.1, 0.9, 1], [1, 0.2, 0.7], [0.55, 0.35, 1]];
  for (let i = 0; i < COUNT; i++) {
    const air = i >= GROUND;
    const axisX = rnd() < 0.5;               // true = anda ao longo de X
    const line = 1 + Math.floor(rnd() * (N - 1)) - N / 2;   // sem as ruas da borda (ficariam sobre a água)
    const dir = rnd() < 0.5 ? 1 : -1;
    cars.push({
      axisX, dir,
      lane: line * PITCH + dir * (2.4 + rnd() * 3.6) * (axisX ? 1 : -1),
      s: (rnd() * 2 - 1) * HALF,
      v: air ? 24 + rnd() * 18 : 9 + rnd() * 9,
      // Vias dos dois eixos em alturas defasadas, para não se cruzarem no mesmo nível.
      h: air ? LEVELS[Math.floor(rnd() * LEVELS.length)] + (axisX ? 7 : 0) : 1.1,
      phase: rnd() * 6.28,
    });
    body.setColorAt(i, new THREE.Color(paints[Math.floor(rnd() * paints.length)]));
    const g = glows[Math.floor(rnd() * glows.length)];
    lift.setColorAt(i, new THREE.Color(g[0], g[1], g[2]).multiplyScalar(2.4));
  }

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const parts = [body, canopy, lift, head, tail];
  let t = 0;
  return {
    update(dt) {
      t += dt;
      for (let i = 0; i < COUNT; i++) {
        const c = cars[i];
        c.s += c.dir * c.v * dt;
        if (c.s > HALF) c.s = -HALF; else if (c.s < -HALF) c.s = HALF;
        // Modelo aponta para +Z local; yaw alinha com a direção de marcha.
        const yaw = c.axisX ? (c.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (c.dir > 0 ? 0 : Math.PI);
        q.setFromAxisAngle(up, yaw);
        const y = c.h + Math.sin(t * 2.2 + c.phase) * 0.12;
        if (c.axisX) p.set(c.s, y, c.lane); else p.set(c.lane, y, c.s);
        m4.compose(p, q, one);
        for (const m of parts) m.setMatrixAt(i, m4);
      }
      for (const m of parts) m.instanceMatrix.needsUpdate = true;
    },
  };
}
