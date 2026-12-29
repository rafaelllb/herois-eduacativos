// [2026-12-17] Criado: áudio do jogo (WebAudio): vento por velocidade, thwip, passos, impacto, trilha gerativa — Rafael Brito
// [2026-12-29] Removido: todos os efeitos sintetizados a partir de ruído branco (teia, vento, passos, pouso,
// ambiente) — soavam como chiado.
// [2026-12-29] Alterado: efeitos agora são GRAVAÇÕES CC0 (public/sfx/, fontes em LICENSE.txt), com variação
// de amostra e afinação a cada disparo. Só o anel e a trilha continuam sintetizados (tons puros, sem ruído).

/** nome lógico -> arquivos (variações sorteadas sem repetir a anterior). */
const BANK = {
  shoot: ['shoot1.wav', 'shoot2.wav', 'shoot3.wav'],
  stick: ['stick1.ogg', 'stick2.ogg'],
  swish: ['swish1.wav', 'swish2.wav', 'swish3.wav'],
  jump: ['jump1.wav', 'jump2.wav'],
  cloth: ['cloth.wav'],
  step: ['step.ogg'],
  grit: ['grit.ogg'],
  thud: ['thud1.ogg', 'thud2.ogg'],
  slam: ['slam.ogg'],
  creak: ['creak1.ogg', 'creak2.ogg'],
  splash: ['splash.ogg'],
  wind: ['wind.ogg'],
};

export class GameAudio {
  constructor() { this.ctx = null; this.started = false; this.buf = {}; this.last = {}; }

