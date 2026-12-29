// [2026-12-17] Criado: bootstrap, loop de jogo (passo fixo 120 Hz + interpolação), HUD, modos de jogo — Rafael Brito
// [2026-12-29] Alterado: co-op local para 2 jogadores com tela dividida dinâmica.
//  - Cada jogador tem física, mira, herói, teia, câmera e pontuação próprios (players[i]).
//  - Juntos: UMA câmera enquadra os dois. Longe (ou sem linha de visão): a tela divide em duas.
// Arquitetura: fixed-timestep p/ física determinística (independente de FPS) + render interpolado.
// Resolução dinâmica mantém ~60 fps em GPUs integradas sem o jogador precisar mexer em opções.
import * as THREE from 'three';
import { createCity, HALF } from './city.js';
import { createSky, SUN_DIR } from './sky.js';
import { createTraffic } from './traffic.js';
import { Input } from './input.js';
import { Player, R } from './player.js';
import { Aim } from './aim.js';
import { CHARACTERS } from './characters.js';
import { WebSystem } from './web.js';
import { CameraRig } from './camera.js';
import { createFX, createStreaks } from './fx.js';
import { GameAudio } from './audio.js';
import { Course } from './objectives.js';
import { createLobby, navigateMenu } from './lobby.js';
import { clamp, smoothstep } from './util.js';
import { createRecife, PLACES } from './recife/world.js';
import { createFauna } from './recife/fauna.js';
import { createMapOverlay } from './recife/map.js';
import { createSigns } from './edu/signs.js';
import { createGrass } from './recife/grass.js';
import { createReader } from './edu/reader.js';
import { createEdu } from './edu/game.js';
import { KINDS, LEVELS } from './edu/content.js';

const STEP = 1 / 120;
const SPLIT_AT = 30, MERGE_AT = 22;   // histerese (m): evita a tela ficar piscando entre os modos
const $ = (id) => document.getElementById(id);

// ---------- Renderer / cena ----------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
const MAX_PR = pixelRatio;
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight, false);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x7a5a9e, 0.00085);   // [2026-12-29] Alterado: crepúsculo violeta (cenário futurista)

// [2026-12-29] Criado: escolha de mapa (Recife Centro, Boa Viagem ou cidade futurista) — trocar recarrega a página.
// [2026-12-29] Alterado: os botões do Recife são PONTOS DE PARTIDA do mesmo mundo (a cidade inteira) — Rafael Brito
const MAPS = { ...Object.fromEntries(Object.entries(PLACES).map(([k, p]) => [k, `Recife · ${p.label}`])), neo: 'Cidade do futuro' };
const mapName = (() => { const m = new URLSearchParams(location.search).get('mapa') ?? localStorage.getItem('webline.map'); return m in MAPS ? m : 'centro'; })();
const isRecife = mapName !== 'neo';

const sky = createSky(renderer, scene, isRecife ? 'recife' : 'neo');
const hemi = new THREE.HemisphereLight(0x7f9cff, 0xc070c8, 0.55); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffa0a0, 3.6);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
const SH = 230;
Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 10, far: 1800 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.9;
scene.add(sun, sun.target);

// Os dois tipos de mapa expõem: collision, spawn, half, isLand, splashY, update(t, dt).
const city = isRecife ? await createRecife(scene, mapName) : (() => {
  const c = createCity(scene), traffic = createTraffic(scene), blink = c.update;
  return { ...c, half: HALF, update(t, dt) { blink(t); traffic.update(dt); } };
})();
const col = city.collision;
if (isRecife) {                                              // luz tropical de manhã
  scene.fog.color.set(0xb7d3ea); scene.fog.density = 0.00055;
  hemi.color.set(0xcfe4ff); hemi.groundColor.set(0xd9b98a); hemi.intensity = 0.95;
  sun.color.set(0xfff0d8); sun.intensity = 3.0;
}

const airFog = { color: scene.fog.color.getHex(), density: scene.fog.density };
const input = new Input(canvas);
const audio = new GameAudio();
const streaks = createStreaks(scene);
const course = new Course(scene, col, city.spawn, city.rings);
const fauna = isRecife ? createFauna(scene, city) : null;
// ---------- Jogo educativo (só no Recife): placas, leitura, missões e perigos ----------
const places = isRecife ? await fetch(`${import.meta.env.BASE_URL}recife/city/places.json`).then((r) => r.json()) : null;
const major = isRecife ? await fetch(`${import.meta.env.BASE_URL}recife/city/major.json`).then((r) => r.json()) : null;
const signs = isRecife ? createSigns(scene, city, places) : null;
const lawn = isRecife ? createGrass(scene, city) : null;
const reader = createReader({
  onOpen() { game.mode = 'reading'; if (document.pointerLockElement) document.exitPointerLock(); },
  // A tecla que fechou a placa (T/Enter) não pode reabri-la no quadro seguinte.
  onClose() { game.mode = 'playing'; input.endFrame(); input.lock(); },
});
const edu = isRecife ? createEdu(scene, city, signs, {
  reader,
  players: () => game.count,
  award(points) { for (const p of active()) p.score += points; toast(`+${points} PONTOS`, '#ffd25a'); },
  toast: (text, color) => toast(text, color),
  sound: () => audio.ring(3),
}) : null;

