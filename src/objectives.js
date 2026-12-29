// [2026-12-17] Criado: percurso de anéis (checkpoints aéreos) com feixe de luz-guia — Rafael Brito
// Decisão de game design: anéis em altitude sobre ruas/praças incentivam a rota "balançar entre prédios" em vez
// de correr pelo chão. O feixe vertical torna o próximo alvo visível a quilômetros (orientação sem minimapa).
import * as THREE from 'three';
import { mulberry32 } from './util.js';
import { HALF } from './city.js';

export const RING_RADIUS = 9;

export class Course {
  // [2026-12-29] Alterado: aceita um roteiro pronto (cartões-postais do Recife, com nome e curiosidade).
  constructor(scene, collision, start, route = null) {
    this.col = collision;
    const rnd = mulberry32(4242);
    this.points = [];
    let prev = start.clone();
    if (route) this.points = route.map((r) => Object.assign(new THREE.Vector3(r.x, r.y, r.z), { label: r.name, fact: r.fact }));
    for (let i = 0; i < 40 && !route; i++) {
      let best = null;
      for (let tries = 0; tries < 60 && !best; tries++) {
        const a = rnd() * Math.PI * 2, d = 150 + rnd() * 130;
        const x = prev.x + Math.cos(a) * d, z = prev.z + Math.sin(a) * d;
        if (Math.abs(x) > HALF - 80 || Math.abs(z) > HALF - 80) continue;
        const y = 45 + rnd() * 110;
        if (collision.pointInside(x, y, z, RING_RADIUS + 3)) continue;
        // Evita anel "enterrado" em corredor de prédios: pede 4 pontos ao redor livres.
        let free = true;
        for (const [ox, oz] of [[12, 0], [-12, 0], [0, 12], [0, -12]]) if (collision.pointInside(x + ox, y, z + oz, 2)) free = false;
        if (free) best = new THREE.Vector3(x, y, z);
      }
      if (!best) break;
      this.points.push(best); prev = best;
    }
    this.index = 0; this.collected = 0;

    const ringGeo = new THREE.TorusGeometry(RING_RADIUS, 0.55, 12, 56);
    this.cur = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.75, 0.2).multiplyScalar(3), toneMapped: false, fog: false }));
    this.nxt = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.8, 1.0).multiplyScalar(1.6), toneMapped: false, transparent: true, opacity: 0.55 }));
    const beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { uCol: { value: new THREE.Color(1.0, 0.7, 0.2) } },
      vertexShader: `varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uCol; varying float vY; void main(){ float a = smoothstep(0.0, 0.2, 1.0 - abs(vY)/700.0) * 0.28; gl_FragColor = vec4(uCol * 1.6, a); }`,
    });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 1400, 16, 1, true), beamMat);
    this.beam.frustumCulled = false;
    scene.add(this.cur, this.nxt, this.beam);
    this.place();
  }

  get current() { return this.points[this.index % this.points.length]; }

  place() {
    const n = this.points.length, p = this.points[this.index % n], q = this.points[(this.index + 1) % n];
    const prev = this.points[(this.index - 1 + n) % n];
    this.cur.position.copy(p); this.nxt.position.copy(q);
    // Anel orientado ao longo do trajeto prev -> próximo (passa-se "através" dele).
    const dirC = new THREE.Vector3().subVectors(q, index0(this.index) ? p : prev).normalize();
    this.cur.lookAt(p.clone().add(dirC));
    this.nxt.lookAt(q.clone().add(new THREE.Vector3().subVectors(this.points[(this.index + 2) % n], p).normalize()));
    this.beam.position.set(p.x, 600, p.z);
  }

  /** @returns true se coletou neste frame */
  update(playerPos, t) {
    const p = this.current;
    this.cur.rotation.z += 0.01;
    const s = 1 + Math.sin(t * 4) * 0.03; this.cur.scale.setScalar(s);
    if (playerPos.distanceTo(p) < RING_RADIUS + 1.5) {
      this.collected++; this.index++; this.place();
      return true;
    }
    return false;
  }

  reset() { this.index = 0; this.collected = 0; this.place(); }
}

function index0(i) { return i === 0; }
