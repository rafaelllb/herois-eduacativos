// [2026-12-29] Criado: traje original "TRAMA" (texturas, anatomia, visor, emblema) — Rafael Brito
// Decisão: identidade própria (grafite-violeta + teia turquesa emissiva + âmbar), sem remeter a heróis existentes.
// Este módulo só trata de APARÊNCIA; rig e poses continuam em character.js (composição).
import * as THREE from 'three';

const V = THREE.Vector3;
const BASE = '#1b1830', PANEL = '#0d0c16', LINE = '#2ff2d6', AMBER = '#ffad1f';

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

// [2026-12-29] Removido: hexWeave() — a trama hexagonal lia como bolinhas (pedido do Rafael Brito).

/**
 * Material do traje do rig reserva: tecido liso com painéis.
 * @param sidePanels painéis escuros laterais (LatheGeometry: u=0.25 e u=0.75 são os flancos).
 */
function suitMaterial({ sidePanels = false } = {}) {
  const panels = (g, w, h) => {
    if (!sidePanels) return;
    for (const u of [0.25, 0.75]) {
      g.beginPath();
      g.moveTo((u - 0.11) * w, 0); g.lineTo((u + 0.11) * w, 0);
      g.lineTo((u + 0.04) * w, h); g.lineTo((u - 0.04) * w, h);
      g.closePath(); g.fill(); g.stroke();
    }
  };
  const map = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = BASE; g.fillRect(0, 0, w, h);
    g.fillStyle = PANEL; g.strokeStyle = AMBER; g.lineWidth = 5; panels(g, w, h);
  });
  return new THREE.MeshStandardMaterial({ map, roughness: 0.38, metalness: 0.25 });
}

export function createSuitMaterials() {
  const glowing = (hex, k) => new THREE.MeshBasicMaterial({
    color: new THREE.Color(hex).multiplyScalar(k), toneMapped: false, side: THREE.DoubleSide,
  });
  return {
    torso: suitMaterial({ sidePanels: true }),
    limb: suitMaterial(),
    head: suitMaterial(),
    armor: new THREE.MeshStandardMaterial({ color: 0x0e0d18, roughness: 0.28, metalness: 0.6 }),
    trim: new THREE.MeshStandardMaterial({ color: 0xd98a12, roughness: 0.3, metalness: 0.75 }),
    energy: glowing(LINE, 1.6),
    eye: glowing(AMBER, 2.0),
  };
}

/** Sólido de revolução a partir de um perfil [y, raio] em ordem CRESCENTE de y (normais para fora). */
export function lathe(profile, segments = 20) {
  const pts = profile.map(([y, r]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry(pts, segments);
}

/** Raio do perfil na altura y (interpolação linear) — usado para colar decalques na superfície. */
function radiusAt(profile, y) {
  for (let i = 1; i < profile.length; i++) {
    const [y0, r0] = profile[i - 1], [y1, r1] = profile[i];
    if (y <= y1) return r0 + (r1 - r0) * Math.max(0, (y - y0) / (y1 - y0));
  }
  return profile[profile.length - 1][1];
}

/** Decalque curvo no tronco: plano subdividido projetado sobre o perfil. front=true => lado -Z. */
export function torsoDecal(profile, sx, sz, size, cy, material, front) {
  const geo = new THREE.PlaneGeometry(size, size, 16, 16);
  const p = geo.attributes.position, dir = front ? -1 : 1;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) * dir, y = p.getY(i) + cy;
    const r = radiusAt(profile, y), k = Math.max(0, 1 - (x / (r * sx)) ** 2);
    p.setXYZ(i, x, y, dir * (r * sz * Math.sqrt(k) + 0.006));
  }
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, material);
}

/**
 * [2026-12-29] Alterado: emblema passa a ser uma ARANHA de desenho próprio (antes: hexágono com riscos) — Rafael Brito
 * `map` é a versão colorida (rig reserva); `userData.mask` leva o corpo no canal vermelho e o halo no verde.
 */
export function emblemMaterial() {
  const spider = (g, color, grow) => {
    g.fillStyle = g.strokeStyle = color; g.lineCap = g.lineJoin = 'round';
    const oval = (x, y, rx, ry) => { g.beginPath(); g.ellipse(x, y, rx + grow, ry + grow, 0, 0, Math.PI * 2); g.fill(); };
    oval(0, 34, 25, 38);                                        // abdômen
    oval(0, -14, 16, 19);                                       // tórax
    oval(0, -37, 10, 10);                                       // cabeça
    for (const s of [-1, 1]) {
      g.lineWidth = 6 + grow * 2;                               // quelíceras
      g.beginPath(); g.moveTo(5 * s, -44); g.quadraticCurveTo(15 * s, -56, 6 * s, -64); g.stroke();
      // Quatro pernas por lado, com joelho: duas sobem, duas descem.
      for (const leg of [
        [[10, -24], [42, -66], [50, -112]], [[13, -16], [72, -44], [96, -84]],
        [[13, -8], [78, 20], [100, 72]], [[10, 0], [48, 52], [56, 112]],
      ]) {
        const [a, knee, tip] = leg.map(([x, y]) => [x * s, y]);
        g.lineWidth = 10 + grow * 2; g.beginPath(); g.moveTo(...a); g.lineTo(...knee); g.stroke();
        g.lineWidth = 7 + grow * 2; g.beginPath(); g.moveTo(...knee); g.lineTo(...tip); g.stroke();
      }
    }
  };
  const map = canvasTexture(256, 256, (g) => { g.translate(128, 128); spider(g, AMBER, 0); });
  const mask = canvasTexture(256, 256, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256); g.translate(128, 128);
    spider(g, '#00ff00', 5);
    g.globalCompositeOperation = 'lighter'; spider(g, '#ff0000', 0);
  });
  mask.colorSpace = THREE.NoColorSpace;
  const material = new THREE.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, toneMapped: false, color: new THREE.Color(1.5, 1.5, 1.5),
  });
  material.userData.mask = mask;
  return material;
}

/**
 * Lente do visor: faixa angular entre uma curva superior e uma inferior, projetada no elipsoide da cabeça.
 * @param side -1 esquerda, 1 direita · head {a,b,c,cy} semi-eixos e centro · grow margem p/ a moldura
 */
export function visorLens(side, head, material, lift, grow = 0) {
  const N = 14, M = 4, pos = [], idx = [];
  const x0 = 0.012 - grow, x1 = 0.098 + grow;
  for (let i = 0; i <= N; i++) {
    const t = i / N, x = x0 + (x1 - x0) * t;
    const top = -0.002 + 0.040 * t + grow;                          // sobe em direção à têmpora
    const bottom = -0.014 - 0.012 * Math.sin(Math.PI * t) + 0.030 * t ** 3 - grow;
    for (let k = 0; k <= M; k++) {
      const y = bottom + (top - bottom) * (k / M);
      const z = -head.c * Math.sqrt(Math.max(0.02, 1 - (x / head.a) ** 2 - (y / head.b) ** 2)) - lift;
      pos.push(side * x, head.cy + y, z);
    }
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < M; k++) {
    const a = i * (M + 1) + k, b = a + M + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  return new THREE.Mesh(geo, material);
}

// [2026-12-29] Removido: faixas do pescoço (liam como capa) — pedido: sem capa ou parecido — Rafael Brito