const worldMap = isRecife ? createMapOverlay(city, {
  players: () => active().map((p) => ({ pos: p.player.pos, facing: p.hero.facing })),
  target: () => edu.target,
  places: () => signs.all,
  teleport(x, z) {
    let px = x; while (!city.isLand(px, z) && px > -city.hw) px -= 10;      // clicou no mar/rio: vai para a margem
    for (const p of active()) { p.player.respawn(new THREE.Vector3(px + p.i * 2.4, 60, z)); p.web.release(); }
    for (const v of views) v.rig.initialized = false;
    toast(city.bairroAt(px, z).toUpperCase(), '#7fd6ff');
  },
  close: () => { if (game.mode === 'map') { game.mode = 'playing'; input.lock(); } },
}) : null;

/** Rua/avenida e lugar (praça, parque...) onde o jogador está, para a tela. */
function whereAmI(pos) {
  let street = '', best = 22;
  for (const r of major) {
    if (!r.n) continue;
    for (let i = 2; i < r.p.length; i += 2) {
      const ax = r.p[i - 2], az = r.p[i - 1], dx = r.p[i] - ax, dz = r.p[i + 1] - az;
      const t = clamp(((pos.x - ax) * dx + (pos.z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const d = Math.hypot(pos.x - ax - dx * t, pos.z - az - dz * t);
      if (d < best) { best = d; street = r.n; }
    }
  }
  let place = '', size = Infinity;
  for (const s of signs.all) {
    if (s.kind === 'avenida') continue;
    const r = s.kind === 'marco' ? 30 : Math.max(20, s.r ?? 0);
    if (r < size && Math.hypot(pos.x - s.x, pos.z - s.z) < r) { size = r; place = `${KINDS[s.kind]?.icon ?? '🏛️'} ${s.name}`; }
  }
  return { street, place };
}

// ---------- Vistas (câmera + pós-processamento) ----------
function makeView() {
  const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.3, 6000);
  const fx = createFX(renderer, scene, camera);
  if (isRecife) fx.bloom.strength = 0.12;                    // de dia, brilho discreto
  return { camera, rig: new CameraRig(camera, col), fx };
}
const views = [makeView(), makeView()];          // [0] também é a vista única/compartilhada

// ---------- Jogadores ----------
const newCtl = () => ({ moveX: 0, moveY: 0, swingHeld: false, swingEdge: false, zipEdge: false, jumpEdge: false, modeEdge: false, sprint: false, dive: false, reel: false, respawn: false, lookX: 0, lookY: 0 });
function makePlayer(i) {
  const el = (cls) => { const e = document.createElement('div'); e.className = cls; $('views').appendChild(e); return e; };
  const pane = el('pane');
  pane.innerHTML = `<div class="panel score"><div class="lbl">JOGADOR ${i + 1}</div><div class="big pts">0</div><div class="combo"></div></div>
    <div class="speed"><b>0</b><small>KM/H</small><div class="speedbar"><i></i></div></div>`;
  const q = (s) => pane.querySelector(s);
  return {
    i, player: new Player(col, city.half, city.isLand, city.splashY, city), aim: Object.assign(new Aim(col), { kites: city.kites }), char: 'trama', hero: CHARACTERS.trama.make(scene), web: new WebSystem(scene), ctl: newCtl(),
    hud: { pane, pts: q('.pts'), combo: q('.combo'), kmh: q('.speed b'), bar: q('.speedbar i'),
      reticle: el('reticle'), anchor: el('anchor'), arrow: el('arrow'), dist: el('dist'), partner: el('partner'), read: el('read') },
    near: null,
    score: 0, rings: 0, vmax: 0, air: { t: 0, pts: 0 }, combo: 1, hitFlash: 0, stepEvt: 0,
  };
}
const players = [makePlayer(0), makePlayer(1)];

const game = {
  mode: 'menu',           // menu | playing | paused | over
  race: true, time: 60, t: 0, acc: 0, hintT: 0,
  count: 1,               // jogadores ativos
  split: false, splitT: 0,
};
const active = () => players.slice(0, game.count);

const show = (id, on) => $(id).classList.toggle('show', on);
function toast(text, color) {
  const box = $('toasts');
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = text;
  if (color) d.style.color = color;
  box.appendChild(d); setTimeout(() => d.remove(), 1450);
  while (box.children.length > 3) box.firstChild.remove();
}
const tag = (p) => (game.count > 1 ? `J${p.i + 1} · ` : '');

// ---------- Layout ----------
function viewRects() {
  const w = innerWidth, h = innerHeight;
  if (!game.split) return [{ x: 0, w, h }];
  const half = Math.floor(w / 2);
  return [{ x: 0, w: half - 2, h }, { x: half + 2, w: w - half - 2, h }];
}
function layout() {
  renderer.setSize(innerWidth, innerHeight, false);
  viewRects().forEach((r, i) => {
    views[i].camera.aspect = r.w / r.h; views[i].camera.updateProjectionMatrix();
    views[i].fx.setSize(r.w, r.h, pixelRatio);
  });
  $('divider').style.display = game.split ? 'block' : 'none';
  for (const p of players) {
    p.hud.pane.style.display = p.i < game.count ? '' : 'none';
    p.hud.pane.style.left = game.count > 1 ? `${p.i * 50}%` : '0';
    p.hud.pane.style.width = game.count > 1 ? '50%' : '100%';
    p.hud.pane.classList.toggle('left', game.count > 1 && p.i === 0);
  }
}
addEventListener('resize', layout);

/** Liga/desliga o 2º jogador e aplica as cores escolhidas. */
function applyLobby({ players: count, colors }) {
  players.forEach((p, i) => {
    // [2026-12-29] Criado: troca de personagem (aparência + atributos físicos) — Rafael Brito
    const { char } = colors[i];
    if (p.char !== char) { scene.remove(p.hero.root); p.hero = CHARACTERS[char].make(scene); p.char = char; p.web.release(); }
    p.player.stats = CHARACTERS[char].stats;
    p.hero.setColors(colors[i]);
  });
  game.count = count;
  // Sombra menor com 2 vistas: o mapa é redesenhado uma vez por vista.
  const size = count > 1 ? 2048 : 4096;
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  for (const p of players) {
    const on = p.i < count;
    p.hero.root.visible = on;
    if (!on) { p.web.release(); for (const k of ['reticle', 'anchor', 'arrow', 'dist', 'partner', 'read']) p.hud[k].style.display = 'none'; }
    else for (const k of ['reticle', 'anchor', 'arrow', 'dist', 'partner', 'read']) p.hud[k].style.display = '';
  }
  placeAtSpawn();
  layout();
}
/** J2 nasce ao lado do J1, num ponto livre: há caixas no telhado que separariam os dois. */
function spawnOf(i) {
  const s = city.spawn;
  if (i === 0) return s.clone();
  const h = {};
  // [2026-12-29] Alterado: -x primeiro. A câmera do menu olha para +z, então +x aparece à ESQUERDA da tela: o J2
  // surgia do lado oposto ao painel de cores dele, e mudar a cor de um lado pintava o herói do outro — Rafael Brito
  for (const [dx, dz] of [[-2.4, 0], [-2, 2], [-2, -2], [0, 2.4], [0, -2.4], [2.4, 0], [2, 2], [2, -2]]) {
    const d = Math.hypot(dx, dz);
    if (col.pointInside(s.x + dx, s.y, s.z + dz, R + 0.2)) continue;
    if (!col.raycast(s.x, s.y, s.z, dx / d, 0, dz / d, d + R, h)) return new THREE.Vector3(s.x + dx, s.y, s.z + dz);
  }
  return new THREE.Vector3(s.x, s.y + 2, s.z);
}
function placeAtSpawn() {
  for (const p of players) { p.player.respawn(spawnOf(p.i)); p.player.state = 'ground'; }
}

// ---------- Fluxo de jogo ----------
// [2026-12-29] Alterado: três modos — missões (educativo), explorar e corrida de anéis — Rafael Brito
function startGame(kind) {
  const race = kind === 'race';
  game.kind = kind; game.race = race; game.time = 60; game.split = false; game.splitT = 0; game.acc = 0;
  course.reset();
  placeAtSpawn();
  const rings = race || !isRecife;                           // no Recife, anéis só na corrida
  course.cur.visible = course.nxt.visible = course.beam.visible = rings;
  $('ringbox').style.display = rings ? '' : 'none';
  edu?.start(kind, players[0].player.pos);
  for (const p of players) {
    Object.assign(p, { score: 0, rings: 0, vmax: 0, combo: 1, hitFlash: 0 }); p.air.t = p.air.pts = 0;
    Object.assign(p.ctl, newCtl()); p.web.release();
  }
  for (const v of views) { v.rig.yaw = city.startYaw ?? 0; v.rig.pitch = -0.12; v.rig.extra = 0; v.rig.initialized = false; }
  $('timer').style.display = race ? '' : 'none';
  $('hint').innerHTML = game.count > 1
    ? '<div><kbd>J1</kbd> WASD · <kbd>E</kbd> balançar · <kbd>Espaço</kbd> pular</div><div><kbd>J2</kbd> setas · <kbd>K</kbd> balançar · <kbd>J</kbd> pular (ou controle)</div><div>Parede: <kbd>V</kbd>/<kbd>H</kbd>/<kbd>Y</kbd> alterna escalar e correr</div>'
    : '<div><kbd>Mouse E</kbd>/<kbd>E</kbd>/<kbd>RT</kbd> balançar · <kbd>Q</kbd>/<kbd>LT</kbd> web-zip · <kbd>Espaço</kbd>/<kbd>A</kbd> pular</div><div><kbd>Shift</kbd> correr · <kbd>Ctrl</kbd> mergulho · <kbd>R</kbd> reposicionar</div><div>Parede: <kbd>Shift</kbd> escala rápido · <kbd>V</kbd>/<kbd>Y</kbd> escalar ou correr · <kbd>Ctrl</kbd> soltar</div>';
  if (active().some((p) => p.player.stats.roll)) {
    $('hint').innerHTML += '<div><b>Coandu:</b> <kbd>E</kbd>/<kbd>RT</kbd> (J2 <kbd>K</kbd>) rola longe · de novo para · <kbd>Shift</kbd> dispara</div>';
  }
  document.body.classList.add('playing');
  show('menu', false); show('over', false); show('pause', false);
  document.activeElement?.blur?.();
  game.mode = 'playing'; game.hintT = 0; $('hint').style.opacity = 0.75;
  layout();
  audio.start(); audio.resume();
  input.lock();
}
function toMenu() {
  game.mode = 'menu'; game.split = false; document.body.classList.remove('playing');
  show('menu', true); show('pause', false); show('over', false);
  edu?.stop();
  placeAtSpawn(); for (const p of players) p.web.release();
  layout();
  if (document.pointerLockElement) document.exitPointerLock();
}
function pause() {
  if (game.mode !== 'playing') return;
  game.mode = 'paused'; show('pause', true);
  if (document.pointerLockElement) document.exitPointerLock();
}
function resume() {
  if (game.mode !== 'paused') return;
  game.mode = 'playing'; show('pause', false); document.activeElement?.blur?.(); audio.resume(); input.lock();
}
function gameOver() {
  game.mode = 'over';
  const line = (p) => `<div class="stat">${game.count > 1 ? `Jogador ${p.i + 1} — ` : ''}Anéis: <b>${p.rings}</b> · Pontos: <b>${Math.floor(p.score)}</b> · Máx.: <b>${Math.round(p.vmax * 3.6)}</b> km/h</div>`;
  let html = active().map(line).join('');
  if (game.count > 1) {
    const [a, b] = players.map((p) => Math.floor(p.score));
    html += `<div class="stat"><b>${a === b ? 'EMPATE' : `JOGADOR ${a > b ? 1 : 2} VENCEU`}</b></div>`;
  }
  $('results').innerHTML = html;
  show('over', true); document.body.classList.remove('playing');
  if (document.pointerLockElement) document.exitPointerLock();
}
$('btnRace').onclick = () => startGame('race');
$('btnFree').onclick = () => startGame('free');
$('btnAgain').onclick = () => startGame('race');
$('btnMissions').onclick = () => startGame('missions');
if (edu) {                                                   // nível das contas
  for (const [key, text] of Object.entries(LEVELS)) {
    const b = document.createElement('button');
    b.className = `alt${key === edu.level ? ' sel' : ''}`; b.textContent = text;
    b.onclick = () => { edu.level = key; for (const o of $('levels').querySelectorAll('button')) o.classList.toggle('sel', o === b); };
    $('levels').appendChild(b);
  }
} else { $('levels').style.display = $('btnMissions').style.display = 'none'; }
$('btnMenu').onclick = toMenu;
$('btnQuit').onclick = toMenu;
$('btnResume').onclick = resume;
$('pause').addEventListener('click', (e) => { if (e.target.id === 'pause') resume(); });
input.onLockChange = (locked) => { if (!locked) pause(); };
addEventListener('keydown', (e) => {
  if (game.mode === 'reading') { if (!e.repeat) { if (e.code === 'Enter' || e.code === 'NumpadEnter') e.preventDefault(); reader.key(e.code); } return; }
  // [2026-12-29] Criado: M abre o mapa da cidade (clique para viajar).
  if (e.code === 'KeyM' && worldMap) {
    if (game.mode === 'playing') { game.mode = 'map'; worldMap.open(); if (document.pointerLockElement) document.exitPointerLock(); }
    else if (game.mode === 'map') worldMap.close();
  }
  if (e.code === 'Escape' && game.mode === 'map') { worldMap.close(); return; }
  if (e.code === 'Escape') pause();          // sem pointer lock (partida só com controle)
  if (e.code === 'KeyF') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); }
});
// O navegador só libera o áudio após um gesto; botão de controle nem sempre conta como um.
for (const ev of ['keydown', 'pointerdown']) addEventListener(ev, () => audio.resume());

