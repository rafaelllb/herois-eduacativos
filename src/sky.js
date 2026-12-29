// [2026-12-29] Alterado: céu futurista (crepúsculo violeta/magenta, estrelas e planeta com anel) — Rafael Brito
// [2026-12-17] Criado: céu procedural de pôr do sol (gradiente + sol + nuvens fbm) e IBL via PMREM — Rafael Brito
// O mesmo céu é renderizado uma vez em cubemap (PMREM) e vira scene.environment:
// vidro e asfalto molhado refletem o pôr do sol de verdade, sem nenhuma textura externa.
import * as THREE from 'three';

export const SUN_DIR = new THREE.Vector3(0.62, 0.27, -0.74).normalize();

// [2026-12-29] Criado: tema de céu por mapa — futurista (crepúsculo) e Recife (manhã de sol no litoral).
const THEMES = {
  neo: { zen: [0.012, 0.022, 0.11], mid: [0.14, 0.12, 0.42], hor: [0.95, 0.36, 0.56], low: [0.14, 0.08, 0.22], space: 1, env: 0.75 },
  recife: { zen: [0.04, 0.2, 0.62], mid: [0.16, 0.45, 0.86], hor: [0.62, 0.78, 0.92], low: [0.3, 0.36, 0.4], space: 0, env: 0.55, sun: [0.62, 0.66, 0.42] },
};

const frag = /* glsl */ `
varying vec3 vDir;
uniform vec3 uSun; uniform float uTime, uSpace; uniform vec3 uZen, uMid, uHor, uLow;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*vn(p); p=p*2.03+vec2(7.1,3.7); a*=.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 zen = uZen, mid = uMid, hor = uHor, low = uLow;
  vec3 col = mix(hor, mid, smoothstep(0.0,0.30,h));
  col = mix(col, zen, smoothstep(0.22,0.85,h));
  col = mix(col, low, smoothstep(0.0,-0.35,h));
  float sd = max(dot(d,uSun),0.0);
  col += vec3(1.0,0.45,0.2) * pow(sd,5.0) * 0.55 * uSpace;
  col += vec3(1.0,0.75,0.45) * pow(sd,48.0) * mix(0.35, 1.3, uSpace);
  col += vec3(1.0,0.95,0.85) * smoothstep(0.9993,0.9998,sd) * 5.0;
  if (h > 0.0) {
    vec2 uv = d.xz / (h + 0.14) * 0.85 + vec2(uTime*0.006, 0.0);
    float c = fbm(uv*1.3);
    float c2 = fbm(uv*3.1 + 11.0);
    c = smoothstep(0.48, 0.86, c * 0.8 + c2 * 0.35);
    float fadeH = smoothstep(0.0, 0.16, h);
    float lit = pow(sd, 3.0);
    vec3 cc = mix(vec3(0.20,0.16,0.42), vec3(1.0,0.45,0.55), clamp(lit*1.6 + 0.18,0.,1.));
    cc = mix(cc, vec3(0.9,0.5,0.4), smoothstep(0.35,0.0,h)*0.5);
    cc = mix(vec3(0.95,0.97,1.0) * (0.72 + 0.35 * c2), cc, uSpace);   // nuvens brancas de dia
    col = mix(col, cc, c * 0.88 * fadeH);
  }
  // Estrelas (só no alto) e planeta gigante com anel.
  vec3 cell = floor(d * 260.0);
  float star = step(0.9975, h21(cell.xy + cell.z * 17.0));
  col += vec3(0.8,0.9,1.0) * star * smoothstep(0.25, 0.7, h) * 1.4 * uSpace;
  vec3 pc = normalize(vec3(-0.6, 0.36, 0.72));
  vec3 px = normalize(cross(vec3(0.0,1.0,0.0), pc)), py = cross(pc, px);
  if (uSpace > 0.5 && dot(d, pc) > 0.0) {
    vec2 q = vec2(dot(d, px), dot(d, py)) / 0.16;
    float r = length(q);
    vec2 t = mat2(0.94, -0.34, 0.34, 0.94) * q;                       // anel inclinado
    float er = length(vec2(t.x, t.y * 4.2));
    float ring = smoothstep(1.35, 1.45, er) * (1.0 - smoothstep(1.95, 2.05, er)) * (0.65 + 0.35 * sin(er * 34.0));
    ring *= step(0.0, -t.y) + step(1.0, r);                            // parte de trás some atrás do planeta
    float disc = 1.0 - smoothstep(0.985, 1.0, r);
    vec3 n3 = vec3(q, sqrt(max(0.0, 1.0 - r * r)));
    float lit = clamp(dot(n3, normalize(vec3(0.7, 0.3, 0.45))), 0.0, 1.0);
    vec3 planet = mix(vec3(0.16,0.1,0.34), vec3(0.95,0.55,0.62), lit) * (0.85 + 0.15 * sin(q.y * 17.0 + q.x * 3.0));
    col = mix(col, planet, disc * 0.85);
    col = mix(col, vec3(0.75,0.82,1.0), clamp(ring, 0.0, 1.0) * 0.6);
    col += vec3(0.5,0.4,0.9) * (1.0 - smoothstep(1.0, 1.25, r)) * (1.0 - disc) * 0.35;   // atmosfera
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export function createSky(renderer, scene, theme = 'neo') {
  const t = THEMES[theme], v = (a) => ({ value: new THREE.Vector3(...a) });
  if (t.sun) SUN_DIR.set(...t.sun).normalize();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uSun: { value: SUN_DIR }, uTime: { value: 0 }, uSpace: { value: t.space }, uZen: v(t.zen), uMid: v(t.mid), uHor: v(t.hor), uLow: v(t.low) },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: frag,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), mat);
  dome.frustumCulled = false; dome.renderOrder = -10;
  scene.add(dome);

  // IBL: renderiza só o domo numa cena auxiliar -> PMREM.
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), mat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(envScene, 0, 1, 2000);
  scene.environment = envRT.texture;
  scene.environmentIntensity = t.env;
  pmrem.dispose();

  return {
    update(camPos, t) { dome.position.copy(camPos); mat.uniforms.uTime.value = t; },
    visible(on) { dome.visible = on; },
  };
}
