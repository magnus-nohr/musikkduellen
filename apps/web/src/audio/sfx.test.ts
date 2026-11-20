import { describe, expect, it } from 'vitest';
import { sfx, type SfxName } from './sfx';
import { Quizmaster } from './quizmaster';
import { MusicPlayer } from './MusicPlayer';

describe('audio modules without browser APIs', () => {
  it('sfx never throws without AudioContext', () => {
    const names: SfxName[] = ['buzz', 'correct', 'wrong', 'steal', 'setPoint', 'setWon', 'matchWon', 'start', 'reveal', 'tick'];
    sfx.unlock();
    sfx.setVolume(0.5);
    sfx.setFanfareEnabled(false);
    for (const n of names) expect(() => sfx.play(n)).not.toThrow();
    sfx.setEnabled(false);
    expect(() => sfx.play('buzz')).not.toThrow();
  });

  it('quizmaster is a no-op without speechSynthesis', () => {
    const changes: boolean[] = [];
    const q = new Quizmaster({ onSpeakingChange: (s) => changes.push(s) });
    expect(q.isSupported()).toBe(false);
    q.say('Hei');
    expect(q.speaking).toBe(false);
    expect(q.listVoices()).toEqual([]);
    q.cancel();
    expect(changes).toEqual([]);
  });

  it('MusicPlayer getters are safe before load', () => {
    const p = new MusicPlayer();
    expect(p.isPlaying).toBe(false);
    expect(p.currentTime).toBe(0);
    expect(p.duration).toBe(0);
    expect(p.getAnalyser()).toBeNull();
    expect(() => p.stop()).not.toThrow();
  });
});
