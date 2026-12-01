/* Starlight Salvage — synthesised sound.
   Every sound is built live with the Web Audio API: no audio files,
   no network requests. All calls are safe before any user gesture
   (the context is created lazily and every method guards failures). */

'use strict';

class SalvageAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.padNodes = null;
    this.muted = false;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.42;
      this.master.connect(this.ctx.destination);
    } catch (err) {
      this.ctx = null;
    }
    return this.ctx;
  }

  unlock() {
    this.ensure();
  }

  tone(opts) {
    const ctx = this.ensure();
    if (!ctx || !this.master || this.muted) return;
    const freq = opts.freq || 440;
    const end = opts.end || freq;
    const dur = opts.dur || 0.12;
    const type = opts.type || 'sine';
    const vol = opts.vol || 0.5;
    const delay = opts.delay || 0;
    try {
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (end !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(1, end), t0 + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    } catch (err) { /* sound is cosmetic; never break the game */ }
  }

  noise(dur, vol, delay) {
    const ctx = this.ensure();
    if (!ctx || !this.master || this.muted) return;
    try {
      const t0 = ctx.currentTime + (delay || 0);
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      }
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      src.buffer = buf;
      gain.gain.value = vol || 0.4;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      src.start(t0);
    } catch (err) { /* cosmetic */ }
  }

  /* A catch blip that climbs in pitch with the combo. */
  catchSound(combo) {
    const step = Math.min(combo, 12);
    const base = 540 + step * 42;
    this.tone({ freq: base, end: base * 1.5, dur: 0.11, type: 'triangle', vol: 0.5 });
    this.tone({ freq: base * 2, dur: 0.07, type: 'sine', vol: 0.18, delay: 0.02 });
  }

  goldSound() {
    const notes = [880, 1108, 1318, 1760];
    for (let i = 0; i < notes.length; i++) {
      this.tone({ freq: notes[i], dur: 0.16, type: 'triangle', vol: 0.4, delay: i * 0.055 });
    }
  }

  shieldSound() {
    this.tone({ freq: 660, dur: 0.12, type: 'sine', vol: 0.4 });
    this.tone({ freq: 990, dur: 0.18, type: 'sine', vol: 0.4, delay: 0.09 });
  }

  hitSound() {
    this.tone({ freq: 170, end: 38, dur: 0.35, type: 'sawtooth', vol: 0.55 });
    this.noise(0.28, 0.5, 0);
  }

  waveSound() {
    const notes = [392, 523, 659, 784];
    for (let i = 0; i < notes.length; i++) {
      this.tone({ freq: notes[i], dur: 0.14, type: 'square', vol: 0.22, delay: i * 0.07 });
    }
  }

  overSound() {
    const notes = [523, 415, 330, 247, 165];
    for (let i = 0; i < notes.length; i++) {
      this.tone({ freq: notes[i], dur: 0.3, type: 'triangle', vol: 0.4, delay: i * 0.16 });
    }
    this.noise(0.6, 0.25, 0.1);
  }

  clickSound() {
    this.tone({ freq: 740, end: 980, dur: 0.06, type: 'sine', vol: 0.35 });
  }

  /* A quiet two-oscillator deep-space drone that runs while playing. */
  startPad() {
    const ctx = this.ensure();
    if (!ctx || !this.master || this.padNodes) return;
    try {
      const gain = ctx.createGain();
      gain.gain.value = 0.05;
      gain.connect(this.master);
      const o1 = ctx.createOscillator();
      o1.type = 'sine';
      o1.frequency.value = 55;
      const o2 = ctx.createOscillator();
      o2.type = 'sine';
      o2.frequency.value = 82.5;
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.12;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.02;
      lfo.connect(lfoGain);
      lfoGain.connect(gain.gain);
      o1.connect(gain);
      o2.connect(gain);
      o1.start();
      o2.start();
      lfo.start();
      this.padNodes = { gain, o1, o2, lfo };
    } catch (err) { /* cosmetic */ }
  }

  stopPad() {
    if (!this.padNodes) return;
    try {
      const p = this.padNodes;
      this.padNodes = null;
      p.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.2);
      const stopAt = this.ctx.currentTime + 0.8;
      p.o1.stop(stopAt);
      p.o2.stop(stopAt);
      p.lfo.stop(stopAt);
    } catch (err) { /* cosmetic */ }
  }
}
