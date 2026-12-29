// [2026-12-17] Criado: controlador do herói — pêndulo com corda inextensível, wall-run, web-zip, mergulho — Rafael Brito
//
// Modelo físico (arcade-realista, passo fixo 120 Hz):
//  - Massa pontual + esfera de colisão (R). Gravidade G.
//  - Teia = restrição de distância UNILATERAL (corda não empurra): se |P-A| > L, projeta P na esfera
//    e remove a componente radial da velocidade. Isso é um pêndulo exato, conserva energia.
//  - "Pump": aceleração ao longo da velocidade durante o balanço (decai perto da vmax). É o cheat de game
//    design que faz o balanço render velocidade crescente em vez de morrer como pêndulo real.
//  - Reel (Shift): encurta a corda conservando momento angular (v_tan *= L_old/L_new) -> ganho de velocidade.
//  - Soltar a teia subindo dá um pequeno bônus de energia (recompensa timing de soltura no ápice).
import * as THREE from 'three';
import { smoothstep, clamp } from './util.js';

export const R = 0.8;               // raio da esfera de colisão
export const FEET = 0.98;           // distância centro->pés do modelo
const G = 26;
const RUN = 9.5, SPRINT = 16;
const WALL_MAX = 3.6, WALL_SPEED = 12.5;
const CLIMB = 2.6, CLIMB_FAST = 5.4;      // m/s médios: escalada normal e com Shift
export const CLIMB_STEP = 0.5;            // m que o corpo avança a cada troca de apoios
/** Fração do passo já percorrida na fase f (0..1): quase parado no engate, rápido no meio da puxada. */
export const climbTravel = (f) => f - Math.sin(2 * Math.PI * f) / (2 * Math.PI);
const V_MAX = 105;
const WATER_LOW = -2.2;            // quem nada passa sob o tabuleiro até esta altura do centro

const V = THREE.Vector3;
const _d = new V(), _n = new V(), _t = new V();

export class Player {
  // [2026-12-29] Alterado: água vem do mapa (isLand/splashY) — o Recife tem rios no meio da área jogável.
  // [2026-12-29] Alterado: `water` = {floorY, waterAt} habilita natação (Recife); sem ele, cair na água reposiciona.
  constructor(collision, halfCity, isLand = (x, z) => Math.abs(x) < halfCity && Math.abs(z) < halfCity, splashY = 0.2, water = null) {
    this.water = water?.waterAt ? water : null; this.clock = 0; this.surface = 0; this.swimming = false;
    this.col = collision;
    this.half = halfCity;
    this.isLand = isLand; this.splashY = splashY;
    this.pos = new V(); this.prev = new V(); this.vel = new V();
    this.state = 'air';
    this.grounded = false; this.coyote = 0; this.airTime = 0;
    this.rope = { active: false, anchor: new V(), nrm: new V(), len: 0, hand: 0, check: 0, t: 0 };
    this.zip = { active: false, t: 0, target: new V() };
    // [2026-12-29] Criado: modo de parede — 'climb' (aranha: parado/qualquer direção) ou 'run' (corrida) — Rafael Brito
    this.wallMode = 'climb'; this.climbDir = new V(0, 1, 0); this.side = 1;
    this.climbPhase = 0; this.climbMoving = false; this.climbSpeed = CLIMB;
    this.wallN = new V(); this.wallTime = 0; this.wallLost = 0; this.wallLock = 0; this.wallContact = false;
    this.diving = false;
    this.speed = 0; this.hSpeed = 0;
    this.events = [];
    this.lastSafe = new V(); this.safeT = 0;
    this.wish = new V(); this.hasWish = false;
    this.impact = 0;
    this.deckAt = water?.deckAt ?? null;          // [2026-12-29] pontes elevadas do Recife
    // [2026-12-29] Criado: atributos por personagem (characters.js) — Rafael Brito
    this.stats = { run: RUN, sprint: SPRINT, jump: 13.5, climb: 1, airJumps: 0, web: true, roll: false };
    this.rolling = false; this.airJumps = 0;
  }

