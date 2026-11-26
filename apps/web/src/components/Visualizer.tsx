import { useEffect, useRef } from 'react';
import { activePlayer } from '../audio/runtime';

/**
 * Anonymous audio visualisation: symmetric frequency bars that reveal nothing about the song.
 * Falls back to a gentle idle animation if no analyser is available.
 */
export function Visualizer({ active, animations }: { active: boolean; animations: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let analyser: AnalyserNode | null = null;
    let data: Uint8Array<ArrayBuffer> | null = null;
    const bars = 48;
    let t = 0;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth * dpr;
      const h = c.clientHeight * dpr;
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      ctx.clearRect(0, 0, w, h);
      if (active && !analyser) {
        analyser = activePlayer().getAnalyser();
        if (analyser) data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      }
      if (!active) {
        analyser = null;
        data = null;
      }
      if (analyser && data && active) analyser.getByteFrequencyData(data);
      t += 0.03;
      const bw = w / bars;
      for (let i = 0; i < bars; i++) {
        const mirror = i < bars / 2 ? i : bars - 1 - i;
        let v: number;
        if (active && data) {
          const idx = Math.floor((mirror / (bars / 2)) * data.length * 0.6);
          v = (data[idx] ?? 0) / 255;
        } else if (active && animations) {
          // Streamed previews can't be analysed: a lively, anonymous pseudo-spectrum instead.
          v = 0.25 + 0.3 * Math.abs(Math.sin(t * 2.3 + mirror * 0.7)) * (0.6 + 0.4 * Math.sin(t * 5.1 + mirror));
        } else {
          v = animations ? 0.08 + 0.06 * Math.sin(t + i * 0.4) : 0.08;
        }
        const bh = Math.max(4 * dpr, v * h * 0.95);
        const x = i * bw + bw * 0.18;
        const y = (h - bh) / 2;
        const grad = ctx.createLinearGradient(0, y, 0, y + bh);
        grad.addColorStop(0, '#22d3ee');
        grad.addColorStop(0.5, '#a78bfa');
        grad.addColorStop(1, '#fb7185');
        ctx.fillStyle = grad;
        ctx.globalAlpha = active ? 0.95 : 0.4;
        ctx.beginPath();
        ctx.roundRect(x, y, bw * 0.64, bh, bw * 0.3);
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [active, animations]);

  return <canvas ref={canvas} aria-hidden="true" className="h-full w-full" />;
}
