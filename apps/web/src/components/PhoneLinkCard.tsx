import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { phoneLink, usePhones } from '../net/phoneLink';
import { Pill } from './ui';

/** QR code + list of connected phones for the published claude.ai page. Hidden where phones can't connect. */
export function PhoneLinkCard({ compact = false }: { compact?: boolean }) {
  const { available, code, phones } = usePhones();
  const [qr, setQr] = useState<string | null>(null);
  const url = code ? phoneLink(code) : '';
  useEffect(() => {
    if (!url) return;
    QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: '#07070f', light: '#ffffff' } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [url]);
  if (!available || !code) return null;
  const names = (pid: string | null) => (pid === 'p1' ? 'Spiller 1' : pid === 'p2' ? 'Spiller 2' : 'ikke valgt spiller');
  return (
    <div className={compact ? 'flex items-center gap-4' : 'mt-6 border-t border-line pt-5'} data-testid="phone-link">
      {!compact && <p className="mb-3 font-semibold">📱 Telefoner som buzzere (valgfritt)</p>}
      <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:text-left">
        {qr && <img src={qr} alt={`QR-kode til ${url}`} className={`${compact ? 'h-24 w-24' : 'h-36 w-36'} rounded-xl bg-white p-1`} />}
        <div className="min-w-0">
          <p className="text-sm text-mute">Telefonkode</p>
          <p className="tabular text-3xl font-black tracking-[0.2em] text-gold" data-testid="phone-code">{code}</p>
          {!compact && (
            <p className="mt-1 text-sm text-mute">
              Skann QR-koden med kameraet på telefonen. Telefonen må være logget inn på claude.ai, og siden må være delt med den som skal spille (Del-menyen øverst). Svaret sies høyt mot PC-en – eller skrives på telefonen.
            </p>
          )}
          <p className="mt-1 break-all text-xs text-mute">{url}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2" data-testid="phone-list">
        {phones.length === 0 ? <Pill>Ingen telefoner tilkoblet</Pill> : phones.map((p) => <Pill key={p.peer} tone="good">📱 {names(p.player)}</Pill>)}
      </div>
    </div>
  );
}