const lobby = createLobby($('lobby'), applyLobby);
for (const [key, label] of Object.entries(MAPS)) {
  const b = document.createElement('button');
  b.className = `alt${key === mapName ? ' sel' : ''}`; b.textContent = label;
  b.onclick = () => {
    if (key === mapName) return;
    try { localStorage.setItem('webline.map', key); } catch { /* sem armazenamento: o parâmetro na URL basta */ }
    location.search = `?mapa=${key}`;
  };
  $('maps').appendChild(b);
}
$('credit').style.display = isRecife ? '' : 'none';

// ---------- Eventos de gameplay ----------
function handleEvents(p) {
  const { player, hero, web } = p;
  const rig = views[game.split ? p.i : 0].rig;
  for (const e of player.events) {
    switch (e.type) {
      case 'attach': web.attach(hero.handWorld[e.hand], e.point, e.normal); audio.thwip(); if (e.kite) placeKite(p.i, e.point); break;
      case 'zip': web.attachZip(hero.handWorld[e.hand], e.point, e.normal); audio.zip(); rig.shake(0.15); break;
      case 'zipEnd': web.release(); break;
      case 'release': web.release(); audio.release(); if (e.jump) hero.jump(); break;
      case 'whiff': audio.whiff(); break;
      case 'mode': toast(`${tag(p)}${e.mode === 'climb' ? 'ESCALADA' : 'CORRIDA NA PAREDE'}`, '#7fd6ff'); break;
      case 'jump': hero.jump(); audio.jump(); break;
      case 'roll': audio.zip(); rig.shake(0.2); break;
      case 'land': hero.land(e.speed); rig.shake(clamp(e.speed / 80, 0, 0.7)); audio.land(e.speed); p.hitFlash = Math.max(p.hitFlash, clamp((e.speed - 35) / 40, 0, 0.6)); break;
      case 'impact': rig.shake(clamp(e.power / 60, 0.1, 0.8)); audio.impact(e.power); p.hitFlash = Math.max(p.hitFlash, clamp(e.power / 70, 0, 0.7)); break;
      case 'splash': audio.splash(); if (!isRecife) toast(`${tag(p)}ÁGUA! REPOSICIONADO`, '#7fd6ff'); else if (e.power > 18) rig.shake(0.3); break;
      case 'vault': audio.jump(); toast(`${tag(p)}VAULT`, '#ffb830'); break;
      default: break;
    }
  }
  player.events.length = 0;
}

