type AudioContextCtor = typeof AudioContext;

/** Phát 2 nốt chuông nhẹ khi hết giờ; tự đóng AudioContext để không rò tài nguyên. */
export function playFocusChime(): boolean {
  if (typeof window === "undefined") return false;
  const win = window as Window & { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  const Ctor = win.AudioContext ?? win.webkitAudioContext;
  if (!Ctor) return false;

  try {
    const ctx = new Ctor();
    const now = ctx.currentTime;
    const notes: readonly [number, number, number][] = [
      [587.33, 0, 0.22],
      [880.0, 0.16, 0.29],
    ];

    for (const [freq, startOffset, duration] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.08, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 650);
    return true;
  } catch {
    return false;
  }
}
