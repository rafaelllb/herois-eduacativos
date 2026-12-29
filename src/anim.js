// [2026-12-29] Criado: animação do herói (molas rotacionais + poses por estado) — Rafael Brito
// Decisão: cada junta é uma MOLA em quaternion (tem velocidade angular), e não um damp por eixo Euler:
//  - movimento ganha inércia (acelera, passa um pouco do alvo, assenta) em vez de desacelerar "morto";
//  - transições entre estados saem de graça (a velocidade angular é contínua), sem estalos;
//  - mira do braço e poses usam a mesma representação (antes misturava quaternion e Euler).
// As funções de pose só descrevem ALVOS; quem move é a mola.
// [2026-12-29] Alterado: animação "dura" -> mais swing — Rafael Brito
//  - Balanço guiado pela FASE DO ARCO (posição em relação à âncora), com 3 quadros-chave e 3 estilos.
//  - Inércia: a aceleração do herói empurra pernas/tronco/braços (molas subamortecidas) e a força G encolhe o corpo.
//  - Pulo com extensão -> grupamento -> queda -> preparo do pouso; soltura varia entre mortal, parafuso e layout.
import * as THREE from 'three';
import { clamp, smoothstep, lerp } from './util.js';

const V = THREE.Vector3, Q = THREE.Quaternion, E = THREE.Euler;
const DOWN = new V(0, -1, 0);
const _err = new Q(), _step = new Q(), _e = new E(), _axis = new V(), _dir = new V(), _pos = new V(), _inv = new Q();

export class Joint {
  /** @param freq rigidez (rad/s) · zeta amortecimento (<1 = leve overshoot) */
  constructor(obj, freq, zeta) {
    this.obj = obj; this.freq = freq; this.zeta = zeta;
    this.target = new Q(); this.w = new V(); this.boost = 1; this.zeta0 = zeta;
  }

  set(x, y = 0, z = 0) { this.target.setFromEuler(_e.set(x, y, z)); }

  step(dt) {
    const q = this.obj.quaternion, f = this.freq * this.boost;
    // Subpassos: o integrador semi-implícito é estável com f*h < 1 (frame pode chegar a 50 ms).
    const n = Math.max(1, Math.ceil((dt * f) / 0.35)), h = dt / n;
    for (let i = 0; i < n; i++) {
      _err.copy(q).invert().premultiply(this.target);             // erro = alvo * atual^-1
      if (_err.w < 0) _err.set(-_err.x, -_err.y, -_err.z, -_err.w); // caminho curto
      const s = Math.hypot(_err.x, _err.y, _err.z);
      const k = s > 1e-6 ? (2 * Math.atan2(s, _err.w)) / s : 2;
      this.w.x += (_err.x * k * f * f - 2 * this.zeta * f * this.w.x) * h;
      this.w.y += (_err.y * k * f * f - 2 * this.zeta * f * this.w.y) * h;
      this.w.z += (_err.z * k * f * f - 2 * this.zeta * f * this.w.z) * h;
      const speed = this.w.length();
      if (speed > 1e-6) q.premultiply(_step.setFromAxisAngle(_axis.copy(this.w).divideScalar(speed), speed * h)).normalize();
    }
  }
}

