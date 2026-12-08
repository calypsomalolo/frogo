import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { CREW_LINE, CREW_MUTED, CrewPanelHeader, CrewButton } from '@/components/crew/crewSurface';

type Props = {
  label: string;
  url: string;
  onClose: () => void;
  /** The screen Back returns to, for example "Menus & Recipes". */
  backLabel?: string;
};

/**
 * The guest-facing QR code for a menu or recipe card. Same navy header, white
 * body and single Back control as every other Crew screen; behaviour (Escape,
 * backdrop tap, copy link with its confirmation) is unchanged.
 */
export function CrewMenuQrPanel({ label, url, onClose, backLabel = 'Menus & Recipes' }: Props) {
  const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(url)}&color=2d0a14&bgcolor=ffffff&qzone=2&format=png`;
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      /* the link stays visible on screen, so copying is a convenience only */
    }
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`QR code for ${label}`}
        className="relative z-10 flex max-h-full w-full flex-col overflow-hidden rounded-none bg-white shadow-2xl sm:max-w-[420px] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <CrewPanelHeader title={label} backLabel={backLabel} onBack={onClose} />

        <div className="flex flex-col items-center gap-4 overflow-y-auto overscroll-contain px-5 pb-6 pt-5">
          <p className="text-center text-[13px] font-semibold" style={{ color: CREW_MUTED }}>
            Guest scans with their camera
          </p>

          <div className="rounded-2xl border-2 bg-white p-3" style={{ borderColor: CREW_LINE }}>
            <img src={qrSrc} alt={`QR code for ${label}`} className="block h-[220px] w-[220px] rounded-lg" />
          </div>

          <p className="text-center text-[13px] font-semibold leading-relaxed" style={{ color: CREW_MUTED }}>
            Point any phone camera at this code and the menu opens instantly, with no app needed.
          </p>

          <p
            className="w-full break-all rounded-xl border px-3 py-2 text-center text-[11px] font-mono"
            style={{ borderColor: CREW_LINE, color: CREW_MUTED }}
          >
            {url}
          </p>

          <CrewButton
            label={copied ? 'Link copied' : 'Copy link'}
            detail={copied ? 'Paste it anywhere you need it' : 'Send it to a guest or a teammate'}
            color={copied ? '#2F6B4F' : '#12294A'}
            shade={copied ? '#22503B' : '#0C1D35'}
            icon={copied ? <Check size={22} aria-hidden /> : <Copy size={22} aria-hidden />}
            onClick={handleCopy}
            className="w-full"
          />
        </div>
      </div>
    </div>
  );
}
