import { useEffect } from 'react';
import confetti from 'canvas-confetti';

/** Confetti bursts. `big` = longer, more spectacular show for the match win. */
export function Confetti({ big, enabled }: { big: boolean; enabled: boolean }) {
  useEffect(() => {
    if (!enabled || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const colors = ['#22d3ee', '#fb7185', '#a78bfa', '#fbbf24', '#4ade80'];
    const end = Date.now() + (big ? 6000 : 1800);
    let raf = 0;
    const frame = () => {
      confetti({ particleCount: big ? 7 : 4, angle: 60, spread: 70, origin: { x: 0, y: 0.7 }, colors, disableForReducedMotion: true });
      confetti({ particleCount: big ? 7 : 4, angle: 120, spread: 70, origin: { x: 1, y: 0.7 }, colors, disableForReducedMotion: true });
      if (Date.now() < end) raf = requestAnimationFrame(frame);
    };
    confetti({ particleCount: big ? 220 : 90, spread: 100, startVelocity: big ? 55 : 40, origin: { y: 0.55 }, colors, disableForReducedMotion: true });
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      confetti.reset();
    };
  }, [big, enabled]);
  return null;
}