  start() {
    if (this.started) return this.ready;
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.started = true;
    const master = this.master = ctx.createGain(); master.gain.value = 0.85;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 3.5;
    master.connect(comp); comp.connect(ctx.destination);

    // Eco urbano curto e ESCURO (passa-baixa no envio), senão a cauda vira chiado.
    const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 0.9), ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 4);
    }
    const verb = ctx.createConvolver(); verb.buffer = ir;
    const send = ctx.createBiquadFilter(); send.type = 'lowpass'; send.frequency.value = 1800;
    const wet = ctx.createGain(); wet.gain.value = 0.16;
    this.fxBus = ctx.createGain(); this.fxBus.connect(master);
    this.fxBus.connect(send); send.connect(verb); verb.connect(wet); wet.connect(master);

    // Trilha
    this.musicG = ctx.createGain(); this.musicG.gain.value = 0; this.musicG.connect(master);
    const mf = this.musicF = ctx.createBiquadFilter(); mf.type = 'lowpass'; mf.frequency.value = 900; mf.connect(this.musicG);
    this.nextNote = ctx.currentTime + 0.1; this.beat = 0;
    this.musicG.gain.linearRampToValueAtTime(0.4, ctx.currentTime + 4);
    this.nextCreak = 0;

    this.ready = this._load();
    return this.ready;
  }

  resume() { this.ctx?.resume?.(); }

  /** Carrega o banco; um arquivo com falha só silencia aquele som, o jogo segue. */
  async _load() {
    const base = `${import.meta.env.BASE_URL}sfx/`;
    await Promise.all(Object.entries(BANK).map(async ([name, files]) => {
      const list = await Promise.all(files.map(async (file) => {
        try {
          const res = await fetch(base + file);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return await this.ctx.decodeAudioData(await res.arrayBuffer());
        } catch (err) { console.error(`[audio] falha ao carregar ${file}`, err); return null; }
      }));
      this.buf[name] = list.filter(Boolean);
    }));
    this._startWind();
  }

  /** Vento gravado em loop: grave encorpado cujo volume e abertura seguem a velocidade. */
  _startWind() {
    const buffer = this.buf.wind?.[0]; if (!buffer) return;
    const ctx = this.ctx;
    this.windF = ctx.createBiquadFilter(); this.windF.type = 'lowpass'; this.windF.frequency.value = 350;
    this.windG = ctx.createGain(); this.windG.gain.value = 0;
    this.windF.connect(this.windG); this.windG.connect(this.master);
    // Duas cópias defasadas e com afinações diferentes escondem a repetição do loop.
    this.windSrc = [0.85, 1.19].map((rate, i) => {
      const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.playbackRate.value = rate;
      s.connect(this.windF); s.start(0, i * buffer.duration * 0.5); return s;
    });
  }

  /** Toca uma variação. rate = afinação/velocidade, at = atraso (s), cut = passa-baixa (Hz). */
  _play(name, { gain = 1, rate = 1, vary = 0.07, at = 0, cut = 0 } = {}) {
    const list = this.buf[name]; if (!this.ctx || !list?.length) return;
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this.last[name]) i = (i + 1) % list.length;
    this.last[name] = i;
    const ctx = this.ctx, s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = list[i]; s.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * vary);
    g.gain.value = gain;
    let head = s;
    if (cut) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; s.connect(f); head = f; }
    head.connect(g); g.connect(this.fxBus); s.start(ctx.currentTime + at);
  }

  _tone(freq, dur, gain, type = 'sine', f1 = freq, at = 0) {
    const ctx = this.ctx; if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.fxBus); o.start(t); o.stop(t + dur + 0.02);
  }

  thwip() {
    this._play('shoot', { gain: 0.8, rate: 1.55 });                       // chicote do fio saindo
    this._play('swish', { gain: 0.35, rate: 2.1, at: 0.015 });
    this._tone(170, 0.08, 0.2, 'sine', 70);                               // "pft" do lançador
    this._play('stick', { gain: 0.45, rate: 1.25, at: 0.075 });           // gruda (~tempo de voo)
  }
  release() { this._play('swish', { gain: 0.35, rate: 0.85 }); }
  zip() {
    this.thwip();
    this._play('swish', { gain: 0.6, rate: 0.7, at: 0.09 });
    this._tone(130, 0.4, 0.1, 'triangle', 390, 0.08);                     // recolhimento
  }
  whiff() { this._play('swish', { gain: 0.2, rate: 1.6 }); }
  jump() { this._play('jump', { gain: 0.45 }); this._play('cloth', { gain: 0.3, rate: 1.2 }); }
  step(speed) {
    const g = Math.min(1, 0.45 + speed * 0.035);
    this._play('step', { gain: g * 1.6, vary: 0.14 });
    this._play('grit', { gain: g * 0.35, rate: 1.1, vary: 0.2, cut: 2500 });
    this._tone(95, 0.07, g * 0.12, 'sine', 55);
  }
  land(power) {
    const g = Math.min(1, power / 45);
    this._play('thud', { gain: 0.35 + 0.5 * g, rate: 1.05 - 0.2 * g });
    this._play('cloth', { gain: 0.35, rate: 0.9 });
    this._tone(85, 0.3, 0.12 + 0.4 * g, 'sine', 34);
  }
  impact(power) {
    const g = Math.min(1, power / 50);
    this._play('slam', { gain: 0.7 * g, rate: 0.9, cut: 3000 });
    this._tone(70, 0.28, 0.5 * g, 'sine', 32);
  }
  ring(i) {
    const base = 520 * Math.pow(1.122, Math.min(i, 12));
    [1, 1.5, 2, 3].forEach((h, k) => this._tone(base * h, 0.7 - k * 0.08, 0.16 / (k + 1), 'sine', base * h, k * 0.045));
  }
  splash() { this._play('splash', { gain: 1.3, rate: 0.85 }); }

  /** Chamado todo frame: vento + rangido da teia + trilha. */
  update(speed, state) {
    const ctx = this.ctx; if (!ctx) return;
    const k = Math.min(1, speed / 70), t = ctx.currentTime;
    if (this.windG) {
      this.windG.gain.setTargetAtTime(0.12 + Math.pow(k, 1.3) * 2.6, t, 0.15);
      this.windF.frequency.setTargetAtTime(300 + k * 1100, t, 0.2);
    }
    // Rangido esporádico enquanto a teia está sob tensão (speed = 0 na pausa, então cala).
    if (state === 'swing' && speed > 14 && t >= this.nextCreak) {
      this._play('creak', { gain: 0.1 + k * 0.12, rate: 0.55, vary: 0.2, cut: 1500 });
      this.nextCreak = t + 0.7 + Math.random() * 1.1;
    }
    this.musicF.frequency.setTargetAtTime(700 + k * 2200, t, 0.3);
    this._schedule(k);
  }

  _schedule(intensity) {
    const ctx = this.ctx, spb = 60 / 98 / 2;                       // colcheias
    const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
    while (this.nextNote < ctx.currentTime + 0.4) {
      const step = this.beat % 16, bar = Math.floor(this.beat / 16) % 4, ch = chords[bar];
      const t = this.nextNote;
      if (step === 0) {                                              // pad
        for (const n of ch) this._voice(n - 12, t, spb * 16, 0.07, 'triangle', true);
        this._voice(ch[0] - 24, t, spb * 8, 0.12, 'sine', false);
      }
      if (step % 2 === 0 || intensity > 0.5) {                       // arpejo
        const note = ch[(step >> 1) % 3] + (step % 8 >= 4 ? 12 : 24);
        this._voice(note, t, spb * 1.6, 0.04 + intensity * 0.025, 'sine', false);
      }
      if (intensity > 0.25 && step % 4 === 0) this._kick(t, 0.12 + intensity * 0.18);   // pulso só com velocidade
      this.nextNote += spb; this.beat++;
    }
  }

  _voice(midi, t, dur, gain, type, slow) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
    if (slow) o.detune.value = (Math.random() - 0.5) * 14;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + (slow ? 0.8 : 0.01));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.musicF); o.start(t); o.stop(t + dur + 0.05);
  }

  _kick(t, gain) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.25);
  }
}
