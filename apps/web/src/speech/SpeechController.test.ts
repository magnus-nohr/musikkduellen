import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Player } from '@musikkduellen/shared';
import { MockSpeechProvider } from './MockSpeechProvider';
import { SpeechController, stripLeadingName } from './SpeechController';

const players: Player[] = [
  { id: 'm', name: 'Magnus', wakePhrases: ['Magnus svarer'] },
  { id: 'r', name: 'Robert', wakePhrases: [] },
];

function setup(settleMs = 1200) {
  const provider = new MockSpeechProvider();
  const events = {
    onName: vi.fn(),
    onAnswerDraft: vi.fn(),
    onAnswerFinal: vi.fn(),
    onHeard: vi.fn(),
  };
  const ctl = new SpeechController(provider, events, { settleMs });
  ctl.setPlayers(players);
  return { provider, events, ctl };
}

describe('SpeechController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('ignores results while off', () => {
    const { provider, events, ctl } = setup();
    expect(ctl.mode).toBe('off');
    provider.emit('Magnus');
    expect(events.onName).not.toHaveBeenCalled();
    expect(events.onHeard).not.toHaveBeenCalled();
  });

  it('auto-starts the provider when arming', () => {
    const { provider, ctl } = setup();
    ctl.armBuzz('t1', ['m', 'r']);
    expect(provider.calls).toContain('start');
    expect(ctl.mode).toBe('buzz');
  });

  it('reports the first name only once per token (interim allowed)', () => {
    const { provider, events, ctl } = setup();
    ctl.armBuzz('round-1', ['m', 'r']);
    provider.emit('Mag', false);
    provider.emit('Magnus', false);
    provider.emit('Magnus', true);
    provider.emit('Robert', true);
    expect(events.onName).toHaveBeenCalledTimes(1);
    expect(events.onName).toHaveBeenCalledWith('m', 'Magnus');
    // New token → can trigger again.
    vi.advanceTimersByTime(2000);
    ctl.armBuzz('round-2', ['m', 'r']);
    provider.emit('Robert!', true);
    expect(events.onName).toHaveBeenCalledTimes(2);
    expect(events.onName).toHaveBeenLastCalledWith('r', 'Robert!');
  });

  it('re-arming the same token does not double-report', () => {
    const { provider, events, ctl } = setup();
    ctl.armBuzz('round-1', ['m', 'r']);
    provider.emit('Magnus');
    vi.advanceTimersByTime(2000);
    ctl.armBuzz('round-1', ['m', 'r']);
    provider.emit('Robert');
    expect(events.onName).toHaveBeenCalledTimes(1);
  });

  it('ignores ineligible players (steal window)', () => {
    const { provider, events, ctl } = setup();
    ctl.armBuzz('steal-1', ['r']);
    provider.emit('Magnus', true);
    expect(events.onName).not.toHaveBeenCalled();
    provider.emit('Robert', true);
    expect(events.onName).toHaveBeenCalledWith('r', 'Robert');
  });

  it('ignores in-flight repeats of pre-arm speech within the stale window', () => {
    const { provider, events, ctl } = setup();
    ctl.armBuzz('round-1', ['m', 'r']);
    provider.emit('Magnus', false); // reported
    expect(events.onName).toHaveBeenCalledTimes(1);
    // Steal window opens right away; the final of the same utterance arrives 100 ms later.
    ctl.armBuzz('steal-1', ['m', 'r']);
    vi.advanceTimersByTime(100);
    provider.emit('Magnus', true);
    expect(events.onName).toHaveBeenCalledTimes(1);
    // After the window, a genuinely new utterance counts.
    vi.advanceTimersByTime(500);
    provider.emit('Magnus', true);
    expect(events.onName).toHaveBeenCalledTimes(2);
  });

  it('collects an answer, strips the leading own name and settles', () => {
    const { provider, events, ctl } = setup(1200);
    ctl.armAnswer('ans-1', 'm');
    expect(ctl.mode).toBe('answer');
    provider.emit('Magnus artisten er', false);
    expect(events.onAnswerDraft).toHaveBeenLastCalledWith(expect.objectContaining({ transcript: 'artisten er', isFinal: false }));
    provider.emit('Magnus! Artisten er David Bowie', true, 0.8);
    vi.advanceTimersByTime(1000);
    expect(events.onAnswerFinal).not.toHaveBeenCalled();
    provider.emit('og låten heter Heroes', true, 0.7);
    vi.advanceTimersByTime(1199);
    expect(events.onAnswerFinal).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(events.onAnswerFinal).toHaveBeenCalledTimes(1);
    const final = events.onAnswerFinal.mock.calls[0]![0];
    expect(final.transcript).toBe('Artisten er David Bowie og låten heter Heroes');
    expect(final.parsed.artist).toBe('David Bowie');
    expect(final.parsed.title).toBe('Heroes');
    expect(final.confidence).toBeCloseTo(0.7);
    expect(ctl.mode).toBe('off');
  });

  it('new interim results postpone the settle', () => {
    const { provider, events, ctl } = setup(1000);
    ctl.armAnswer('ans-1', 'r');
    provider.emit('Heroes', true);
    vi.advanceTimersByTime(900);
    provider.emit('av David', false);
    vi.advanceTimersByTime(900);
    expect(events.onAnswerFinal).not.toHaveBeenCalled();
    provider.emit('av David Bowie', true);
    vi.advanceTimersByTime(1000);
    expect(events.onAnswerFinal).toHaveBeenCalledTimes(1);
    expect(events.onAnswerFinal.mock.calls[0]![0].parsed).toMatchObject({ artist: 'David Bowie', title: 'Heroes' });
  });

  it('a bare repetition of the name does not start an answer', () => {
    const { provider, events, ctl } = setup(1000);
    ctl.armAnswer('ans-1', 'm');
    provider.emit('Magnus svarer', true);
    vi.advanceTimersByTime(5000);
    expect(events.onAnswerFinal).not.toHaveBeenCalled();
    expect(ctl.mode).toBe('answer');
  });

  it('disarm cancels a pending answer', () => {
    const { provider, events, ctl } = setup(1000);
    ctl.armAnswer('ans-1', 'm');
    provider.emit('Heroes av David Bowie', true);
    ctl.disarm();
    vi.advanceTimersByTime(5000);
    expect(events.onAnswerFinal).not.toHaveBeenCalled();
    expect(ctl.mode).toBe('off');
  });

  it('dispose unsubscribes and stops a provider it started', () => {
    const { provider, events, ctl } = setup();
    ctl.armBuzz('t', ['m']);
    ctl.dispose();
    provider.emit('Magnus');
    expect(events.onName).not.toHaveBeenCalled();
    expect(provider.calls).toContain('stop');
  });
});

