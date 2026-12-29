// [2026-12-29] Criado: placas no mundo — pontos turísticos (grandes), praças, parques, shoppings, estádios e avenidas — Rafael Brito
// São ~1.000 placas na cidade: só as próximas dos jogadores viram malha (cria a 220 m, descarta a 300 m).
import * as THREE from 'three';
import { LANDMARKS, KINDS, STADIUMS } from './content.js';

const SHOW = 220, HIDE = 300;
export const READ_RANGE = 8;

function wrap(g, text, x, y, width, lineHeight, maxLines) {
  let line = '', n = 0;
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width > width && line) {
      g.fillText(line, x, y); line = word; y += lineHeight;
      if (++n >= maxLines) return y;
    } else line = next;
  }
  if (line) { g.fillText(line, x, y); y += lineHeight; }
  return y;
}

function texture(sign) {
  const big = sign.kind === 'marco', street = sign.kind === 'avenida';
  const cv = document.createElement('canvas');
  cv.width = 768; cv.height = big ? 512 : street ? 192 : 384;
  const g = cv.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = big ? '#fdf3da' : street ? '#1557a8' : '#14693f'; g.fillRect(0, 0, cv.width, cv.height);
  g.lineWidth = 14; g.strokeStyle = big ? '#8a3a1c' : '#ffffff'; g.strokeRect(10, 10, cv.width - 20, cv.height - 20);
  g.fillStyle = big ? '#7a2a10' : '#ffffff';
  if (big) {
    g.font = 'bold 54px Segoe UI';
    let y = wrap(g, sign.name, 384, 70, 700, 58, 2);
    g.fillStyle = '#20160c'; g.font = '32px Segoe UI';
    for (const t of sign.lines) { if (y > 390) break; y = wrap(g, t, 384, y + 14, 690, 38, 2); }
    g.fillStyle = '#b5493c'; g.fillRect(60, 436, 648, 54); g.fillStyle = '#fff'; g.font = 'bold 32px Segoe UI';
    g.fillText('📖 CHEGUE PERTO PARA LER', 384, 465);
  } else {
    const k = KINDS[sign.kind];
    if (!street) { g.font = '80px Segoe UI Emoji'; g.fillText(k.icon, 384, 80); }
    g.font = 'bold 62px Segoe UI';
    wrap(g, sign.name, 384, street ? 72 : 180, 710, 68, 2);
    g.font = '32px Segoe UI'; g.fillText(street ? '📖 ler' : `${k.label} · 📖 ler`, 384, cv.height - 48);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

const postMat = new THREE.MeshStandardMaterial({ color: 0x55575c, roughness: 0.6, metalness: 0.5 });
const postGeo = new THREE.CylinderGeometry(0.07, 0.07, 1, 8).translate(0, 0.5, 0);

function mesh(sign) {
  const [w, h, base] = sign.kind === 'marco' ? [3.4, 2.27, 1.0] : sign.kind === 'avenida' ? [2.6, 0.65, 2.6] : [2.6, 1.3, 1.3];
  const g = new THREE.Group(), map = texture(sign);
  const face = new THREE.MeshStandardMaterial({ map, roughness: 0.7, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.12 });
  const plane = new THREE.PlaneGeometry(w, h);
  for (const back of [0, 1]) {                       // duas faces: o texto nunca aparece espelhado
    const p = new THREE.Mesh(plane, face);
    p.position.set(0, base + h / 2, back ? -0.03 : 0.03); p.rotation.y = back * Math.PI; p.castShadow = true;
    g.add(p);
  }
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.x = (s * w) / 2.3; post.scale.y = base + 0.1;
    g.add(post);
  }
  g.userData.dispose = () => { map.dispose(); face.dispose(); plane.dispose(); };
  return g;
}

/**
 * @param places {places, plates} de places.json
 * @returns {{landmarks, all, update(points, dt), nearest(pos): Object|null}}
 */
export function createSigns(scene, city, places) {
  const landmarks = LANDMARKS.map((l) => {
    const [x, z] = city.project(l.lat, l.lon);
    return { ...l, kind: 'marco', x, z, lines: l.text };
  });
  const near = (p) => landmarks.some((l) => Math.hypot(l.x - p.x, l.z - p.z) < 45);
  const others = places.places.filter((p) => !near(p)).map((p) => {
    const lines = [...KINDS[p.t].text];
    if (STADIUMS[p.n]) lines.unshift(STADIUMS[p.n]);
    // Área calculada do contorno do OpenStreetMap, arredondada: dado concreto para a criança comparar.
    if ((p.t === 'praca' || p.t === 'parque') && p.a > 1000) lines.push(`Ela mede cerca de ${Math.round(p.a / 1000)} mil metros quadrados.`);
    return { id: `${p.t}:${p.n}`, kind: p.t, name: p.n, x: p.x, z: p.z, r: p.r, lines };
  });
  const avenues = places.plates.map((p, i) => ({
    id: `av:${i}`, kind: 'avenida', name: p.n, x: p.x, z: p.z, yaw: p.a + Math.PI, lines: KINDS.avenida.text,
  }));
  const all = [...landmarks, ...others, ...avenues];
  const live = new Set();
  let timer = 0;

  /** Encontra chão livre perto do ponto do mapa (o centro de uma praça pode cair num quiosque ou espelho d'água). */
  function settle(s, toward) {
    // Estádios e shoppings são prédios enormes: a placa precisa sair para fora deles.
    const onBridge = city.deckAt(s.x, s.z) !== null || !city.isLand(s.x, s.z);   // ponte ou água: placa vai para a margem
    const reach = s.kind === 'estadio' || s.kind === 'shopping' ? Math.max(120, 30 + (s.r ?? 0)) : onBridge ? 130 : 30;
    for (let r = 0; r <= reach; r += 2.5) {
      const steps = r ? Math.max(12, Math.round(r / 3)) : 1;
      for (let a = 0; a < steps; a++) {
        const x = s.x + Math.cos((a / steps) * 6.283) * r, z = s.z + Math.sin((a / steps) * 6.283) * r;
        if (city.isLand(x, z) && city.deckAt(x, z) === null && !city.stadiums.inside(x, z) && !city.collision.pointInside(x, 1.2, z, 1.6)) { s.x = x; s.z = z; return true; }
      }
    }
    return toward != null;                            // sem vaga: mantém no ponto original
  }

  return {
    landmarks, all,
    update(points, dt) {
      timer -= dt;
      if (timer > 0) return;
      timer = 0.4;
      for (const s of all) {
        let d = Infinity, who = null;
        for (const p of points) { const k = Math.hypot(p.x - s.x, p.z - s.z); if (k < d) { d = k; who = p; } }
        if (!s.mesh && d < SHOW && city.isReady(s.x, s.z, 35)) {
          s.home ??= { x: s.x, z: s.z };
          settle(s, who);
          s.mesh = mesh(s);
          s.mesh.position.set(s.x, 0, s.z);
          s.mesh.rotation.y = s.yaw ?? Math.atan2(who.x - s.x, who.z - s.z);   // de frente para quem chega
          scene.add(s.mesh); live.add(s);
        } else if (s.mesh && d > HIDE) {
          scene.remove(s.mesh); s.mesh.userData.dispose(); s.mesh = null; live.delete(s);
        }
      }
    },
    nearest(pos) {
      let best = null, d = READ_RANGE;
      if (pos.y > 7) return null;
      for (const s of live) { const k = Math.hypot(pos.x - s.x, pos.z - s.z); if (k < d) { d = k; best = s; } }
      return best;
    },
  };
}