/** Reposicionar: no co-op volta para junto do parceiro. */
function respawn(p) {
  const other = game.count > 1 ? players[1 - p.i].player : null;
  p.player.respawn(other ? other.pos.clone().add(new THREE.Vector3(0, 4, 0)) : city.spawn);
  p.web.release(); toast(`${tag(p)}REPOSICIONADO`);
}

// ---------- Pipas (âncora no céu quando não há prédio por perto) ----------
const kiteGeo = new THREE.BufferGeometry();
kiteGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 2, 0, -1.4, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1.4, 0, 0, -1.4, 0, 0, 0, -2, 0, 0, 0, 0, 0, 0, 0, 0, -2, 0, 1.4, 0, 0], 3));
kiteGeo.setAttribute('color', new THREE.Float32BufferAttribute([1, .1, .1, 1, .1, .1, 1, .1, .1, 1, .8, 0, 1, .8, 0, 1, .8, 0, 0, .4, 1, 0, .4, 1, 0, .4, 1, .1, .7, .2, .1, .7, .2, .1, .7, .2], 3));
const kites = [0, 1].map(() => {
  const k = new THREE.Mesh(kiteGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  k.visible = false; scene.add(k); return k;
});
function placeKite(i, point) { kites[i].position.copy(point); kites[i].visible = true; kites[i].userData.t = 2.5; }
function updateKites(dt) {
  kites.forEach((k, i) => {
    if (!k.visible) return;
    if (!players[i].player.rope.active) k.userData.t -= dt; else k.userData.t = 2.5;
    k.visible = k.userData.t > 0;
    k.rotation.set(0.35, views[game.split ? i : 0].rig.yaw, Math.sin(game.t * 2.3 + i) * 0.2);
  });
}

// ---------- Tela dividida ----------
const _hit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
/** Juntos só se perto E se nada (prédio) separar os dois: senão a câmera compartilhada entraria na parede. */
function updateSplit(dt) {
  let split = false;
  if (game.count > 1) {
    const a = players[0].player.pos, b = players[1].player.pos;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz);
    const blocked = d > 8 && col.raycast(a.x, a.y, a.z, dx / d, dy / d, dz / d, d, _hit);
    split = game.split ? d > MERGE_AT || blocked : d > SPLIT_AT || blocked;
  }
  game.splitT += dt;
  if (split === game.split || game.splitT < 0.6) return;
  const [r0, r1] = [views[0].rig, views[1].rig];
  if (split) {
    // As duas câmeras partem do mesmo ângulo, para o controle não "virar" na hora da divisão.
    Object.assign(r1, { yaw: r0.yaw, pitch: r0.pitch });
  } else {
    r0.yaw += Math.atan2(Math.sin(r1.yaw - r0.yaw), Math.cos(r1.yaw - r0.yaw)) / 2;
    r0.pitch = (r0.pitch + r1.pitch) / 2;
  }
  r0.initialized = r1.initialized = false; r0.extra = r1.extra = 0;
  game.split = split; game.splitT = 0;
  layout();
}

