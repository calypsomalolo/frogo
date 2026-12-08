import { useCallback, useEffect, useRef, useState } from 'react';

const STORAGE_KEY = 'calypso_openai_key';
const VOICE = 'nova';
const MODEL = 'tts-1';

// ─── Text cleaning ────────────────────────────────────────────────────────────
function cleanForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`]*`/g, '')
    .replace(/#{1,6}\s+/g, '')
    .replace(/\*{1,2}([^*]+)\*{1,2}/g, '$1')
    .replace(/_{1,2}([^_]+)_{1,2}/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/^[-*_]{3,}$/gm, '')
    .replace(/\n{2,}/g, ' ')
    .replace(/\n/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// ─── Hook ─────────────────────────────────────────────────────────────────────
export function useTTS() {
  const [speaking, setSpeaking] = useState(false);
  const [apiKey, setApiKeyState] = useState<string>(() => {
    try { return localStorage.getItem(STORAGE_KEY) ?? ''; } catch { return ''; }
  });
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const setApiKey = useCallback((key: string) => {
    setApiKeyState(key);
    try { localStorage.setItem(STORAGE_KEY, key); } catch {}
  }, []);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    setSpeaking(false);
  }, []);

  const speak = useCallback(
    async (text: string) => {
      if (!text.trim()) return;
      stop();

      const key = apiKey || (typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY) ?? '' : '');
      if (!key) {
        console.warn('[TTS] No OpenAI API key set');
        return;
      }

      const clean = cleanForSpeech(text);
      if (!clean) return;

      const abort = new AbortController();
      abortRef.current = abort;
      setSpeaking(true);

      try {
        const res = await fetch('https://api.openai.com/v1/audio/speech', {
          method: 'POST',
          signal: abort.signal,
          headers: {
            'Authorization': `Bearer ${key}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: MODEL,
            voice: VOICE,
            input: clean,
            response_format: 'mp3',
          }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          console.error('[TTS] OpenAI error:', res.status, err);
          setSpeaking(false);
          return;
        }

        const blob = await res.blob();
        if (abort.signal.aborted) return;

        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioRef.current = audio;

        audio.onended = () => {
          URL.revokeObjectURL(url);
          setSpeaking(false);
          audioRef.current = null;
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          setSpeaking(false);
          audioRef.current = null;
        };

        await audio.play();
      } catch (e: unknown) {
        if (e instanceof Error && e.name === 'AbortError') return;
        console.error('[TTS] fetch error:', e);
        setSpeaking(false);
      }
    },
    [apiKey, stop],
  );

  useEffect(() => () => { stop(); }, [stop]);

  const hasKey = apiKey.trim().length > 0;
  return { speak, stop, speaking, supported: true, hasKey, apiKey, setApiKey };
}
