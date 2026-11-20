import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { Room as SharedRoom, type RoomCrypto, type RoomOptions as SharedRoomOptions } from '@musikkduellen/shared';

export type { ActionResult } from '@musikkduellen/shared';

/** Node implementation of the room's platform needs. */
export const nodeCrypto: RoomCrypto = {
  token: () => randomBytes(18).toString('base64url'),
  id: () => randomUUID().slice(0, 12),
  equal(a, b) {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  },
};

export type RoomOptions = Omit<SharedRoomOptions, 'crypto'>;

/** Server room: the shared room logic with Node crypto. */
export class Room extends SharedRoom {
  constructor(code: string, opts: RoomOptions = {}) {
    super(code, { ...opts, crypto: nodeCrypto });
  }
}
