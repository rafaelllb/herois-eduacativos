// [2026-12-17] Criado: pipeline de pós-processamento HDR + riscos de velocidade — Rafael Brito
// Cadeia (tudo em HalfFloat linear, MSAA 4x no alvo do composer):
//   RenderPass -> UnrealBloom -> SpeedPass (blur radial, aberração cromática, vinheta, grão, grade de cor) -> OutputPass (ACES + sRGB)
// Decisão: tone mapping SÓ no OutputPass, no final, para o bloom operar em valores HDR reais
// (janelas/lâmpadas/teia > 1.0 brilham; o céu e o sol estouram naturalmente).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const SpeedShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uSpeed: { value: 0 }, uHit: { value: 0 }, uAspect: { value: 1 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uSpeed, uHit, uAspect; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5; float r = length(c * vec2(uAspect, 1.0));
      // Blur radial: só nas bordas (o herói no centro permanece nítido).
      float k = uSpeed * 0.045 * smoothstep(0.12, 0.8, r);
      vec3 col = vec3(0.0);
      const int S = 9;
      for (int i = 0; i < S; i++) {
        float f = float(i) / float(S - 1);
        vec2 uv = 0.5 + c * (1.0 - k * f);
        // Aberração cromática radial crescente com a velocidade/impacto.
        float ab = (0.0012 + uSpeed * 0.0045 + uHit * 0.006) * r;
        col += vec3(texture2D(tDiffuse, uv + c * ab).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - c * ab).b);
      }
      col /= float(S);
      // Grade de cor: sombras frias, altas luzes quentes (teal & orange sutil).
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col * vec3(0.9, 0.98, 1.1), col * vec3(1.06, 1.0, 0.92), smoothstep(0.05, 1.2, l));
      col = mix(vec3(l), col, 1.12);
      // Vinheta (reforçada em velocidade)
      float vig = smoothstep(1.05, 0.28, r * (1.0 + uSpeed * 0.35));
      col *= mix(0.55, 1.0, vig);
      col += vec3(0.9, 0.05, 0.05) * uHit * 0.18 * smoothstep(0.3, 0.9, r);
      // Grão de filme
      col += (hash(vUv * 1000.0 + uTime) - 0.5) * 0.009;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export function createFX(renderer, scene, camera) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.36, 0.45, 1.0);
  composer.addPass(bloom);
  const speedPass = new ShaderPass(SpeedShader);
  composer.addPass(speedPass);
  composer.addPass(new OutputPass());
  return {
    composer, bloom, speedPass,
    setSize(w, h, pr) { composer.setPixelRatio(pr); composer.setSize(w, h); speedPass.uniforms.uAspect.value = w / h; },
    update(t, speed01, hit) {
      speedPass.uniforms.uTime.value = t % 100;
      speedPass.uniforms.uSpeed.value = speed01;
      speedPass.uniforms.uHit.value = hit;
    },
    render(dt) { composer.render(dt); },
  };
}

/** Riscos de velocidade: linhas em volta da câmera alinhadas à velocidade (partículas "world-fixed" com wrap). */
export function createStreaks(scene) {
  const COUNT = 220, BOX = 90;
  const base = new Float32Array(COUNT * 2 * 3), tag = new Float32Array(COUNT * 2);
  for (let i = 0; i < COUNT; i++) {
    const x = (Math.random() - 0.5) * BOX, y = (Math.random() - 0.5) * BOX, z = (Math.random() - 0.5) * BOX;
    for (let k = 0; k < 2; k++) { base.set([x, y, z], (i * 2 + k) * 3); tag[i * 2 + k] = k; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(base, 3));
  g.setAttribute('tag', new THREE.BufferAttribute(tag, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uCenter: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() }, uAmt: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float tag; uniform vec3 uCenter, uVel; uniform float uAmt; varying float vA;
      void main(){
        float B = ${BOX.toFixed(1)};
        vec3 p = position;
        p = mod(p - uCenter + B * 0.5, B) - B * 0.5;         // wrap em torno da câmera
        float d = length(p);
        vec3 vd = length(uVel) > 0.1 ? normalize(uVel) : vec3(0.0, 0.0, -1.0);
        vec3 w = uCenter + p - vd * tag * (0.8 + uAmt * 9.0);   // cauda oposta à velocidade
        vA = (1.0 - tag) * smoothstep(B * 0.5, B * 0.15, d) * smoothstep(3.0, 9.0, d) * uAmt;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(vec3(1.0,0.9,0.8) * 1.5, vA * 0.55); }`,
  });
  const lines = new THREE.LineSegments(g, mat);
  lines.frustumCulled = false;
  scene.add(lines);
  return {
    update(camPos, vel, amt) {
      mat.uniforms.uCenter.value.copy(camPos); mat.uniforms.uVel.value.copy(vel); mat.uniforms.uAmt.value = amt;
      lines.visible = amt > 0.02;
    },
  };
}