/** Mola escalar (altura do quadril: passada, respiração, amortecimento de aterrissagem). */
class Spring {
  constructor(freq, zeta) { this.freq = freq; this.zeta = zeta; this.x = 0; this.v = 0; }
  step(target, dt) {
    const n = Math.max(1, Math.ceil((dt * this.freq) / 0.35)), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += ((target - this.x) * this.freq ** 2 - 2 * this.zeta * this.freq * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

export class Animator {
  /** @param hero rig: {pelvis, torso, neck, spin, arms[], legs[]} */
  constructor(hero) {
    this.hero = hero;
    const J = (o, f, z = 0.8) => new Joint(o, f, z);
    this.pelvis = J(hero.pelvis, 16);
    this.torso = J(hero.torso, 14, 0.7);
    this.neck = J(hero.neck, 13, 0.75);
    // Extremidades menos amortecidas que a raiz => atraso e "follow-through".
    this.arms = hero.arms.map((a) => ({ sh: J(a.shoulder, 17, 0.68), el: J(a.elbow, 19, 0.65), hand: J(a.hand, 18, 0.55) }));
    this.legs = hero.legs.map((l) => ({ hip: J(l.hip, 20, 0.8), knee: J(l.knee, 22, 0.75), foot: J(l.foot, 24, 0.8) }));
    this.all = [this.pelvis, this.torso, this.neck, ...this.arms.flatMap(Object.values), ...this.legs.flatMap(Object.values)];
    this.height = new Spring(18, 0.55);
    this.prevState = 'air';
    this.flipT = 1; this.trick = 0; this.tricks = 0;
    this.swings = 0; this.jumpT = 9; this.jumps = 0;
    // Inércia: aceleração no espaço do corpo, filtrada por molas (atraso + ricochete).
    this.vel = new V(); this.acc = new V(); this.hasVel = false;
    this.drag = [new Spring(9, 0.32), new Spring(11, 0.4), new Spring(9, 0.32)];
    this.load = new Spring(10, 0.5);
  }

  /** Pulo: reinicia a sequência extensão -> grupamento, alternando a perna que puxa. */
  jump() { this.jumpT = 0; this.jumps++; this.height.v -= 1.1; }

  /**
   * Aceleração "sentida" (aceleração - gravidade) levada ao espaço do corpo.
   * Queda livre => ~0 (corpo solto); fundo do arco => várias vezes G (corpo encolhe).
   */
  _inertia(dt, pl) {
    if (!this.hasVel) { this.vel.copy(pl.vel); this.hasVel = true; }
    _dir.copy(pl.vel).sub(this.vel).divideScalar(dt).clampLength(0, 90);   // teto: respawn/colisão não "explodem" a pose
    this.vel.copy(pl.vel);
    this.acc.lerp(_dir, 1 - Math.exp(-14 * dt));
    _inv.copy(this.hero.body.quaternion).invert();
    _pos.copy(this.acc); _pos.y += 26; _pos.applyQuaternion(_inv);
    const g = clamp(_pos.y / 26 - 1, -1, 2.5);
    _dir.copy(this.acc).applyQuaternion(_inv);
    const d = this.drag;
    d[0].step(clamp(_dir.x / 45, -1, 1), dt); d[1].step(clamp(_dir.y / 45, -1, 1), dt); d[2].step(clamp(_dir.z / 45, -1, 1), dt);
    this.load.step(this.hasVel ? g : 0, dt);
  }

  land(power) { this.height.v -= clamp(power / 14, 0.4, 3.2); }

  /**
   * @param c {pl, state, phase, run, spN, time, rope, zipTarget, turn}
   *        turn = taxa de curva (rad/s) suavizada
   */
  update(dt, c) {
    if (dt <= 0) return;
    const { pl, state } = c;

    // Acrobacia: soltar a teia subindo e rápido alterna mortal, parafuso e mortal invertido.
    if (this.prevState === 'swing' && state === 'air' && pl.vel.y > 4 && pl.speed > 18 && !pl.diving) {
      this.flipT = 0; this.trick = this.tricks++ % 3;
    }
    if (state === 'swing' && this.prevState !== 'swing') this.swings++;
    if (state !== 'air' || pl.diving) this.flipT = 1;
    if (state !== 'air') this.jumpT = 9; else this.jumpT += dt;
    this.prevState = state;
    this._inertia(dt, pl);

    for (const j of this.all) { j.boost = 1; j.zeta = j.zeta0; }
    // No ar e na teia as molas amolecem: membros atrasam e "chicoteiam" em vez de saltar para a pose.
    if (state === 'air' || state === 'swing') {
      for (const l of this.legs) for (const j of [l.hip, l.knee, l.foot]) { j.boost = 0.58; j.zeta = 0.55; }
      for (const a of this.arms) for (const j of [a.sh, a.el, a.hand]) { j.boost = 0.65; j.zeta = 0.55; }
      for (const j of [this.pelvis, this.torso, this.neck]) { j.boost = 0.7; j.zeta = 0.6; }
    }
    let height = 0;
    if (state === 'ground') height = this._ground(c);
    else if (c.climbing) this._climb(c);
    else if (state === 'wall') this._wall(c);
    else if (state === 'swing' || state === 'zip') this._web(c);
    else if (state === 'swim') this._swim(c);
    else this._air(c);

    for (const j of this.all) j.step(dt);
    this.hero.pelvis.position.y = clamp(this.height.step(height, dt), -0.32, 0.12);
    this._flip(dt);
  }

  /** Acrobacia aplicada num grupo acima da pelve: não interfere na orientação física do corpo. */
  _flip(dt) {
    const r = this.hero.spin.rotation;
    if (this.flipT >= 1) {
      // Interrompido no meio: volta suavemente ao neutro pelo caminho curto.
      const k = Math.exp(-14 * dt);
      r.x = Math.atan2(Math.sin(r.x), Math.cos(r.x)) * k;
      r.y = Math.atan2(Math.sin(r.y), Math.cos(r.y)) * k;
      return;
    }
    this.flipT = Math.min(1, this.flipT + dt / 0.8);
    const a = Math.PI * 2 * smoothstep(0, 1, this.flipT);
    r.x = this.trick === 0 ? -a : this.trick === 2 ? a : 0;
    r.y = this.trick === 1 ? a : 0;
    if (this.flipT >= 1) r.set(0, 0, 0);
  }

  _ground({ run, spN, phase, time, turn, pl }) {
    const idle = 1 - run;
    const breath = Math.sin(time * 1.9), shift = Math.sin(time * 0.55);
    const A = 0.5 + 0.55 * spN;
    const s = Math.sin(phase), co = Math.cos(phase);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, sw = i ? -s : s, fwd = i ? -co : co;   // fwd>0: perna indo à frente (balanço)
      const hip = sw * A + 0.16 * spN;
      const knee = -(0.18 + A * 1.45 * Math.max(0, fwd) + 0.22 * Math.max(0, -fwd) * Math.max(0, sw));
      // Parado: peso alterna de uma perna para a outra.
      const rest = 0.06 + 0.07 * Math.max(0, side * shift);
      const hipX = lerp(side < 0 ? 0.12 : -0.07, hip, run), kneeX = lerp(-rest * 2, knee, run);
      const leg = this.legs[i], arm = this.arms[i];
      leg.hip.set(hipX, 0, side * 0.075 * idle);
      leg.knee.set(kneeX);
      leg.foot.set(clamp(-(hipX + kneeX), -0.5, 0.7) * lerp(1, 0.55, run));
      // Braços em contrafase com as pernas.
      arm.sh.set(lerp(0.04 + breath * 0.025, -sw * A * 0.9 - 0.08, run), 0, side * (0.14 * idle + 0.09 * run));
      arm.el.set(lerp(0.3 + breath * 0.04, 1.15 - sw * 0.35, run));
      arm.hand.set(0.1 * idle);
    }
    const lean = 0.06 + 0.34 * spN * run;
    const twist = s * 0.2 * run;
    this.pelvis.set(0, -twist * 0.6, -s * 0.05 * run + shift * 0.035 * idle);
    this.torso.set(-lean + breath * 0.018 * idle, twist * 1.6, -turn * 0.02 - shift * 0.03 * idle);
    // Cabeça estabiliza (compensa o tronco) e olha ao redor quando parado.
    this.neck.set(lean * 0.6 - 0.04, -twist + Math.sin(time * 0.37) * Math.sin(time * 0.91) * 0.6 * idle, 0);
    return breath * 0.006 * idle - 0.085 * run * s * s - 0.01 * idle - Math.min(0.03, pl.hSpeed * 0.002);
  }

  _wall({ phase }) {
    const s = Math.sin(phase), co = Math.cos(phase);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, sw = i ? -s : s, fwd = i ? -co : co;
      const knee = -(0.45 + 1.1 * Math.max(0, fwd));
      this.legs[i].hip.set(0.35 + sw * 0.75, 0, side * 0.16);
      this.legs[i].knee.set(knee);
      this.legs[i].foot.set(0.25);
      this.arms[i].sh.set(1.5 - sw * 0.9, 0, side * 0.45);
      this.arms[i].el.set(0.75 + 0.5 * Math.max(0, sw));
      this.arms[i].hand.set(-0.3);
    }
    this.pelvis.set(0, -s * 0.14, 0);
    this.torso.set(0.04, s * 0.22, 0);
    this.neck.set(-0.45, -s * 0.1, 0);
  }

  /**
   * [2026-12-29] Criado: escalada de aranha — membros abertos, braço e perna opostos alternando — Rafael Brito
   * Referencial do corpo: -Z entra na parede, +Y é a direção do movimento.
   */
  _climb({ pl, phase, time }) {
    const moving = pl.climbMoving ? 1 : 0;
    const breath = Math.sin(time * 1.7);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      // Parado: pose assimétrica (uma mão alta, joelho oposto alto). Andando: ciclo pela distância percorrida.
      const s = lerp(i ? 0.75 : -0.75, Math.sin(phase + (i ? Math.PI : 0)), moving);
      const arm = this.arms[i], leg = this.legs[i];
      arm.sh.set(2.05 + 0.6 * s, 0, side * (0.75 - 0.2 * s));
      arm.el.set(1.05 - 0.65 * s + breath * 0.03);
      arm.hand.set(-0.5);
      leg.hip.set(0.75 - 0.55 * s, -side * 0.5, side * (1.0 - 0.15 * s));
      leg.knee.set(-1.65 + 0.55 * s);
      leg.foot.set(0.2);
    }
    const sway = Math.sin(phase) * moving;
    this.pelvis.set(0, sway * 0.12, sway * 0.1);
    this.torso.set(0.12 + breath * 0.012, -sway * 0.18, -sway * 0.14);
    this.neck.set(0.55, Math.sin(time * 0.45) * 0.5 * (1 - moving), 0);
  }

