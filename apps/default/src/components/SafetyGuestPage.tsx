import * as React from 'react';
import { useState } from 'react';
import { useTranslation, LANGUAGES, ACKNOWLEDGE_STRINGS, type Language } from '../hooks/useTranslation';

const SAFETY_CARD_URL =
  'https://files.taskade.com/space-files/e1a9ae79-09ad-4a58-b3e0-a57bea427d26/original/Safety card.pdf';

const PDF_VIEWER_URL = `https://docs.google.com/viewer?url=${encodeURIComponent(SAFETY_CARD_URL)}&embedded=true`;

// ─── Language Picker Bottom Sheet ───────────────────────────────────────────
function LanguagePicker({ selectedLanguage, onSelect, onClose }: {
  selectedLanguage: Language; onSelect: (l: Language) => void; onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 rounded-t-3xl bg-[#0d1f35] border-t border-sky-800/40 shadow-2xl">
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <div>
            <h3 className="text-base font-extrabold text-white">Select Language</h3>
            <p className="text-xs text-sky-400/70 mt-0.5">Safety card will be translated for you</p>
          </div>
          <button onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-700/60 text-slate-400 transition-colors">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>
        <div className="h-px bg-slate-700/50 mx-5 mb-2" />
        <div className="overflow-y-auto max-h-[62vh] px-3 pb-8">
          {LANGUAGES.map(lang => {
            const active = lang.code === selectedLanguage.code;
            return (
              <button key={lang.code} onClick={() => { onSelect(lang); onClose(); }}
                className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl mb-1.5 text-left transition-all ${active ? 'bg-orange-500/20 border border-orange-500/40' : 'bg-slate-800/40 border border-transparent'}`}>
                <span className="text-2xl leading-none">{lang.flag}</span>
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-semibold ${active ? 'text-orange-300' : 'text-white'}`}>{lang.nativeLabel}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{lang.label}</p>
                </div>
                {active && <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f97316" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── Translated Content View ─────────────────────────────────────────────────
function TranslatedView({ text, language, onBack }: { text: string; language: Language; onBack: () => void; }) {
  const lines = text.split('\n');
  return (
    <div className="flex flex-col h-full">
      <div className="shrink-0 flex items-center gap-2 bg-orange-900/30 border-b border-orange-700/30 px-4 py-2.5">
        <span className="text-lg">{language.flag}</span>
        <p className="text-xs text-orange-300/90 font-semibold flex-1">Translated to {language.nativeLabel}</p>
        <button onClick={onBack} className="text-[10px] text-sky-400 underline underline-offset-2">View Original PDF</button>
      </div>
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-1">
        {lines.map((line, i) => {
          const t = line.trim();
          if (!t) return <div key={i} className="h-2" />;
          const isHeader = /^[A-ZÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖÙÚÛÜÝÞ\s&\/—\-()|]+$/.test(t) && t.length > 3;
          const isBullet = t.startsWith('-') || t.startsWith('•');
          if (isHeader) return <p key={i} className="text-[11px] font-extrabold tracking-wider text-orange-400 uppercase pt-3 pb-0.5">{t}</p>;
          if (isBullet) return (
            <div key={i} className="flex items-start gap-2">
              <span className="text-orange-400 mt-1 shrink-0 text-xs">•</span>
              <p className="text-sm text-slate-200 leading-relaxed">{t.replace(/^[-•]\s*/, '')}</p>
            </div>
          );
          return <p key={i} className="text-sm text-slate-300 leading-relaxed">{t}</p>;
        })}
        <div className="h-6" />
      </div>
    </div>
  );
}

export function SafetyGuestPage({ initialLanguage, onBack }: { initialLanguage?: Language; onBack?: () => void }) {
  const [understood, setUnderstood] = useState(false);
  const [done, setDone] = useState(false);
  const [pdfLoaded, setPdfLoaded] = useState(false);
  const [pdfError, setPdfError] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [showPicker, setShowPicker] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState<Language>(initialLanguage ?? LANGUAGES[0]);
  const [showTranslation, setShowTranslation] = useState(false);
  const { status: xlStatus, translatedText, error: xlError, translate, reset: xlReset } = useTranslation();

  // Resolve UI strings for the current language (fall back to English)
  const strings = ACKNOWLEDGE_STRINGS[selectedLanguage.code] ?? ACKNOWLEDGE_STRINGS['en'];

  // Auto-translate if a non-English language was pre-selected
  React.useEffect(() => {
    if (initialLanguage && initialLanguage.code !== 'en') {
      setShowTranslation(true);
      translate(initialLanguage);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectLanguage = (lang: Language) => {
    setSelectedLanguage(lang);
    if (lang.code === 'en') { setShowTranslation(false); xlReset(); }
    else { setShowTranslation(true); translate(lang); }
  };

  if (done) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center bg-gradient-to-b from-[#061220] to-[#091527] px-6 text-center">
        <div
          className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500 mb-6 shadow-[0_0_40px_rgba(16,185,129,0.5)]"
          style={{ animation: 'popIn 0.4s cubic-bezier(0.32,0.72,0,1) both' }}
        >
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
        <h2 className="text-2xl font-extrabold text-white mb-2">{strings.thankYouTitle}</h2>
        <p className="text-sky-300/80 text-sm leading-relaxed max-w-xs mb-8">
          {strings.thankYouBody.split('\n').map((line, i) => (
            <React.Fragment key={i}>{line}{i === 0 && <br />}</React.Fragment>
          ))}
        </p>
        {/* Close window */}
        <button
          onClick={() => window.close()}
          className="flex items-center gap-2 rounded-2xl border border-sky-600/50 bg-sky-950/60 px-8 py-3.5 text-sm font-bold text-sky-300 transition-all duration-200 hover:border-sky-400/70 hover:bg-sky-900/60 hover:text-white active:scale-95"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
          {strings.closeWindow}
        </button>
        {onBack && (
          <button
            onClick={onBack}
            className="mt-3 text-xs text-sky-600/70 underline underline-offset-2 hover:text-sky-400 transition-colors"
          >
            {strings.backHome}
          </button>
        )}
        <style>{`
          @keyframes popIn {
            from { transform: scale(0.5); opacity: 0; }
            to   { transform: scale(1);   opacity: 1; }
          }
        `}</style>
      </div>
    );
  }

  return (
    <>
    <div
      className="fixed inset-0 flex flex-col bg-gradient-to-b from-[#0a1628] to-[#091527]"
      style={{ fontFamily: 'system-ui, -apple-system, sans-serif' }}
    >
      <div className="shrink-0 bg-gradient-to-r from-orange-600 to-amber-500 px-4 py-3 flex items-center gap-2 shadow-lg">
        {onBack && (
          <button
            onClick={onBack}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/20 active:bg-white/10 transition-colors mr-1"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6"/>
            </svg>
          </button>
        )}
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          </svg>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-widest text-white/70 truncate">Calypso Cruises</p>
          <h1 className="text-sm font-extrabold text-white leading-tight truncate">Boat Safety Card</h1>
        </div>
        {/* Language Selector Button */}
        <button
          onClick={() => setShowPicker(true)}
          className="flex items-center gap-1.5 rounded-full bg-white/20 active:bg-white/10 transition-colors px-3 py-1.5 border border-white/20 shrink-0 ml-auto"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/>
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
          </svg>
          <span className="text-[11px] font-bold text-white">{selectedLanguage.flag} {selectedLanguage.code.toUpperCase()}</span>
          <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9"/>
          </svg>
        </button>
      </div>

      <div className="shrink-0 flex items-center gap-2 bg-sky-950/70 border-b border-sky-800/30 px-4 py-2">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
        <p className="text-[11px] text-sky-300/90 leading-snug">
          Please read the full safety card, then check the box below to confirm.
        </p>
      </div>

      <div className="flex-1 relative overflow-hidden min-h-0">

        {/* ── Translation: Loading ── */}
        {showTranslation && xlStatus === 'loading' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#091527] z-20">
            <div className="h-10 w-10 rounded-full border-2 border-orange-500/30 border-t-orange-400 animate-spin" />
            <div className="text-center">
              <p className="text-sm text-orange-300 font-semibold">Translating...</p>
              <p className="text-[11px] text-slate-500 mt-1">Converting to {selectedLanguage.nativeLabel}</p>
            </div>
          </div>
        )}

        {/* ── Translation: Error ── */}
        {showTranslation && xlStatus === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-8 text-center bg-[#091527] z-20">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500/20 border border-red-500/40">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
              </svg>
            </div>
            <div>
              <p className="text-sm font-semibold text-white mb-1">Translation Unavailable</p>
              <p className="text-xs text-slate-400 leading-relaxed max-w-xs">{xlError}</p>
            </div>
            <button onClick={() => translate(selectedLanguage)} className="rounded-xl bg-orange-500/20 border border-orange-500/40 text-orange-300 text-sm font-semibold py-2.5 px-6">Try Again</button>
            <button onClick={() => setShowTranslation(false)} className="text-xs text-sky-400 underline underline-offset-2">View Original PDF Instead</button>
          </div>
        )}

        {/* ── Translation: Success ── */}
        {showTranslation && xlStatus === 'success' && translatedText && (
          <div className="absolute inset-0 bg-[#091527] z-20 overflow-hidden flex flex-col">
            <TranslatedView text={translatedText} language={selectedLanguage} onBack={() => setShowTranslation(false)} />
          </div>
        )}

        {/* ── PDF View ── */}
        {!showTranslation && !pdfError && (
          <>
            {!pdfLoaded && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#091527] z-10">
                <div className="h-10 w-10 rounded-full border-2 border-orange-500/30 border-t-orange-400 animate-spin" />
                <p className="text-sm text-sky-400/70">Loading safety card...</p>
                <p className="text-[10px] text-slate-600 px-8 text-center">This may take a moment on mobile networks</p>
              </div>
            )}
            <iframe
              key={iframeKey}
              src={PDF_VIEWER_URL}
              title="Safety Card PDF"
              className="w-full h-full border-0"
              style={{ display: pdfLoaded ? 'block' : 'none' }}
              onLoad={() => setPdfLoaded(true)}
              onError={() => setPdfError(true)}
            />
          </>
        )}

        {/* ── PDF Fallback ── */}
        {!showTranslation && pdfError && (
          <div className="flex flex-col items-center justify-center gap-5 p-8 text-center h-full">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#f97316" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
            </svg>
            <div>
              <p className="text-base font-semibold text-white mb-1">Open the Safety Card PDF</p>
              <p className="text-xs text-slate-400 leading-relaxed">Tap below, read the full document, then come back here to confirm.</p>
            </div>
            <a href={SAFETY_CARD_URL} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 px-6 py-3 text-sm font-bold text-white shadow-[0_0_20px_rgba(249,115,22,0.35)] active:scale-95 transition-transform">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                <polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
              </svg>
              Open Safety Card PDF
            </a>
            <button onClick={() => { setPdfError(false); setPdfLoaded(false); setIframeKey(k => k + 1); }} className="text-xs text-sky-500 underline underline-offset-2">
              Try loading inline again
            </button>
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-slate-700/50 bg-[#07111f] px-4 py-4 flex flex-col gap-3">
        <label className={`flex cursor-pointer items-start gap-3 rounded-2xl border px-4 py-3.5 transition-all duration-200 select-none ${
          understood
            ? 'border-emerald-500/60 bg-emerald-900/25'
            : 'border-slate-700/60 bg-slate-800/30 active:bg-slate-800/50'
        }`}>
          <div className="relative mt-0.5 shrink-0">
            <input
              type="checkbox"
              checked={understood}
              onChange={e => setUnderstood(e.target.checked)}
              className="sr-only"
            />
            <div className={`flex h-6 w-6 items-center justify-center rounded-md border-2 transition-all duration-200 ${
              understood ? 'border-emerald-400 bg-emerald-500' : 'border-slate-600 bg-slate-800'
            }`}>
              {understood && (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              )}
            </div>
          </div>
          <p className="text-sm leading-snug text-slate-200">
            {strings.checkboxLabel}{' '}
            <span className="font-semibold text-orange-300">{strings.safetyCardLabel}</span>{' '}
            {strings.safetyCardSubLabel}
          </p>
        </label>

        <button
          onClick={() => { if (understood) setDone(true); }}
          disabled={!understood}
          className={`w-full rounded-2xl py-3.5 text-sm font-bold tracking-wide transition-all duration-300 ${
            understood
              ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-[0_0_24px_rgba(16,185,129,0.4)] active:scale-95'
              : 'bg-slate-700/50 text-slate-500 cursor-not-allowed'
          }`}
        >
          {understood ? strings.confirmButton : strings.pendingButton}
        </button>

        <p className="text-center text-[10px] text-slate-600 leading-snug">
          Calypso Cruises - Required for all guests
        </p>
      </div>
    </div>

    {/* Language Picker Sheet */}
    {showPicker && (
      <LanguagePicker
        selectedLanguage={selectedLanguage}
        onSelect={handleSelectLanguage}
        onClose={() => setShowPicker(false)}
      />
    )}
  </>
  );
}
