import { randomInt } from 'node:crypto';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@musikkduellen/shared';
import { Room, type RoomOptions } from './Room.js';

export class RoomManager {
  private rooms = new Map<string, Room>();
  constructor(private readonly opts: { ttlMs: number; maxRooms: number; roomOptions?: RoomOptions }) {}

  create(): Room {
    if (this.rooms.size >= this.opts.maxRooms) this.cleanup(true);
    if (this.rooms.size >= this.opts.maxRooms) throw new Error('Serveren har for mange aktive rom. Prøv igjen senere.');
    let code = '';
    do {
      code = Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]).join('');
    } while (this.rooms.has(code));
    const room = new Room(code, this.opts.roomOptions);
    this.rooms.set(code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code.trim().toUpperCase());
  }

  get size() {
    return this.rooms.size;
  }

  /** Remove idle rooms. With `aggressive`, also rooms without connected devices for > 10 min. */
  cleanup(aggressive = false): number {
    const now = Date.now();
    let removed = 0;
    for (const [code, room] of this.rooms) {
      const idle = now - room.lastActivity;
      if (idle > this.opts.ttlMs || (aggressive && room.connectedCount === 0 && idle > 10 * 60_000)) {
        this.rooms.delete(code);
        removed++;
      }
    }
    return removed;
  }
}