describe('stripLeadingName', () => {
  it('strips names and wake phrases at the start only', () => {
    expect(stripLeadingName('Magnus, Heroes av Bowie', players[0])).toBe('Heroes av Bowie');
    expect(stripLeadingName('Magnus svarer: Heroes', players[0])).toBe('Heroes');
    expect(stripLeadingName('Magnus Magnus Heroes', players[0])).toBe('Heroes');
    expect(stripLeadingName('Heroes av Magnus', players[0])).toBe('Heroes av Magnus');
    expect(stripLeadingName('Magnuss Heroes', players[0])).toBe('Heroes');
  });
});

describe('SpeechController idempotent re-arm', () => {
  it('re-arming the same answer token keeps the collected answer', () => {
    vi.useFakeTimers();
    const { provider, events, ctl } = setup(1000);
    ctl.armAnswer('ans-1', 'm');
    provider.emit('Heroes', true);
    ctl.armAnswer('ans-1', 'm');
    provider.emit('av David Bowie', true);
    vi.advanceTimersByTime(1000);
    expect(events.onAnswerFinal.mock.calls[0]![0].transcript).toBe('Heroes av David Bowie');
    vi.useRealTimers();
  });
});

describe('SpeechController – pause between artist and title (keepListening)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  function setupKeep() {
    const provider = new MockSpeechProvider();
    const events = { onName: vi.fn(), onAnswerDraft: vi.fn(), onAnswerFinal: vi.fn() };
    const ctl = new SpeechController(provider, events, { settleMs: 1800, incompleteSettleMs: 3500, keepListening: true });
    ctl.setPlayers(players);
    return { provider, events, ctl };
  }

  it('waits longer when only the artist was heard, and keeps the title said after a pause', () => {
    const { provider, events, ctl } = setupKeep();
    ctl.armAnswer('r1', 'r', 2);
    provider.emit('Artisten er U2', true);
    vi.advanceTimersByTime(1900); // normal settle would have ended the answer here
    expect(events.onAnswerFinal).not.toHaveBeenCalled();
    vi.advanceTimersByTime(800); // ~1 s pause, then the title
    provider.emit('og låten heter One', true);
    vi.advanceTimersByTime(1900);
    expect(events.onAnswerFinal).toHaveBeenCalledTimes(1);
    expect(events.onAnswerFinal.mock.calls[0]![0].parsed).toMatchObject({ artist: 'U2', title: 'One' });
  });

  it('keeps listening after an answer settles: later words are appended', () => {
    const { provider, events, ctl } = setupKeep();
    ctl.armAnswer('r1', 'r', 2);
    provider.emit('U2', true);
    vi.advanceTimersByTime(4000);
    expect(events.onAnswerFinal).toHaveBeenCalledTimes(1);
    expect(ctl.mode).toBe('answer');
    provider.emit('One', true);
    vi.advanceTimersByTime(4000);
    expect(events.onAnswerFinal).toHaveBeenCalledTimes(2);
    expect(events.onAnswerFinal.mock.calls[1]![0].transcript).toBe('U2 One');
  });

  it('a one-part answer (film, or one part left) settles at the normal pace', () => {
    const { provider, events, ctl } = setupKeep();
    ctl.armAnswer('r1', 'r', 1);
    provider.emit('Titanic', true);
    vi.advanceTimersByTime(1900);
    expect(events.onAnswerFinal).toHaveBeenCalledTimes(1);
  });
});

