// [2026-12-29] Criado: personagens animais originais (Coandu e Sagui), modelados por código — Rafael Brito
// Mesma interface do herói humano (character.js): root, facing, handWorld, stepEvt, update/land/jump/setColors.
//  - Coandu: porco-espinho da Mata Atlântica (focinho redondo rosado, rabo que agarra). Desenho próprio.
//  - Sagui: sagui-de-tufo-branco (tufos nas orelhas e rabo anelado), comum no Recife.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { R } from './player.js';
import { Bolts } from './bolts.js';
import { damp, clamp, smoothstep, mulberry32 } from './util.js';

const V = THREE.Vector3;
const UP = new V(0, 1, 0);

const fur = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 });

function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z); m.castShadow = true; parent.add(m);
  return m;
}
const ball = (parent, material, r, x, y, z, sx = 1, sy = 1, sz = 1) => {
  const m = mesh(parent, new THREE.SphereGeometry(r, 36, 26), material, x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
};
const group = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

/**
 * Espinhos como UMA geometria: cones distribuídos numa esfera, deitados para trás.
 * @param keep (direção) => true onde há espinho
 * @returns [corpo dos espinhos, pontas]
 */
function quills(count, radius, length, keep, seed) {
  const rnd = mulberry32(seed), base = [], tips = [], q = new THREE.Quaternion();
  for (let i = 0; i < count; i++) {                               // espiral de Fibonacci: cobertura uniforme
    const y = 1 - (2 * (i + 0.5)) / count, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    const n = new V(Math.cos(a) * r, y, Math.sin(a) * r);
    if (!keep(n)) continue;
    const dir = n.clone().add(new V(0, -0.15, 0.7)).normalize(), L = length * (0.75 + rnd() * 0.5);
    q.setFromUnitVectors(UP, dir);
    const root = n.clone().multiplyScalar(radius * 0.93);
    for (const [list, from, to, w] of [[base, 0, 0.65, 0.022], [tips, 0.65, 1, 0.009]]) {
      const g = new THREE.CylinderGeometry(to === 1 ? 0 : w * 0.45, w, L * (to - from), 4);
      g.translate(0, (L * (from + to)) / 2, 0); g.applyQuaternion(q); g.translate(root.x, root.y, root.z);
      list.push(g);
    }
  }
  return [mergeGeometries(base), mergeGeometries(tips)];
}

/** Cauda em gomos que se afilam; devolve os gomos para ondular. */
function tail(parent, segments, radius, length, materialAt) {
  const joints = [];
  let at = parent;
  for (let i = 0; i < segments; i++) {
    const j = group(at, 0, 0, i ? length : 0);
    const g = new THREE.CapsuleGeometry(radius * (1 - (i / segments) * 0.6), length, 4, 10).rotateX(Math.PI / 2).translate(0, 0, length / 2);
    mesh(j, g, materialAt(i));
    joints.push(j); at = j;
  }
  return joints;
}

const SPECIES = {
  coandu: { body: '#6b4a30', belly: '#d9bd92', face: '#cda877', nose: '#e2857f', paw: '#3a281c' },
  sagui: { body: '#7d7468', belly: '#b9ad9a', face: '#3f3730', nose: '#241d18', paw: '#2a231d' },
};

export class CritterHero {
  constructor(scene, species) {
    this.species = species;
    const c = SPECIES[species], quilled = species === 'coandu';
    this.suitUniforms = { uBase: { value: new THREE.Color() }, uAccent: { value: new THREE.Color('#ffad1f') }, uGlow: { value: new THREE.Color('#2ff2d6') } };
    this.scarf = new THREE.MeshStandardMaterial({ color: this.suitUniforms.uAccent.value, roughness: 0.6 });
    this.shoe = new THREE.MeshStandardMaterial({ color: this.suitUniforms.uBase.value, roughness: 0.5 });
    this.tipMat = new THREE.MeshStandardMaterial({ color: '#f1dfae', roughness: 0.6 });
    const body = fur(c.body), belly = fur(c.belly), face = fur(c.face), nose = fur(c.nose), paw = fur(c.paw);
    const white = fur('#f6f4ee'), black = new THREE.MeshStandardMaterial({ color: '#0c0a09', roughness: 0.2 }), dark = fur('#453c33');

    // [2026-12-29] Alterado: no coandu a cor "Traje" é a pelagem e os espinhos; barriga, rosto e patas são tons dela — Rafael Brito
    this.pelt = quilled ? { body, belly, face, paw, quill: dark } : null;
    if (quilled) this.shoe = this.scarf;           // tênis na cor "Detalhes", para não sumirem no pelo

    this.root = new THREE.Group();                 // origem = chão sob os pés
    this.body = group(this.root, 0, 0, 0);         // orientação (olha para -Z)
    this.stand = group(this.body, 0, 0, 0);        // corpo em pé
    this.curl = group(this.body, 0, 0.55, 0);      // bola (rolando)
    scene.add(this.root);

    this.hips = group(this.stand, 0, 0.4, 0);
    this.chest = group(this.hips, 0, 0.24, 0);
    ball(this.hips, body, quilled ? 0.2 : 0.14, 0, 0.04, 0, 1.15, 0.85, 1);   // bacia: une as pernas ao tronco
    ball(this.chest, body, quilled ? 0.31 : 0.2, 0, 0, 0, 1, 1.12, 0.92);
    ball(this.chest, belly, quilled ? 0.24 : 0.15, 0, -0.02, quilled ? -0.11 : -0.08, 0.95, 1.15, 0.75);
    this.head = group(this.chest, 0, quilled ? 0.42 : 0.33, -0.03);
    const hr = quilled ? 0.25 : 0.18;
    ball(this.head, body, hr, 0, 0, 0);
    ball(this.head, face, hr * 0.86, 0, -0.02, -hr * 0.3, 1, 0.95, 0.9);
    ball(this.head, nose, quilled ? 0.095 : 0.035, 0, quilled ? -0.07 : -0.05, -hr * 1.12, 1.15, 0.95, 1);
    for (const s of [-1, 1]) {                     // olhos separados, com brilho
      ball(this.head, white, hr * 0.17, s * hr * 0.4, hr * 0.2, -hr * 0.98, 0.85, 1, 0.6);
      ball(this.head, black, hr * 0.11, s * hr * 0.4, hr * 0.2, -hr * 1.07, 0.9, 1.1, 0.6);
      ball(this.head, white, hr * 0.035, s * hr * 0.37, hr * 0.26, -hr * 1.15);
      ball(this.head, body, hr * 0.26, s * hr * 0.75, hr * 0.72, 0, 1, 1, 0.5);                  // orelhas
      if (!quilled) {                                                                            // tufos brancos
        for (let k = 0; k < 5; k++) {
          const tuft = mesh(this.head, new THREE.ConeGeometry(0.032, 0.17, 6), white, s * (hr * 0.98 + 0.02), hr * 0.55 - k * 0.03, 0.02);
          tuft.rotation.z = -s * (0.7 + k * 0.28);
        }
        ball(this.head, white, 0.03, 0, hr * 0.56, -hr * 0.8, 1.3, 0.9, 0.35);                  // mancha na testa
      }
    }
    // Lenço na cor "Detalhes"
    mesh(this.chest, new THREE.TorusGeometry(quilled ? 0.19 : 0.12, 0.045, 8, 24), this.scarf, 0, quilled ? 0.24 : 0.19, -0.02).rotation.x = Math.PI / 2;
    this.scarfTail = group(this.chest, 0, quilled ? 0.24 : 0.19, quilled ? 0.19 : 0.12);
    mesh(this.scarfTail, new THREE.BoxGeometry(0.13, 0.02, 0.36).translate(0, 0, 0.18), this.scarf);

    if (quilled) {
      const [stems, tips] = quills(420, 0.31, 0.24, (n) => n.z > -0.15 && n.y > -0.75, 11);
      mesh(this.chest, stems, dark).scale.set(1, 1.12, 0.92);
      mesh(this.chest, tips, this.tipMat).scale.set(1, 1.12, 0.92);
      const [hStems, hTips] = quills(260, 0.25, 0.2, (n) => n.z > 0.05 && n.y > -0.4, 23);
      mesh(this.head, hStems, dark); mesh(this.head, hTips, this.tipMat);
    }

    this.arms = []; this.legs = [];
    for (const s of [-1, 1]) {
      const arm = group(this.chest, s * (quilled ? 0.3 : 0.2), 0.08, -0.02);
      mesh(arm, new THREE.CapsuleGeometry(0.05, 0.2, 4, 10).translate(0, -0.13, 0), body);
      const hand = group(arm, 0, -0.29, 0);
      ball(hand, paw, 0.068, 0, 0, 0, 0.9, 1, 1.1);
      this.arms.push({ arm, hand, s });
      const leg = group(this.hips, s * (quilled ? 0.15 : 0.11), 0, 0);
      mesh(leg, new THREE.CapsuleGeometry(0.065, 0.16, 4, 10).translate(0, -0.14, 0), body);
      const foot = group(leg, 0, -0.34, 0);
      ball(foot, this.shoe, 0.085, 0, 0, -0.06, 1.05, 0.75, 1.75);
      ball(foot, white, 0.086, 0, -0.012, -0.06, 1.1, 0.3, 1.8);
      this.legs.push({ leg, s });
    }
    this.tail = tail(group(this.hips, 0, 0.04, quilled ? 0.24 : 0.14), quilled ? 6 : 9, quilled ? 0.085 : 0.055, quilled ? 0.12 : 0.11,
      (i) => (quilled ? body : i % 2 ? white : dark));

    // Bola: corpo encolhido coberto de espinhos
    ball(this.curl, body, 0.45, 0, 0, 0);
    ball(this.curl, this.scarf, 0.46, 0, 0, 0, 0.35, 1, 1);          // faixa: deixa o giro visível
    if (quilled) {
      const [stems, tips] = quills(700, 0.45, 0.24, (n) => Math.abs(n.x) > 0.3, 37);
      mesh(this.curl, stems, dark); mesh(this.curl, tips, this.tipMat);
    }
    this.curl.visible = false;

    this.facing = new V(0, 0, -1);
    this.bolts = quilled ? new Bolts(scene) : null;
    this.handWorld = [new V(), new V()];
    this.stepEvt = 0; this.phase = 0; this.spin = 0; this.squash = 0;
    this.q = new THREE.Quaternion(); this.m = new THREE.Matrix4(); this._v = new V();
  }

  setColors({ base, accent, glow }) {
    const u = this.suitUniforms;
    u.uBase.value.set(base); u.uAccent.value.set(accent); u.uGlow.value.set(glow);
    this.scarf.color.set(accent);
    if (this.pelt) {
      const { body, belly, face, paw, quill } = this.pelt, cream = new THREE.Color('#f3dfbc');
      body.color.set(base);
      belly.color.set(base).lerp(cream, 0.72);
      face.color.set(base).lerp(cream, 0.55);
      paw.color.set(base).multiplyScalar(0.5);
      quill.color.set(base).multiplyScalar(0.7);              // um tom abaixo: os espinhos se destacam do pelo
      this.tipMat.color.set(base).lerp(cream, 0.35);
    } else this.shoe.color.set(base);
  }

  /** Remove o que vive fora de `root` (troca de personagem). */
  dispose() { this.bolts?.dispose(); }

  land(speed) { this.squash = clamp(speed / 40, 0, 0.45); }
  jump() { this.squash = -0.2; }

  update(dt, pl, alpha, rope, zipActive, zipTarget, time) {
    const pos = this._v.copy(pl.prev).lerp(pl.pos, alpha);
    const vel = pl.vel, hs = pl.hSpeed, state = pl.state, rolling = pl.rolling;
    const wall = state === 'wall', climbing = wall && pl.wallMode === 'climb';

    if (hs > 1.2 && !wall) this.facing.lerp(new V(vel.x / hs, 0, vel.z / hs), 1 - Math.exp(-12 * dt)).normalize();
    const up = new V(0, 1, 0), forward = this.facing.clone();
    if (climbing) { forward.copy(pl.wallN).negate(); this.root.position.set(pos.x - pl.wallN.x * (R - 0.42), pos.y - 0.6, pos.z - pl.wallN.z * (R - 0.42)); }
    else if (wall) { up.copy(pl.wallN); forward.set(0, 1, 0); this.root.position.set(pos.x - pl.wallN.x * R, pos.y, pos.z - pl.wallN.z * R); }
    else {
      this.root.position.set(pos.x, pos.y - R, pos.z);
      if (state === 'swing') up.copy(rope.anchor).sub(pos).normalize().lerp(new V(0, 1, 0), 0.4).normalize();
      else if (state === 'swim') up.set(0, 0.55, 0).addScaledVector(forward, 0.8).normalize();
      else if (!rolling) up.addScaledVector(forward, clamp(hs / 55, 0, 0.6)).normalize();   // inclina ao correr
    }
    const z = forward.clone().multiplyScalar(-1).addScaledVector(up, forward.dot(up)).normalize();
    this.m.makeBasis(new V().crossVectors(up, z).normalize(), up, z);
    this.body.quaternion.slerp(this.q.setFromRotationMatrix(this.m), 1 - Math.exp(-(rolling ? 20 : 13) * dt));

    this.stand.visible = !rolling; this.curl.visible = rolling;
    if (rolling) { this.spin -= (hs * dt) / 0.55; this.curl.rotation.x = this.spin; }

    // ---------- Passada ----------
    const run = smoothstep(0.4, 5, hs), fast = smoothstep(14, 28, hs);
    const before = this.phase;
    if (climbing) this.phase = pl.climbPhase * Math.PI;
    else this.phase += Math.min(26, (wall ? Math.abs(vel.y) : hs) * 1.25) * dt;
    if (state === 'ground' && !rolling && Math.floor(before / Math.PI) !== Math.floor(this.phase / Math.PI)) this.stepEvt++;

    const air = state === 'air' || state === 'swing' || state === 'zip';
    const stroke = state === 'swim' ? Math.sin(time * 7) : 0;
    for (const { leg, s } of this.legs) {
      const swing = Math.sin(this.phase + (s > 0 ? Math.PI : 0));
      leg.rotation.x = damp(leg.rotation.x, climbing ? swing * 0.7 + 0.5 : air ? (s > 0 ? 0.75 : -0.25) : swing * run * (0.75 + fast * 0.45) + stroke * s * 0.5, 22, dt);
    }
    for (const { arm, s } of this.arms) {
      const swing = Math.sin(this.phase + (s > 0 ? 0 : Math.PI));
      let x = swing * run * 0.8 + stroke * s, zRot = s * 0.22;
      if (fast > 0.5 && !air) x = -1.25 + swing * 0.12;              // em disparada, braços para trás
      if (climbing) { x = 2.5 + swing * 0.5; zRot = s * 0.5; }
      else if (state === 'swing' || state === 'zip') x = 2.9;
      else if (air) { x = 0.4; zRot = s * 1.3; }
      arm.rotation.x = damp(arm.rotation.x, x, 18, dt); arm.rotation.z = damp(arm.rotation.z, zRot, 14, dt);
    }
    this.squash = damp(this.squash, 0, 9, dt);
    this.stand.scale.set(1 + this.squash * 0.5, 1 - this.squash, 1 + this.squash * 0.5);
    this.hips.position.y = 0.4 + Math.abs(Math.sin(this.phase)) * 0.05 * run + Math.sin(time * 2.2) * 0.008;
    this.head.rotation.x = -Math.acos(clamp(up.y, -1, 1)) * (wall ? 0 : 0.6);
    this.tail.forEach((j, i) => {
      j.rotation.x = -(i ? 0.22 : 0.1) * (1 - fast * 0.8) - (this.species === 'sagui' ? 0.06 : 0);
      j.rotation.y = Math.sin(time * 3 - i * 0.6) * 0.09;
    });
    this.scarfTail.rotation.x = -0.9 + 0.9 * smoothstep(1, 14, hs) + Math.sin(time * 14) * 0.12 * run;

    // Raios só na corrida com Shift e de fato veloz
    this.bolts?.update(dt, this.root.position, pl.sprinting && pl.hSpeed > 18 && state !== 'swim');

    this.root.updateMatrixWorld(true);
    this.arms[0].hand.getWorldPosition(this.handWorld[0]);
    this.arms[1].hand.getWorldPosition(this.handWorld[1]);
  }
}