const _mid = { prev: new THREE.Vector3(), pos: new THREE.Vector3(), vel: new THREE.Vector3(), speed: 0, hSpeed: 0, state: 'air', diving: false };
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
/** "Jogador virtual" no ponto médio, para reaproveitar o CameraRig na vista compartilhada. */
function midpoint(alpha) {
  const [p, q] = [players[0].player, players[1].player];
  _a.copy(p.prev).lerp(p.pos, alpha); _b.copy(q.prev).lerp(q.pos, alpha);
  _mid.pos.copy(_a).add(_b).multiplyScalar(0.5); _mid.prev.copy(_mid.pos);
  _mid.vel.copy(p.vel).add(q.vel).multiplyScalar(0.5);
  _mid.speed = _mid.vel.length(); _mid.hSpeed = Math.hypot(_mid.vel.x, _mid.vel.z);
  _mid.state = p.state === q.state ? p.state : 'air';
  _mid.diving = p.diving && q.diving;
  views[0].rig.extra = _a.distanceTo(_b) * 0.75;
  return _mid;
}

function updateCameras(dt, alpha) {
  if (game.mode === 'menu') {
    // Câmera cinematográfica orbitando os heróis no menu (prévia das cores).
    const { camera, rig } = views[0];
    const c = _a.copy(players[0].player.pos); if (game.count > 1) c.add(players[1].player.pos).multiplyScalar(0.5);
    const a = Math.PI + Math.sin(game.t * 0.25) * 0.5;
    camera.position.set(c.x + Math.sin(a) * 6, c.y + 0.9, c.z + Math.cos(a) * 6);
    camera.lookAt(c.x, c.y + 0.3, c.z); camera.fov = 50; camera.updateProjectionMatrix();
    rig.initialized = false;
  } else if (game.mode === 'playing' || game.mode === 'over' || game.mode === 'reading') {
    if (game.split) {
      for (const p of active()) views[p.i].rig.update(dt, p.player, alpha, { x: p.ctl.lookX, y: p.ctl.lookY }, input.idleLook(p.i), input.sensitivity);
    } else {
      const list = active();
      const look = { x: list.reduce((s, p) => s + p.ctl.lookX, 0), y: list.reduce((s, p) => s + p.ctl.lookY, 0) };
      const idle = Math.min(...list.map((p) => input.idleLook(p.i)));
      views[0].rig.update(dt, game.count > 1 ? midpoint(alpha) : players[0].player, game.count > 1 ? 1 : alpha, look, idle, input.sensitivity);
    }
  }
  for (const v of views) v.camera.updateMatrixWorld(true);
}

