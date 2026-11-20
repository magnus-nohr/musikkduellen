/** Small random id that also works on plain-http LAN addresses (crypto.randomUUID requires a secure context). */
export function rid(prefix = ''): string {
  const a = new Uint32Array(3);
  (globalThis.crypto ?? { getRandomValues: (x: Uint32Array) => x.map(() => Math.random() * 2 ** 32) }).getRandomValues(a);
  return prefix + Array.from(a, (n) => n.toString(36)).join('');
}
