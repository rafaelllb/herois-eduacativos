// [2026-12-29] Criado: prepara um bloco do Recife fora da thread principal — Rafael Brito
// JSON, triangulação dos prédios, pintura do chão e decodificação da máscara são o trabalho pesado; feitos aqui,
// o balanço não engasga quando a cidade carrega. A thread principal só sobe os buffers para a GPU.
import { buildBlock } from './buildings.js';
import { paintGround, paintGrass, MASK } from './paint.js';
import { buildRoads } from './roads.js';

self.onmessage = async ({ data: { key, i, j, base, size, marcoZero, plaza } }) => {
  try {
    const [res, img] = await Promise.all([fetch(`${base}t/${i}_${j}.json`), fetch(`${base}t/${i}_${j}.png`)]);
    if (!res.ok || !img.ok) throw new Error(`HTTP ${res.status}/${img.status}`);
    const data = await res.json();

    const bmp = await createImageBitmap(await img.blob());
    const mc = new OffscreenCanvas(bmp.width, bmp.height), mg = mc.getContext('2d', { willReadFrequently: true });
    mg.drawImage(bmp, 0, 0);
    const px = mg.getImageData(0, 0, bmp.width, bmp.height).data;
    const land = new Uint8Array(bmp.width * bmp.height);
    for (let k = 0; k < land.length; k++) land[k] = px[k * 4] > 127 ? 255 : 0;

    const x0 = i * size, z0 = j * size;
    const color = paintGround(data, x0, z0, size, marcoZero);
    const grass = paintGrass(data, x0, z0, size, marcoZero, land, bmp.width);
    const built = buildBlock(data.buildings, ((i * 73856093) ^ (j * 19349663)) >>> 0);
    // Sob a rosa dos ventos do Marco Zero não passa asfalto (a praça é pintada no chão).
    const streets = buildRoads(data.roads, x0, z0, size, (x, z) => !!plaza && Math.hypot(x - plaza[0], z - plaza[1]) < 40);
    // Só volta o que a thread principal usa (cartões-postais, vida e cais).
    const special = data.buildings.filter((b) => b.t || (b.s === 2 && b.r[0][2] * b.r[0][3] > 40));

    self.postMessage({
      key, color, land, n: bmp.width, grass, grassN: MASK, streets, arrays: built.arrays, boxes: built.boxes, special,
      roads: data.roads, sand: data.sand, trees: data.trees, items: data.items, play: data.play, courts: data.courts, green: data.green, stone: data.stone, shores: data.shores,
    }, [color, land.buffer, grass.buffer, ...[built.arrays, streets.road, streets.walk].flatMap((o) => Object.values(o).map((a) => a.buffer))]);
  } catch (err) {
    self.postMessage({ key, error: String(err) });
  }
};
