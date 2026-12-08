import { useState } from 'react';
import { X, Download, Smartphone } from 'lucide-react';

// Official Calypso Pirate Frogo app icon
const ICON_URL =
  'https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg';

interface IconPreviewProps {
  onClose: () => void;
}

export function IconPreview({ onClose }: IconPreviewProps) {
  const [downloaded, setDownloaded] = useState(false);

  async function handleDownload() {
    try {
      const res = await fetch(ICON_URL);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'calypso-app-icon.png';
      a.click();
      URL.revokeObjectURL(url);
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2500);
    } catch {
      window.open(ICON_URL, '_blank');
    }
  }

  const displaySrc = ICON_URL;

  return (
    /* Backdrop */
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="relative bg-[#0c1a2e] border border-sky-900/50 rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-sky-900/30">
          <div>
            <h2 className="text-white font-semibold text-lg">App Icon Preview</h2>
            <p className="text-sky-400/70 text-xs mt-0.5">Calypso Safety Portal</p>
          </div>
          <button
            onClick={onClose}
            className="text-sky-400/60 hover:text-white transition-colors p-1 rounded-lg hover:bg-white/10"
          >
            <X size={18} />
          </button>
        </div>

        {/* Main icon showcase */}
        <div className="px-6 pt-6 pb-4">
          {/* Large icon centred */}
          <div className="flex justify-center mb-6">
            <div className="relative">
              <img
                src={displaySrc}
                alt="Calypso app icon"
                width={128}
                height={128}
                className="rounded-[28px] shadow-[0_8px_40px_rgba(56,189,248,0.3)] ring-1 ring-sky-400/20"
              />
              {/* Subtle gloss */}
              <div className="absolute inset-0 rounded-[28px] bg-gradient-to-b from-white/10 to-transparent pointer-events-none" />
            </div>
          </div>

          {/* Size grid */}
          <p className="text-sky-400/50 text-xs text-center uppercase tracking-widest mb-4">All sizes</p>
          <div className="flex items-end justify-center gap-4 mb-6">
            {[{ px: 48, label: '48' }, { px: 60, label: '60' }, { px: 76, label: '76' }, { px: 96, label: '96' }].map(({ px, label }) => (
              <div key={px} className="flex flex-col items-center gap-1.5">
                <img
                  src={displaySrc}
                  alt={`${label}px icon`}
                  width={px}
                  height={px}
                  className="rounded-[22%] shadow-lg ring-1 ring-white/10"
                />
                <span className="text-sky-400/40 text-[10px]">{label}px</span>
              </div>
            ))}
          </div>

          {/* iPhone home screen mock */}
          <div className="rounded-xl bg-[#0a1220] border border-sky-900/25 p-4 mb-4">
            <div className="flex items-center gap-2 mb-3">
              <Smartphone size={13} className="text-sky-500/60" />
              <span className="text-sky-400/50 text-xs uppercase tracking-widest">iPhone Home Screen</span>
            </div>
            <div className="flex gap-3 items-end">
              {['#1a3a5f','#1a3a2e','#3a2a1e'].map((bg, i) => (
                <div key={i} className="flex flex-col items-center gap-1">
                  <div className="w-12 h-12 rounded-[22%]" style={{ backgroundColor: bg }} />
                  <div className="w-8 h-1.5 rounded-full bg-white/10" />
                </div>
              ))}
              {/* Calypso icon highlighted */}
              <div className="flex flex-col items-center gap-1">
                <div className="relative">
                  <img
                    src={displaySrc}
                    alt="Calypso on home screen"
                    width={48}
                    height={48}
                    className="rounded-[22%] shadow-lg ring-2 ring-sky-400/50"
                  />
                </div>
                <span className="text-[10px] text-white/80 font-medium">Calypso</span>
              </div>
              {['#2a1a3a','#1e2a3a'].map((bg, i) => (
                <div key={i} className="flex flex-col items-center gap-1">
                  <div className="w-12 h-12 rounded-[22%]" style={{ backgroundColor: bg }} />
                  <div className="w-8 h-1.5 rounded-full bg-white/10" />
                </div>
              ))}
            </div>
          </div>

          {/* Download button */}
          <button
            onClick={handleDownload}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-sky-600/20 hover:bg-sky-600/35 border border-sky-600/30 text-sky-300 text-sm font-medium transition-all"
          >
            <Download size={14} />
            {downloaded ? 'Downloaded ✓' : 'Download Icon PNG'}
          </button>
        </div>

        {/* Footer note */}
        <div className="px-6 pb-5 pt-1">
          <p className="text-sky-400/40 text-[11px] text-center">
            This icon is live in your PWA manifest &amp; apple-touch-icon.
            In Safari tap <strong className="text-sky-400/60">Share → Add to Home Screen</strong> to install.
          </p>
        </div>
      </div>
    </div>
  );
}
