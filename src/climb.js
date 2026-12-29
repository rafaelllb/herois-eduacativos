// [2026-12-29] Criado: escalada com apoios fixos (IK) — é o membro que leva o corpo, não um deslize — Rafael Brito
// Marcha diagonal: par 0 = mão esquerda + pé direito · par 1 = mão direita + pé esquerdo. A cada passo um par
// fica PRESO num ponto do mundo (o corpo é puxado em relação a ele) e o outro vai buscar o próximo apoio.
// A fase vem da física (player.climbPhase), que também pulsa a velocidade: parado no engate, rápido na puxada.
import * as THREE from 'three';
import { CLIMB_STEP, climbTravel } from './player.js';
import { damp, smoothstep, clamp } from './util.js';

const V = THREE.Vector3, Q = THREE.Quaternion;
// Apoio neutro de cada membro em relação ao quadril: [lateral, altura] (m). Ordem: mão E, mão D, pé E, pé D.
const NEUTRAL = [[-0.4, 0.62], [0.4, 0.62], [-0.36, -0.52], [0.36, -0.52]];
const PAIR = [0, 1, 1, 0];
const UP = new V(0, 1, 0);

const _a = new V(), _b = new V(), _c = new V(), _t = new V(), _d = new V(), _e = new V(), _p = new V();
const _q = new Q(), _w = new Q(), _l = new Q();

/** Gira `bone` para que a direção (bone -> child) passe a apontar para `to`. */
function aim(bone, from, to, weight) {
  _q.setFromUnitVectors(from.normalize(), to.normalize());
  bone.getWorldQuaternion(_w).premultiply(_q);
  bone.parent.getWorldQuaternion(_l).invert();
  bone.quaternion.slerp(_l.multiply(_w), weight);
  bone.updateWorldMatrix(false, true);
}

/** IK analítica de dois ossos; `pole` é para onde o cotovelo/joelho aponta. */
function solve(upper, lower, end, target, pole, weight) {
  upper.getWorldPosition(_a); lower.getWorldPosition(_b); end.getWorldPosition(_c);
  const l1 = _a.distanceTo(_b), l2 = _b.distanceTo(_c);
  _d.copy(target).sub(_a);
  const d = clamp(_d.length(), Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.005);
  _d.normalize();
  const cos = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  _e.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  _p.copy(_a).addScaledVector(_d, l1 * cos).addScaledVector(_e, l1 * Math.sqrt(1 - cos * cos));
  aim(upper, _t.copy(_b).sub(_a), _p.sub(_a), weight);
  lower.getWorldPosition(_b); end.getWorldPosition(_c);
  _a.copy(target).sub(_b);
  aim(lower, _t.copy(_c).sub(_b), _a, weight);
}

export class ClimbIK {
  /** @param limbs 4 cadeias {upper, lower, end} na ordem mão E, mão D, pé E, pé D */
  constructor(limbs) {
    this.limbs = limbs.map((l) => ({ ...l, from: new V(), to: new V(), pos: new V() }));
    this.w = 0; this.k = -1;
    this.right = new V(); this.up = new V(); this.pole = new V(); this.target = new V(); this.move = new V();
  }

  /**
   * @param root  grupo do herói (posição do quadril, já encostada na parede)
   * @param body  grupo orientado do herói
   * @param pl    Player
   */
  update(dt, root, body, pl) {
    const on = pl.state === 'wall' && pl.wallMode === 'climb';
    this.w = damp(this.w, on ? 1 : 0, on ? 14 : 22, dt);
    if (!on) { if (this.w < 0.02) { this.w = 0; this.k = -1; } return; }

    const n = pl.wallN;
    this.up.set(0, 1, 0).applyQuaternion(body.quaternion).addScaledVector(n, -_t.set(0, 1, 0).applyQuaternion(body.quaternion).dot(n)).normalize();
    this.right.set(1, 0, 0).applyQuaternion(body.quaternion).addScaledVector(n, -_t.set(1, 0, 0).applyQuaternion(body.quaternion).dot(n)).normalize();
    this.move.copy(pl.climbDir);

    const k = Math.floor(pl.climbPhase), f = pl.climbPhase - k;
    const fresh = this.k < 0;
    // Onde o quadril estará no fim deste passo e o apoio que o próximo par deve alcançar.
    const ahead = CLIMB_STEP * (1 - climbTravel(f));
    this.limbs.forEach((limb, i) => {
      const [lat, h] = NEUTRAL[i], hand = i < 2;
      const neutral = (out, lead) => {
        out.copy(root.position).addScaledVector(this.move, lead).addScaledVector(this.right, lat).addScaledVector(this.up, h);
        // Projeta no plano da parede (o quadril está a ~0,3 m dela).
        _t.copy(out).sub(root.position);
        return out.addScaledVector(n, -_t.dot(n) - (hand ? 0.25 : 0.2));
      };
      const swinging = PAIR[i] === ((k % 2) + 2) % 2;
      if (fresh) { neutral(limb.from, 0); limb.to.copy(limb.from); limb.pos.copy(limb.from); }
      else if (k !== this.k) limb.from.copy(limb.pos);        // trocou o par: parte de onde está
      if (swinging) {
        neutral(limb.to, ahead + CLIMB_STEP * 0.5);
        const s = smoothstep(0, 1, f);
        limb.pos.lerpVectors(limb.from, limb.to, s).addScaledVector(n, Math.sin(Math.PI * f) * 0.16);
      } else {
        limb.pos.copy(limb.to);
        // Quina ou salto de posição: apoio fora de alcance é reposto suavemente.
        neutral(_p, 0);
        if (limb.pos.distanceTo(_p) > 0.75) { limb.to.lerp(_p, 1 - Math.exp(-18 * dt)); limb.pos.copy(limb.to); }
      }
      const side = i % 2 ? 1 : -1;
      this.pole.copy(this.right).multiplyScalar(side).addScaledVector(this.up, hand ? -0.7 : 0.25).addScaledVector(n, 0.45);
      solve(limb.upper, limb.lower, limb.end, this.target.copy(limb.pos), this.pole, this.w);
    });
    this.k = k;
  }
}
