// [2026-12-29] Criado: objetos do cenário futurista — árvores bioluminescentes, luminárias curvas,
// flechas, halos orbitais e hologramas — Rafael Brito
// Todos instanciados (1 draw call por tipo) e apenas visuais: não entram na colisão.
import * as THREE from 'three';
import { PITCH, HALF } from './city.js';

const glow = (r, g, b, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b).multiplyScalar(k), toneMapped: false });

export function createProps(scene, { treeSpots, lampPos, spires, halos, holos, rnd }) {
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const instanced = (geo, mat, list, place, shadow = false) => {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => { q.identity(); p.set(0, 0, 0); s.set(1, 1, 1); place(it, i, mesh); mesh.setMatrixAt(i, m4.compose(p, q, s)); });
    mesh.castShadow = shadow; mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };

  // ---------- Árvores: tronco afilado e curvo + copa lisa com núcleo luminoso ----------
  const trunk = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.35, 2.2, 0), new THREE.Vector3(-0.1, 4.6, 0.2)]), 7, 0.22, 6);
  const tree = ([x, z, k]) => { p.set(x, 0, z); s.setScalar(k); q.setFromAxisAngle(up, (x + z) % 6.28); };
  instanced(trunk, new THREE.MeshStandardMaterial({ color: 0xb8c0d8, roughness: 0.3, metalness: 0.7 }), treeSpots, tree, true);
  const crown = new THREE.SphereGeometry(2.4, 16, 10).scale(1, 0.72, 1).translate(0, 5.6, 0);
  instanced(crown, new THREE.MeshStandardMaterial({ roughness: 0.55, emissive: 0x0a3a34 }), treeSpots, (t, i, mesh) => {
    tree(t); mesh.setColorAt(i, new THREE.Color().setHSL(0.45 + rnd() * 0.35, 0.6, 0.22 + rnd() * 0.1));
  }, true);
  instanced(new THREE.TorusGeometry(2.45, 0.07, 4, 20).rotateX(Math.PI / 2).translate(0, 5.3, 0), glow(0.2, 1, 0.85, 1.8), treeSpots, tree);

  // ---------- Luminárias: haste em arco sobre a calçada + disco de luz ----------
  const arm = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 5, 0), new THREE.Vector3(0.4, 8.4, 0), new THREE.Vector3(2.4, 9.2, 0)]);
  // lampPos = [x, z, eixo]; a haste aponta para o centro da rua.
  const lamp = ([x, z, ax]) => {
    const across = ax === 0 ? x : z, line = Math.round((across + HALF) / PITCH) * PITCH - HALF;
    const dir = Math.sign(line - across) || 1;
    p.set(x, 0, z);
    q.setFromAxisAngle(up, ax === 0 ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? -Math.PI / 2 : Math.PI / 2));
  };
  instanced(new THREE.TubeGeometry(arm, 9, 0.13, 5), new THREE.MeshStandardMaterial({ color: 0x9aa4c0, roughness: 0.3, metalness: 0.8 }), lampPos, lamp);
  instanced(new THREE.TorusGeometry(0.55, 0.11, 5, 12).rotateX(Math.PI / 2).translate(2.4, 9.1, 0), glow(0.45, 0.85, 1, 4), lampPos, lamp);

  // ---------- Flechas (spires) no topo das torres altas ----------
  const needle = new THREE.CylinderGeometry(0.06, 1, 1, 12).translate(0, 0.5, 0);
  instanced(needle, new THREE.MeshStandardMaterial({ color: 0xc8d0e8, roughness: 0.38, metalness: 0.9 }), spires, ([x, y, z, h, r]) => { p.set(x, y, z); s.set(r, h, r); }, true);
  instanced(new THREE.TorusGeometry(1, 0.07, 6, 28).rotateX(Math.PI / 2), glow(0.2, 0.9, 1, 2.2), spires, ([x, y, z, h, r]) => { p.set(x, y + h * 0.3, z); s.setScalar(r * 1.8); });

  // ---------- Halos orbitais das arcologias ----------
  instanced(new THREE.TorusGeometry(1, 0.035, 10, 72).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd8def0, roughness: 0.25, metalness: 0.85 }), halos,
    ([x, y, z, r]) => { p.set(x, y, z); s.setScalar(r); }, true);
  instanced(new THREE.TorusGeometry(1.04, 0.008, 6, 72).rotateX(Math.PI / 2), glow(1, 0.25, 0.75, 2.4), halos, ([x, y, z, r]) => { p.set(x, y, z); s.setScalar(r); });

  // ---------- Hologramas: painéis aditivos curvos com linhas de varredura ----------
  const holoMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; flat varying float vId;
      void main(){ vUv = uv; vId = float(gl_InstanceID);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec2 vUv; flat varying float vId;
      float h(float n){ return fract(sin(n * 91.3458) * 47453.5453); }
      void main(){
        vec3 col = mix(vec3(0.1,0.85,1.0), vec3(1.0,0.2,0.7), h(vId));
        // "Conteúdo" abstrato: barras que mudam de tempos em tempos + círculo orbital.
        float row = floor(vUv.y * 14.0 - uTime * 0.6);
        float bar = step(0.12, vUv.x) * step(vUv.x, 0.18 + 0.7 * h(row + vId * 7.0)) * step(0.45, fract(vUv.y * 14.0 - uTime * 0.6)) * step(vUv.y, 0.46);
        vec2 c = (vUv - vec2(0.5, 0.72)) * vec2(1.0, 1.2);
        float r = length(c), a = atan(c.y, c.x);
        float orb = (1.0 - smoothstep(0.008, 0.02, abs(r - 0.2))) * step(0.0, sin(a * 3.0 + uTime * (1.0 + h(vId))));
        orb += 1.0 - smoothstep(0.08, 0.095, r);
        vec2 e = min(vUv, 1.0 - vUv);
        float frame = 1.0 - smoothstep(0.008, 0.016, min(e.x, e.y));
        float scan = 0.75 + 0.25 * sin(vUv.y * 180.0 + uTime * 8.0);
        float alpha = (0.07 + bar * 0.55 + orb * 0.6 + frame * 0.7) * scan;
        gl_FragColor = vec4(col * 1.5, alpha);
      }`,
  });
  instanced(new THREE.PlaneGeometry(1, 1), holoMat, holos, (h) => { p.set(h.x, h.y, h.z); s.set(h.w, h.h, 1); q.setFromAxisAngle(up, h.yaw); });

  return { update(t) { holoMat.uniforms.uTime.value = t % 1000; } };
}
