/** Tiếng của màn "Kẻ đường ray": tàu ngân theo độ cao của nét. Chỉ kêu sau khi người học chạm vào màn chơi. */
export class TrackSound {
  muted = false;
  private context: AudioContext | null = null;
  private voice: OscillatorNode | null = null;
  private volume: GainNode | null = null;

  /** Trình duyệt chỉ cho mở tiếng trong lúc người dùng thao tác. */
  wake() {
    if (this.context) return void this.context.resume().catch(() => undefined);
    try {
      const context = new AudioContext();
      const voice = new OscillatorNode(context, { type: "sawtooth" });
      const volume = new GainNode(context, { gain: 0 });
      // Ba dải cộng hưởng làm tiếng ngân gần giống nguyên âm "a".
      for (const [frequency, Q, gain] of [[820, 5, 1], [1250, 7, 0.6], [2600, 8, 0.18]]) {
        voice.connect(new BiquadFilterNode(context, { type: "bandpass", frequency, Q })).connect(new GainNode(context, { gain })).connect(volume);
      }
      voice
        .connect(new BiquadFilterNode(context, { type: "lowpass", frequency: 260 }))
        .connect(new GainNode(context, { gain: 0.35 }))
        .connect(volume);
      volume.connect(context.destination);
      voice.start();
      Object.assign(this, { context, voice, volume });
    } catch {
      // Máy không có loa hoặc chặn tiếng: vẫn chơi được bằng hình.
      this.context = null;
    }
  }

  sing(level: number) {
    if (!this.context || this.muted) return;
    this.voice!.frequency.setTargetAtTime(125 * 2 ** (((level - 1) / 4) * 1.1), this.context.currentTime, 0.015);
    this.volume!.gain.setTargetAtTime(0.5, this.context.currentTime, 0.03);
  }

  hush() {
    if (this.context) this.volume!.gain.setTargetAtTime(0, this.context.currentTime, 0.05);
  }

  mute(muted: boolean) {
    this.muted = muted;
    if (muted) this.hush();
  }

  knock(frequency: number, seconds = 0.06, delay = 0) {
    this.note(frequency, 0.18, seconds, delay, "triangle");
  }

  whistle() {
    for (const frequency of [620, 780]) this.note(frequency, 0.09, 0.6, 0, "sine");
  }

  close() {
    void this.context?.close().catch(() => undefined);
    this.context = null;
  }

  private note(frequency: number, loudness: number, seconds: number, delay: number, type: OscillatorType) {
    const context = this.context;
    if (!context || this.muted) return;
    const start = context.currentTime + delay;
    const tone = new OscillatorNode(context, { type, frequency });
    const gain = new GainNode(context, { gain: 0 });
    gain.gain.setValueAtTime(loudness, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    tone.connect(gain).connect(context.destination);
    tone.start(start);
    tone.stop(start + seconds);
  }
}
