import { ExternalLink } from 'lucide-react';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import { safeHref } from '@/lib/genesis-links';
import type { InfoSearchHit } from '@/lib/informationCenter';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { InfoEmpty, InfoFact, InfoSection, InfoShell } from './InfoShell';

type Props = {
  hit: InfoSearchHit;
  vessel: string;
  onBack: () => void;
  onOpenHistory: (rowId: string) => void;
};

/**
 * One search result, opened in place so Back returns to the results the crew member was
 * reading. Every value shown is read from the record the search matched; a blank field is
 * reported as not recorded rather than filled in.
 */
export function SearchResultScreen({ hit, vessel, onBack, onOpenHistory }: Props) {
  if (hit.kind === 'document') {
    return <DocumentResult hit={hit} vessel={vessel} onBack={onBack} />;
  }

  if (hit.kind === 'history') {
    return (
      <HistoryResult
        row={hit.row}
        matched={hit.matched}
        vessel={vessel}
        onBack={onBack}
        onOpenHistory={onOpenHistory}
      />
    );
  }

  const title = hit.kind === 'equipment' ? hit.record.name || 'Equipment' : hit.title;
  return (
    <InfoShell title={title} vessel={vessel} onBack={onBack} backLabel="Find Information">
      {hit.kind === 'equipment' ? (
        <>
          <InfoSection title="Equipment record">
            <InfoFact label="Manufacturer" value={hit.record.manufacturer} />
            <InfoFact label="Model" value={hit.record.model} />
            <InfoFact label="Serial number" value={hit.record.serial} />
            <InfoFact label="Location" value={hit.record.location} />
            <InfoFact label="Category" value={hit.record.category} />
            <InfoFact label="Matched on" value={hit.matched} />
          </InfoSection>
          <p className="mt-3 px-1 text-[12px] font-semibold text-[#52606D]">
            Photos, manuals, parts and service history for this unit are on the equipment record in Equipment
            Information.
          </p>
        </>
      ) : (
        <>
          <InfoSection title="Part">
            <InfoFact label="Detail" value={hit.detail} />
            <InfoFact label="Equipment" value={hit.record.name} />
            <InfoFact label="Matched on" value={hit.matched} />
          </InfoSection>
          <p className="mt-3 px-1 text-[12px] font-semibold text-[#52606D]">
            Parts and specifications are read from the Equipment Library. Nothing here is inferred.
          </p>
        </>
      )}
    </InfoShell>
  );
}

function HistoryResult({
  row,
  matched,
  vessel,
  onBack,
  onOpenHistory,
}: {
  row: MaintenanceRow;
  matched?: string;
  vessel: string;
  onBack: () => void;
  onOpenHistory: (rowId: string) => void;
}) {
  const completed = row.lastServiced || row.history;
  return (
    <InfoShell title={row.item || row.title || 'Maintenance record'} vessel={vessel} onBack={onBack} backLabel="Find Information">
      <InfoSection title="Maintenance record">
        <InfoFact label="Work order" value={row.title} />
        <InfoFact label="Equipment" value={row.item} />
        <InfoFact label="Status" value={row.status} />
        <InfoFact label="Completed" value={completed} />
        <InfoFact label="Recorded by" value={row.person} />
        <InfoFact label="Notes" value={row.notes} />
        <InfoFact label="Parts used" value={row.parts} />
        <InfoFact label="Engine hours" value={row.hours} />
        {matched ? <InfoFact label="Matched on" value={matched} /> : null}
      </InfoSection>
      <button
        type="button"
        onClick={() => onOpenHistory(row.id)}
        className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 text-[15px] font-black text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
        style={{ backgroundColor: MAINTENANCE_NAVY }}
      >
        Open the full record
        <ExternalLink size={17} aria-hidden />
      </button>
    </InfoShell>
  );
}

function DocumentResult({
  hit,
  vessel,
  onBack,
}: {
  hit: Extract<InfoSearchHit, { kind: 'document' }>;
  vessel: string;
  onBack: () => void;
}) {
  const href = safeHref(hit.url);
  return (
    <InfoShell title={hit.title || 'Document'} vessel={vessel} onBack={onBack} backLabel="Find Information">
      {href ? (
        <>
          <InfoSection title="Document">
            <InfoFact label="Equipment" value={hit.record.name} />
            <InfoFact label="Matched on" value={hit.matched} />
          </InfoSection>
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 text-[15px] font-black text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
            style={{ backgroundColor: MAINTENANCE_NAVY }}
          >
            Open the saved document
            <ExternalLink size={17} aria-hidden />
          </a>
        </>
      ) : (
        <InfoEmpty title="This link cannot be opened" detail="The saved document address is not a usable web link." />
      )}
    </InfoShell>
  );
}
