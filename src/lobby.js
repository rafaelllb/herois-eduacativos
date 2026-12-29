// [2026-12-29] Criado: sala de entrada (1 ou 2 jogadores, cores do traje) e navegação de menu por controle — Rafael Brito
// Cores ficam em localStorage. Os botões são DOM comum, então mouse, teclado e controle usam o mesmo caminho.

import { CHARACTERS } from './characters.js';

export const PALETTE = ['#1b1830', '#101014', '#e9eaf0', '#b3121f', '#123a9c', '#0f6b46', '#5b1a86', '#ffad1f', '#2ff2d6', '#ff4fa3', '#6b4a30'];   // [2026-12-29] marrom: pelagem natural do coandu
const PARTS = [['base', 'Traje'], ['accent', 'Detalhes'], ['glow', 'Brilho']];
const DEFAULTS = [
  { char: 'trama', base: '#1b1830', accent: '#ffad1f', glow: '#2ff2d6' },
  { char: 'trama', base: '#0f6b46', accent: '#e9eaf0', glow: '#2ff2d6' },
];
const KEY = 'webline.lobby';

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s?.colors?.length === 2) return { players: s.players === 2 ? 2 : 1, colors: s.colors.map((c, i) => ({ ...DEFAULTS[i], ...c, char: c.char in CHARACTERS ? c.char : 'trama' })) };
  } catch (err) { console.warn('[lobby] preferências ilegíveis; usando o padrão.', err); }
  return { players: 1, colors: DEFAULTS.map((c) => ({ ...c })) };
}

/** @param onChange chamado com {players, colors} a cada alteração (e uma vez na criação). */
export function createLobby(root, onChange) {
  const state = load();
  const commit = () => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* armazenamento bloqueado: só não persiste */ }
    render(); onChange(state);
  };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

  // [2026-12-29] Alterado: uma linha por jogador; as cores ficam recolhidas para não poluir o menu — Rafael Brito
  const group = el('div', 'group');
  group.append(el('span', 'lbl', 'Jogadores'));
  const count = el('div', 'btns');
  const countButtons = [1, 2].map((n) => {
    const b = el('button', '', n === 1 ? '1 jogador' : '2 jogadores');
    b.onclick = () => { state.players = n; commit(); };
    count.append(b); return b;
  });
  group.append(count);
  const swatches = [], picks = [];
  const rows = [0, 1].map((i) => {
    const row = el('div', 'player');
    row.append(el('span', 'lbl', `J${i + 1}`));
    for (const [id, c] of Object.entries(CHARACTERS)) {
      const b = el('button', 'pick', c.label); b.title = c.hint;
      b.onclick = () => { state.colors[i].char = id; commit(); };
      row.append(b); picks.push({ b, i, id });
    }
    const colors = el('div', 'colors'), toggle = el('button', '', 'Cores');
    toggle.onclick = () => toggle.classList.toggle('sel', colors.classList.toggle('open'));
    for (const [part, label] of PARTS) {
      const line = el('div', 'row');
      line.append(el('span', '', label));
      for (const color of PALETTE) {
        const b = el('button', 'sw'); b.style.background = color; b.title = `${label} ${color}`;
        b.onclick = () => { state.colors[i][part] = color; commit(); };
        line.append(b); swatches.push({ b, i, part, color });
      }
      colors.append(line);
    }
    row.append(toggle, colors); group.append(row); return row;
  });
  root.append(group);

  function render() {
    countButtons.forEach((b, k) => b.classList.toggle('sel', state.players === k + 1));
    rows[1].style.display = state.players === 2 ? '' : 'none';
    for (const s of picks) s.b.classList.toggle('sel', state.colors[s.i].char === s.id);
    for (const s of swatches) s.b.classList.toggle('sel', state.colors[s.i][s.part] === s.color);
  }
  commit();
  return state;
}

/** Controle nos menus: direcional/stick move o foco (pelo botão mais próximo na direção), A confirma. */
export function navigateMenu(input) {
  const screen = document.querySelector('.screen.show');
  if (!screen) return;
  const items = [...screen.querySelectorAll('button')].filter((b) => b.offsetParent !== null);
  if (!items.length) return;
  const cur = items.includes(document.activeElement) ? document.activeElement : null;
  const dir = ['up', 'down', 'left', 'right'].find((d) => input.anyPadEdge(d));
  if (input.anyPadEdge('accept')) { (cur ?? screen.querySelector('[data-primary]') ?? items[0]).click(); return; }
  if (!dir) return;
  if (!cur) { (screen.querySelector('[data-primary]') ?? items[0]).focus(); return; }
  const c = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const [x, y] = c(cur);
  const horizontal = dir === 'left' || dir === 'right', sign = dir === 'right' || dir === 'down' ? 1 : -1;
  let best = null, score = Infinity;
  for (const b of items) {
    const [bx, by] = c(b);
    const along = sign * (horizontal ? bx - x : by - y), across = Math.abs(horizontal ? by - y : bx - x);
    if (along < 4) continue;
    const s = along + across * (horizontal ? 4 : 0.5);
    if (s < score) { score = s; best = b; }
  }
  best?.focus();
}
