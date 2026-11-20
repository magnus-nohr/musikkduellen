import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DEMO_SAMPLE_RATE, DEMO_TRACKS, demoTrackKeys, renderDemoTrackWav } from './demoTracks';

function readHeader(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const str = (o: number, n: number) => String.fromCharCode(...b.slice(o, o + n));
  return {
    riff: str(0, 4),
    riffSize: v.getUint32(4, true),
    wave: str(8, 4),
    fmt: str(12, 4),
    format: v.getUint16(20, true),
    channels: v.getUint16(22, true),
    sampleRate: v.getUint32(24, true),
    bits: v.getUint16(34, true),
    data: str(36, 4),
    dataSize: v.getUint32(40, true),
  };
}

describe('demo tracks', () => {
  it('has 8 fictional tracks with fixed ids', () => {
    expect(DEMO_TRACKS.map((t) => t.id)).toEqual(['demo-1', 'demo-2', 'demo-3', 'demo-4', 'demo-5', 'demo-6', 'demo-7', 'demo-8']);
    for (const t of DEMO_TRACKS) {
      expect(t.artist).toBeTruthy();
      expect(t.title).toBeTruthy();
      expect(t.categories).toContain('Demo');
    }
    expect(new Set(DEMO_TRACKS.map((t) => t.title)).size).toBe(8);
    expect(demoTrackKeys()).toHaveLength(8);
  });

  it('renders valid, deterministic, distinct WAV files of 40–60 s within budget', () => {
    const firstBytes = new Set<string>();
    for (const t of DEMO_TRACKS) {
      const start = performance.now();
      const wav = renderDemoTrackWav(t.id);
      const ms = performance.now() - start;
      expect(ms).toBeLessThan(1000); // generous for CI; typically well under 300 ms
      const h = readHeader(wav);
      expect(h.riff).toBe('RIFF');
      expect(h.wave).toBe('WAVE');
      expect(h.fmt).toBe('fmt ');
      expect(h.data).toBe('data');
      expect(h.format).toBe(1);
      expect(h.channels).toBe(1);
      expect(h.bits).toBe(16);
      expect(h.sampleRate).toBe(DEMO_SAMPLE_RATE);
      expect(h.riffSize).toBe(wav.byteLength - 8);
      expect(h.dataSize).toBe(wav.byteLength - 44);
      const seconds = h.dataSize / 2 / h.sampleRate;
      expect(seconds).toBeGreaterThanOrEqual(40);
      expect(seconds).toBeLessThanOrEqual(60);
      expect(Math.abs(seconds - t.durationSec)).toBeLessThan(1);

      // Not silent, not clipped.
      const pcm = new Int16Array(wav.buffer, 44, h.dataSize / 2);
      let peak = 0;
      let sumSq = 0;
      for (let i = 0; i < pcm.length; i++) {
        const a = Math.abs(pcm[i]!);
        if (a > peak) peak = a;
        sumSq += pcm[i]! * pcm[i]!;
      }
      expect(peak).toBeLessThan(32767);
      expect(peak).toBeGreaterThan(20000);
      expect(Math.sqrt(sumSq / pcm.length)).toBeGreaterThan(1000);

      // Deterministic.
      const again = renderDemoTrackWav(t.id);
      expect(again.byteLength).toBe(wav.byteLength);
      expect(Buffer.from(again).equals(Buffer.from(wav))).toBe(true);
      firstBytes.add(createHash('sha1').update(wav).digest('hex'));
    }
    expect(firstBytes.size).toBe(8);
  });

  it('throws for unknown ids', () => {
    expect(() => renderDemoTrackWav('demo-99')).toThrow();
  });
});
