/** Plain-language reason why voice control is not available in this view (Norwegian). */
export function voiceUnavailableReason(): string {
  if (typeof window === 'undefined') return 'Talestyring er ikke tilgjengelig her.';
  const ua = navigator.userAgent;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const firefox = /Firefox\//.test(ua);
  const safari = /Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua);
  const inClaude = !!(window as unknown as { claude?: { use?: unknown } }).claude?.use;
  if (mobile) return 'Talestyring virker ikke på mobil eller nettbrett her. Åpne lenken på en PC i Chrome eller Edge.';
  if (firefox) return 'Talestyring virker ikke i Firefox. Åpne lenken i Chrome eller Edge.';
  if (safari) return 'Talestyring virker ikke i Safari. Åpne lenken i Chrome eller Edge.';
  const hasWebSpeech = !!((window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition ||
    (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition);
  if (!inClaude && !hasWebSpeech) return 'Denne nettleseren har ikke talegjenkjenning. Åpne siden i Chrome eller Edge på PC.';
  return 'Mikrofontjenesten svarte ikke i denne visningen. Åpne lenken i en vanlig Chrome- eller Edge-fane mens du er logget inn på claude.ai (ikke i et lite sidevindu).';
}
