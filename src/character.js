// [2026-12-17] Criado: herói procedural (rig hierárquico) — Rafael Brito
// [2026-12-29] Alterado: este rig virou PROXY de animação aérea + fallback; o corpo visível é o de skin.js.
// Decisão original: personagem 100% procedural (sólidos de revolução + texturas geradas em canvas).
//  - Zero dependência de modelos/animações externos; o rig é controlado por física (orientação do corpo
//    segue corda/velocidade), algo que clipes pré-gravados não fariam bem.
// [2026-12-29] Alterado: poses e movimento das juntas movidos para anim.js (molas em quaternion).
// Convenção: personagem olha para -Z local; origem = quadril; pés em y = -FEET.
import * as THREE from 'three';
import { FEET, R } from './player.js';
import { damp, clamp, smoothstep } from './util.js';
import { Animator, Joint } from './anim.js';
import { SkinnedBody } from './skin.js';
// [2026-12-29] Alterado: aparência movida para suit.js
import { createSuitMaterials, lathe, torsoDecal, emblemMaterial, visorLens } from './suit.js';

const V = THREE.Vector3, Q = THREE.Quaternion;

// [2026-12-29] Removido: webTexture() e emblemTexture() (vermelho/azul + aranha) — substituídos pelo traje
// original em suit.js, para o personagem ter identidade própria — Rafael Brito

// Perfis [y, raio] de cada peça (y crescente). Silhueta atlética: V no tronco, membros afilados.
const TORSO = [[-0.03, 0], [-0.02, 0.135], [0.08, 0.128], [0.2, 0.146], [0.34, 0.192], [0.48, 0.214], [0.58, 0.196], [0.65, 0.13], [0.7, 0.062], [0.73, 0]];
const UPPER_ARM = [[-0.37, 0], [-0.34, 0.047], [-0.25, 0.056], [-0.14, 0.069], [-0.04, 0.064], [0.03, 0.045], [0.05, 0]];
const FOREARM = [[-0.31, 0], [-0.29, 0.034], [-0.2, 0.043], [-0.09, 0.062], [0, 0.049], [0.03, 0]];
const THIGH = [[-0.46, 0], [-0.43, 0.062], [-0.3, 0.078], [-0.14, 0.102], [0, 0.092], [0.05, 0]];
const SHIN = [[-0.47, 0], [-0.45, 0.042], [-0.32, 0.052], [-0.15, 0.078], [-0.02, 0.063], [0.03, 0]];
const HEAD = { a: 0.124, b: 0.146, c: 0.135, cy: 0.1 };

export class Hero {
  constructor(scene) {
    // [2026-12-29] Alterado: cores do traje por herói (os objetos Color são compartilhados com o shader).
    this.suitUniforms = { uBase: { value: new THREE.Color('#1b1830') }, uAccent: { value: new THREE.Color('#ffad1f') }, uGlow: { value: new THREE.Color('#2ff2d6') } };
    this.root = new THREE.Group();           // posição física (quadril)
    this.body = new THREE.Group();           // orientação suavizada
    this.root.add(this.body);
    scene.add(this.root);

    // [2026-12-29] Alterado: malhas refeitas (anatomia por LatheGeometry, armaduras, visor, lançadores, faixas).
    // Posições das juntas preservadas: as poses em update() continuam válidas.
    const mat = createSuitMaterials();
    const mk = (geo, material, parent, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, material); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
    };
    const grp = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
    const ring = (parent, radius, y, material, tube = 0.009) => {
      const m = mk(new THREE.TorusGeometry(radius, tube, 8, 28), material, parent, 0, y, 0);
      m.rotation.x = Math.PI / 2; return m;
    };

    // Pelve + cinto com cartuchos de teia
    this.spin = grp(this.body, 0, 0, 0);                        // mortais acrobáticos (anim.js)
    this.pelvis = grp(this.spin, 0, 0, 0);
    // [2026-12-29] Alterado: bacia menor e com o tecido do traje (a esfera preta grande parecia fralda).
    mk(new THREE.SphereGeometry(0.15, 20, 14), mat.limb, this.pelvis, 0, -0.01, 0).scale.set(1.13, 0.78, 0.82);
    ring(this.pelvis, 0.15, 0.075, mat.trim, 0.018).scale.set(1.14, 0.85, 1);
    for (const x of [-0.13, -0.08, 0.08, 0.13]) {
      mk(new THREE.CylinderGeometry(0.018, 0.018, 0.06, 10), mat.energy, this.pelvis, x, 0.045, 0.135);
    }

