import { useEffect, useRef } from 'react';
import { eligibleBuzzers, openParts, type PublicRoomState } from '@musikkduellen/shared';
import { act, useRoom } from '../net/client';
import { getRoom, isPhone, newPhoneCode, usePhones, type PhonePresence, type PhoneSnapshot, type RoomNs } from '../net/phoneLink';
import { load, save } from '../lib/storage';

function snapshot(state: PublicRoomState | null): PhoneSnapshot {
  const m = state?.match ?? null;
  const r = m?.round ?? null;
  const players = m?.players ?? state?.players ?? [];
  return {
    phase: m?.phase ?? null,
    roundId: r?.id ?? null,
    status: r?.status ?? null,
    eligible: m ? eligibleBuzzers(m as never) : [],
    responder: r?.responder ?? null,
    parts: r ? openParts(r) : [],
    names: Object.fromEntries(players.map((p) => [p.id, p.name])),
    points: m?.points ?? {},
    setsWon: m?.setsWon ?? {},
    mode: m?.config.mode ?? state?.mode ?? 'single',
    winner: m?.winner ?? null,
    lastSetWinner: m?.lastSetWinner ?? null,
  };
}

/**
 * PC side of «phones as buzzers» in the published page: publishes a game snapshot for the phones and
 * turns NEW presses from phones (growing counters in their presence) into ordinary game actions.
 */
export function usePhoneHost() {
  const roomRef = useRef<RoomNs | null>(null);
  const seenBuzz = useRef(new Map<string, number>());
  const seenAnswer = useRef(new Map<string, number>());
  const code = useRef<string>(load<string | null>('md.phoneCode', null) ?? newPhoneCode());

  useEffect(() => {
    save('md.phoneCode', code.current);
    let off: (() => void) | null = null;
    let offState: (() => void) | null = null;
    let alive = true;
    void getRoom().then((room) => {
      if (!alive || !room) return;
      roomRef.current = room;
      usePhones.setState({ available: true, code: code.current });
      const publish = () =>
        void room.presence({ md: 'host', code: code.current, snap: snapshot(useRoom.getState().state) }).catch(() => undefined);
      publish();
      offState = useRoom.subscribe((s, prev) => {
        if (s.state !== prev.state) publish();
      });
      off = room.onPeers(({ peers }) => {
        const phones = peers.filter((p) => !p.sameTab && isPhone(p, code.current));
        usePhones.setState({ phones: phones.map((p) => ({ peer: p.peer, player: (p.presence as Partial<PhonePresence>).player ?? null })) });
        const st = useRoom.getState().state;
        const round = st?.match?.round ?? null;
        for (const p of phones) {
          const pr = p.presence as Partial<PhonePresence>;
          const player = pr.player === 'p1' || pr.player === 'p2' ? pr.player : null;
          // Buzz: a counter that grew since we last looked (the first sighting only records it).
          const n = typeof pr.buzz === 'number' ? pr.buzz : 0;
          const before = seenBuzz.current.get(p.peer);
          seenBuzz.current.set(p.peer, n);
          if (player && before !== undefined && n > before && round && pr.buzzRound === round.id) {
            void act('game:buzz', { roundId: round.id, playerId: player });
          }
          // Typed answer from the phone
          const a = pr.answer;
          const an = a && typeof a.n === 'number' ? a.n : 0;
          const aBefore = seenAnswer.current.get(p.peer);
          seenAnswer.current.set(p.peer, an);
          if (player && a && aBefore !== undefined && an > aBefore && round && a.roundId === round.id && round.responder === player) {
            void act('game:answer', {
              roundId: round.id,
              playerId: player,
              artist: String(a.artist ?? '').slice(0, 200),
              title: String(a.title ?? '').slice(0, 200),
              source: 'typed',
            });
          }
        }
      });
    });
    return () => {
      alive = false;
      off?.();
      offState?.();
    };
  }, []);
}