// ---------- Luz do sol segue a vista (com snap ao texel p/ evitar tremulação de sombra) ----------
const _lx = new THREE.Vector3(), _ly = new THREE.Vector3();
function updateSun(center) {
  const texel = (SH * 2) / sun.shadow.mapSize.x;
  _lx.crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
  _ly.crossVectors(SUN_DIR, _lx).normalize();
  const a = center.dot(_lx), b = center.dot(_ly);
  const sa = Math.round(a / texel) * texel, sb = Math.round(b / texel) * texel;
  sun.target.position.copy(center).addScaledVector(_lx, sa - a).addScaledVector(_ly, sb - b);
  sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 900);
  sun.target.updateMatrixWorld();
}

// ---------- HUD ----------
const _p = new THREE.Vector3(), _f = new THREE.Vector3(), _s = new THREE.Vector3(), _goal = new THREE.Vector3();
/** Projeta um ponto na vista; fora da tela, gruda na borda. */
function project(point, camera, r) {
  _f.copy(point).sub(camera.position);
  camera.getWorldDirection(_s);
  const behind = _f.dot(_s) < 0;
  _s.copy(point).project(camera);
  let sx = _s.x, sy = _s.y;
  if (behind) { sx = -sx; sy = -sy; }
  const on = !behind && Math.abs(sx) < 0.92 && Math.abs(sy) < 0.88;
  if (!on) { const m = Math.max(Math.abs(sx) / 0.88, Math.abs(sy) / 0.82, 0.0001); sx /= m; sy /= m; }
  return { on, angle: Math.atan2(sx, sy), x: r.x + (sx * 0.5 + 0.5) * r.w, y: (-sy * 0.5 + 0.5) * r.h };
}
const place = (el, x, y) => { el.style.left = `${x}px`; el.style.top = `${y}px`; };

function updateHUD() {
  const rects = viewRects(), ring = course.current;
  const goal = edu?.target ? _goal.set(edu.target.x, 6, edu.target.z) : course.cur.visible ? ring : null;
  for (const p of active()) {
    const k = game.split ? p.i : 0, r = rects[k], camera = views[k].camera;
    const { hud, player, aim } = p;
    hud.kmh.textContent = Math.round(player.speed * 3.6);
    hud.bar.style.width = `${clamp(player.speed / 85, 0, 1) * 100}%`;
    hud.pts.textContent = Math.floor(p.score + p.air.pts);
    hud.combo.textContent = p.air.t > 0.8 ? `NO AR ${p.air.t.toFixed(1)}s  ×${p.combo}` : '';

    place(hud.reticle, r.x + r.w / 2, r.h / 2);
    hud.reticle.style.opacity = !game.split && p.i === 1 ? 0 : 0.75;

    // Retículo da âncora prevista
    const t = aim.swing;
    let anchored = false;
    if (t.valid && player.stats.web && !player.rope.active && !player.zip.active) {
      _p.set(t.x, t.y, t.z).project(camera);
      if (_p.z < 1 && Math.abs(_p.x) < 1 && Math.abs(_p.y) < 1) {
        place(hud.anchor, r.x + (_p.x * 0.5 + 0.5) * r.w, (-_p.y * 0.5 + 0.5) * r.h); anchored = true;
      }
    }
    hud.anchor.classList.toggle('on', anchored); hud.anchor.classList.toggle('manual', !!t.manual);

    // Próximo anel (uma marcação por vista)
    const showRing = !!goal && (game.split || p.i === 0);
    const s = showRing ? project(goal, camera, r) : null;
    hud.dist.style.opacity = s?.on ? 1 : 0;
    hud.arrow.style.opacity = s && !s.on ? 1 : 0;
    if (s) {
      place(hud.dist, s.x, s.y - 40); hud.dist.textContent = `${Math.round(Math.hypot(goal.x - player.pos.x, goal.z - player.pos.z))} m`;
      place(hud.arrow, s.x - 12, s.y - 13); hud.arrow.style.transform = `rotate(${s.angle * 57.2958}deg)`;
    }
    // Convite para ler a placa ao lado
    // Tela única com os dois na mesma placa: um convite só, com as duas teclas.
    const together = !game.split && game.count > 1 && players[0].near === players[1].near;
    const invite = !!p.near && !(together && p.i === 1);
    hud.read.classList.toggle('on', invite);
    if (invite) {
      hud.read.textContent = `📖 ${p.near.name} — ${together ? 'T ou Enter' : p.i ? 'Enter' : 'clique ou T'} para LER`;
      place(hud.read, r.x + r.w / 2, r.h * (!game.split && p.i ? 0.6 : 0.68));
    }

    // Onde está o parceiro (só faz sentido com a tela dividida)
    if (game.split) {
      const other = players[1 - p.i];
      const m = project(_p.copy(other.player.pos).setY(other.player.pos.y + 1.8), camera, r);
      hud.partner.style.opacity = 1; place(hud.partner, clamp(m.x, r.x + 40, r.x + r.w - 40), m.y);
      hud.partner.style.borderColor = `#${other.hero.suitUniforms.uAccent.value.getHexString()}`;
      hud.partner.textContent = `J${other.i + 1} · ${Math.round(other.player.pos.distanceTo(player.pos))} m`;
    } else hud.partner.style.opacity = 0;
  }
  $('rings').textContent = course.collected;
  if (game.race) {
    $('timer').textContent = `${Math.max(0, game.time).toFixed(1)}s`;
    $('timer').classList.toggle('low', game.time < 10);
  }
  if (edu) {
    const d = edu.danger, m = edu.mission;
    $('quest').textContent = d ? `⚠ Ajude: ${d.title} (luz vermelha)` : m ? `🎯 Vão até: ${m.name}` : game.kind === 'free' ? '🧭 Explorem e leiam as placas' : '';
    $('quest').classList.toggle('danger', !!d);
    $('readCount').textContent = `Pontos turísticos lidos: ${edu.readCount}/${signs.landmarks.length}`;
  }
  if (game.hintT > 28) $('hint').style.opacity = Math.max(0, 0.75 - (game.hintT - 28) * 0.25);
}

