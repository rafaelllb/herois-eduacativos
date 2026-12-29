// [2026-12-29] Alterado: caixas podem ser GIRADAS em Y (prédios do Recife seguem o contorno real) — Rafael Brito
//  - As consultas levam o ponto/raio para o referencial da caixa e devolvem a normal ao mundo.
// [2026-12-29] Alterado: caixas com CANTOS VERTICAIS ARREDONDADOS (raio por caixa) p/ a cidade futurista — Rafael Brito
//  - r = 0: caixa comum · r = meia-largura: cilindro/cápsula. A mesma forma é desenhada em city.js.
//  - Removido o conceito "normal sempre alinhada aos eixos": nas curvas a normal é radial (wall-run acompanha).
// [2026-12-17] Criado: grade espacial uniforme (XZ) de AABBs + raycast DDA + colisão esfera-AABB — Rafael Brito
// Decisão: prédios são caixas alinhadas aos eixos -> colisão analítica exata, sem engine de física externa.
// Uma grade 2D (altura é irrelevante p/ indexar) com DDA (Amanatides-Woo) mantém raycasts em ~microssegundos,
// o que permite lançar ~30 raios/frame só para a mira assistida.

export const CELL = 16;   // [2026-12-29] Alterado: 32 -> 16; o Recife tem muito mais caixas por quarteirão

