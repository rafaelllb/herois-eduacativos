// [2026-12-29] Criado: rastro de raios azuis da corrida veloz do coandu — Rafael Brito
// Guarda o caminho recente e redesenha fitas em zigue-zague a cada quadro (o sorteio novo faz o raio "tremer").
// Duas camadas: azul opaco (legível sob o sol) e miolo claro aditivo.
import * as THREE from 'three';

const LIFE = 0.42, MAX = 40, STRANDS = [[0.2, 0.3], [0.55, -0.28], [0.9, 0.12]];   // [altura, desvio lateral] em m
const QUADS = (MAX - 1) * STRANDS.length * 2;                                     // fita em pé + fita deitada

function layer(color, opacity, blending) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(QUADS * 18), 3).setUsage(THREE.DynamicDrawUsage));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color, opacity, blending, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  }));
  mesh.frustumCulled = false; mesh.visible = false;
  return mesh;
}

export class Bolts {
  constructor(scene) {
    this.scene = scene;
    this.points = [];                                  // {x, y, z, age}
    this.glow = layer(new THREE.Color('#1677ff'), 0.85, THREE.NormalBlending);
    this.core = layer(new THREE.Color('#c8f4ff'), 1, THREE.AdditiveBlending);
    scene.add(this.glow, this.core);
  }

  /** @param feet posição dos pés · @param active correndo veloz neste quadro */
  update(dt, feet, active) {
    for (const p of this.points) p.age += dt;
    while (this.points.length && this.points[this.points.length - 1].age > LIFE) this.points.pop();
    const head = this.points[0];
    if (head && Math.hypot(head.x - feet.x, head.z - feet.z) > 8) this.points.length = 0;   // teleporte/reposição
    if (active) {
      this.points.unshift({ x: feet.x, y: feet.y, z: feet.z, age: 0 });
      if (this.points.length > MAX) this.points.pop();
    }
    this.glow.visible = this.core.visible = this.points.length > 1;
    if (this.glow.visible) this._build();
  }

  _build() {
    const n = this.points.length, glow = this.glow.geometry.attributes.position, core = this.core.geometry.attributes.position;
    let at = 0;
    const jitter = () => (Math.random() - 0.5) * 0.36;
    const quad = (a, b, wa, wb, axis) => {             // axis: 0 = largura horizontal, 1 = vertical
      for (const [array, k] of [[glow.array, 1], [core.array, 0.35]]) {
        const corner = (p, w, side, o) => {
          array[o] = p[0] + (axis ? 0 : side * w * k * p[3]);
          array[o + 1] = p[1] + (axis ? side * w * k : 0);
          array[o + 2] = p[2] + (axis ? 0 : side * w * k * p[4]);
        };
        corner(a, wa, -1, at); corner(b, wb, -1, at + 3); corner(a, wa, 1, at + 6);
        corner(a, wa, 1, at + 9); corner(b, wb, -1, at + 12); corner(b, wb, 1, at + 15);
      }
      at += 18;
    };
    for (const [height, side] of STRANDS) {
      let previous = null, width = 0;
      for (let i = 0; i < n; i++) {
        const p = this.points[i], next = this.points[Math.min(n - 1, i + 1)], before = this.points[Math.max(0, i - 1)];
        const dx = before.x - next.x, dz = before.z - next.z, L = Math.hypot(dx, dz) || 1, rx = -dz / L, rz = dx / L;
        const off = side + (i ? jitter() : 0);
        const point = [p.x + rx * off, p.y + height + (i ? jitter() : 0), p.z + rz * off, rx, rz];
        const w = 0.075 * (1 - p.age / LIFE);
        if (previous) { quad(previous, point, width, w, 1); quad(previous, point, width, w, 0); }
        previous = point; width = w;
      }
    }
    for (const geometry of [this.glow.geometry, this.core.geometry]) {
      geometry.setDrawRange(0, at / 3);
      geometry.attributes.position.needsUpdate = true;
    }
  }

  dispose() {
    for (const mesh of [this.glow, this.core]) { this.scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); }
  }
}
