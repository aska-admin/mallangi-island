// Web Audio API 기반 경량 CC0 합성 효과음 (iOS 첫 터치 잠금 해제 지원)
class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;

  setEnabled(val: boolean): void {
    this.enabled = val;
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private tone(freq: number, duration: number, type: OscillatorType = 'sine', gain = 0.08, delay = 0): void {
    if (!this.enabled || !this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const t = this.ctx.currentTime + delay;
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + duration);
    } catch {
      // ignore audio context errors
    }
  }

  playStep(): void {
    this.tone(180, 0.05, 'triangle', 0.03);
  }

  playCast(): void {
    this.tone(420, 0.12, 'sine', 0.07);
    this.tone(280, 0.12, 'sine', 0.05, 0.08);
  }

  playBite(): void {
    this.tone(720, 0.09, 'square', 0.08);
    this.tone(960, 0.12, 'square', 0.08, 0.08);
  }

  playSuccess(): void {
    this.tone(523.25, 0.1, 'triangle', 0.09, 0);
    this.tone(659.25, 0.1, 'triangle', 0.09, 0.09);
    this.tone(783.99, 0.18, 'triangle', 0.1, 0.18);
  }

  playCoin(): void {
    this.tone(987.77, 0.08, 'sine', 0.08, 0);
    this.tone(1318.51, 0.15, 'sine', 0.09, 0.07);
  }
}

export const soundEngine = new SoundEngine();
