import React, { useEffect, useState } from 'react';

const SAVE_URL   = '/api/taskade/webhooks/01KTA8B9H32HPD5D27Z4WPR0GT/run';
const NODES_URL  = '/api/taskade/projects/z5j8rcYqVwwv4PAv/nodes';

/** Generate a short random key */
function makeKey(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** Save answer server-side; returns the short key. Throws on failure. */
export async function saveShareEntry(
  text: string,
  langLabel: string,
  flagEmoji: string,
): Promise<string> {
  const key = makeKey();
  const res = await fetch(SAVE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, answer: text, lang: langLabel, flag: flagEmoji }),
  });
  if (!res.ok) throw new Error(`Save failed: ${res.status}`);
  return key;
}

/** Build the short QR URL using just the key */
export function buildQrUrl(key: string): string {
  return `${window.location.origin}${window.location.pathname}#share?k=${key}`;
}

/** Build the full shareable URL (base64 in hash, works cross-device without server) */
export function buildShareUrl(text: string, langLabel: string, flagEmoji: string): string {
  const encoded = btoa(encodeURIComponent(text));
  const params = new URLSearchParams({ msg: encoded, lang: langLabel, flag: flagEmoji });
  return `${window.location.origin}${window.location.pathname}#share?${params.toString()}`;
}

/** Fetch the answer from the project nodes by matching the share key */
async function fetchByKey(key: string): Promise<{ answer: string; lang: string; flag: string } | null> {
  const res = await fetch(NODES_URL);
  if (!res.ok) return null;
  const data = await res.json();
  const nodes: Array<{ fieldValues: Record<string, unknown> }> = data?.payload?.nodes ?? [];
  const match = nodes.find(n => n.fieldValues['/attributes/@shareKey'] === key);
  if (!match) return null;
  return {
    answer: (match.fieldValues['/attributes/@answerTxt'] as string) ?? '',
    lang:   (match.fieldValues['/attributes/@langLbl']  as string) ?? '',
    flag:   (match.fieldValues['/attributes/@flagEmj']  as string) ?? '',
  };
}

/**
 * SharedAnswerPage — handles two URL formats:
 *   #share?k=<key>       → fetches answer from project store (works on any device)
 *   #share?msg=<base64>  → decodes from URL (copy-link fallback)
 */