export class CityCollision {
  /**
   * @param {Float32Array} boxes  [minx,miny,minz,maxx,maxy,maxz] * n
   * @param {number} half         meia-extensão da grade (cidade vai de -half a +half)
   * @param {Float32Array} [radii]  raio dos cantos de cada caixa (0 = canto vivo)
   */
  constructor(boxes, half, radii = new Float32Array(boxes.length / 6), angles = null) {
    this.boxes = boxes;
    this.radii = radii;
    this.rot = angles && Array.from(angles, (a) => (a ? [Math.cos(a), Math.sin(a)] : null));
    this._l = [0, 0];
    this.n = boxes.length / 6;
    this.half = half;
    this.g = Math.ceil((half * 2) / CELL);
    this.cells = Array.from({ length: this.g * this.g }, () => []);
    this.stamp = 0;
    this.seen = new Uint32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const o = i * 6;
      let ax = boxes[o], bx = boxes[o + 3], az = boxes[o + 2], bz = boxes[o + 5];
      const rt = this.rot?.[i];
      if (rt) {                                   // envolvente da caixa girada
        const cx = (ax + bx) / 2, cz = (az + bz) / 2, hx = (bx - ax) / 2, hz = (bz - az) / 2;
        const ex = Math.abs(rt[0]) * hx + Math.abs(rt[1]) * hz, ez = Math.abs(rt[1]) * hx + Math.abs(rt[0]) * hz;
        ax = cx - ex; bx = cx + ex; az = cz - ez; bz = cz + ez;
      }
      const x0 = this.ci(ax), x1 = this.ci(bx);
      const z0 = this.ci(az), z1 = this.ci(bz);
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.cells[z * this.g + x].push(i);
    }
    // Contatos reutilizáveis (evita alocação por frame -> sem GC hitch).
    this.contacts = Array.from({ length: 8 }, () => ({ nx: 0, ny: 0, nz: 0 }));
    this.contactCount = 0;
    this._t = 0; this._s = new Float64Array(3); this._n = new Float64Array(3);
  }

  ci(v) {
    return Math.min(this.g - 1, Math.max(0, Math.floor((v + this.half) / CELL)));
  }

  /** Ponto (x,z) no referencial da caixa i (girada em torno do próprio centro). Resultado em this._l. */
  _local(i, x, z) {
    const rt = this.rot?.[i], l = this._l;
    if (!rt) { l[0] = x; l[1] = z; return l; }
    const b = this.boxes, o = i * 6, cx = (b[o] + b[o + 3]) / 2, cz = (b[o + 2] + b[o + 5]) / 2;
    l[0] = cx + (x - cx) * rt[0] + (z - cz) * rt[1];
    l[1] = cz - (x - cx) * rt[1] + (z - cz) * rt[0];
    return l;
  }

  /** Ponto dentro de alguma caixa (com margem)? Usado p/ posicionar anéis fora de prédios. */
  pointInside(px, y, pz, margin = 0) {
    const c = this.cells[this.ci(pz) * this.g + this.ci(px)];
    const b = this.boxes;
    for (let k = 0; k < c.length; k++) {
      const o = c[k] * 6;
      const [x, z] = this._local(c[k], px, pz);
      if (x > b[o] - margin && x < b[o + 3] + margin && y > b[o + 1] - margin && y < b[o + 4] + margin &&
          z > b[o + 2] - margin && z < b[o + 5] + margin) {
        const r = this.radii[c[k]];
        if (r <= 0) return true;
        const dx = x - Math.min(b[o + 3] - r, Math.max(b[o] + r, x)), dz = z - Math.min(b[o + 5] - r, Math.max(b[o + 2] + r, z));
        if (dx * dx + dz * dz < (r + margin) ** 2) return true;
      }
    }
    return false;
  }

  /**
   * Raycast contra todas as caixas. Direção deve estar normalizada.
   * @returns {boolean} hit; preenche out {t,x,y,z,nx,ny,nz}
   */
  raycast(ox, oy, oz, dx, dy, dz, maxT, out) {
    const g = this.g, half = this.half, b = this.boxes;
    this.stamp++;
    let tBest = maxT, found = false;
    let cx = Math.floor((ox + half) / CELL), cz = Math.floor((oz + half) / CELL);
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = dx !== 0 ? CELL / Math.abs(dx) : Infinity;
    const tdz = dz !== 0 ? CELL / Math.abs(dz) : Infinity;
    let tmx = dx !== 0 ? ((dx > 0 ? (cx + 1) * CELL - half : cx * CELL - half) - ox) / dx : Infinity;
    let tmz = dz !== 0 ? ((dz > 0 ? (cz + 1) * CELL - half : cz * CELL - half) - oz) / dz : Infinity;

    for (let guard = 0; guard < 512; guard++) {
      if (cx >= 0 && cz >= 0 && cx < g && cz < g) {
        const c = this.cells[cz * g + cx];
        for (let k = 0; k < c.length; k++) {
          const i = c[k];
          if (this.seen[i] === this.stamp) continue;
          this.seen[i] = this.stamp;
          const o = i * 6, r = this.radii[i];
          const rt = this.rot?.[i], wx = ox, wz = oz, wdx = dx, wdz = dz;
          if (rt) {                                     // raio no referencial da caixa
            const l = this._local(i, ox, oz);
            ox = l[0]; oz = l[1]; dx = wdx * rt[0] + wdz * rt[1]; dz = -wdx * rt[1] + wdz * rt[0];
          }
          const x0 = b[o], y0 = b[o + 1], z0 = b[o + 2], x1 = b[o + 3], y1 = b[o + 4], z1 = b[o + 5];
          // Rejeição rápida pela caixa envolvente.
          // Raio que nasce no vão de um canto está DENTRO da envolvente e fora da forma: não pode ser rejeitado.
          const inBounds = ox >= x0 && ox <= x1 && oy >= y0 && oy <= y1 && oz >= z0 && oz <= z1;
          if (!(r > 0 && inBounds) && !this._slab(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1, tBest)) { ox = wx; oz = wz; dx = wdx; dz = wdz; continue; }
          let t = Infinity;
          if (r <= 0) { t = this._t; this._n.set(this._s); }
          else {
            // Forma arredondada = união de 2 caixas em cruz + 4 cilindros nos cantos; vale a 1ª entrada.
            if (this._slab(ox, oy, oz, dx, dy, dz, x0, y0, z0 + r, x1, y1, z1 - r, Math.min(t, tBest))) { t = this._t; this._n.set(this._s); }
            if (this._slab(ox, oy, oz, dx, dy, dz, x0 + r, y0, z0, x1 - r, y1, z1, Math.min(t, tBest))) { t = this._t; this._n.set(this._s); }
            for (let q = 0; q < 4; q++) {
              if (this._cyl(ox, oy, oz, dx, dy, dz, q & 1 ? x1 - r : x0 + r, q & 2 ? z1 - r : z0 + r, r, y0, y1, Math.min(t, tBest))) { t = this._t; this._n.set(this._s); }
            }
          }
          ox = wx; oz = wz; dx = wdx; dz = wdz;
          if (t < tBest) {
            tBest = t; found = true;
            const nx = this._n[0], nz = this._n[2];
            out.nx = rt ? nx * rt[0] - nz * rt[1] : nx; out.ny = this._n[1]; out.nz = rt ? nx * rt[1] + nz * rt[0] : nz;
          }
        }
        if (found && tBest <= Math.min(tmx, tmz)) break;
      }
      if (Math.min(tmx, tmz) > maxT) break;
      if (tmx < tmz) { cx += sx; tmx += tdx; } else { cz += sz; tmz += tdz; }
    }
    if (found) {
      out.t = tBest;
      out.x = ox + dx * tBest; out.y = oy + dy * tBest; out.z = oz + dz * tBest;
    }
    return found;
  }

  /** Entrada do raio numa caixa: preenche _t e a normal _s. Origem dentro da caixa é ignorada. */
  _slab(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1, maxT) {
    let t0 = 0, t1 = maxT, ax = -1, sg = 0;
    for (let a = 0; a < 3; a++) {
      const o = a === 0 ? ox : a === 1 ? oy : oz, d = a === 0 ? dx : a === 1 ? dy : dz;
      const lo = a === 0 ? x0 : a === 1 ? y0 : z0, hi = a === 0 ? x1 : a === 1 ? y1 : z1;
      if (d === 0) { if (o < lo || o > hi) return false; continue; }
      let ta = (lo - o) / d, tb = (hi - o) / d, s = -1;
      if (ta > tb) { const tt = ta; ta = tb; tb = tt; s = 1; }
      if (ta > t0) { t0 = ta; ax = a; sg = s; }
      if (tb < t1) t1 = tb;
      if (t0 > t1) return false;
    }
    if (ax === -1) return false;
    this._t = t0; this._s[0] = ax === 0 ? sg : 0; this._s[1] = ax === 1 ? sg : 0; this._s[2] = ax === 2 ? sg : 0;
    return true;
  }

  /** Entrada do raio num cilindro vertical (lateral ou tampas). */
  _cyl(ox, oy, oz, dx, dy, dz, cx, cz, r, y0, y1, maxT) {
    const px = ox - cx, pz = oz - cz;
    const A = dx * dx + dz * dz, B = px * dx + pz * dz, C = px * px + pz * pz - r * r;
    if (A > 1e-12) {
      const D = B * B - A * C;
      if (D < 0) return false;
      const t = (-B - Math.sqrt(D)) / A, y = oy + dy * t;
      if (t > 0 && t < maxT && y >= y0 && y <= y1) {
        this._t = t; this._s[0] = (px + dx * t) / r; this._s[1] = 0; this._s[2] = (pz + dz * t) / r;
        return true;
      }
    }
    if (dy !== 0) {
      const t = ((dy < 0 ? y1 : y0) - oy) / dy;
      if (t > 0 && t < maxT && (px + dx * t) ** 2 + (pz + dz * t) ** 2 <= r * r) {
        this._t = t; this._s[0] = 0; this._s[1] = dy < 0 ? 1 : -1; this._s[2] = 0;
        return true;
      }
    }
    return false;
  }

  /**
   * Resolve penetração esfera-vs-caixas (move 'p' in-place). Preenche this.contacts.
   * Duas passadas para cantos onde duas caixas se tocam.
   */
  collideSphere(p, r) {
    this.contactCount = 0;
    const b = this.boxes, r2 = r * r;
    for (let pass = 0; pass < 2; pass++) {
      const x0 = this.ci(p.x - r), x1 = this.ci(p.x + r), z0 = this.ci(p.z - r), z1 = this.ci(p.z + r);
      this.stamp++;
      for (let cz = z0; cz <= z1; cz++) {
        for (let cx = x0; cx <= x1; cx++) {
          const c = this.cells[cz * this.g + cx];
          for (let k = 0; k < c.length; k++) {
            const i = c[k];
            if (this.seen[i] === this.stamp) continue;
            this.seen[i] = this.stamp;
            const o = i * 6;
            const rc = this.radii[i], rt = this.rot?.[i];
            const [px, pz] = this._local(i, p.x, p.z);
            // Ponto mais próximo: clamp no retângulo interno e depois avança até o raio do canto.
            let qx = Math.min(b[o + 3] - rc, Math.max(b[o] + rc, px));
            let qz = Math.min(b[o + 5] - rc, Math.max(b[o + 2] + rc, pz));
            const lx = px - qx, lz = pz - qz, l = Math.hypot(lx, lz);
            if (l > rc) { qx += (lx / l) * rc; qz += (lz / l) * rc; } else { qx = px; qz = pz; }
            const qy = Math.min(b[o + 4], Math.max(b[o + 1], p.y));
            const dx = px - qx, dy = p.y - qy, dz = pz - qz;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 >= r2) continue;
            let nx, ny, nz, pen;
            if (d2 > 1e-10) {
              const d = Math.sqrt(d2);
              nx = dx / d; ny = dy / d; nz = dz / d; pen = r - d;
            } else {
              // Centro dentro da caixa: empurra pela face mais próxima.
              const dists = [px - b[o], b[o + 3] - px, p.y - b[o + 1], b[o + 4] - p.y, pz - b[o + 2], b[o + 5] - pz];
              let m = 0;
              for (let j = 1; j < 6; j++) if (dists[j] < dists[m]) m = j;
              nx = ny = nz = 0;
              if (m === 0) nx = -1; else if (m === 1) nx = 1; else if (m === 2) ny = -1; else if (m === 3) ny = 1; else if (m === 4) nz = -1; else nz = 1;
              pen = dists[m] + r;
              // Dentro de um canto arredondado: a saída mais curta pode ser radial.
              if (rc > 0 && l > 1e-6 && rc - l < dists[m]) { nx = lx / l; ny = 0; nz = lz / l; pen = rc - l + r; }
            }
            if (rt) { const t = nx; nx = t * rt[0] - nz * rt[1]; nz = t * rt[1] + nz * rt[0]; }
            p.x += nx * pen; p.y += ny * pen; p.z += nz * pen;
            if (pass === 1 && this.contactCount > 0) { /* já registrado na passada 0 */ }
            if (this.contactCount < this.contacts.length) {
              const ct = this.contacts[this.contactCount++];
              ct.nx = nx; ct.ny = ny; ct.nz = nz;
            }
          }
        }
      }
    }
    return this.contactCount;
  }
}