// ---------- Resolução dinâmica ----------
let emaMs = 16.7, scalerT = 0;
function adaptResolution(dtMs, dt) {
  emaMs += (dtMs - emaMs) * 0.05; scalerT += dt;
  if (scalerT < 1.5) return; scalerT = 0;
  let pr = pixelRatio;
  if (emaMs > 21 && pr > 0.55) pr -= 0.1; else if (emaMs < 12.5 && pr < MAX_PR) pr = Math.min(MAX_PR, pr + 0.05);
  if (Math.abs(pr - pixelRatio) > 1e-3) { pixelRatio = pr; renderer.setPixelRatio(pr); layout(); }
}

// ---------- Render ----------
function render(dt) {
  const rects = viewRects();
  renderer.setScissorTest(rects.length > 1);
  rects.forEach((r, i) => {
    const { camera, fx } = views[i];
    const p = players[i];
    // Céu, sombra e riscos de velocidade são recentrados em cada vista antes de desenhá-la.
    const focus = game.split ? p.player : players[0].player;
    sky.update(camera.position, game.t);
    updateSun(!game.split && game.count > 1 ? _mid.pos : focus.pos);
    const playing = game.mode === 'playing';
    streaks.update(camera.position, focus.vel, playing ? smoothstep(22, 70, focus.speed) : 0);
    const flash = game.split ? p.hitFlash : Math.max(...active().map((q) => q.hitFlash));
    fx.update(game.t, playing ? smoothstep(25, 85, focus.speed) : 0, flash);
    renderer.setViewport(r.x, 0, r.w, r.h); renderer.setScissor(r.x, 0, r.w, r.h);
    // [2026-12-29] Criado: câmera debaixo d'água = névoa densa azul-esverdeada, sem céu.
    const under = isRecife && camera.position.y < -1.45 && !city.isLand(camera.position.x, camera.position.z);
    scene.fog.color.set(under ? 0x0b4a5c : airFog.color); scene.fog.density = under ? 0.045 : airFog.density;
    scene.background = under ? scene.fog.color : null;
    sky.visible(!under);
    fx.render(dt);
  });
}