  respawn(p) {
    this.pos.copy(p); this.prev.copy(p); this.vel.set(0, 0, 0);
    this.rope.active = false; this.zip.active = false; this.state = 'air'; this.wallTime = 0; this.rolling = false;
    this.lastSafe.copy(p);
  }

  emit(type, data) { this.events.push({ type, ...data }); }

  /**
   * @param dt   passo fixo
   * @param ctl  {moveX,moveY,swingHeld,swingEdge,zipEdge,jumpEdge,sprint,dive,reel}
   * @param yaw  yaw da câmera (define "frente")
   * @param aim  Aim (alvos de teia/zip)
   */
  step(dt, ctl, yaw, aim) {
    const v = this.vel, p = this.pos, rope = this.rope, zip = this.zip;
    this.prev.copy(p);

    // Direção desejada em espaço-mundo (relativa à câmera).
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const wx = rx * ctl.moveX + fx * ctl.moveY, wz = rz * ctl.moveX + fz * ctl.moveY;
    const wl = Math.hypot(wx, wz);
    this.hasWish = wl > 0.05;
    this.wish.set(wx, 0, wz);

    this.clock += dt;
    this.sprinting = !!ctl.sprint;
    this.swimming = !!this.water && !rope.active && !zip.active && !this.isLand(p.x, p.z)
      && p.y < (this.surface = this.water.waterAt(p.x, p.z, this.clock)) + 0.25;
    this.coyote = this.grounded ? 0.12 : Math.max(0, this.coyote - dt);
    this.wallLock = Math.max(0, this.wallLock - dt);

    // ---------- Entradas discretas ----------
    if (this.stats.roll) this._rollInput(ctl, fx, fz);
    if (this.swimming) this.rolling = false;
    if (ctl.swingEdge && !zip.active) this._attach(aim);
    if (!ctl.swingHeld && rope.active) this._release(false);
    if (ctl.zipEdge && aim.zip.valid) this._startZip(aim);
    if (ctl.jumpEdge) { this.swimming ? this._stroke() : this._jump(); }
    if (ctl.modeEdge) { this.wallMode = this.wallMode === 'climb' ? 'run' : 'climb'; this.emit('mode', { mode: this.wallMode }); }

    // ---------- Wall-run: entrada ----------
    // [2026-12-29] Alterado: escalando, basta empurrar contra a parede — ou bater nela no ar (gruda como aranha).
    if (this.state !== 'wall' && this.wallContact && !rope.active && !zip.active && this.wallLock <= 0 && !ctl.dive && !this.rolling) {
      const into = wl > 0.1 ? (wx * -this.wallN.x + wz * -this.wallN.z) / wl : 0;
      const enter = this.wallMode === 'climb'
        ? into > 0.45 || (!this.grounded && this.airTime > 0.15)
        : this.wallTime < WALL_MAX && ctl.moveY > 0.3 && into > 0.45 && (this.hSpeed > 4 || !this.grounded || ctl.sprint);
      if (enter) {
        this.state = 'wall'; this.wallLost = 0; this.climbDir.set(0, 1, 0);
        if (this.wallMode === 'climb') v.set(0, 0, 0);
        this.emit('wallStart', {});
      }
    }

    // ---------- Dinâmica por estado ----------
    this.diving = false;
    if (zip.active) {
      zip.t += dt;
      _d.copy(zip.target).sub(p);
      const dist = _d.length();
      if (dist < 3.5 || zip.t > 1.6) {
        this._endZip(dist);
      } else {
        const sp = 26 + 70 * smoothstep(0, 0.3, zip.t);
        _d.multiplyScalar(sp / dist);
        v.lerp(_d, 1 - Math.exp(-18 * dt));
      }
    } else if (this.state === 'wall') {
      if (this.wallMode === 'climb') this._climbStep(dt, ctl, yaw);
      else this._wallStep(dt, ctl, wx, wz, wl);
    } else if (this.swimming) {
      this._swimStep(dt, ctl, wx, wz, wl);
    } else if (this.rolling) {
      this._rollStep(dt, wx, wz, wl);
    } else {
      v.y -= G * dt;
      if (this.grounded && !rope.active) this._groundMove(dt, ctl, wx, wz, wl);
      else if (!rope.active) {
        // Controle aéreo: direciona sem permitir ganhar velocidade infinita.
        if (wl > 0.05) {
          const before = Math.hypot(v.x, v.z);
          v.x += wx * 15 * dt; v.z += wz * 15 * dt;
          const after = Math.hypot(v.x, v.z), cap = Math.max(before, 15);
          if (after > cap) { v.x *= cap / after; v.z *= cap / after; }
        }
        if (ctl.dive) {
          this.diving = true;
          v.y -= 42 * dt;
          const h = Math.hypot(v.x, v.z);
          if (h > 1 && h < 45) { v.x += (v.x / h) * 9 * dt; v.z += (v.z / h) * 9 * dt; }
          if (v.y < -95) v.y = -95;
        }
      } else {
        this._ropeForces(dt, ctl, wx, wz, wl);
      }
    }

    // Limite de velocidade global (evita explosões numéricas).
    const sp = v.length();
    if (sp > V_MAX) v.multiplyScalar(V_MAX / sp);

    // ---------- Integração ----------
    p.addScaledVector(v, dt);

    // Restrição da corda (posição + velocidade).
    if (rope.active) {
      _d.copy(p).sub(rope.anchor);
      const dist = _d.length();
      if (dist > rope.len) {
        _d.multiplyScalar(1 / dist);
        p.copy(rope.anchor).addScaledVector(_d, rope.len);
        const vn = v.dot(_d);
        if (vn > 0) v.addScaledVector(_d, -vn);
      }
      // Linha de visada: se algo cortar a teia, ela solta.
      rope.check -= dt;
      if (rope.check <= 0) {
        rope.check = 0.1;
        _d.copy(rope.anchor).sub(p);
        const L = _d.length();
        _d.multiplyScalar(1 / L);
        if (this.col.raycast(p.x, p.y, p.z, _d.x, _d.y, _d.z, L - 1.5, aim.hit)) this._release(false);
      }
    }

    // ---------- Colisão ----------
    const wasGrounded = this.grounded;
    const preVy = v.y;
    this.grounded = false; this.wallContact = false; this.impact = 0;
    let inCity = this.isLand(p.x, p.z);
    if (this.water && inCity && p.y < -0.2 && !this.isLand(this.prev.x, this.prev.z)) {
      p.x = this.prev.x; p.z = this.prev.z; v.x *= 0.2; v.z *= 0.2; inCity = false;
      this._waterBounds(); inCity = this.isLand(p.x, p.z);
    }
    if (p.y < R) {
      if (inCity) {
        p.y = R; if (v.y < 0) v.y = 0; this.grounded = true;
      } else if (this.water) {
        this._waterBounds();
      } else if (p.y < this.splashY) {
        this.emit('splash', {});
        this.respawn(this.lastSafe.clone().add(new V(0, 4, 0)));
        return;
      }
    }
    if (this.deckAt) this._deck(wasGrounded);
    const cnt = this.col.collideSphere(p, R);
    for (let i = 0; i < cnt; i++) {
      const c = this.col.contacts[i];
      const vn = v.x * c.nx + v.y * c.ny + v.z * c.nz;
      if (vn < 0) {
        v.x -= c.nx * vn; v.y -= c.ny * vn; v.z -= c.nz * vn;
        if (c.ny < 0.6) this.impact = Math.max(this.impact, -vn);
        if (this.rolling && c.ny < 0.45) { v.x -= c.nx * vn * 0.75; v.z -= c.nz * vn * 0.75; }   // rolando, ricocheteia
      }
      if (c.ny > 0.6) this.grounded = true;
      else if (Math.abs(c.ny) < 0.45) {
        this.wallContact = true;
        this.wallN.set(c.nx, 0, c.nz).normalize();
      }
    }
    if (this.impact > 20 && this.state !== 'wall') this.emit('impact', { power: this.impact });

    if (this.wallContact) this.wallLost = 0; else this.wallLost += dt;

    // ---------- Transições de estado ----------
    if (this.grounded) {
      if (!wasGrounded && this.airTime > 0.25) this.emit('land', { speed: -preVy, hSpeed: Math.hypot(v.x, v.z) });
      this.airTime = 0; this.wallTime = 0;
      // Ao começar a escalada a partir do chão ainda há contato com o piso por 1 passo: não cancela o wall-run.
      // Escalando, só volta ao chão quem DESCE (parado junto ao pé da parede continua agarrado).
      if (this.state === 'wall' && (this.wallMode === 'climb' ? this.climbDir.y < -0.5 && this.climbMoving : v.y <= 0.5)) { this.state = 'ground'; this.wallLock = 0.4; }
    } else this.airTime += dt;

    if (rope.active) this.state = 'swing';
    else if (zip.active) this.state = 'zip';
    else if (this.state === 'wall') { /* mantido por _wallStep */ }
    else if (this.water && !this.isLand(p.x, p.z) && p.y < this.water.waterAt(p.x, p.z, this.clock) + 0.25) {
      if (this.state !== 'swim') this.emit('splash', { power: Math.abs(preVy) });
      this.state = 'swim'; this.airTime = 0; this.wallTime = 0;
    }
    else this.state = this.grounded ? 'ground' : 'air';

    if (this.grounded || this.state === 'wall' || this.state === 'swim') this.airJumps = this.stats.airJumps;

    this.hSpeed = Math.hypot(v.x, v.z);
    this.speed = v.length();

    // Último ponto seguro (p/ respawn ao cair na água).
    this.safeT -= dt;
    if (this.grounded && (inCity || this.deckAt?.(p.x, p.z) != null) && this.safeT <= 0 && Math.abs(p.x) < this.half - 40 && Math.abs(p.z) < this.half - 40) {
      this.lastSafe.copy(p); this.safeT = 0.5;
    }
    if (p.y < -30 || Math.abs(p.x) > this.half + 500 || Math.abs(p.z) > this.half + 500) this.respawn(this.lastSafe.clone().add(new V(0, 4, 0)));

    ctl.swingEdge = ctl.zipEdge = ctl.jumpEdge = ctl.modeEdge = false;
  }