  _web(c) {
    const { pl, state, time, rope, zipTarget, turn } = c;
    const zip = state === 'zip';
    const hand = rope.hand, free = 1 - hand;      // 0 = esquerda, 1 = direita lança
    const side = free ? 1 : -1;
    // [2026-12-29] Alterado: fase do arco pela posição relativa à âncora (-1 entrando, 0 no fundo, +1 saindo).
    const hs = Math.hypot(pl.vel.x, pl.vel.z);
    const along = hs > 0.5 ? ((pl.pos.x - rope.anchor.x) * pl.vel.x + (pl.pos.z - rope.anchor.z) * pl.vel.z) / hs : 0;
    const p = clamp(along / (0.6 * Math.max(10, rope.len)), -1, 1);
    const entry = smoothstep(0, 1, -p), exit = smoothstep(0, 1, p), bottom = 1 - entry - exit;
    const key = (a, b, d) => a * entry + b * bottom + d * exit;   // mistura os 3 quadros-chave
    const load = clamp(this.load.x, 0, 1.6);
    const [dx, , dz] = this.drag.map((s) => s.x);
    const kick = Math.sin(time * 2.6);
    const style = this.swings % 3;                // 0 = passada, 1 = pernas juntas (carpado), 2 = abertura
    const lead = this.legs[free], trail = this.legs[hand];
    const other = this.arms[free];
    if (zip) {
      for (let i = 0; i < 2; i++) {
        this.legs[i].hip.set(i === free ? 0.75 : -0.45, 0, (i ? 1 : -1) * 0.14);
        this.legs[i].knee.set(i === free ? -1.8 : -0.5);
        this.legs[i].foot.set(-0.6);
      }
    } else {
      const leadHip = key(0.15, 1.05, style === 1 ? 1.7 : 1.5), leadKnee = key(-0.45, -1.85, style === 1 ? -0.15 : -0.35);
      let trailHip = key(-0.75, -0.3, style === 1 ? 1.45 : style === 2 ? -0.35 : 0.65);
      let trailKnee = key(-0.85, -1.65, style === 1 ? -0.3 : style === 2 ? -1.7 : -1.15);
      const split = style === 2 ? 0.45 : 0.14;
      lead.hip.set(leadHip + load * 0.2 + dz * 0.5 + kick * 0.07, 0, side * split - dx * 0.35);
      lead.knee.set(clamp(leadKnee - load * 0.35 - this.drag[1].x * 0.2, -2.3, -0.05));
      lead.foot.set(-0.5);
      trail.hip.set(trailHip + load * 0.15 + dz * 0.7 - kick * 0.09, 0, -side * split - dx * 0.35);
      trail.knee.set(clamp(trailKnee - load * 0.3 + kick * 0.12, -2.3, -0.05));
      trail.foot.set(-0.6);
    }
    // Braço que segura a teia: aponta do OMBRO para a âncora (no espaço do tronco).
    const arm = this.arms[hand], node = this.hero.arms[hand].shoulder;
    node.getWorldPosition(_pos);
    _dir.copy(zip ? zipTarget : rope.anchor).sub(_pos).normalize();
    node.parent.getWorldQuaternion(_inv).invert();
    arm.sh.target.setFromUnitVectors(DOWN, _dir.applyQuaternion(_inv));
    arm.sh.boost = 2.2; arm.sh.zeta = 0.9;        // rígido: a teia sai da mão, não pode atrasar
    arm.el.set(0.08 + load * 0.12); arm.hand.set(0);
    // Braço livre: abre para trás na entrada, recolhe no fundo e lança à frente na saída.
    other.sh.set(zip ? -1.1 : key(-0.9, -0.6, 1.9) + dz * 0.6 + kick * 0.12, 0, side * (zip ? 0.7 : key(1.5, 0.85, 0.6)) - dx * 0.4);
    other.el.set(zip ? 0.25 : key(0.25, 0.7, 1.1));
    other.hand.set(kick * 0.25);
    // Tronco em "chicote": abre o peito na entrada, curva no fundo, arqueia na saída.
    const twist = side * (zip ? 0.08 : key(0.45, 0.15, -0.4));
    this.pelvis.set(zip ? 0 : key(-0.1, -0.05, 0.18) - dz * 0.2, twist * 0.5, -dx * 0.2);
    this.torso.set(zip ? 0 : key(0.22, -0.32, 0.3) - load * 0.08 - dz * 0.25, twist, -turn * 0.06 - side * 0.1 * bottom);
    this.neck.set(zip ? 0.45 : key(0.3, 0.55, -0.1), -twist * 0.7, 0);
  }

