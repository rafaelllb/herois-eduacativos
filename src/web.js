// [2026-12-17] Criado: renderização das teias (ondulação amortecida) + marca de impacto — Rafael Brito
// [2026-12-29] Removido: fita chapada com cor HDR (alimentava o bloom e parecia um raio) — teia não emite luz.
// [2026-12-29] Alterado: corda de seda = núcleo + 3 filamentos torcidos (tubos iluminados pela cena), que se
// abrem em leque perto da âncora.
// [2026-12-29] Alterado: teia BRANCA com textura de fibras + 3 fios contra-torcidos (formam a trama em losangos).
// Material sem iluminação com valor < 1: branco constante e abaixo do limiar do bloom (não brilha). Ao disparar, a ponta viaja até a âncora (~70 ms) com onda amortecida.
import * as THREE from 'three';
import { clamp, mulberry32 } from './util.js';

const SEG = 96;                       // segmentos ao longo da corda (precisa resolver a torção)
const RAD = 5;                        // lados de cada tubo
// Filamentos: raio do tubo, distância ao eixo, fase e sentido da torção.
const FIBERS = [
  { r: 0.032, off: 0, ph: 0, dir: 1 },
  ...[0, 1, 2].map((k) => ({ r: 0.013, off: 0.056, ph: (k * Math.PI * 2) / 3, dir: 1 })),
  ...[0, 1, 2].map((k) => ({ r: 0.007, off: 0.066, ph: (k * Math.PI * 2) / 3 + 1, dir: -1 })),
];
const WEB_WHITE = new THREE.Color(0.94, 0.95, 0.97);