  /**
   * [2026-12-29] Criado: tabuleiro de ponte é piso por cima e teto por baixo — Rafael Brito
   * A rampa é seguida nos dois sentidos; quem vem pela lateral baixa esbarra em vez de atravessar.
   */
  _deck(wasGrounded) {
    const p = this.pos, v = this.vel, deck = this.deckAt(p.x, p.z);
    if (deck === null) return;
    const before = this.deckAt(this.prev.x, this.prev.z) ?? deck;
    const top = deck + R;
    if (this.prev.y >= before + R - 0.75) {                     // veio por cima
      const follow = wasGrounded && v.y <= 0.1 && p.y - top < 0.45;   // descendo a rampa sem "quicar"
      if (p.y < top || follow) { p.y = top; if (v.y < 0) v.y = 0; this.grounded = true; }
      return;
    }
    const under = deck - 0.7 - R;                               // veio por baixo: o tabuleiro é teto
    if (p.y <= under) return;
    const lowest = this.isLand(p.x, p.z) ? R : WATER_LOW;
    if (under >= lowest) { p.y = under; if (v.y > 0) v.y = 0; }
    else { p.x = this.prev.x; p.z = this.prev.z; v.x *= 0.2; v.z *= 0.2; }
  }

  // ---------- Natação ----------
  /**
   * [2026-12-29] Criado: empuxo proporcional à submersão, arrasto viscoso e propulsão por braçada — Rafael Brito
   * Equilíbrio com cabeça e ombros fora d'água (centro 8 cm abaixo da superfície).
   */
  _swimStep(dt, ctl, wx, wz, wl) {
    const v = this.vel, p = this.pos;
    const lift = clamp((this.surface - 0.08 - p.y) * 1.8 + 1, 0, 1.4);      // 1 = empuxo igual ao peso
    v.y += G * (lift - 1) * dt;
    if (ctl.dive) v.y -= 20 * dt;
    if (wl > 0.05) { const a = ctl.sprint ? 24 : 13; v.x += wx * a * dt; v.z += wz * a * dt; }
    const sp = v.length(), drag = Math.exp(-(1.8 + 0.14 * sp) * dt);        // água: freia mais quanto mais rápido
    v.multiplyScalar(drag);
    if (p.y < this.water.floorY + R) { p.y = this.water.floorY + R; if (v.y < 0) v.y = 0; }
  }

