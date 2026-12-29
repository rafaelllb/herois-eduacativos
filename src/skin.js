// [2026-12-29] Criado: corpo com pele (manequim CC0) + traje TRAMA por shader + clipes + retarget — Rafael Brito
// Modelo/animações: "Universal Animation Library" de Quaternius, CC0 (public/models/LICENSE.txt).
// Arquitetura híbrida:
//  - CHÃO: clipes feitos por animador (parado/andar/trote/sprint/pouso/rolamento).
//  - AR/TEIA/PAREDE: não há clipes adequados; o rig-proxy de character.js (molas de anim.js) calcula a pose
//    e ela é transferida (retarget) para os ossos. A mistura entre os dois é um peso contínuo.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FEET } from './player.js';
import { damp, clamp, smoothstep } from './util.js';
import { emblemMaterial } from './suit.js';
import { ClimbIK } from './climb.js';

const V = THREE.Vector3, Q = THREE.Quaternion;
const SCALE = 1.06;                                   // quadril do manequim (0.92 m) -> quadril do herói (0.98 m)
const DOWN = new V(0, -1, 0);
const CLIPS = { idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', land: 'Jump_Land', roll: 'Roll' };

// Traje desenhado no espaço de bind (T-pose, metros): as linhas acompanham a deformação da pele.
const SUIT_PARS = /* glsl */ `
  varying vec3 vBind; varying vec3 vBindN;
  uniform sampler2D uEmblem;
  uniform vec3 uBase, uAccent, uGlow;
  float aa(float d){ float w = fwidth(d) + 1e-5; return 1.0 - smoothstep(-w, w, d); }
  float band(float v, float a, float b){ return aa(a - v) * aa(v - b); }
  // [2026-12-29] Removido: hexLine() — a trama hexagonal lia como bolinhas no traje (pedido do Rafael Brito).
`;
const SUIT_COLOR = /* glsl */ `
  vec3 p = vBind, n = normalize(vBindN), an = abs(n);
  float x = abs(p.x);
  // [2026-12-29] Alterado: cores vêm de uniforms (personalizáveis por jogador).
  vec3 cloth = uBase, black = uBase * 0.22 + 0.002, amber = uAccent, turq = uGlow;
  vec3 col = cloth;                 // [2026-12-29] Alterado: tecido liso
  vec3 glow = vec3(0.0);

  // Flancos escuros com vivo âmbar
  float torso = band(p.y, 1.0, 1.40) * step(x, 0.25);
  float flank = torso * smoothstep(0.62, 0.68, an.x);
  float edge = torso * band(an.x, 0.55, 0.65);
  col = mix(col, black, flank); glow *= 1.0 - flank;
  col = mix(col, amber, edge);

  // Manoplas e botas (peças rígidas) + anéis
  float armor = max(aa(0.60 - x), aa(p.y - 0.36));
  col = mix(col, black, armor); glow *= 1.0 - armor;
  float ring = max(band(x, 0.585, 0.605), max(band(p.y, 0.36, 0.385), max(
    band(p.y, 0.975, 1.015) * step(x, 0.25), band(p.y, 1.50, 1.525) * step(x, 0.12))));
  col = mix(col, amber, ring); glow *= 1.0 - ring;
  // Lançadores de teia (face interna do antebraço)
  float shooter = band(x, 0.63, 0.72) * smoothstep(0.75, 0.85, -n.y) * band(p.y, 1.30, 1.45);
  glow += turq * shooter * 1.6;

  // Emblema no peito e nas costas
  float front = smoothstep(0.2, 0.4, n.z), back = smoothstep(0.2, 0.4, -n.z);
  vec2 ef = vec2(p.x, p.y - 1.345) / 0.25 + 0.5, eb = vec2(-p.x, p.y - 1.33) / 0.31 + 0.5;   // acima da emenda da cintura
  // Aranha na cor "Detalhes" com um halo na cor "Brilho" (textura: vermelho = corpo, verde = halo).
  vec2 e = vec2(0.0);
  if (all(greaterThan(ef, vec2(0.0))) && all(lessThan(ef, vec2(1.0)))) e = texture2D(uEmblem, ef).rg * front;
  if (all(greaterThan(eb, vec2(0.0))) && all(lessThan(eb, vec2(1.0)))) e = max(e, texture2D(uEmblem, eb).rg * back);
  e *= step(1.0, p.y) * step(p.y, 1.49);
  float halo = e.g * (1.0 - e.r);
  col = mix(col, turq, halo); glow = mix(glow, turq * 0.9, halo);
  col = mix(col, amber, e.r); glow = mix(glow, amber * 0.6, e.r);

  // Visor angular
  float t = (x - 0.012) / 0.062;
  float top = 1.698 + 0.028 * t;
  float bottom = 1.686 - 0.010 * sin(3.14159 * clamp(t, 0.0, 1.0)) + 0.022 * t * t * t;
  float face = step(0.05, p.z) * step(0.0, n.z);
  float d = max(max(bottom - p.y, p.y - top), max(0.012 - x, x - 0.074));
  float rim = aa(d - 0.008) * face, lens = aa(d) * face;
  col = mix(col, black, rim); glow *= 1.0 - rim;
  col = mix(col, amber, lens); glow = mix(glow, amber * 2.2, lens);
  diffuseColor.rgb = col;
`;

function suitMaterial(uniforms) {
  const emblem = emblemMaterial().userData.mask;
  const m = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.25 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uEmblem = { value: emblem };
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind; varying vec3 vBindN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position; vBindN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${SUIT_PARS}\nvec3 suitGlow;`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n{ ${SUIT_COLOR} suitGlow = glow; }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += suitGlow;');
  };
  return m;
}

export class SkinnedBody {
  /** Carrega o modelo; até terminar (ou se falhar) o herói procedural continua visível. */
  static load(hero) {
    return new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/hero.glb`)
      .then((gltf) => { hero.skin = new SkinnedBody(hero, gltf); })
      .catch((err) => console.error('[skin] modelo não carregou; usando o herói procedural.', err));
  }

  constructor(hero, gltf) {
    this.hero = hero;
    this.model = gltf.scene;
    this.model.scale.setScalar(SCALE);
    this.model.rotation.y = Math.PI;                  // glTF olha +Z; o jogo usa -Z
    this.model.position.y = -FEET;
    // [2026-12-29] Removido: material preto metálico das juntas (M_Joints). Contrastando com o tecido, ombros,
    // cotovelos, joelhos e dedos liam como bolinhas (pedido do Rafael Brito). Juntas usam o mesmo traje.
    const suit = suitMaterial(hero.suitUniforms);
    this.model.traverse((o) => {
      if (!o.isMesh) return;
      o.material = suit;
      o.castShadow = true; o.frustumCulled = false;
    });

    const bone = (name) => {
      const b = this.model.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(`DEF-${name}`));
      if (!b) throw new Error(`osso ausente: ${name}`);
      return b;
    };
    // Poses de bind no espaço do corpo (medidas antes de qualquer clipe).
    this.model.updateMatrixWorld(true);
    const bindQ = (b) => b.getWorldQuaternion(new Q());
    const bindP = (b) => b.getWorldPosition(new V());
    /** Rotação que leva a direção de bind (osso->filho) ao repouso do proxy (-Y). */
    const align = (a, b) => new Q().setFromUnitVectors(bindP(b).sub(bindP(a)).normalize(), DOWN);

    // Mapa osso <- junta(s) do proxy. Ordem importa: pais antes dos filhos.
    this.map = [];
    const add = (name, from, to = from, k = 0, fix = null) => {
      const b = bone(name), c = bindQ(b);
      if (fix) c.premultiply(fix);
      this.map.push({ bone: b, from, to, k, c, q: new Q() });
    };
    const { pelvis, torso, neck, arms, legs } = hero;
    add('hips', pelvis);
    add('spine.001', pelvis, torso, 0.4); add('spine.002', pelvis, torso, 0.75); add('spine.003', torso);
    add('neck', torso, neck, 0.5); add('head', neck);
    ['L', 'R'].forEach((s, i) => {                    // .L = índice 0 do proxy
      const a = arms[i], l = legs[i];
      const upper = align(bone(`upper_arm.${s}`), bone(`forearm.${s}`));
      const fore = align(bone(`forearm.${s}`), bone(`hand.${s}`));
      add(`shoulder.${s}`, torso);
      add(`upper_arm.${s}`, a.shoulder, a.shoulder, 0, upper);
      add(`forearm.${s}`, a.elbow, a.elbow, 0, fore);
      add(`hand.${s}`, a.hand, a.hand, 0, fore);
      const shin = align(bone(`shin.${s}`), bone(`foot.${s}`));
      add(`thigh.${s}`, l.hip, l.hip, 0, align(bone(`thigh.${s}`), bone(`shin.${s}`)));
      add(`shin.${s}`, l.knee, l.knee, 0, shin);
      add(`foot.${s}`, l.foot, l.foot, 0, shin);
    });
    this.hands = [bone('hand.L'), bone('hand.R')];
    this.footL = bone('foot.L'); this.footR = bone('foot.R');
    const chain = (a, b, c) => ({ upper: bone(a), lower: bone(b), end: bone(c) });
    this.climb = new ClimbIK([chain('upper_arm.L', 'forearm.L', 'hand.L'), chain('upper_arm.R', 'forearm.R', 'hand.R'),
      chain('thigh.L', 'shin.L', 'foot.L'), chain('thigh.R', 'shin.R', 'foot.R')]);
    this.rig = { hips: bone('hips'), spine: bone('spine.001'), chest: bone('spine.003'), head: bone('head'), armL: bone('upper_arm.L'), armR: bone('upper_arm.R') };
    // O mixer só reescreve um osso quando o valor do clipe muda; guardamos a saída dele para
    // restaurar antes de cada update, senão o retarget do quadro anterior "gruda".
    this.bones = [];
    this.model.traverse((o) => { if (o.isBone) this.bones.push({ o, q: o.quaternion.clone(), p: o.position.clone() }); });

    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    for (const [key, name] of Object.entries(CLIPS)) {
      const clip = THREE.AnimationClip.findByName(gltf.animations, name);
      if (!clip) throw new Error(`clipe ausente: ${name}`);
      const a = this.mixer.clipAction(clip);
      a.play(); a.setEffectiveWeight(key === 'idle' ? 1 : 0);
      this.actions[key] = a;
    }

    // Só agora (nada mais pode falhar) troca o visual procedural pelo modelo.
    hero.spin.traverse((o) => { if (o.isMesh) o.visible = false; });
    hero.body.add(this.model);

    this.w = 1; this.cycle = 0; this.landT = -1; this.landClip = 'land'; this.hs = 0;
    this._inv = new Q(); this._a = new Q(); this._b = new Q(); this._p = new Q(); this._v = new V(); this._v2 = new V(); this._e = new THREE.Euler();
  }

  land(speed) {
    if (speed < 9) return;
    this.landClip = speed > 26 && this.hs > 5 ? 'roll' : 'land';   // queda forte correndo vira rolamento
    this.landT = 0;
  }

  /** Pesos da locomoção por velocidade; a passada é sincronizada entre andar/trote/sprint. */
  _clips(dt, state, hs, time) {
    const A = this.actions;
    const move = smoothstep(0.2, 1.8, hs), jog = smoothstep(2, 6, hs), sprint = smoothstep(9, 15.5, hs);
    const w = { idle: 1 - move, walk: move * (1 - jog), jog: move * jog * (1 - sprint), sprint: move * jog * sprint, land: 0, roll: 0 };

    // Metros por ciclo de cada clipe; cadência limitada para as pernas não virarem hélice.
    const stride = w.walk * 1.6 + w.jog * 3.6 + w.sprint * 5.8;
    if (stride > 0.01) this.cycle = (this.cycle + dt * Math.min(2.4, hs / (stride / move))) % 1;
    for (const k of ['walk', 'jog', 'sprint']) A[k].time = this.cycle * A[k].getClip().duration;
    A.idle.time = time % A.idle.getClip().duration;

    if (this.landT >= 0) {
      const a = A[this.landClip], dur = a.getClip().duration / (this.landClip === 'roll' ? 1.5 : 1.3);
      this.landT += dt;
      const u = this.landT / dur;
      if (u >= 1 || state !== 'ground') this.landT = -1;
      else {
        const env = Math.min(1, this.landT / 0.07) * (1 - smoothstep(0.65, 1, u));
        // Pouso parado cede espaço à corrida assim que o jogador anda.
        const k = env * (this.landClip === 'land' ? 1 - 0.7 * smoothstep(2, 9, hs) : 1);
        for (const key in w) w[key] *= 1 - k;
        w[this.landClip] = k;
        a.time = u * a.getClip().duration * 0.98;
      }
    }
    for (const key in w) A[key].setEffectiveWeight(w[key]);
  }

  /** Gira um osso em torno de um eixo do CORPO (independe do eixo local do rig). */
  _twist(bone, x, y, z) {
    bone.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(this._p).premultiply(this._inv);      // pai no espaço do corpo
    this._b.setFromEuler(this._e.set(x, y, z));
    // local' = P^-1 * delta * P * local
    bone.quaternion.premultiply(this._a.copy(this._p).invert().multiply(this._b).multiply(this._p));
  }

  /**
   * [2026-12-29] Criado: camada aditiva sobre os clipes de chão — Rafael Brito
   * Os clipes são neutros (em linha reta, velocidade constante). Aqui entram: torção quadril x ombros,
   * braçada mais ampla, inclinação ao arrancar/frear e tombo nas curvas.
   */
  _flair(k, hs) {
    const { hero } = this;
    const run = k * smoothstep(1, 9, hs);
    // Fase real da passada lida dos pés (>0: pé direito à frente), sem depender do clipe.
    const stride = clamp((this.footL.getWorldPosition(this._v).applyQuaternion(this._inv).z
      - this.footR.getWorldPosition(this._v2).applyQuaternion(this._inv).z), -1, 1);
    const [dx, , dz] = hero.anim.drag.map((s) => s.x);
    const lean = clamp(dz * 0.55, -0.4, 0.4) * k;          // aceleração p/ frente (-Z) inclina o tronco p/ frente
    const bank = clamp(hero.turn * 0.07 - dx * 0.15, -0.3, 0.3) * run;
    const tw = stride * run;
    const { hips, spine, chest, head, armL, armR } = this.rig;
    this._twist(hips, 0, tw * 0.2, bank * 0.4 + tw * 0.06);
    this._twist(spine, lean * 0.6 - 0.07 * run, -tw * 0.28, bank * 0.4);
    this._twist(chest, lean * 0.4, -tw * 0.24, bank * 0.3);
    this._twist(head, -lean * 0.7 + 0.05 * run, tw * 0.3, -bank * 0.8);
    this._twist(armL, tw * 0.45, 0, -0.1 * run);
    this._twist(armR, -tw * 0.45, 0, 0.1 * run);
  }

  update(dt, state, hs, time) {
    this.hs = hs;
    const grounded = state === 'ground';
    this.w = damp(this.w, grounded ? 0 : 1, grounded ? 15 : 18, dt);   // saída do chão rápida: o impulso do pulo precisa aparecer

    for (const b of this.bones) { b.o.quaternion.copy(b.q); b.o.position.copy(b.p); }
    this._clips(dt, state, hs, time);
    this.mixer.update(0);                             // tempos e pesos são definidos manualmente acima
    for (const b of this.bones) { b.q.copy(b.o.quaternion); b.p.copy(b.o.position); }

    const { hero } = this;
    this.model.position.y = -FEET + hero.pelvis.position.y * this.w;
    hero.root.updateMatrixWorld(true);
    this._inv.copy(hero.body.getWorldQuaternion(this._a)).invert();

    if (this.w > 0.001) {
      for (const m of this.map) {
        // Alvo (espaço do corpo) = rotação da junta do proxy * bind alinhado.
        m.from.getWorldQuaternion(this._a).premultiply(this._inv);
        if (m.to !== m.from) this._a.slerp(m.to.getWorldQuaternion(this._b).premultiply(this._inv), m.k);
        this._a.multiply(m.c);
        m.bone.parent.getWorldQuaternion(this._p).premultiply(this._inv).invert();
        m.bone.quaternion.slerp(this._p.multiply(this._a), this.w);
      }
    }
    if (this.w < 0.99) this._flair(1 - this.w, hs);
    this.model.updateMatrixWorld(true);
    // [2026-12-29] Removido: faixas do pescoço (liam como capa) — pedido: sem capa ou parecido — Rafael Brito
  }
}
