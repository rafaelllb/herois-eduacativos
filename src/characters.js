// [2026-12-29] Criado: elenco jogável — aparência (make) separada da física (stats) — Rafael Brito
import { Hero } from './character.js';
import { CritterHero } from './critters.js';

/**
 * stats: run/sprint (m/s), jump (m/s), climb (multiplicador), airJumps, web (teia/cipó e zip), roll (rolar).
 */
export const CHARACTERS = {
  trama: {
    label: 'Trama', hint: 'teia e balanço',
    stats: { run: 9.5, sprint: 16, jump: 13.5, climb: 1, airJumps: 0, web: true, roll: false },
    make: (scene) => new Hero(scene),
  },
  coandu: {
    label: 'Coandu', hint: 'veloz, rola longe (E)',
    stats: {
      run: 18, sprint: 32, jump: 14.5, climb: 1, airJumps: 0, web: false, roll: true,
      // [2026-12-29] Criado: câmera própria (baixa, próxima e colada) para um herói pequeno e rápido — Rafael Brito
      cam: { lift: 0.15, dist: 4.6, stretch: 1.6, side: 0, carry: 0.92, follow: 4 },
    },
    make: (scene) => new CritterHero(scene, 'coandu'),
  },
  sagui: {
    label: 'Sagui', hint: 'pulo duplo, escala rápido, cipó',
    stats: { run: 11, sprint: 19, jump: 15.5, climb: 2.1, airJumps: 1, web: true, roll: false },
    make: (scene) => new CritterHero(scene, 'sagui'),
  },
};