/** Textura de seda: fios finos entrecruzados em cinza claro sobre branco (repete ao longo da corda). */
function silkTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 256);
  const rnd = mulberry32(11);
  for (let i = 0; i < 70; i++) {
    const y = rnd() * 256, slope = (rnd() < 0.5 ? 1 : -1) * (20 + rnd() * 70);
    const shade = 130 + Math.floor(rnd() * 80);
    g.strokeStyle = `rgb(${shade},${shade + 4},${shade + 12})`; g.lineWidth = 0.8 + rnd() * 2.2;
    for (const wrap of [-256, 0, 256]) { g.beginPath(); g.moveTo(0, y + wrap); g.lineTo(64, y + slope + wrap); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}

function silkMaterial() {
  return new THREE.MeshBasicMaterial({ map: silkTexture(), color: WEB_WHITE });
}

class Strand {
  constructor(scene) {
    const ring = RAD + 1, perFiber = (SEG + 1) * ring;
    this.pos = new Float32Array(perFiber * FIBERS.length * 3);
    this.uv = new Float32Array(perFiber * FIBERS.length * 2);
    const idx = [];
    for (let f = 0; f < FIBERS.length; f++) for (let s = 0; s < SEG; s++) for (let k = 0; k < RAD; k++) {
      const a = f * perFiber + s * ring + k, b = a + ring;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, silkMaterial());
    this.mesh.frustumCulled = false; this.mesh.visible = false;
    scene.add(this.mesh);
    this.active = false; this.t = 0;
    this.start = new THREE.Vector3(); this.end = new THREE.Vector3(); this.travel = 0.07;
    this.up = new THREE.Vector3(); this.side = new THREE.Vector3(); this.dir = new THREE.Vector3();
    this.tip = new THREE.Vector3();
  }
  fire(from, to) { this.start.copy(from); this.end.copy(to); this.active = true; this.t = 0; this.mesh.visible = true; }
  release() { this.active = false; this.mesh.visible = false; }     // soltar some instantaneamente

  update(dt, handPos) {
    if (!this.active) return;
    this.t += dt;
    this.start.copy(handPos);
    const prog = clamp(this.t / this.travel, 0, 1);
    this.tip.lerpVectors(this.start, this.end, prog);
    this.dir.copy(this.tip).sub(this.start);
    const len = this.dir.length();
    if (len < 0.01) return;
    this.dir.multiplyScalar(1 / len);
    // Base ortogonal à corda.
    this.up.set(0, 1, 0);
    if (Math.abs(this.dir.y) > 0.95) this.up.set(1, 0, 0);
    this.side.crossVectors(this.dir, this.up).normalize();
    this.up.crossVectors(this.side, this.dir).normalize();
    const age = Math.max(0, this.t - this.travel);
    const amp = Math.exp(-age * 5.5) * 0.9 * Math.min(1, len / 25);
    const turns = Math.min(SEG / 8, len / 1.4);       // no máx. 8 segmentos por volta (evita serrilhado)
    const { side: S, up: U, pos, uv } = this;
    let o = 0, q = 0;
    for (const f of FIBERS) for (let i = 0; i <= SEG; i++) {
      const u = i / SEG;
      const env = Math.sin(Math.PI * u);
      const wave = Math.sin(u * 14 - this.t * 38) * amp * env;
      const wave2 = Math.cos(u * 9 - this.t * 31) * amp * env * 0.6;
      // Torção + abertura em leque nos últimos 8% (os fios se separam para agarrar a superfície).
      const fan = Math.max(0, (u - 0.92) / 0.08) * prog;
      const off = f.off * (1 + fan * fan * 9), ang = f.ph + f.dir * u * turns * Math.PI * 2;
      const a = wave + Math.cos(ang) * off, b = wave2 + Math.sin(ang) * off;
      const cx = this.start.x + this.dir.x * len * u + S.x * a + U.x * b;
      const cy = this.start.y + this.dir.y * len * u + S.y * a + U.y * b;
      const cz = this.start.z + this.dir.z * len * u + S.z * a + U.z * b;
      const r = f.r * (1 - 0.35 * fan);
      for (let k = 0; k <= RAD; k++, o += 3) {
        const th = (k / RAD) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
        const nx = S.x * c + U.x * s, ny = S.y * c + U.y * s, nz = S.z * c + U.z * s;
        pos[o] = cx + nx * r; pos[o + 1] = cy + ny * r; pos[o + 2] = cz + nz * r;
        uv[q++] = k / RAD; uv[q++] = (u * len) / 0.7;    // densidade constante por metro
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.uv.needsUpdate = true;
  }
}

// [2026-12-29] Alterado: marca de impacto irregular, com fios arqueados (antes: polígonos regulares brilhantes).
function splatTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.translate(128, 128);
  g.strokeStyle = '#fff'; g.lineCap = 'round';
  const rnd = mulberry32(7), N = 11;
  const spokes = Array.from({ length: N }, (_, i) => ({ a: ((i + (rnd() - 0.5) * 0.6) / N) * Math.PI * 2, l: 78 + rnd() * 46 }));
  const at = (s, r) => [Math.cos(s.a) * r, Math.sin(s.a) * r];
  for (const s of spokes) { g.lineWidth = 2 + rnd() * 2.5; g.beginPath(); g.moveTo(0, 0); g.lineTo(...at(s, s.l)); g.stroke(); }
  g.lineWidth = 1.8;
  for (const k of [0.22, 0.42, 0.66]) for (let i = 0; i < N; i++) {
    const p = spokes[i], q = spokes[(i + 1) % N];
    const a = at(p, p.l * k), b = at(q, q.l * k);
    g.beginPath(); g.moveTo(...a); g.quadraticCurveTo((a[0] + b[0]) * 0.38, (a[1] + b[1]) * 0.38, ...b); g.stroke();
  }
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(0, 0, 9, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export class WebSystem {
  constructor(scene) {
    this.main = new Strand(scene);
    this.zipStrand = new Strand(scene);
    this.splat = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({
      map: splatTexture(), transparent: true, depthWrite: false,
      color: WEB_WHITE, polygonOffset: true, polygonOffsetFactor: -4,
    }));
    this.splat.visible = false; scene.add(this.splat);
    this.splatT = 0;
    this._look = new THREE.Vector3();
  }

  attach(from, to, normal) {
    this.main.fire(from, to);
    this.splat.position.copy(to).addScaledVector(normal, 0.06);
    this._look.copy(to).add(normal);
    this.splat.lookAt(this._look);
    this.splat.visible = true; this.splatT = 0;
  }
  attachZip(from, to, normal) { this.zipStrand.fire(from, to); this.attach(from, to, normal); this.main.release(); }
  release() { this.main.release(); this.zipStrand.release(); this.splatT = 0.01; }

  update(dt, hands, rope, zipActive) {
    this.main.update(dt, hands[rope.hand]);
    this.zipStrand.update(dt, hands[rope.hand]);
    if (!zipActive && this.zipStrand.active) this.zipStrand.release();
    if (this.splat.visible) {
      this.splatT += dt;
      this.splat.material.opacity = this.main.active || this.zipStrand.active ? 1 : clamp(1 - this.splatT / 0.5, 0, 1);
      if (!this.main.active && !this.zipStrand.active && this.splatT > 0.5) this.splat.visible = false;
    }
  }
}