  /** Espaço na água: na superfície salta para fora; submerso, impulsiona para cima. */
  _stroke() {
    const v = this.vel;
    if (this.surface - this.pos.y < 0.9) { v.y = 12.5; v.x += this.wish.x * 3; v.z += this.wish.z * 3; this.pos.y = this.surface + 0.3; this.swimming = false; this.emit('splash', { power: 8 }); }
    else v.y += 7;
  }

  /** Cais e margens: debaixo do nível do chão não se atravessa para terra; empurrando contra a borda, sobe. */
  _waterBounds() {
    const p = this.pos, v = this.vel;
    if (!this.isLand(this.prev.x, this.prev.z) && this.hasWish && this.pos.y > this.surfaceAt() - 0.9) {
      const l = Math.hypot(this.wish.x, this.wish.z);
      if (this.isLand(p.x + (this.wish.x / l) * 1.2, p.z + (this.wish.z / l) * 1.2)) {
        p.x += (this.wish.x / l) * 1.2; p.z += (this.wish.z / l) * 1.2; p.y = R + 0.1;
        v.set((this.wish.x / l) * 5, 6, (this.wish.z / l) * 5); this.emit('vault', {});
      }
    }
  }

  surfaceAt() { return this.water.waterAt(this.pos.x, this.pos.z, this.clock); }

