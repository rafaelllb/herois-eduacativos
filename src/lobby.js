// [2026-12-29] Criado: sala de entrada (1 ou 2 jogadores, cores do traje) e navegação de menu por controle — Rafael Brito
// Cores ficam em localStorage. Os botões são DOM comum, então mouse, teclado e controle usam o mesmo caminho.

import { CHARACTERS } from './characters.js';

export const PALETTE = ['#1b1830', '#101014', '#e9eaf0', '#b3121f', '#123a9c', '#0f6b46', '#5b1a86', '#ffad1f', '#2ff2d6', '#ff4fa3'];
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

  const count = el('div', 'btns');
  const countButtons = [1, 2].map((n) => {
    const b = el('button', 'alt', n === 1 ? '1 jogador' : '2 jogadores');
    b.onclick = () => { state.players = n; commit(); };
    count.append(b); return b;
  });
  const cards = el('div', 'cards');
  const swatches = [], picks = [];
  const cardEls = [0, 1].map((i) => {
    const card = el('div', 'card');
    card.append(el('h3', '', `Jogador ${i + 1}`));
    // [2026-12-29] Criado: escolha do personagem — Rafael Brito
    const who = el('div', 'row');
    who.append(el('span', '', 'Personagem'));
    for (const [id, c] of Object.entries(CHARACTERS)) {
      const b = el('button', 'alt pick', c.label); b.title = c.hint;
      b.onclick = () => { state.colors[i].char = id; commit(); };
      who.append(b); picks.push({ b, i, id });
    }
    card.append(who);
    for (const [part, label] of PARTS) {
      const row = el('div', 'row');
      row.append(el('span', '', label));
      for (const color of PALETTE) {
        const b = el('button', 'sw'); b.style.background = color; b.title = `${label} ${color}`;
        b.onclick = () => { state.colors[i][part] = color; commit(); };
        row.append(b); swatches.push({ b, i, part, color });
      }
      card.append(row);
    }
    cards.append(card); return card;
  });
  root.append(count, cards);

  function render() {
    countButtons.forEach((b, k) => b.classList.toggle('sel', state.players === k + 1));
    cardEls[1].style.visibility = state.players === 2 ? 'visible' : 'hidden';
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