export function SharedAnswerPage() {
  const [text, setText] = useState<string | null>(null);
  const [langLabel, setLangLabel] = useState<string>('');
  const [flagEmoji, setFlagEmoji] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    const hash = window.location.hash;
    const qIndex = hash.indexOf('?');
    if (qIndex === -1) { setLoading(false); setNotFound(true); return; }
    const params = new URLSearchParams(hash.slice(qIndex + 1));

    const key = params.get('k');
    if (key) {
      fetchByKey(key)
        .then(entry => {
          if (!entry || !entry.answer) { setNotFound(true); return; }
          setText(entry.answer);
          setLangLabel(entry.lang);
          setFlagEmoji(entry.flag);
        })
        .catch(() => setNotFound(true))
        .finally(() => setLoading(false));
      return;
    }

    // Fallback: base64 in URL
    const encoded = params.get('msg');
    const lang = params.get('lang') ?? '';
    const flag = params.get('flag') ?? '';
    setLoading(false);
    if (!encoded) { setNotFound(true); return; }
    try {
      setText(decodeURIComponent(atob(encoded)));
      setLangLabel(lang);
      setFlagEmoji(flag);
    } catch {
      setText('Unable to decode message.');
    }
  }, []);

  if (loading) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center gap-3 bg-[#061220]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-sky-500 border-t-transparent" />
        <p className="text-sky-400/70 text-xs">Loading answer…</p>
      </div>
    );
  }

  if (notFound || !text) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center gap-4 bg-[#061220] px-6 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/20 border border-amber-500/30">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
        </div>
        <p className="text-white font-semibold">Answer not found</p>
        <p className="text-sm text-slate-400 max-w-xs">
          This link may have expired. Ask for a fresh QR code or use the <strong className="text-sky-400">Copy link</strong> option to share again.
        </p>
        <a href={window.location.origin + window.location.pathname}
          className="mt-2 text-xs text-sky-500 underline underline-offset-2 hover:text-sky-400">
          Open Calypso Safety Portal
        </a>
      </div>
    );
  }

  // Split markdown-ish text into paragraphs for clean display
  const paragraphs = text.split(/\n{2,}/).filter(Boolean);

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#061220] via-[#091a2e] to-[#061220] px-4 py-8 flex flex-col items-center">
      {/* Header */}
      <div className="w-full max-w-lg mb-6">
        <div className="flex items-center gap-3">
          {/* Logo / brand */}
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-500/20 border border-sky-500/30">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="5" r="2" />
              <path d="M12 7v10" />
              <path d="M5 12H2a10 10 0 0 0 20 0h-3" />
              <path d="M12 17l-5 5" />
              <path d="M12 17l5 5" />
            </svg>
          </div>
          <div>
            <img
              src="https://files.taskade.com/space-files/ecaa305d-25d4-42d4-920a-05a5c017d3e3/original/Virtual%20Assistant%20logo.PNG"
              alt="Calypso Virtual Assistant"
              className="h-8 w-auto object-contain drop-shadow-md"
            />
          </div>
          {langLabel && (
            <div className="ml-auto flex items-center gap-1.5 rounded-full border border-sky-700/50 bg-sky-900/40 px-3 py-1">
              {flagEmoji && <span className="text-base leading-none">{flagEmoji}</span>}
              <span className="text-xs font-medium text-sky-300">{langLabel}</span>
            </div>
          )}
        </div>
      </div>

      {/* Answer card */}
      <div className="w-full max-w-lg rounded-3xl border border-slate-700/50 bg-[#0c1e35]/80 backdrop-blur-sm shadow-2xl overflow-hidden">
        {/* Accent bar */}
        <div className="h-1 w-full bg-gradient-to-r from-sky-500 via-cyan-400 to-teal-500" />

        <div className="px-6 py-6">
          {/* Label */}
          <div className="flex items-center gap-2 mb-4">
            <div className="h-5 w-5 rounded-full bg-emerald-500/20 flex items-center justify-center">
              <div className="h-2 w-2 rounded-full bg-emerald-400" />
            </div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Assistant Answer
            </span>
          </div>

          {/* Content */}
          <div className="space-y-3">
            {paragraphs.map((para, i) => {
              // Bold lines that look like headers (ALL CAPS or end with colon)
              const isHeader = /^[A-Z\s\u3000-\u9fff\u4e00-\u9fa5]{4,}$/.test(para.trim()) || para.trim().endsWith(':');
              // Bullet lines
              const isBullet = para.trim().startsWith('-') || para.trim().startsWith('•');
              if (isBullet) {
                return (
                  <div key={i} className="flex gap-2">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400 mt-2" />
                    <p className="text-sm leading-relaxed text-slate-200">
                      {para.trim().replace(/^[-•]\s*/, '')}
                    </p>
                  </div>
                );
              }
              return (
                <p key={i} className={`leading-relaxed text-slate-200 ${isHeader ? 'text-sm font-bold text-white' : 'text-sm'}`}>
                  {para}
                </p>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-700/40 bg-slate-900/30 px-6 py-3 flex items-center justify-between">
          <p className="text-[11px] text-slate-500">Calypso Cruises — Required safety information</p>
          <div className="flex items-center gap-1.5">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
            </svg>
            <span className="text-[11px] text-slate-500">Safety First</span>
          </div>
        </div>
      </div>

      {/* CTA back to app */}
      <a
        href={window.location.origin + window.location.pathname}
        className="mt-8 text-xs text-sky-500/60 underline underline-offset-2 hover:text-sky-400 transition-colors"
      >
        Open Calypso Safety Portal
      </a>
    </div>
  );
}