  // ---------- Movimento no chão ----------
  _groundMove(dt, ctl, wx, wz, wl) {
    const v = this.vel;
    const max = ctl.sprint ? this.stats.sprint : this.stats.run;
    const sp = Math.hypot(v.x, v.z);
    if (wl > 0.05) {
      const tx = (wx / wl) * max * Math.min(1, wl), tz = (wz / wl) * max * Math.min(1, wl);
      if (sp <= max * 1.05) {
        // Acelera até a velocidade-alvo (rápido: resposta de jogo de ação).
        const dx = tx - v.x, dz = tz - v.z, dl = Math.hypot(dx, dz), a = 75 * dt;
        if (dl <= a) { v.x = tx; v.z = tz; } else { v.x += (dx / dl) * a; v.z += (dz / dl) * a; }
      } else {
        // Acima do máximo (momentum de aterrissagem): conserva direção suave + atrito.
        const k = 1 - Math.exp(-5 * dt);
        v.x += ((wx / wl) * sp - v.x) * k; v.z += ((wz / wl) * sp - v.z) * k;
        const f = Math.exp(-3 * dt); v.x *= f; v.z *= f;
      }
    } else {
      const f = Math.exp(-(sp > max ? 3 : 14) * dt); v.x *= f; v.z *= f;
    }
  }

