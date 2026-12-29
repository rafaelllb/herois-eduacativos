// [2026-12-17] Criado: seleção de âncora da teia (mira manual + assistência por cone de raios) — Rafael Brito
// Decisão de game design: o que separa "balançar de verdade" de um pêndulo frustrante é a ÂNCORA.
//  1) Se o jogador aponta a mira (centro da tela) p/ um prédio acima dele, essa é a âncora (controle total).
//  2) Senão, varre um leque de 25 raios à frente/acima e pontua pela elevação ideal (~45°), distância (~75 m),
//     alinhamento com a direção de movimento e altura ganha. Resultado = sempre há uma boa teia disponível.
// A mesma predição é desenhada no HUD (retículo), então o jogador VÊ onde a teia vai grudar.

const ELEV = [26, 36, 46, 56, 66];
const AZIM = [-30, -15, 0, 15, 30];
const D2R = Math.PI / 180;

export class Aim {
  constructor(collision) {
    this.col = collision;
    this.hit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
    this.swing = { valid: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, dist: 0, manual: false };
    this.zip = { valid: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, dist: 0 };
  }

  /**
   * @param pos  posição do jogador; vel velocidade; camPos/camDir câmera (dir normalizada)
   */
  update(pos, vel, camPos, camDir) {
    const col = this.col, h = this.hit, sw = this.swing, zp = this.zip;
    sw.valid = false; zp.valid = false;

    // Direção "para frente" horizontal: mistura câmera e velocidade (a teia acompanha o momentum).
    let fx = camDir.x, fz = camDir.z;
    let l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
    const sp = Math.hypot(vel.x, vel.z);
    if (sp > 10) {
      const k = Math.min(0.55, sp / 80);
      fx = fx * (1 - k) + (vel.x / sp) * k; fz = fz * (1 - k) + (vel.z / sp) * k;
      l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
    }

    // 1) Mira manual: raio do centro da câmera.
    let manual = false;
    if (col.raycast(camPos.x, camPos.y, camPos.z, camDir.x, camDir.y, camDir.z, 260, h)) {
      const dx = h.x - pos.x, dy = h.y - pos.y, dz = h.z - pos.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > 14 && d < 200 && dy > 5 && h.ny < 0.5) {
        manual = true;
        this._set(sw, h, d); sw.manual = true;
      }
      if (d > 8 && d < 230 && h.y > 1.5) this._set(zp, h, d); // zip aceita qualquer superfície (inclui topos)
    }

    // 2) Assistência por leque.
    if (!manual) {
      let best = -1e9;
      for (const e of ELEV) {
        const ce = Math.cos(e * D2R), se = Math.sin(e * D2R);
        for (const a of AZIM) {
          const ca = Math.cos(a * D2R), sa = Math.sin(a * D2R);
          const dx = (fx * ca + fz * sa) * ce, dz = (-fx * sa + fz * ca) * ce, dy = se;
          if (!col.raycast(pos.x, pos.y + 0.5, pos.z, dx, dy, dz, 175, h)) continue;
          const dyH = h.y - pos.y;
          if (h.t < 18 || dyH < 10 || h.ny > 0.5) continue;
          const score = -0.9 * Math.abs(e - 46) - 0.35 * Math.abs(a) - 0.12 * Math.abs(h.t - 75)
            + Math.min(dyH, 70) * 0.12 - (h.t < 28 ? 15 : 0);
          if (score > best) { best = score; this._set(sw, h, h.t); sw.manual = false; }
        }
      }
    }
    // [2026-12-29] Criado: no Recife há muito casario baixo — sem prédio ao alcance, a teia prende numa PIPA.
    if (!sw.valid && this.kites) {
      sw.valid = true; sw.manual = false; sw.kite = true;
      sw.x = pos.x + fx * 20; sw.y = Math.max(pos.y + 34, 38); sw.z = pos.z + fz * 20;
      sw.nx = 0; sw.ny = -1; sw.nz = 0; sw.dist = Math.hypot(20, sw.y - pos.y);
    }
    if (!zp.valid && sw.valid) { Object.assign(zp, sw); }
  }

  _set(o, h, d) {
    o.valid = true; o.kite = false; o.x = h.x; o.y = h.y; o.z = h.z; o.nx = h.nx; o.ny = h.ny; o.nz = h.nz; o.dist = d;
  }
}
