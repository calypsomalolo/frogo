import { useEffect } from 'react';
import { Download } from 'lucide-react';
import { CrewScreenShell, CrewSectionNote, CrewSectionTitle } from '@/components/crew/crewSurface';

interface Props {
  onClose: () => void;
}

const T_BOAT_PDF_URL = 'https://files.taskade.com/space-files/b3db1dfe-cea7-4cb4-b6e8-fc621fdab275/original/T%20boat%20inspection%20book.pdf';

/**
 * The USCG Subchapter T inspection book, shown inside the shared Crew Resources
 * frame so it has the same navy header and the same single Back control as every
 * other crew page. The document, its download link and the PDF viewer are unchanged.
 */
export function TBoatInspectionModal({ onClose }: Props) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <CrewScreenShell
      title="T-Boat Inspection"
      backLabel="the certificate"
      onBack={onClose}
      documentTitle="Frog OS · T-Boat Inspection"
    >
      <CrewSectionTitle>USCG T-Boat Inspection Book</CrewSectionTitle>
      <CrewSectionNote>CG-840 TI · Rev. Apr 2011 · Subchapter T Small Passenger Vessels</CrewSectionNote>

      <a
        href={T_BOAT_PDF_URL}
        download="T-Boat-Inspection-Book.pdf"
        className="mt-3.5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-[15px] font-extrabold text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/35"
        style={{ background: '#12294A' }}
      >
        <Download size={18} aria-hidden />
        Download the book
      </a>

      <div className="mt-3.5 overflow-hidden rounded-2xl border border-[#DDE3EA] bg-white">
        <iframe
          src={`${T_BOAT_PDF_URL}#toolbar=1&navpanes=1&scrollbar=1`}
          className="h-[70vh] min-h-[420px] w-full border-0"
          title="USCG T-Boat Inspection Book CG-840 TI"
        />
      </div>
    </CrewScreenShell>
  );
}
