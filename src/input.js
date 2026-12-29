// [2026-12-17] Criado: entrada unificada teclado + mouse (pointer lock) + gamepad — Rafael Brito
// [2026-12-29] Alterado: entrada POR JOGADOR (co-op local). Cada slot recebe um conjunto de dispositivos:
//   1 jogador : teclado + mouse + controle (todos valem)
//   2, com 2+ controles : J1 = controle 1 (ou teclado/mouse) · J2 = controle 2
//   2, com 1 controle   : J1 = teclado/mouse · J2 = controle
//   2, sem controle     : J1 = WASD/mouse · J2 = setas + J K L
// Bordas (pressionou agora) são acumuladas por evento e consumidas uma vez por frame.

const KEYMAPS = {
  solo: { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    jump: ['Space'], swing: ['KeyE'], zip: ['KeyQ'], sprint: ['ShiftLeft', 'ShiftRight'], dive: ['ControlLeft', 'KeyC'], respawn: ['KeyR'], mode: ['KeyV'], read: ['KeyT'] },
  p1: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
    jump: ['Space'], swing: ['KeyE'], zip: ['KeyQ'], sprint: ['ShiftLeft'], dive: ['ControlLeft', 'KeyC'], respawn: ['KeyR'], mode: ['KeyV'], read: ['KeyT'] },
  p2: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
    jump: ['KeyJ'], swing: ['KeyK'], zip: ['KeyL'], sprint: ['ShiftRight'], dive: ['KeyI'], respawn: ['KeyP'], mode: ['KeyH'], read: ['Enter', 'NumpadEnter'],
    lookLeft: ['KeyU'], lookRight: ['KeyO'] },
};
// Mapeamento "standard" (Xbox/PlayStation).
const PAD = { jump: [0], swing: [7, 5], zip: [6, 1], sprint: [4, 10], dive: [2], respawn: [8], pause: [9], mode: [3],
  accept: [0], back: [1], read: [1, 11], zoomIn: [7, 5], zoomOut: [6, 4], up: [12], down: [13], left: [14], right: [15] };
const dead = (v) => (Math.abs(v) < 0.18 ? 0 : v);

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set();             // códigos pressionados desde o último endFrame()
    this.mouse = [false, false, false];
    this.mouseEdge = [false, false, false];
    this.mouseLook = { x: 0, y: 0 };
    this.locked = false;
    this.pads = [];
    this.padState = new Map();            // index -> {prev:[], now:[]}
    this.lastLookT = [0, 0];
    this.sensitivity = 0.0022;

    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code); this.pressed.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouse.fill(false); });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.locked) { if (document.body.classList.contains('playing')) this.lock(); return; }
      this.mouse[e.button] = true; this.mouseEdge[e.button] = true;
    });
    addEventListener('mouseup', (e) => { this.mouse[e.button] = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    // [2026-12-29] Criado: roda/atalhos de zoom não podem ampliar a PÁGINA (o zoom é só do mapa) — Rafael Brito
    addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && ['Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract', 'Digit0', 'KeyS', 'KeyD'].includes(e.code)) e.preventDefault();
    });
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseLook.x += e.movementX; this.mouseLook.y += e.movementY;
      this.lastLookT[0] = performance.now();
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) { this.mouse.fill(false); this.keys.clear(); }
      this.onLockChange?.(this.locked);
    });
  }

  /** Falha silenciosamente quando não há gesto do usuário (partida iniciada pelo controle). */
  lock() { this.canvas.requestPointerLock?.()?.catch?.(() => {}); }

  /** Lê os controles (1x por frame). */
  poll() {
    const list = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
    this.pads = list.filter((p) => p && p.connected);
    for (const p of this.pads) {
      const st = this.padState.get(p.index) ?? { prev: [], now: [] };
      st.prev = st.now; st.now = p.buttons.map((b) => b.pressed);
      // Stick esquerdo também navega nos menus.
      const x = p.axes[0] ?? 0, y = p.axes[1] ?? 0;
      st.now[14] ||= x < -0.6; st.now[15] ||= x > 0.6; st.now[12] ||= y < -0.6; st.now[13] ||= y > 0.6;
      this.padState.set(p.index, st);
    }
  }

  _padHeld(pad, action) { const st = pad && this.padState.get(pad.index); return !!st && PAD[action].some((i) => st.now[i]); }
  _padEdge(pad, action) { const st = pad && this.padState.get(pad.index); return !!st && PAD[action].some((i) => st.now[i] && !st.prev[i]); }
  /** Ação de menu em qualquer controle. */
  anyPadEdge(action) { return this.pads.some((p) => this._padEdge(p, action)); }

  devices(slot, players) {
    const [a, b] = this.pads;
    if (players === 1) return { map: KEYMAPS.solo, mouse: true, pad: a };
    if (slot === 0) return { map: KEYMAPS.p1, mouse: true, pad: this.pads.length >= 2 ? a : null };
    const pad = b ?? a;
    return { map: pad ? null : KEYMAPS.p2, mouse: false, pad };
  }

  /** Preenche `out` com o estado do jogador. look em "pixels de mouse". */
  read(slot, players, dt, out) {
    const { map, mouse, pad } = this.devices(slot, players);
    const held = (act) => !!map?.[act]?.some((c) => this.keys.has(c)) || (PAD[act] ? this._padHeld(pad, act) : false);
    const edge = (act) => !!map?.[act]?.some((c) => this.pressed.has(c)) || this._padEdge(pad, act);
    const key = (act) => (map?.[act]?.some((c) => this.keys.has(c)) ? 1 : 0);

    let x = key('right') - key('left') + dead(pad?.axes[0] ?? 0);
    let y = key('up') - key('down') - dead(pad?.axes[1] ?? 0);
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    out.moveX = x; out.moveY = y;

    out.swingHeld = held('swing') || (mouse && this.mouse[0]);
    out.swingEdge ||= edge('swing') || (mouse && this.mouseEdge[0]);     // ||= : borda sobrevive até a física
    out.zipEdge ||= edge('zip') || (mouse && this.mouseEdge[2]);
    out.jumpEdge ||= edge('jump');
    out.modeEdge ||= edge('mode');     // [2026-12-29] alterna escalar <-> correr na parede
    out.sprint = out.reel = held('sprint');
    out.dive = held('dive');
    out.respawn = edge('respawn');
    out.readEdge = edge('read');       // [2026-12-29] ler a placa próxima
    out.clickEdge = mouse && this.mouseEdge[0];

    const rx = dead(pad?.axes[2] ?? 0) + key('lookRight') - key('lookLeft'), ry = dead(pad?.axes[3] ?? 0);
    out.lookX = rx * 900 * dt + (mouse ? this.mouseLook.x : 0);
    out.lookY = ry * 700 * dt + (mouse ? this.mouseLook.y : 0);
    if (rx || ry) this.lastLookT[slot] = performance.now();
    return out;
  }

  idleLook(slot) { return (performance.now() - this.lastLookT[slot]) / 1000; }

  endFrame() {
    this.pressed.clear(); this.mouseEdge.fill(false);
    this.mouseLook.x = this.mouseLook.y = 0;
  }
}
