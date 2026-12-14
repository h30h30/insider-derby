class GameAudio {
  private ctx: AudioContext | null = null;
  public enabled = true;

  private getCtx(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx && typeof window !== "undefined") {
      const AudioCtx =
        window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = "sine",
    volume = 0.08,
    delay = 0
  ) {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  click() {
    this.tone(520, 0.05, "triangle", 0.06);
  }

  scoutScan() {
    this.tone(440, 0.09, "sine", 0.07, 0);
    this.tone(660, 0.09, "sine", 0.07, 0.08);
    this.tone(990, 0.16, "triangle", 0.08, 0.16);
  }

  betPlaced() {
    this.tone(330, 0.07, "square", 0.05, 0);
    this.tone(554, 0.14, "triangle", 0.08, 0.07);
  }

  raceHorn() {
    this.tone(392, 0.14, "sawtooth", 0.06, 0);
    this.tone(523, 0.14, "sawtooth", 0.06, 0.16);
    this.tone(784, 0.32, "sawtooth", 0.07, 0.32);
  }

  gallopTick() {
    this.tone(130 + Math.random() * 45, 0.035, "triangle", 0.035);
  }

  fanfare() {
    this.tone(523.25, 0.12, "triangle", 0.09, 0);
    this.tone(659.25, 0.12, "triangle", 0.09, 0.11);
    this.tone(783.99, 0.12, "triangle", 0.09, 0.22);
    this.tone(1046.5, 0.38, "triangle", 0.11, 0.33);
  }

  lossTone() {
    this.tone(349.23, 0.16, "sawtooth", 0.06, 0);
    this.tone(293.66, 0.18, "sawtooth", 0.06, 0.16);
    this.tone(220.0, 0.34, "triangle", 0.07, 0.34);
  }

  finishChime() {
    this.tone(587.33, 0.12, "sine", 0.07, 0);
    this.tone(880.0, 0.24, "triangle", 0.08, 0.12);
  }
}

export const sfx = new GameAudio();