/**
 * Capability check + microphone level meter for the setup / "test mikrofon" screen.
 */
import { getSpeechRecognitionCtor } from './WebSpeechProvider';

export interface SupportReport {
  secureContext: boolean;
  mediaDevices: boolean;
  recognition: boolean;
  synthesis: boolean;
  norwegianVoice: boolean;
  browser: 'chrome' | 'edge' | 'firefox' | 'safari' | 'other';
  advice: string[];
}

export function detectBrowser(ua: string): SupportReport['browser'] {
  if (/Edg(e|A|iOS)?\//.test(ua)) return 'edge';
  if (/Firefox\/|FxiOS\//.test(ua)) return 'firefox';
  if (/OPR\/|Opera|SamsungBrowser|YaBrowser|Vivaldi/.test(ua)) return 'other';
  if (/Chrome\/|CriOS\//.test(ua)) return 'chrome';
  if (/Safari\//.test(ua)) return 'safari';
  return 'other';
}

function hasNorwegianVoice(): boolean {
  try {
    const voices = window.speechSynthesis?.getVoices() ?? [];
    return voices.some((v) => {
      const l = (v.lang ?? '').toLowerCase().replace('_', '-');
      return l.startsWith('nb') || l.startsWith('no') || l.startsWith('nn');
    });
  } catch {
    return false;
  }
}

export function checkSpeechSupport(): SupportReport {
  const isBrowser = typeof window !== 'undefined';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent ?? '' : '';
  const browser = detectBrowser(ua);
  const secureContext = isBrowser ? window.isSecureContext !== false : false;
  const mediaDevices = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  const recognition = getSpeechRecognitionCtor() !== null;
  const synthesis = isBrowser && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  const voicesLoaded = synthesis && (window.speechSynthesis.getVoices()?.length ?? 0) > 0;
  const norwegianVoice = synthesis && hasNorwegianVoice();

  const advice: string[] = [];
  if (!secureContext) advice.push('Mikrofon krever HTTPS eller localhost. Åpne appen via en sikker adresse.');
  else if (!mediaDevices) advice.push('Nettleseren gir ikke tilgang til mikrofonen. Bruk buzzer i stedet.');

  if (!recognition) {
    if (browser === 'firefox') advice.push('Firefox mangler talegjenkjenning. Bruk buzzer, eller åpne i Chrome/Edge for talegjenkjenning.');
    else advice.push('Denne nettleseren støtter ikke talegjenkjenning. Bruk buzzer, eller åpne i Chrome/Edge for talegjenkjenning.');
  } else {
    if (browser === 'chrome' || browser === 'edge') {
      advice.push('Merk: I Chrome og Edge sendes lyden fra mikrofonen til en skytjeneste for talegjenkjenning.');
    }
    if (browser === 'safari') advice.push('Talegjenkjenning i Safari kan være ustabil. Buzzer fungerer alltid.');
    advice.push('Tips: Bruk hodetelefoner eller lavere musikkvolum, så hører ikke mikrofonen musikken og quizmasteren.');
  }

  if (!synthesis) advice.push('Nettleseren mangler talesyntese – quizmasteren vises bare som tekst.');
  else if (voicesLoaded && !norwegianVoice) {
    advice.push('Fant ingen norsk stemme. Quizmasteren kan høres utenlandsk ut – installer en norsk stemme i operativsystemet, eller slå av stemmen.');
  }

  return { secureContext, mediaDevices, recognition, synthesis, norwegianVoice, browser, advice };
}

function micErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return 'Mikrofontilgang ble avslått. Tillat mikrofonen i nettleserens adressefelt og prøv igjen.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return 'Fant ingen mikrofon. Koble til en mikrofon og prøv igjen.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Mikrofonen er i bruk av et annet program, eller kunne ikke startes.';
  }
  return 'Kunne ikke starte mikrofonen.';
}

/**
 * Open the microphone and report an input level (0..1) about 20 times per second.
 * Returns a stop function that releases the microphone.
 */
export async function startMicLevel(onLevel: (level0to1: number) => void): Promise<() => void> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Mikrofon er ikke tilgjengelig. Mikrofon krever HTTPS eller localhost.');
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (e) {
    throw new Error(micErrorMessage(e));
  }

  const stopTracks = () => stream.getTracks().forEach((t) => t.stop());
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) {
    stopTracks();
    throw new Error('Nettleseren mangler Web Audio, så mikrofonnivået kan ikke vises.');
  }
  const ctx = new Ctor();
  if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined);
  const src = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  src.connect(analyser);
  const data = new Float32Array(analyser.fftSize);
  let smooth = 0;
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i]! * data[i]!;
    const rms = Math.sqrt(sum / data.length);
    // Perceptual-ish scaling: normal speech (~0.05–0.2 RMS) lands mid-scale.
    const level = Math.min(1, Math.sqrt(rms / 0.25));
    smooth = level > smooth ? level : smooth * 0.8 + level * 0.2;
    try {
      onLevel(smooth);
    } catch (e) {
      console.error(e);
    }
  }, 50);

  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    try {
      src.disconnect();
    } catch {
      /* ignore */
    }
    stopTracks();
    ctx.close().catch(() => undefined);
  };
}