  /** [2026-12-29] Criado: crawl nadando e pernada de sustentação boiando — Rafael Brito */
  _swim({ pl, time }) {
    const moving = smoothstep(1, 3.5, pl.vel.length());
    const stroke = time * (3.6 + Math.min(pl.hSpeed, 8) * 0.5);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, ph = stroke + (i ? Math.PI : 0), tread = Math.sin(time * 3.2 + (i ? Math.PI : 0));
      const arm = this.arms[i], leg = this.legs[i];
      // Crawl: o braço vem por cima esticado e volta puxando por baixo do corpo.
      const reach = 1.55 + 1.35 * Math.sin(ph), out = 0.18 + 0.55 * Math.max(0, Math.cos(ph));
      arm.sh.set(lerp(0.5 + tread * 0.25, reach, moving), 0, side * lerp(1.15 + tread * 0.2, out, moving));
      arm.el.set(lerp(0.9, 0.2 + 1.1 * Math.max(0, Math.cos(ph)), moving));
      arm.hand.set(0);
      leg.hip.set(lerp(0.45 + tread * 0.4, Math.sin(time * 9 + (i ? Math.PI : 0)) * 0.34, moving), 0, side * lerp(0.35, 0.08, moving));
      leg.knee.set(lerp(-0.9 - tread * 0.3, -0.25 - 0.2 * Math.max(0, Math.sin(time * 9 + (i ? Math.PI : 0))), moving));
      leg.foot.set(-0.7);
    }
    const roll = Math.sin(stroke) * 0.3 * moving;
    this.pelvis.set(0, roll * 0.5, 0);
    this.torso.set(0, roll, 0);
    this.neck.set(0.75 * moving, -roll * 0.6, 0);
  }

  _air({ pl, time }) {
    const wob = Math.sin(time * 6), up = clamp(-pl.vel.y / 30, 0, 1), rising = smoothstep(-6, 9, pl.vel.y);
    const tuck = this.flipT < 1 && this.trick !== 1 ? Math.sin(Math.PI * this.flipT) : 0;
    const screw = this.flipT < 1 && this.trick === 1 ? Math.sin(Math.PI * this.flipT) : 0;
    // Pulo: 1.º instante estica o corpo (impulso), depois agrupa.
    const push = this.jumpT < 0.45 ? Math.sin(Math.PI * clamp(this.jumpT / 0.45, 0, 1)) : 0;
    const lead = this.jumps % 2;                  // perna que puxa o pulo (alterna)
    const [dx, , dz] = this.drag.map((s) => s.x);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, leg = this.legs[i], arm = this.arms[i];
      const front = i === lead;
      const cyc = Math.sin(time * 4.2 + (i ? Math.PI : 0)), cyc2 = Math.cos(time * 3.3 + (i ? 2 : 0));
      let hip, knee, sh, el, spread;
      if (pl.diving) {
        hip = -0.1 + cyc * 0.09; knee = -0.1 - 0.08 * Math.max(0, cyc); sh = -0.35 + cyc2 * 0.08; el = 0.08; spread = 0.16 + 0.05 * cyc2;
      } else {
        // Caindo: pernas "pedalando" devagar e braços abertos remando; subindo: joelho à frente, braços opostos.
        hip = lerp((front ? 0.55 : -0.25) + cyc * 0.3, front ? 1.25 : -0.3, rising);
        knee = lerp((front ? -0.9 : -0.5) - cyc2 * 0.35, front ? -1.75 : -0.65, rising);
        sh = lerp(0.5 + up * 1.0 + cyc2 * 0.35, front ? -0.8 : 2.3, rising);
        el = lerp(0.6 + cyc * 0.2, front ? 0.9 : 0.45, rising);
        spread = lerp(1.0 + up * 0.4 + cyc * 0.18, front ? 0.7 : 0.35, rising);
        hip = lerp(hip, front ? 1.5 : -0.55, push);
        knee = lerp(knee, front ? -1.9 : -0.12, push);
        sh = lerp(sh, front ? -1.0 : 2.8, push);
        spread = lerp(spread, 0.3, push);
      }
      // Mortal = bola; parafuso = corpo esticado com braços colados.
      hip = lerp(lerp(hip, 1.8, tuck), 0.05, screw);
      knee = lerp(lerp(knee, -2.2, tuck), front ? -0.15 : -0.8, screw);
      leg.hip.set(hip + dz * 0.45, 0, side * lerp(pl.diving ? 0.06 : 0.22, 0.1, Math.max(tuck, screw)) - dx * 0.3);
      leg.knee.set(clamp(knee, -2.3, -0.03));
      leg.foot.set(-0.5);
      arm.sh.set(lerp(lerp(sh, 1.1, tuck), 0.9, screw) + dz * 0.4, 0, side * lerp(lerp(spread, 0.25, tuck), 0.3, screw) - dx * 0.3);
      arm.el.set(lerp(lerp(el, 1.75, tuck), 2.1, screw));
      arm.hand.set(pl.diving ? 0 : cyc2 * 0.25 * side);
    }
    const tw = pl.diving ? 0 : (lead ? -1 : 1) * 0.3 * rising;
    this.pelvis.set(pl.diving ? 0 : push * 0.15, -tw * 0.5 + wob * 0.02, 0);
    this.torso.set(pl.diving ? Math.sin(time * 5) * 0.03 : -lerp(-0.08, 0.22, rising) + push * 0.45 - tuck * 0.65 - dz * 0.2,
      tw, pl.diving ? Math.sin(time * 3.4) * 0.05 : Math.sin(time * 2.3) * 0.08 * (1 - rising));
    this.neck.set(pl.diving ? 1.0 : 0.05 + up * -0.3, -tw * 0.6, 0);
  }
}