  // ---------- Forças com a teia ----------
  _ropeForces(dt, ctl, wx, wz, wl) {
    const v = this.vel, rope = this.rope;
    rope.t += dt;
    // [2026-12-29] Teia na pipa: recolhe sozinha até o fundo do arco ficar acima do chão (senão arrastava na praça).
    if (rope.kite && rope.anchor.y - rope.len < 6) rope.len = Math.max(12, rope.len - 16 * dt);
    const sp = v.length();
    if (sp > 3) {
      const boost = 9 * (1 - smoothstep(50, 80, sp));
      v.addScaledVector(v, (boost * dt) / sp);
    }
    if (wl > 0.05) { v.x += wx * 11 * dt; v.z += wz * 11 * dt; }
    if (ctl.reel) {
      const oldL = rope.len, newL = Math.max(9, oldL - 20 * dt);
      if (newL < oldL) {
        _d.copy(this.pos).sub(rope.anchor).normalize();
        const vn = v.dot(_d);
        _t.copy(v).addScaledVector(_d, -vn).multiplyScalar(oldL / newL);   // conserva momento angular
        v.copy(_t).addScaledVector(_d, vn);
        rope.len = newL;
      }
    }
  }

  // ---------- Wall-run ----------
  _wallStep(dt, ctl, wx, wz, wl) {
    const v = this.vel, n = this.wallN;
    const into = wl > 0.05 ? (wx * -n.x + wz * -n.z) / wl : 0;
    this.wallTime += dt;
    if (this.wallLost > 0.12) {
      // Perdeu a parede = chegou no topo: salto de "vault" para cima do telhado.
      v.set(-n.x * 8, 11, -n.z * 8);
      this.state = 'air'; this.wallLock = 0.5; this.emit('vault', {});
      return;
    }
    if (ctl.moveY < 0.1 || into < 0.1 || this.wallTime > WALL_MAX) {
      this.state = 'air'; this.wallLock = 0.35; this.vel.addScaledVector(n, 2);
      return;
    }
    // Tangente da parede (sentido do input lateral).
    _t.set(-n.z, 0, n.x);
    const lat = (wx * _t.x + wz * _t.z) * 0.9;
    const tx = _t.x * lat * 6 - n.x * 3, tz = _t.z * lat * 6 - n.z * 3;
    const k = 1 - Math.exp(-12 * dt);
    v.x += (tx - v.x) * k; v.z += (tz - v.z) * k;
    v.y += (WALL_SPEED * (ctl.sprint ? 1.25 : 1) - v.y) * k;
  }

