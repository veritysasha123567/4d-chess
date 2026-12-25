export type Sfx = 'click' | 'move' | 'capture' | 'time' | 'check' | 'win';

let ctx: AudioContext | null = null;

/** Браузер разрешает звук только после жеста пользователя. */
export function unlockAudio(): void {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
}

function tone(freq: number, at: number, len: number, type: OscillatorType, gain: number, endFreq = freq) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(endFreq, t + len);
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + len);
  osc.connect(amp).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + len + 0.02);
}

export function playSfx(sfx: Sfx): void {
  switch (sfx) {
    case 'click': tone(880, 0, 0.07, 'sine', 0.08); break;
    case 'move': tone(320, 0, 0.16, 'triangle', 0.18, 180); break;
    case 'capture': tone(220, 0, 0.3, 'sawtooth', 0.16, 50); tone(900, 0, 0.12, 'square', 0.05, 200); break;
    case 'time': tone(120, 0, 0.7, 'sine', 0.2, 1400); tone(1600, 0.1, 0.6, 'sine', 0.07, 180); break;
    case 'check': tone(660, 0, 0.18, 'square', 0.08); tone(880, 0.16, 0.25, 'square', 0.08); break;
    case 'win': [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.13, 0.5, 'triangle', 0.14)); break;
  }
}