// [2026-12-29] Criado: colisão em blocos para o Recife inteiro — composição de CityCollision — Rafael Brito
// Cada bloco é uma grade própria em coordenadas LOCAIS; aqui só se traduzem as consultas. Entrar/sair bloco é O(1),
// sem reconstruir a grade da cidade. A mesma interface: raycast, collideSphere, pointInside, contacts.
const MARGIN = 160;   // prédios pertencem ao bloco do centroide e podem avançar sobre o vizinho

export class TiledCollision {
  constructor(tileSize) {
    this.size = tileSize;
    this.tiles = new Map();                       // chave -> {grid, cx, cz}
    this.contacts = Array.from({ length: 8 }, () => ({ nx: 0, ny: 0, nz: 0 }));
    this.contactCount = 0;
    this._p = { x: 0, y: 0, z: 0 };
    this._h = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
  }

  /** @param list caixas [cx, y0, cz, hx, y1, hz, ang] em coordenadas do mundo */
  add(key, cx, cz, list) {
    const boxes = new Float32Array(list.length * 6), angles = new Float32Array(list.length);
    list.forEach(([x, y0, z, hx, y1, hz, ang], i) => {
      boxes.set([x - cx - hx, y0, z - cz - hz, x - cx + hx, y1, z - cz + hz], i * 6); angles[i] = ang;
    });
    this.tiles.set(key, { grid: new CityCollision(boxes, this.size / 2 + MARGIN, undefined, angles), cx, cz });
  }

