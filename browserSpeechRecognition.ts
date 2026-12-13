interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface BrowserSpeechSession {
  stopAndRead: () => string;
  abort: () => void;
}

export function startBrowserSpeechCapture(lang = 'en-US'): BrowserSpeechSession | null {
  if (typeof window === 'undefined') return null;

  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;

  try {
    const recognition = new Ctor();
    recognition.lang = lang;
    recognition.continuous = true;
    recognition.interimResults = true;

    let finalSegments: string[] = [];
    let latestInterim = '';
    let active = true;

    recognition.onresult = (ev) => {
      const finals: string[] = [];
      let interim = '';
      for (let i = 0; i < ev.results.length; i += 1) {
        const resItem = ev.results[i];
        const piece = resItem?.[0]?.transcript?.trim() || '';
        if (!piece) continue;
        if (resItem.isFinal) {
          finals.push(piece);
        } else {
          interim = `${interim} ${piece}`.trim();
        }
      }
      finalSegments = finals;
      latestInterim = interim;
    };

    recognition.onerror = () => {
      active = false;
    };

    recognition.onend = () => {
      active = false;
    };

    recognition.start();

    return {
      stopAndRead: () => {
        if (active) {
          active = false;
          try {
            recognition.stop();
          } catch {
            // ignore
          }
        }
        return [...finalSegments, latestInterim].filter(Boolean).join(' ').trim();
      },
      abort: () => {
        if (active) {
          active = false;
          try {
            recognition.stop();
          } catch {
            // ignore
          }
        }
      },
    };
  } catch {
    return null;
  }
}