  // ---------- Escalada ----------
  /**
   * [2026-12-29] Criado: locomoção livre no plano da parede, sem gravidade nem limite de tempo.
   * [2026-12-29] Alterado: velocidade em PUXADAS presa ao ciclo dos membros (antes deslizava contínuo) — Rafael Brito
   */
  _climbStep(dt, ctl, yaw) {
    const v = this.vel, n = this.wallN, p = this.pos;
    if (ctl.dive) { this.state = 'air'; this.wallLock = 0.4; v.addScaledVector(n, 3); return; }   // solta
    // Tangente lateral orientada para a "direita" da câmera (mantém o sentido quando a câmera fica de lado).
    _t.set(-n.z, 0, n.x);
    const d = _t.x * Math.cos(yaw) - _t.z * Math.sin(yaw);
    // O sentido só é reavaliado sem comando lateral: segurando a tecla, ele dá a volta no prédio sem inverter.
    if (Math.abs(ctl.moveX) < 0.1 && Math.abs(d) > 0.25) this.side = Math.sign(d);
    _t.multiplyScalar(this.side);
    // Sem comando, o passo em andamento termina (o membro no ar não fica pendurado).
    const mag = Math.min(1, Math.hypot(ctl.moveX, ctl.moveY));
    const frac = this.climbPhase - Math.floor(this.climbPhase);
    this.climbMoving = mag > 0.15;
    let side = 0, up = 0;
    if (this.climbMoving) {
      this.climbSpeed = (ctl.sprint ? CLIMB_FAST : CLIMB) * this.stats.climb * mag;
      this.climbDir.set(_t.x * ctl.moveX, ctl.moveY, _t.z * ctl.moveX).normalize();
      side = (ctl.moveX / mag) * this.climbSpeed; up = (ctl.moveY / mag) * this.climbSpeed;
    } else if (frac > 0.02) {
      const l = this.climbDir.dot(_t);
      side = l * this.climbSpeed; up = this.climbDir.y * this.climbSpeed;
    }
    let pulse = 0;
    if (side || up) {
      let next = this.climbPhase + (this.climbSpeed * dt) / CLIMB_STEP;
      if (!this.climbMoving) next = Math.min(next, Math.floor(this.climbPhase) + 1);
      this.climbPhase = next;
      pulse = 1 - Math.cos(2 * Math.PI * (next - Math.floor(next)));
    }

    if (this.wallLost > 0.08) {
      // Acabou a parede. Indo de lado: contorna a quina. Subindo: passa por cima do parapeito.
      if (Math.abs(side) > Math.abs(up)) {
        // Leque de sondas entre "para dentro" e "para trás": a outra face da quina está nesse quadrante.
        const s = Math.sign(side), hit = this._hit ?? (this._hit = {});
        for (const a of [0.5, 0.85, 1.15, 1.45, 1.75]) {
          const dx = -n.x * Math.cos(a) - _t.x * s * Math.sin(a), dz = -n.z * Math.cos(a) - _t.z * s * Math.sin(a);
          if (!this.col.raycast(p.x, p.y, p.z, dx, 0, dz, R + 2.5, hit) || Math.abs(hit.ny) > 0.45) continue;
          n.set(hit.nx, 0, hit.nz).normalize();
          p.set(hit.x + n.x * (R - 0.05), p.y, hit.z + n.z * (R - 0.05));
          v.set(0, 0, 0); this.wallLost = 0;
          return;
        }
      }
      if (up > 0.5) { v.set(-n.x * 5, 9, -n.z * 5); this.emit('vault', {}); } else v.set(0, 0, 0);
      this.state = 'air'; this.wallLock = 0.45;
      return;
    }
    // Sem suavização: a velocidade É a puxada. O termo -n mantém o contato com a parede.
    v.x = _t.x * side * pulse - n.x * 2.5; v.z = _t.z * side * pulse - n.z * 2.5;
    v.y = up * pulse;
  }

  // ---------- Rolar ----------
  /**
   * [2026-12-29] Criado: E/RT (ou Q/LT) dispara o rolamento e encerra; Ctrl correndo também enrola — Rafael Brito
   * Sai na direção do comando, do movimento ou da câmera.
   */
  _rollInput(ctl, fx, fz) {
    const v = this.vel, hs = Math.hypot(v.x, v.z);
    const toggle = ctl.swingEdge || ctl.zipEdge;
    if (this.rolling) { if (toggle) this.rolling = false; return; }
    if (this.swimming || this.state === 'wall' || !(toggle || (ctl.dive && this.grounded && hs > 4))) return;
    let dx = fx, dz = fz;
    if (this.hasWish) { dx = this.wish.x; dz = this.wish.z; } else if (hs > 1) { dx = v.x; dz = v.z; }
    const l = Math.hypot(dx, dz) || 1, speed = clamp(hs * 1.3, 46, 60);
    v.x = (dx / l) * speed; v.z = (dz / l) * speed;
    this.rolling = true;
    this.emit('roll', {});
  }

