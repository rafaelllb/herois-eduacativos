// [2026-12-17] Criado: câmera 3ª pessoa com spring-arm, colisão, FOV dinâmico, roll e trauma-shake — Rafael Brito
// Princípios de game feel aplicados:
//  - Posição com lag amortecido (a câmera "arrasta" em alta velocidade -> sensação de aceleração).
//  - FOV cresce com a velocidade (68° -> ~100°) = principal indicador visual de speed.
//  - Roll proporcional à velocidade lateral (banking) ao curvar no balanço.
//  - Recentralização automática do yaw na direção do movimento quando o jogador não mexe o mouse.
//  - Shake por "trauma" (quadrático) em impactos/aterrissagens fortes.
import * as THREE from 'three';
import { clamp, damp, smoothstep, lerp } from './util.js';

export class CameraRig {
  constructor(camera, collision) {
    this.cam = camera; this.col = collision;
    this.yaw = 0; this.pitch = -0.12; this.roll = 0;
    this.pos = new THREE.Vector3(); this.initialized = false;
    this.fov = 68; this.dist = 8.5;
    this.extra = 0;                 // [2026-12-29] recuo adicional (câmera compartilhada do co-op)
    this.trauma = 0; this.t = 0;
    this.fwd = new THREE.Vector3(0, 0, -1);
    this.hit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
    this._e = new THREE.Euler(0, 0, 0, 'YXZ'); this._p = new THREE.Vector3(); this._d = new THREE.Vector3(); this._r = new THREE.Vector3();
  }

  shake(a) { this.trauma = Math.min(1, this.trauma + a); }

  update(dt, pl, alpha, look, idleLook, sensitivity) {
    this.t += dt;
    this.yaw -= look.x * sensitivity;
    this.pitch = clamp(this.pitch - look.y * sensitivity, -1.25, 1.35);

    // [2026-12-29] Alterado: o personagem pode trazer o próprio enquadramento (stats.cam) — Rafael Brito
    const own = pl.stats?.cam;
    const pivot = this._p.copy(pl.prev).lerp(pl.pos, alpha); pivot.y += own?.lift ?? 0.9;
    const sp = pl.speed, hs = pl.hSpeed;

    // Recentralização suave do yaw (só em movimento rápido e sem input de mouse).
    if (hs > (own ? 6 : 11) && idleLook > (own ? 0.35 : 0.9) && pl.state !== 'wall') {
      const target = Math.atan2(-pl.vel.x, -pl.vel.z);
      let d = target - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      // Vindo na direção da câmera (tecla para trás) ela não gira: senão o comando entraria em círculo.
      if (!own || Math.abs(d) < 2.4) this.yaw += d * (1 - Math.exp(-dt * (own ? own.follow * smoothstep(6, 20, hs) : 1.3 * smoothstep(11, 30, hs))));
    }

    // [2026-12-29] Na parede, sem input de câmera, vira de frente para ela (os controles ficam intuitivos).
    if (pl.state === 'wall' && pl.wallN && idleLook > 0.7) {
      let d = Math.atan2(pl.wallN.x, pl.wallN.z) - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (1 - Math.exp(-dt * 1.6));
    }

    const speedK = smoothstep(8, 75, sp);
    this.dist = damp(this.dist, (pl.state === 'swim' ? 6 : own?.dist ?? 8) + speedK * (own?.stretch ?? 4.5) + (pl.state === 'wall' ? 1 : 0) + this.extra, 4, dt);
    const targetFov = 68 + 34 * speedK + (pl.diving ? 8 : 0) + (pl.state === 'zip' ? 10 : 0);
    this.fov = damp(this.fov, targetFov, 3.2, dt);

    const cp = Math.cos(this.pitch);
    this.fwd.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    const right = this._r.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    const desired = this._d.copy(pivot).addScaledVector(this.fwd, -this.dist).addScaledVector(right, own?.side ?? 0.9);
    desired.y += 0.35;
    if (!this.initialized) { this.pos.copy(desired); this.initialized = true; }
    // Lag maior no eixo da velocidade, menor lateralmente.
    const lam = lerp(14, 7, speedK);
    // Personagem próprio: a câmera é levada junto com a velocidade, sem ficar para trás na disparada.
    if (own) this.pos.addScaledVector(pl.vel, dt * own.carry);
    this.pos.x = damp(this.pos.x, desired.x, lam, dt);
    this.pos.y = damp(this.pos.y, desired.y, lam, dt);
    this.pos.z = damp(this.pos.z, desired.z, lam, dt);

    // Colisão do spring-arm: raio do pivô até a câmera.
    const dx = this.pos.x - pivot.x, dy = this.pos.y - pivot.y, dz = this.pos.z - pivot.z;
    const L = Math.hypot(dx, dy, dz);
    if (L > 0.01 && this.col.raycast(pivot.x, pivot.y, pivot.z, dx / L, dy / L, dz / L, L + 0.4, this.hit)) {
      const t = Math.max(2.2, this.hit.t - 0.45);
      this.pos.set(pivot.x + (dx / L) * t, pivot.y + (dy / L) * t, pivot.z + (dz / L) * t);
    }
    // [2026-12-29] Alterado: nadando, a câmera pode mergulhar junto.
    const minY = pl.state === 'swim' ? -10.3 : 0.6;
    if (this.pos.y < minY) this.pos.y = minY;

    // Banking pela velocidade lateral relativa à câmera.
    const lat = pl.vel.x * right.x + pl.vel.z * right.z;
    this.roll = damp(this.roll, clamp(-lat * 0.0035, -0.13, 0.13) * (pl.state === 'swing' ? 1.4 : 0.6), 3, dt);

    // Shake
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const sh = this.trauma * this.trauma;
    const n1 = Math.sin(this.t * 47.0) * sh * 0.025, n2 = Math.sin(this.t * 61.3 + 1.7) * sh * 0.025;
    // Vibração sutil em velocidade extrema.
    const vib = smoothstep(55, 95, sp) * 0.0025;

    const cam = this.cam;
    cam.position.copy(this.pos);
    this._e.set(this.pitch + n1 + Math.sin(this.t * 53) * vib, this.yaw + n2 + Math.cos(this.t * 49) * vib, this.roll);
    cam.quaternion.setFromEuler(this._e);
    cam.fov = this.fov; cam.updateProjectionMatrix();
  }
}