    // Tronco (V atlético) + emblema curvo no peito e nas costas
    this.torso = grp(this.pelvis, 0, 0.08, 0);
    mk(lathe(TORSO, 32), mat.torso, this.torso).scale.set(1.3, 1, 0.8);
    const emblem = emblemMaterial();
    this.torso.add(torsoDecal(TORSO, 1.3, 0.8, 0.25, 0.43, emblem, true));
    this.torso.add(torsoDecal(TORSO, 1.3, 0.8, 0.36, 0.38, emblem, false));
    ring(this.torso, 0.072, 0.695, mat.trim, 0.028);           // gola

    // Cabeça + visor angular
    this.neck = grp(this.torso, 0, 0.72, 0);
    mk(new THREE.SphereGeometry(0.135, 28, 22), mat.head, this.neck, 0, HEAD.cy, 0).scale.set(0.92, 1.08, 1);
    for (const s of [-1, 1]) {
      this.neck.add(visorLens(s, HEAD, mat.armor, 0.004, 0.011));
      this.neck.add(visorLens(s, HEAD, mat.eye, 0.008));
      mk(new THREE.CylinderGeometry(0.032, 0.032, 0.022, 16), mat.armor, this.neck, s * 0.122, HEAD.cy, 0.005).rotation.z = Math.PI / 2;
      mk(new THREE.CylinderGeometry(0.012, 0.012, 0.026, 12), mat.energy, this.neck, s * 0.124, HEAD.cy, 0.005).rotation.z = Math.PI / 2;
    }

    // Braços (0 = esquerdo, 1 = direito). Repouso: apontando para -Y.
    this.arms = [];
    for (const s of [-1, 1]) {
      const shoulder = grp(this.torso, s * 0.3, 0.56, 0);
      mk(lathe(UPPER_ARM), mat.limb, shoulder);
      mk(new THREE.SphereGeometry(0.086, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mat.armor, shoulder, s * 0.006, 0.004, 0).rotation.z = -s * 0.45;
      const elbow = grp(shoulder, 0, -0.34, 0);
      mk(lathe(FOREARM), mat.limb, elbow);
      // Manopla com lançador de teia
      mk(lathe([[-0.27, 0.038], [-0.2, 0.052], [-0.11, 0.066]]), mat.armor, elbow);
      ring(elbow, 0.066, -0.11, mat.trim);
      mk(new THREE.BoxGeometry(0.03, 0.09, 0.025), mat.energy, elbow, 0, -0.22, -0.052);
      const hand = grp(elbow, 0, -0.3, 0);
      mk(new THREE.SphereGeometry(0.052, 14, 12), mat.armor, hand, 0, -0.015, 0).scale.set(0.85, 1.2, 1);
      mk(new THREE.CapsuleGeometry(0.016, 0.035, 4, 8), mat.armor, hand, -s * 0.032, 0, -0.03).rotation.z = -s * 0.5;
      this.arms.push({ shoulder, elbow, hand, side: s });
    }
    // Pernas
    this.legs = [];
    for (const s of [-1, 1]) {
      const hip = grp(this.pelvis, s * 0.11, -0.06, 0);
      mk(lathe(THIGH), mat.limb, hip);
      const knee = grp(hip, 0, -0.42, 0);
      mk(lathe(SHIN), mat.limb, knee);
      mk(new THREE.SphereGeometry(0.05, 14, 10), mat.armor, knee, 0, 0, -0.035).scale.set(1, 1.25, 0.7);
      // Botas
      mk(lathe([[-0.46, 0.055], [-0.34, 0.062], [-0.24, 0.076]]), mat.armor, knee);
      ring(knee, 0.076, -0.24, mat.trim);
      const foot = grp(knee, 0, -0.46, 0);
      mk(new THREE.CapsuleGeometry(0.056, 0.14, 6, 12), mat.armor, foot, 0, -0.01, -0.05).rotation.x = Math.PI / 2;
      mk(new THREE.BoxGeometry(0.07, 0.008, 0.18), mat.energy, foot, 0, -0.064, -0.05);
      this.legs.push({ hip, knee, foot, side: s });
    }

    // [2026-12-29] Removido: faixas do pescoço (liam como capa) — pedido: sem capa ou parecido — Rafael Brito

    // Estado de animação
    this.phase = 0;
    this.groundBlend = 0;         // 0 ar -> 1 chão (deslocamento vertical dos pés)
    this.facing = new V(0, 0, -1);
    this.turn = 0;                // taxa de curva suavizada (rad/s) p/ inclinar nas curvas
    this.lam = 10;                // rigidez da orientação (suavizada entre estados)
    // [2026-12-29] Alterado: orientação por mola (antes slerp): o corpo passa do ponto e volta, como um pêndulo.
    this.bodySpring = new Joint(this.body, 10, 0.7);
    this.anim = new Animator(this);
    this.tmpQ = new Q(); this.m = new THREE.Matrix4();
    this.handWorld = [new V(), new V()];
    this._x = new V(); this._y = new V(); this._z = new V(); this._v = new V();
    this.stepEvt = 0;             // p/ passos (som): incrementa a cada passada
    this.skin = null;             // preenchido quando o modelo termina de carregar
    this.ready = SkinnedBody.load(this);
  }