describe('SpeechController – minimum answer window', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('never finishes earlier than minAnswerMs after the player got the floor', () => {
    const provider = new MockSpeechProvider();
    const events = { onName: vi.fn(), onAnswerDraft: vi.fn(), onAnswerFinal: vi.fn() };
    const ctl = new SpeechController(provider, events, { settleMs: 1000, incompleteSettleMs: 1000, minAnswerMs: 3000, keepListening: true, now: () => Date.now() });
    ctl.setPlayers(players);
    ctl.armAnswer('r1', 'r', 2);
    provider.emit('U2 One', true); // quick, complete answer right away
    vi.advanceTimersByTime(1500);
    expect(events.onAnswerFinal).not.toHaveBeenCalled(); // silence passed, but not 3 s since the floor
    vi.advanceTimersByTime(1600);
    expect(events.onAnswerFinal).toHaveBeenCalledTimes(1);
  });

  it('a slow answer still ends one silence period after the last word', () => {
    const provider = new MockSpeechProvider();
    const events = { onName: vi.fn(), onAnswerDraft: vi.fn(), onAnswerFinal: vi.fn() };
    const ctl = new SpeechController(provider, events, { settleMs: 1000, incompleteSettleMs: 1000, minAnswerMs: 3000, keepListening: true, now: () => Date.now() });
    ctl.setPlayers(players);
    ctl.armAnswer('r1', 'r', 2);
    vi.advanceTimersByTime(2500);
    provider.emit('U2', true);
    vi.advanceTimersByTime(900);
    provider.emit('One', true);
    vi.advanceTimersByTime(900);
    expect(events.onAnswerFinal).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(events.onAnswerFinal).toHaveBeenCalledTimes(1);
    expect(events.onAnswerFinal.mock.calls[0]![0].transcript).toBe('U2 One');
  });
});
