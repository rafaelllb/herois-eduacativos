// [2026-12-29] Criado: placa ampliada para ler em dupla, com pergunta — Rafael Brito
// Regras: com 2 jogadores, a pergunta só aparece depois que OS DOIS confirmam a leitura; errar não tira ponto,
// o texto continua na tela e dá para tentar de novo. Funciona com mouse, teclado (T / Enter / 1-3) e controle.

/** @returns {{open(page): boolean, isOpen(): boolean, key(code): void, ready(player): void}} */
export function createReader({ onOpen, onClose }) {
  const $ = (id) => document.getElementById(id);
  const root = $('reader');
  let page = null, readers = [], tries = 0;

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const button = (text, click) => { const b = el('button', 'alt', text); b.onclick = click; return b; };

  function close(result) {
    const done = page?.done;
    page = null; root.classList.remove('show');
    onClose();
    done?.(result);
  }

  function ready(i) {
    if (!page || readers[i] !== false) return;
    readers[i] = true;
    const b = $('readerActions').children[i];
    if (b) { b.textContent = `Jogador ${i + 1} leu ✓`; b.disabled = true; }
    if (readers.every(Boolean)) page.q ? question() : close({ answered: false });
  }

  function question() {
    $('readerQuestion').textContent = page.q.p;
    const box = $('readerActions'); box.innerHTML = '';
    page.q.opts.forEach((opt, k) => box.append(button(`${k + 1}) ${opt}`, () => answer(k))));
    box.append(button('Depois eu respondo', () => close({ answered: false })));
  }

  function answer(k) {
    if (!page?.q || !readers.every(Boolean)) return;
    const b = $('readerActions').children[k];
    if (!b || b.disabled) return;
    if (k !== page.q.a) {
      tries++; b.disabled = true; b.textContent += '  ✗';
      $('readerFeedback').textContent = 'Quase! Leiam o texto de novo e tentem outra vez.';
      return;
    }
    b.textContent += '  ✓';
    $('readerFeedback').textContent = 'Muito bem!';
    const result = { answered: true, firstTry: tries === 0 };
    const current = page;
    setTimeout(() => { if (page === current) close(result); }, 900);
  }

  return {
    isOpen: () => !!page,
    /** @param p {icon, title, subtitle, lines[], q?, players, done(result)} */
    open(p) {
      if (page) return false;
      page = p; tries = 0; readers = Array.from({ length: p.players }, () => false);
      onOpen();
      $('readerTitle').textContent = `${p.icon ?? '📖'} ${p.title}`;
      $('readerSub').textContent = p.subtitle ?? '';
      const text = $('readerText'); text.innerHTML = '';
      for (const line of p.lines) text.append(el('p', '', line));
      $('readerQuestion').textContent = ''; $('readerFeedback').textContent = '';
      const box = $('readerActions'); box.innerHTML = '';
      readers.forEach((_, i) => box.append(button(p.players > 1 ? `Jogador ${i + 1}: já li (${i ? 'Enter' : 'T'})` : 'Já li (T)', () => ready(i))));
      root.classList.add('show');
      document.activeElement?.blur?.();          // espaço/enter que já estavam apertados não confirmam sozinhos
      return true;
    },
    ready,
    key(code) {
      if (!page) return;
      if (code === 'Escape') return close({ answered: false });
      if (code === 'KeyT') return ready(0);
      if (code === 'Enter' || code === 'NumpadEnter') return ready(readers.length > 1 ? 1 : 0);
      const n = ['Digit1', 'Digit2', 'Digit3'].indexOf(code) + 1 || ['Numpad1', 'Numpad2', 'Numpad3'].indexOf(code) + 1;
      if (n) answer(n - 1);
    },
  };
}