  remove(key) { this.tiles.delete(key); }

  _near(t, x0, z0, x1, z1) {
    const r = this.size / 2 + MARGIN / 2;
    return x1 > t.cx - r && x0 < t.cx + r && z1 > t.cz - r && z0 < t.cz + r;
  }

  pointInside(x, y, z, margin = 0) {
    for (const t of this.tiles.values()) {
      if (this._near(t, x, z, x, z) && t.grid.pointInside(x - t.cx, y, z - t.cz, margin)) return true;
    }
    return false;
  }

  raycast(ox, oy, oz, dx, dy, dz, maxT, out) {
    const ex = ox + dx * maxT, ez = oz + dz * maxT;
    const x0 = Math.min(ox, ex), x1 = Math.max(ox, ex), z0 = Math.min(oz, ez), z1 = Math.max(oz, ez);
    let best = maxT, found = false;
    const h = this._h;
    for (const t of this.tiles.values()) {
      if (!this._near(t, x0, z0, x1, z1) || !t.grid.raycast(ox - t.cx, oy, oz - t.cz, dx, dy, dz, best, h)) continue;
      best = h.t; found = true;
      out.t = h.t; out.x = h.x + t.cx; out.y = h.y; out.z = h.z + t.cz; out.nx = h.nx; out.ny = h.ny; out.nz = h.nz;
    }
    return found;
  }

  collideSphere(p, r) {
    this.contactCount = 0;
    const q = this._p;
    for (const t of this.tiles.values()) {
      if (!this._near(t, p.x - r, p.z - r, p.x + r, p.z + r)) continue;
      q.x = p.x - t.cx; q.y = p.y; q.z = p.z - t.cz;
      const n = t.grid.collideSphere(q, r);
      p.x = q.x + t.cx; p.y = q.y; p.z = q.z + t.cz;
      for (let i = 0; i < n && this.contactCount < this.contacts.length; i++) Object.assign(this.contacts[this.contactCount++], t.grid.contacts[i]);
    }
    return this.contactCount;
  }
}