  /** Pouco atrito (percorre longas distâncias); o comando só faz curva, sem frear. */
  _rollStep(dt, wx, wz, wl) {
    const v = this.vel;
    v.y -= G * dt;
    let speed = Math.hypot(v.x, v.z), angle = Math.atan2(v.z, v.x);
    if (wl > 0.05) {
      const d = Math.atan2(Math.sin(Math.atan2(wz, wx) - angle), Math.cos(Math.atan2(wz, wx) - angle));
      angle += clamp(d, -2.2 * dt, 2.2 * dt);
    }
    if (this.grounded) speed *= Math.exp(-0.15 * dt);
    v.x = Math.cos(angle) * speed; v.z = Math.sin(angle) * speed;
    if (speed < 10) this.rolling = false;
  }

  // ---------- Ações ----------
  _attach(aim) {
    if (!this.stats.web) return;
    const t = aim.swing;
    if (!t.valid) { this.emit('whiff', {}); return; }
    const rope = this.rope, v = this.vel;
    rope.active = true; rope.anchor.set(t.x, t.y, t.z); rope.nrm.set(t.nx, t.ny, t.nz);
    rope.len = Math.max(10, this.pos.distanceTo(rope.anchor)); rope.check = 0.15; rope.t = 0;
    rope.hand = 1 - rope.hand; rope.kite = !!t.kite;
    // Puxão inicial: sai do chão / ganha tração mesmo parado.
    _d.copy(rope.anchor).sub(this.pos).normalize();
    const along = v.dot(_d);
    if (along < 14) v.addScaledVector(_d, 14 - along);
    this.grounded = false; this.coyote = 0;
    if (this.state === 'wall') { this.state = 'air'; this.wallLock = 0.3; }
    this.emit('attach', { point: rope.anchor.clone(), normal: rope.nrm.clone(), hand: rope.hand, kite: !!t.kite });
  }

  _release(jump) {
    const rope = this.rope, v = this.vel;
    if (!rope.active) return;
    rope.active = false;
    if (v.y > 0) { v.multiplyScalar(1.05); v.y += 2.5; }       // bônus de soltura no ápice
    if (jump) { v.y += 9; v.x += this.wish.x * 3; v.z += this.wish.z * 3; }
    this.emit('release', { jump });
  }

  _startZip(aim) {
    if (!this.stats.web) return;
    const z = this.zip, a = aim.zip;
    if (this.rope.active) this._release(false);
    z.active = true; z.t = 0;
    z.target.set(a.x + a.nx * (R + 0.4), a.y + a.ny * (R + 0.4), a.z + a.nz * (R + 0.4));
    if (this.state === 'wall') { this.state = 'air'; this.wallLock = 0.3; }
    this.rope.hand = 1 - this.rope.hand;
    this.emit('zip', { point: new V(a.x, a.y, a.z), normal: new V(a.nx, a.ny, a.nz), hand: this.rope.hand });
  }

  _endZip(dist) {
    const v = this.vel, z = this.zip;
    z.active = false;
    const sp = Math.min(v.length(), 60);
    if (sp > 0.1) v.setLength(sp * 0.5);
    v.y += 15;
    this.grounded = false;
    this.emit('zipEnd', {});
  }

  _jump() {
    const v = this.vel;
    if (this.rope.active) { this._release(true); return; }
    if (this.state === 'wall') {
      const n = this.wallN;
      v.set(n.x * 11 + this.wish.x * 3, 15, n.z * 11 + this.wish.z * 3);
      this.state = 'air'; this.wallLock = 0.35; this.wallTime = Math.max(0, this.wallTime - 1);
      this.emit('jump', { wall: true });
      return;
    }
    if (this.grounded || this.coyote > 0) {
      v.y = this.stats.jump + Math.min(this.hSpeed * 0.12, 3.5);
      this.grounded = false; this.coyote = 0;
      this.emit('jump', { wall: false });
    } else if (this.airJumps > 0) {                       // pulo duplo
      this.airJumps--;
      v.y = this.stats.jump * 0.9;
      v.x += this.wish.x * 4; v.z += this.wish.z * 4;
      this.emit('jump', { wall: false });
    }
  }
}
