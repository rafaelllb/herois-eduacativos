// [2026-12-29] Criado: mapa da cidade inteira com nomes de bairro e viagem rápida (tecla M) — Rafael Brito
// [2026-12-29] Alterado: zoom e arraste PRÓPRIOS (a página não amplia), detalhe crescente e setas de direção — Rafael Brito
//   longe: avenidas e bairros · médio: parques, shoppings e estádios · perto: todas as ruas, quadras, prédios e nomes.
/** @returns {{open(), close(), update(input, dt)}} */
export function createMapOverlay(city, { players, target, places, teleport, close }) {
  const screen = document.getElementById('worldmap'), cv = document.getElementById('mapcanvas');
  const g = cv.getContext('2d');
  const T = city.index.tile, base = `${import.meta.env.BASE_URL}recife/city/`;

  // Terra/água recolorida uma vez.
  const src = city.coarseImage;
  const land = document.createElement('canvas'); land.width = src.width; land.height = src.height;
  const lg = land.getContext('2d'); lg.drawImage(src, 0, 0);
  const img = lg.getImageData(0, 0, land.width, land.height), px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    const dry = px[i] > 127;
    px[i] = dry ? 232 : 130; px[i + 1] = dry ? 222 : 182; px[i + 2] = dry ? 198 : 212;
  }
  lg.putImageData(img, 0, 0);

  let major = [];
  fetch(`${base}major.json`).then((r) => r.json()).then((d) => { major = d; if (open) draw(); }).catch((e) => console.error('[mapa] avenidas:', e));

  const known = new Set(city.index.tiles.map(([i, j]) => `${i},${j}`));
  const cache = new Map();                                   // chave -> dados do bloco (null enquanto baixa)
  function tileData(key) {
    if (cache.has(key)) return cache.get(key);
    if (!known.has(key)) return null;
    cache.set(key, null);
    fetch(`${base}t/${key.replace(',', '_')}.json`).then((r) => r.json()).then((d) => { cache.set(key, d); dirty = true; })
      .catch((e) => console.error(`[mapa] bloco ${key}:`, e));
    if (cache.size > 220) cache.delete(cache.keys().next().value);
    return null;
  }

  let open = false, dirty = false, scale = 0.05, cx = 0, cz = 0, drag = null;
  const minScale = () => Math.min(cv.width / (2 * city.hw), cv.height / (2 * city.hh)) * 0.95;
  const clampView = () => {
    scale = Math.max(minScale(), Math.min(5, scale));
    cx = Math.max(-city.hw, Math.min(city.hw, cx)); cz = Math.max(-city.hh, Math.min(city.hh, cz));
  };
  const sx = (x) => (x - cx) * scale + cv.width / 2;
  const sz = (z) => (z - cz) * scale + cv.height / 2;
  const world = (mx, my) => [(mx - cv.width / 2) / scale + cx, (my - cv.height / 2) / scale + cz];

  function line(p) {
    g.moveTo(sx(p[0]), sz(p[1]));
    for (let i = 2; i < p.length; i += 2) g.lineTo(sx(p[i]), sz(p[i + 1]));
  }
  function label(text, x, z, size, color = '#2a1c10') {
    g.font = `bold ${size}px Segoe UI`; g.lineWidth = 3; g.strokeStyle = 'rgba(255,250,235,.95)';
    g.strokeText(text, sx(x), sz(z)); g.fillStyle = color; g.fillText(text, sx(x), sz(z));
  }

  function draw() {
    const W = cv.width, H = cv.height;
    g.fillStyle = '#82b6d4'; g.fillRect(0, 0, W, H);
    g.imageSmoothingEnabled = true;
    g.drawImage(land, sx(-city.hw), sz(-city.hh), 2 * city.hw * scale, 2 * city.hh * scale);
    g.lineJoin = g.lineCap = 'round'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const [x0, z0] = world(0, 0), [x1, z1] = world(W, H);
    const detail = scale > 0.3;
    const keys = [];
    if (detail) {
      for (let i = Math.floor(x0 / T); i <= Math.floor(x1 / T); i++) for (let j = Math.floor(z0 / T); j <= Math.floor(z1 / T); j++) keys.push(`${i},${j}`);
    }
    const tiles = keys.length <= 140 ? keys.map(tileData).filter(Boolean) : [];

    for (const t of tiles) {                                   // áreas verdes, praias e praças
      for (const [list, color] of [[t.green, '#a9d18e'], [t.sand, '#f3e2a9'], [t.plazas, '#e0cfae']]) {
        g.fillStyle = color;
        for (const p of list) { g.beginPath(); line(p); g.fill(); }
      }
    }
    if (tiles.length) {                                        // ruas: contorno e miolo
      for (const [extra, color] of [[2, '#b7ab92'], [0, '#ffffff']]) {
        g.strokeStyle = color;
        for (const t of tiles) for (const r of t.roads) {
          if (r.w < 4) continue;
          g.lineWidth = Math.max(1, r.w * scale) + extra; g.beginPath(); line(r.p); g.stroke();
        }
      }
    }
    if (scale > 0.9) {                                         // prédios
      g.fillStyle = '#cbb79c'; g.strokeStyle = '#a8917a'; g.lineWidth = 1;
      for (const t of tiles) for (const b of t.buildings) { g.beginPath(); line(b.p); g.closePath(); g.fill(); g.stroke(); }
    }
    for (const s of city.stadiums.list) {                      // estádios: contorno e gramado
      g.beginPath(); line(s.ring); g.closePath(); g.fillStyle = '#b9b2a4'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#6f6b63'; g.stroke();
      g.save(); g.translate(sx(s.x), sz(s.z)); g.rotate((s.angle * Math.PI) / 180);
      g.fillStyle = '#4a8f37'; g.fillRect(-52.5 * scale, -34 * scale, 105 * scale, 68 * scale); g.restore();
    }
    for (const r of major) {                                   // avenidas por cima
      if (scale < 0.08 && r.r < 1) continue;
      g.strokeStyle = r.r === 2 ? '#f0a23c' : r.r === 1 ? '#f6c766' : '#fbe3a6';
      g.lineWidth = Math.max(r.r === 2 ? 3 : r.r === 1 ? 2 : 1, 11 * scale);
      g.beginPath(); line(r.p); g.stroke();
    }

    const seen = new Set();
    const inside = (x, z) => x > x0 && x < x1 && z > z0 && z < z1;
    if (scale > 0.12) {                                        // nomes de avenidas e, perto, de todas as ruas
      for (const r of major) {
        if (!r.n || seen.has(r.n) || r.r < (scale > 0.4 ? 0 : 1)) continue;
        const i = (r.p.length >> 2) * 2, x = r.p[i], z = r.p[i + 1];
        if (inside(x, z)) { seen.add(r.n); label(r.n, x, z, 11, '#7a4a00'); }
      }
    }
    if (scale > 1.1) {
      for (const t of tiles) for (const r of t.roads) {
        if (!r.n || seen.has(r.n)) continue;
        const i = (r.p.length >> 2) * 2, x = r.p[i], z = r.p[i + 1];
        if (inside(x, z)) { seen.add(r.n); label(r.n, x, z, 11, '#3d3d3d'); }
      }
    }
    if (scale < 0.35) for (const [name, x, z] of city.index.bairros) { if (inside(x, z) && scale > 0.05) label(name, x, z, scale > 0.1 ? 13 : 11); }

    const icons = { praca: ['🌳', 0.25], parque: ['🌲', 0.12], shopping: ['🛍️', 0.07], estadio: ['⚽', 0], marco: ['🏛️', 0] };
    for (const p of places()) {
      const conf = icons[p.kind];
      if (!conf || scale < conf[1] || !inside(p.x, p.z)) continue;
      g.font = '16px Segoe UI Emoji'; g.fillText(conf[0], sx(p.x), sz(p.z));
      if (p.kind === 'marco' ? scale > 0.18 : scale > Math.max(0.35, conf[1] * 2.5)) label(p.name, p.x, p.z + 13 / scale, 12, p.kind === 'marco' ? '#8a1c10' : '#14522f');
    }

    const t = target();
    if (t) { g.beginPath(); g.arc(sx(t.x), sz(t.z), 13, 0, 6.283); g.lineWidth = 5; g.strokeStyle = '#d81b60'; g.stroke(); }
    players().forEach((p, i) => {                              // seta apontando para onde o herói está virado
      g.save(); g.translate(sx(p.pos.x), sz(p.pos.z)); g.rotate(Math.atan2(p.facing.x, -p.facing.z));
      g.beginPath(); g.moveTo(0, -16); g.lineTo(11, 11); g.lineTo(0, 5); g.lineTo(-11, 11); g.closePath();
      g.fillStyle = i ? '#1e88e5' : '#e53935'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke();
      g.restore();
    });
  }

  const zoom = (k, mx = cv.width / 2, my = cv.height / 2) => {
    const [wx, wz] = world(mx, my);
    scale *= k; clampView();
    cx = wx - (mx - cv.width / 2) / scale; cz = wz - (my - cv.height / 2) / scale; clampView();   // o ponto sob o cursor fica parado
    draw();
  };
  const at = (e) => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * cv.width, ((e.clientY - r.top) / r.height) * cv.height]; };

  cv.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015), ...at(e)); }, { passive: false });
  cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, cx, cz, moved: false }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 5) drag.moved = true;
    if (drag.moved) { cx = drag.cx - dx / scale; cz = drag.cz - dy / scale; clampView(); draw(); }
  });
  cv.addEventListener('pointerup', (e) => {
    const d = drag; drag = null;
    if (!d || d.moved || e.button !== 0) return;               // arrastar move o mapa; só um clique viaja
    const [x, z] = world(...at(e));
    api.close(); teleport(x, z);
  });
  document.getElementById('mapIn').onclick = () => zoom(1.6);
  document.getElementById('mapOut').onclick = () => zoom(1 / 1.6);

  const api = {
    open() {
      open = true; screen.classList.add('show');
      cv.width = Math.min(1600, innerWidth - 40); cv.height = innerHeight - 90;
      const p = players()[0].pos;
      cx = p.x; cz = p.z; scale = 0.35; clampView(); draw();
    },
    close() { open = false; drag = null; screen.classList.remove('show'); close(); },
    update(input, dt) {
      if (!open) return;
      // Controle: stick esquerdo arrasta, gatilhos dão zoom.
      const pad = input.pads[0];
      if (pad) {
        const ax = Math.abs(pad.axes[0]) > 0.2 ? pad.axes[0] : 0, ay = Math.abs(pad.axes[1]) > 0.2 ? pad.axes[1] : 0;
        const z = (pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0);
        if (ax || ay) { cx += (ax * 600 * dt) / scale; cz += (ay * 600 * dt) / scale; clampView(); dirty = true; }
        if (Math.abs(z) > 0.1) { scale *= Math.exp(z * 1.6 * dt); clampView(); dirty = true; }
      }
      if (dirty) { dirty = false; draw(); }
    },
  };
  return api;
}