// ---------- Loop ----------
let whereT = 0, lastPlace = '';
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = (now - last) / 1000; last = now;
  const dt = Math.min(0.05, rawDt);
  game.t += dt;
  input.poll();
  adaptResolution(rawDt * 1000, dt);

  if (input.anyPadEdge('pause')) { if (game.mode === 'playing') pause(); else resume(); }
  if (game.mode === 'reading') { input.pads.forEach((pad, i) => { if (input._padEdge(pad, 'read')) reader.ready(Math.min(i, game.count - 1)); }); }
  if (game.mode !== 'playing') navigateMenu(input);
  if (game.mode === 'menu') $('pads').textContent = input.pads.length ? `${input.pads.length} CONTROLE(S) CONECTADO(S)` : 'CONTROLE: CONECTE E APERTE UM BOTÃO';

  let alpha = 1;
  const playing = game.mode === 'playing';
  for (const p of players) {
    if (playing && p.i < game.count) input.read(p.i, game.count, dt, p.ctl);
    else Object.assign(p.ctl, newCtl());
  }

  if (playing) {
    for (const p of active()) if (p.ctl.respawn) respawn(p);
    if (edu) {
      for (const p of active()) {
        p.near = game.kind === 'race' ? null : signs.nearest(p.player.pos);
        if (!p.near) continue;
        if (p.ctl.clickEdge) { p.ctl.swingEdge = false; p.ctl.swingHeld = false; }
        if (p.ctl.readEdge || p.ctl.clickEdge) { p.ctl.zipEdge = false; edu.readSign(p.near); break; }
      }
      if (game.mode === 'playing') edu.update(dt, active().map((p) => p.player), game.t);
    }
    updateSplit(dt);

    if (game.mode === 'playing') game.acc += dt;          // lendo: o mundo espera
    let guard = 0;
    while (game.acc >= STEP && guard++ < 10) {
      for (const p of active()) {
        // Chão ainda não carregado (viagem rápida): a física espera o bloco chegar.
        if (isRecife && !city.isReady(p.player.pos.x, p.player.pos.z, 20)) { p.player.prev.copy(p.player.pos); continue; }
        p.player.step(STEP, p.ctl, views[game.split ? p.i : 0].rig.yaw, p.aim);
        if (isRecife) { const hit = city.carPhysics(p.player); if (hit) { audio.impact(hit * 3); views[game.split ? p.i : 0].rig.shake(0.35); } }
        handleEvents(p);
      }
      game.acc -= STEP;
    }
    alpha = game.acc / STEP;
    game.hintT += dt;

    for (const p of active()) {
      const { player, air } = p;
      p.vmax = Math.max(p.vmax, player.speed);
      // Pontuação por estilo: tempo no ar sem tocar o chão multiplica pontos.
      if (player.state !== 'ground' && player.state !== 'swim') {
        air.t += dt;
        p.combo = 1 + Math.min(9, Math.floor(air.t / 1.5));
        air.pts += player.speed * dt * 0.35 * p.combo;
      } else if (air.t > 0) {
        if (air.t > 0.8 && air.pts >= 1) { toast(`${tag(p)}+${Math.floor(air.pts)}  ×${p.combo}`, '#ffb830'); p.score += air.pts; }
        air.t = 0; air.pts = 0; p.combo = 1;
      }
      if (course.cur.visible && course.update(player.pos, game.t)) {
        const bonus = 300 * p.combo;
        p.score += bonus; p.rings++;
        if (game.race) game.time += 10;
        const got = course.points[(course.index - 1) % course.points.length];
        toast(`${tag(p)}${got.label ?? `ANEL ${course.collected}`}  +${bonus}`, '#ffd25a'); audio.ring(course.collected);
        if (got.fact) toast(got.fact, '#ffffff');
        views[game.split ? p.i : 0].rig.shake(0.12);
      }
    }
    if (fauna) {
      for (const e of fauna.update(dt, active().map((p) => p.player))) {
        const p = players[e.player];
        if (e.type === 'sharkNear') { toast(`${tag(p)}${e.name.toUpperCase()} POR PERTO!`, '#ff5a4a'); audio.impact(12); }
        else {
          const pos = p.player.pos, back = new THREE.Vector3(pos.x, 1, pos.z);
          while (!city.isLand(back.x, back.z) && back.x > -city.hw) back.x -= 4;     // resgate: praia a oeste
          back.x -= 8;
          p.player.respawn(back); p.web.release(); p.hitFlash = 0.8; audio.impact(50);
          edu.sharkLesson();
        }
      }
    }
    if (city.index) {                                        // anel dentro de prédio recém-carregado: sobe
      const r = course.current;
      if (city.isReady(r.x, r.z, 1)) { let n = 0; while (col.pointInside(r.x, r.y, r.z, 10) && n++ < 60) r.y += 4; if (n) course.place(); }
    }
    if (game.race) {
      game.time -= dt;
      if (game.time <= 0) { game.time = 0; gameOver(); }
    }
  }

  updateCameras(dt, alpha);

  for (const p of active()) {
    const { player: pl, hero, web, aim } = p;
    // Mira assistida (usa a câmera deste frame)
    if (game.mode === 'playing') {
      const camera = views[game.split ? p.i : 0].camera;
      camera.getWorldDirection(_f);
      aim.update(pl.pos, pl.vel, camera.position, _f);
    }
    hero.update(dt, pl, alpha, pl.rope, pl.zip.active, pl.zip.target, game.t);
    // Sons de passos sincronizados com a passada.
    if (game.mode === 'playing' && hero.stepEvt !== p.stepEvt) { p.stepEvt = hero.stepEvt; if (pl.state === 'ground') audio.step(pl.hSpeed); }
    web.update(dt, hero.handWorld, pl.rope, game.mode === 'playing' && pl.zip.active);
    p.hitFlash = Math.max(0, p.hitFlash - dt * 2.2);
  }

  const focus = game.split || game.count === 1 ? players[0].player.pos : _mid.pos;
  if (city.stream) city.stream(active().map((p) => p.player.pos));
  city.update(game.t, dt, focus);
  signs?.update(active().map((p) => p.player.pos), dt);
  worldMap?.update(input, dt);
  lawn?.update(active().map((p) => p.player.pos), game.t);
  updateKites(dt);
  const list = active();
  const fastest = list.reduce((a, b) => (b.player.speed > a.player.speed ? b : a)).player;
  audio.update(game.mode === 'playing' ? fastest.speed : 0, list.some((p) => p.player.state === 'swing') ? 'swing' : fastest.state);
  if (game.mode === 'playing') {
    updateHUD();
    whereT -= dt;
    if (isRecife && whereT <= 0) {
      whereT = 0.5;
      const pos = players[0].player.pos, w = whereAmI(pos);
      $('bairro').textContent = city.bairroAt(pos.x, pos.z);
      $('street').textContent = w.street;
      $('place').textContent = w.place;
      if (w.place && w.place !== lastPlace) toast(w.place, '#7fffb0');
      lastPlace = w.place;
    }
  }

  render(dt);
  input.endFrame();
}

// ---------- Início ----------
requestAnimationFrame((t) => { last = t; });
requestAnimationFrame(frame);
setTimeout(() => { show('loading', false); show('menu', true); }, 600);

// Hooks p/ testes automatizados / depuração.
window.__game = { game, players, views, input, lobby, course, startGame, scene, renderer, city, toast, edu, signs, reader, worldMap };