  /** Constrói quaternion a partir do eixo "cabeça" U e direção de frente F (dica). */
  _orient(U, F, out) {
    const Y = this._y.copy(U).normalize();
    const Z = this._z.copy(F).multiplyScalar(-1);
    Z.addScaledVector(Y, -Z.dot(Y));
    if (Z.lengthSq() < 1e-4) Z.set(0, 0, 1).addScaledVector(Y, -Y.z);
    Z.normalize();
    const X = this._x.crossVectors(Y, Z);
    this.m.makeBasis(X, Y, Z);
    return out.setFromRotationMatrix(this.m);
  }

  // [2026-12-29] Removido: _setJoint() (damp por eixo Euler) — substituído pelas molas de anim.js.

  update(dt, pl, alpha, rope, zipActive, zipTarget, time) {
    // Posição interpolada entre passos de física.
    const pos = this._v.copy(pl.prev).lerp(pl.pos, alpha);
    const vel = pl.vel, sp = pl.speed, hs = pl.hSpeed;
    const state = pl.state;

    const grounded = state === 'ground' || state === 'wall';
    this.groundBlend = damp(this.groundBlend, grounded ? 1 : 0, 14, dt);
    const lift = (FEET - R) * this.groundBlend;   // pés encostam no chão apesar da esfera maior que o quadril
    // Na parede o "chão" é a parede: afasta o corpo ao longo da normal em vez de subir.
    // [2026-12-29] Alterado: escalando, o corpo cola na parede (barriga a ~35 cm) em vez de ficar em pé nela.
    const climbing = state === 'wall' && pl.wallMode === 'climb';
    const off = climbing ? -0.5 : lift;   // [2026-12-29] quadril a 30 cm da parede (IK precisa alcançar)
    if (state === 'wall') this.root.position.set(pos.x + pl.wallN.x * off, pos.y, pos.z + pl.wallN.z * off);
    else this.root.position.set(pos.x, pos.y + lift, pos.z);

    // ---------- Orientação do corpo ----------
    const U = new V(0, 1, 0), F = new V();
    const hdir = hs > 0.5 ? new V(vel.x / hs, 0, vel.z / hs) : this.facing;
    // [2026-12-29] Alterado: giro por ângulo (lerp de vetores opostos degenerava) e medição da curva.
    let dYaw = 0;
    if (hs > 1.5) {
      const d = Math.atan2(this.facing.z * hdir.x - this.facing.x * hdir.z, this.facing.x * hdir.x + this.facing.z * hdir.z);
      dYaw = d * (1 - Math.exp(-11 * dt));
      this.facing.applyAxisAngle(new V(0, 1, 0), dYaw);
    }
    if (dt > 0) this.turn = damp(this.turn, clamp(dYaw / dt, -5, 5), 8, dt);
    F.copy(this.facing);
    let lam = 14, zeta = 0.85;
    if (state === 'swing') {
      const ropeDir = new V().copy(rope.anchor).sub(pos).normalize();
      U.copy(ropeDir).multiplyScalar(0.55).add(new V(0, 0.45, 0)).normalize();
      if (sp > 2) F.copy(vel).normalize();
      // Corpo inclina na direção do movimento (pose heroica de balanço).
      U.addScaledVector(F, 0.35).normalize();
      lam = 9; zeta = 0.5;
    } else if (state === 'zip') {
      U.copy(vel).normalize(); F.set(0, -1, 0); lam = 12;
    } else if (state === 'swim') {
      // [2026-12-29] Criado: nadando, corpo deitado na direção do movimento; parado, em pé boiando.
      if (vel.length() > 1.6) { U.copy(vel).normalize(); U.y += 0.12; U.normalize(); F.set(0, -1, 0); }
      lam = 7;
    } else if (climbing) {
      // Cabeça na direção do movimento, barriga virada para a parede.
      U.copy(pl.climbDir).addScaledVector(new V(0, 1, 0), pl.climbDir.y > -0.3 ? 0.9 : 0).normalize();
      F.copy(pl.wallN).negate(); lam = 9;
    } else if (state === 'wall') {
      U.copy(pl.wallN); F.set(0, 1, 0); lam = 16;
    } else if (state === 'air') {
      if (pl.diving) { U.copy(vel).normalize().multiplyScalar(0.8).addScaledVector(F, 0.2).normalize(); F.set(0, -1, 0).addScaledVector(this.facing, 0.15); lam = 10; }
      else { U.set(0, 1, 0).addScaledVector(F, clamp(sp / 90, 0, 0.55)).normalize(); lam = 8; zeta = 0.62; }
    }
    // Inclinação nas curvas, proporcional à velocidade (curva à esquerda => tomba à esquerda).
    if (state !== 'wall' && state !== 'zip' && state !== 'swim') {
      const bank = clamp(this.turn * hs * 0.006, -0.45, 0.45);
      U.addScaledVector(new V(this.facing.z, 0, -this.facing.x), bank).normalize();
    }
    this.lam = damp(this.lam, lam, 9, dt);
    this._orient(U, F, this.tmpQ);
    if (dt > 0) {
      // Mola de 2.ª ordem precisa de ~1.6x a rigidez do antigo slerp para responder no mesmo tempo.
      const b = this.bodySpring;
      b.target.copy(this.tmpQ); b.freq = this.lam * 1.3; b.zeta = zeta;
      b.step(dt);
    }

    // ---------- Pose ----------
    const run = smoothstep(0.5, 6, hs);
    const spN = clamp(hs / 16, 0, 1.2);
    // Fase da passada proporcional à velocidade real -> pés não "patinam".
    if (climbing) this.phase = pl.climbPhase * Math.PI;
    else if (state === 'ground' || state === 'wall') {
      const v = state === 'wall' ? vel.y * 0.7 : hs;
      const before = this.phase;
      this.phase += v * dt * 0.62;
      if (Math.floor(before / Math.PI) !== Math.floor(this.phase / Math.PI) && state === 'ground') this.stepEvt++;
    }
    // [2026-12-29] Alterado: poses delegadas ao Animator (antes eram ~70 linhas de damp inline).
    this.root.updateMatrixWorld(true);          // a mira do braço usa posições deste quadro
    this.anim.update(dt, { pl, state, climbing, rope, zipTarget, time, run, spN, phase: this.phase, turn: this.turn });

    // Mãos em espaço-mundo (origem das teias).
    // [2026-12-29] Alterado: com o modelo carregado, as mãos seguem o esqueleto.
    this.skin?.update(dt, state, hs, time);
    this.root.updateMatrixWorld(true);
    // [2026-12-29] Criado: mãos e pés presos à parede (IK) por cima da pose.
    if (this.skin) { this.skin.climb.update(dt, this.root, this.body, pl); this.root.updateMatrixWorld(true); }
    const hands = this.skin?.hands ?? [this.arms[0].hand, this.arms[1].hand];
    hands[0].getWorldPosition(this.handWorld[0]);
    hands[1].getWorldPosition(this.handWorld[1]);
  }

  setColors({ base, accent, glow }) {
    this.suitUniforms.uBase.value.set(base); this.suitUniforms.uAccent.value.set(accent); this.suitUniforms.uGlow.value.set(glow);
  }

  land(power) { this.anim.land(power); this.skin?.land(power); }
  jump() { this.anim.jump(); }
}
