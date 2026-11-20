import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export function joinUrl(code: string) {
  return `${window.location.origin}/spill/${code}`;
}

/** Room code + QR code so phones can join as buzzers. */
export function ShareRoom({ code, compact = false }: { code: string; compact?: boolean }) {
  const [qr, setQr] = useState<string | null>(null);
  const url = joinUrl(code);
  useEffect(() => {
    QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: '#07070f', light: '#ffffff' } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [url]);
  const local = /^(localhost|127\.)/.test(window.location.hostname);
  return (
    <div className={`flex ${compact ? 'items-center gap-4' : 'flex-col items-center gap-3 text-center sm:flex-row sm:text-left'}`}>
      {qr && <img src={qr} alt={`QR-kode til ${url}`} className={`${compact ? 'h-24 w-24' : 'h-36 w-36'} rounded-xl bg-white p-1`} />}
      <div>
        <p className="text-sm text-mute">Romkode</p>
        <p className="tabular text-4xl font-black tracking-[0.2em] text-gold" data-testid="room-code">
          {code}
        </p>
        <p className="mt-1 break-all text-sm text-mute">
          Telefon som buzzer: <span className="text-ink">{url}</span>
        </p>
        {local && <p className="mt-1 text-xs text-bad">Merk: «localhost» virker ikke fra andre enheter. Bruk maskinens nettverksadresse eller den publiserte adressen.</p>}
      </div>
    </div>
  );
}
