// [2026-12-29] Criado: jogo educativo — missões até pontos turísticos e perigos resolvidos com leitura ou conta — Rafael Brito
// Cooperativo: os dois leem juntos e os dois ganham os pontos.
import * as THREE from 'three';
import { challenge, SHARK_LESSON, KINDS } from './content.js';

const ARRIVE = 16, DANGER_ARRIVE = 8, DANGER_GAP = 55;

function beacon(scene, color) {
  const g = new THREE.Group();
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 500, 12, 1, true),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
  beam.position.y = 250; beam.frustumCulled = false;
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(1.1), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
  gem.position.y = 6;
  g.add(beam, gem); g.visible = false; scene.add(g);
  return { group: g, gem };
}

/**
 * @param hooks {reader, players(): number, award(points), toast(text, color), sound()}
 * @returns {Object} estado e operações do modo educativo
 */
export function createEdu(scene, city, signs, hooks) {
  const missionMark = beacon(scene, 0x39e27a), dangerMark = beacon(scene, 0xff3b30);
  const read = new Set(), visited = new Set();
  let mode = 'free', mission = null, danger = null, wait = 25;

  const levelKey = 'webline.level';
  let level = 'facil';
  try { level = localStorage.getItem(levelKey) || 'facil'; } catch { /* sem armazenamento: fica no fácil */ }

  const open = (page) => hooks.reader.open({ players: hooks.players(), ...page });

  function readSign(s) {
    const k = KINDS[s.kind];
    open({
      icon: k?.icon ?? '🏛️', title: s.name, subtitle: `${k?.label ?? 'Ponto turístico'} · ${city.bairroAt(s.x, s.z)}`,
      lines: s.lines, q: s.q && !read.has(s.id) ? s.q : null,
      done: (r) => {
        if (s.q) { if (r.answered) { read.add(s.id); hooks.award(r.firstTry ? 300 : 150); } }
        else if (!read.has(s.id)) { read.add(s.id); hooks.award(50); }
      },
    });
  }

  function setMission(pos) {
    if (visited.size >= signs.landmarks.length) visited.clear();
    let best = null, d = Infinity;
    for (const l of signs.landmarks) {
      if (visited.has(l.id)) continue;
      const k = Math.hypot(l.x - pos.x, l.z - pos.z);
      if (k > 45 && k < d) { d = k; best = l; }
    }
    mission = best;
    missionMark.group.visible = !!best;
    if (best) missionMark.group.position.set(best.x, 0, best.z);
  }

  function spawnDanger(pos) {
    for (let k = 0; k < 40; k++) {
      const a = Math.random() * Math.PI * 2, d = 45 + Math.random() * 60;
      const x = pos.x + Math.cos(a) * d, z = pos.z + Math.sin(a) * d;
      if (!city.isReady(x, z, 5) || !city.isLand(x, z) || city.collision.pointInside(x, 1.5, z, 2)) continue;
      danger = { ...challenge(level), x, z };
      dangerMark.group.position.set(x, 0, z); dangerMark.group.visible = true;
      hooks.toast(`⚠ PERIGO: ${danger.title.toUpperCase()}!`, '#ff6a55'); hooks.sound();
      return;
    }
  }

  function solveDanger() {
    const d = danger;
    open({
      icon: '🚨', title: d.title, subtitle: 'Leiam com calma para ajudar', lines: [d.story], q: { p: d.q, opts: d.opts, a: d.a },
      done: (r) => {
        if (!r.answered) { wait = 8; return; }       // fechou sem responder: o perigo continua ali
        danger = null; dangerMark.group.visible = false; wait = DANGER_GAP;
        hooks.award(r.firstTry ? 500 : 300); hooks.toast('VOCÊS SALVARAM O DIA!', '#39e27a');
      },
    });
  }

  return {
    get level() { return level; },
    set level(v) { level = v; try { localStorage.setItem(levelKey, v); } catch { /* idem */ } },
    get readCount() { return signs.landmarks.filter((l) => read.has(l.id)).length; },
    get mission() { return mission; },
    get danger() { return danger; },
    /** Para onde a seta do HUD aponta. */
    get target() { return danger ?? mission; },
    start(kind, pos) {
      mode = kind; danger = null; mission = null; wait = 25; visited.clear();
      dangerMark.group.visible = missionMark.group.visible = false;
      if (kind === 'missions') setMission(pos);
    },
    stop() { mode = 'free'; danger = mission = null; dangerMark.group.visible = missionMark.group.visible = false; },
    readSign,
    sharkLesson() {
      open({ icon: '🦈', title: SHARK_LESSON.title, lines: [SHARK_LESSON.story], q: { p: SHARK_LESSON.q, opts: SHARK_LESSON.opts, a: SHARK_LESSON.a },
        done: (r) => { if (r.answered) hooks.award(r.firstTry ? 200 : 100); } });
    },
    /** @param list jogadores ativos (Player) */
    update(dt, list, t) {
      for (const m of [missionMark, dangerMark]) { m.gem.rotation.y = t * 2; m.gem.position.y = 6 + Math.sin(t * 3) * 0.6; }
      if (mode === 'race') return;
      const arrived = (target, r) => list.some((p) => p.pos.y < 12 && Math.hypot(p.pos.x - target.x, p.pos.z - target.z) < r);
      if (danger) {
        const far = list.every((p) => Math.hypot(p.pos.x - danger.x, p.pos.z - danger.z) > 700);
        if (far) { danger = null; dangerMark.group.visible = false; wait = 10; }        // viajou: o perigo fica para trás
        else if (wait <= 0 && arrived(danger, DANGER_ARRIVE)) solveDanger();
        else wait -= dt;
      } else {
        wait -= dt;
        if (wait <= 0) { wait = 5; spawnDanger(list[0].pos); if (danger) wait = 0; }
      }
      if (mode === 'missions' && mission && arrived(mission, ARRIVE)) {
        const m = mission;
        visited.add(m.id); hooks.award(1000); hooks.toast(`CHEGARAM: ${m.name.toUpperCase()}!  +1000`, '#39e27a'); hooks.sound();
        setMission(list[0].pos);
        readSign(m);
      }
    },
  };
}
