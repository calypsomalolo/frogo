import { useEffect } from 'react';
import { CrewScreenShell, CrewSectionNote, CrewSectionTitle } from './crewSurface';

type Props = {
  title: string;
  subtitle: string;
  imageUrl: string;
  imageAlt: string;
  onClose: () => void;
};

/** A crew menu or recipe card shown full size inside the shared Crew frame. */
export function CrewImageViewer({ title, subtitle, imageUrl, imageAlt, onClose }: Props) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <CrewScreenShell
      title={title}
      backLabel="Menus & Recipes"
      onBack={onClose}
      documentTitle={`Frog OS · ${title}`}
    >
      <CrewSectionTitle>{title}</CrewSectionTitle>
      <CrewSectionNote>{subtitle}</CrewSectionNote>
      <div className="mt-3.5 overflow-hidden rounded-2xl border border-[#DDE3EA] bg-white">
        <img
          src={imageUrl}
          alt={imageAlt}
          className="block h-auto w-full"
          style={{ touchAction: 'pan-y pinch-zoom' }}
        />
      </div>
    </CrewScreenShell>
  );
}
