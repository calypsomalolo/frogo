import { useEffect, useState } from 'react';
import { Check, Copy, QrCode } from 'lucide-react';
import {
  CREW_LINE,
  CREW_MUTED,
  CrewButton,
  CrewScreenShell,
  CrewSectionNote,
  CrewSectionTitle,
} from './crewSurface';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';

type Props = {
  label: string;
  url: string;
  onClose: () => void;
};

const QR_FILL = MAINTENANCE_NAVY;

/**
 * The QR a guest scans to read a menu on their own phone. Same QR service and
 * colour as before the redesign, shown inside the shared Crew frame.
 */
export function CrewMenuQrScreen({ label, url, onClose }: Props) {
  const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=320x320&data=${encodeURIComponent(url)}&color=2d0a14&bgcolor=ffffff&qzone=2&format=png`;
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
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <CrewScreenShell
      title="Menu QR"
      backLabel="Menus & Recipes"
      onBack={onClose}
      documentTitle={`Frog OS · ${label} QR`}
    >
      <CrewSectionTitle>{label}</CrewSectionTitle>
      <CrewSectionNote>Guests scan this with their phone camera to open the menu, with no app needed.</CrewSectionNote>

      <div className="mt-3.5 flex justify-center rounded-2xl border bg-white p-4" style={{ borderColor: CREW_LINE }}>
        <img
          src={qrSrc}
          alt={`QR code for ${label}`}
          className="block h-[240px] w-[240px] rounded-lg md:h-[280px] md:w-[280px]"
        />
      </div>

      <div
        className="mt-3 flex min-w-0 items-center gap-2 rounded-2xl border bg-white px-3 py-2.5"
        style={{ borderColor: CREW_LINE }}
      >
        <QrCode size={16} aria-hidden className="shrink-0" style={{ color: CREW_MUTED }} />
        <p className="min-w-0 flex-1 truncate text-[12px] font-semibold" style={{ color: CREW_MUTED }}>
          {url}
        </p>
      </div>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <CrewButton
          label={copied ? 'Link copied' : 'Copy link'}
          color={QR_FILL}
          shade="#0C1E38"
          icon={copied ? <Check size={22} aria-hidden /> : <Copy size={22} aria-hidden />}
          onClick={handleCopy}
          className="flex-1"
        />
      </div>
    </CrewScreenShell>
  );
}
