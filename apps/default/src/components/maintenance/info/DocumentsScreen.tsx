import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, FileText, Search } from 'lucide-react';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import {
  equipmentForVessel,
  loadInfoSnapshot,
  type InfoSnapshot,
} from '@/lib/informationCenter';
import { safeHref } from '@/lib/genesis-links';
import { MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';
import { InfoEmpty, InfoError, InfoLoading, InfoShell } from './InfoShell';

type Row = {
  key: string;
  title: string;
  kind: string;
  url: string;
  equipment: string;
  /** The library row id, so two units sharing a name never merge into one group. */
  recordId: string;
  url2?: string;
};

type Props = {
  vessel: string;
  onBack: () => void;
  /** Opens the equipment record the document belongs to. */
  onOpenEquipment: (recordId: string) => void | Promise<void>;
};

/**
 * Manuals and documents, read from the files already uploaded to each equipment record.
 * A record with no file is not listed as a document; it is counted as missing instead.
 */
export function DocumentsScreen({ vessel, onBack, onOpenEquipment }: Props) {
  const [snapshot, setSnapshot] = useState<InfoSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  // A quiet refresh keeps what is already on screen while the saved change is re-read.
  const load = async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      setSnapshot(await loadInfoSnapshot());
    } catch {
      setError('Documents could not be loaded. Check the connection and try again.');
    } finally {
      if (!quiet) setLoading(false);
    }
  };
  useEffect(() => {
    void load();
    // A document added in the Equipment Library shows here without leaving the screen.
    const refresh = () => void load({ quiet: true });
    window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { documents, missing } = useMemo(() => {
    if (!snapshot) return { documents: [] as Row[], missing: 0 };
    const records = equipmentForVessel(snapshot, vessel);
    const rows: Row[] = [];
    let withoutFile = 0;
    records.forEach((record) => {
      let usable = 0;
      record.documentsList.forEach((document) => {
        const url = safeHref(document.url);
        if (!url) return;
        usable += 1;
        rows.push({
          key: `${record.id}:${document.id}`,
          title: document.label || document.fileName || document.kind,
          kind: document.kind,
          url,
          equipment: record.name,
          recordId: record.id,
        });
      });
      // Older records keep a plain link in their URL fields; those are real documents too.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const legacy = [record.manual, ...record.documents, ...record.partsDiagrams, ...record.wiring].filter(Boolean);
      legacy.forEach((raw, index) => {
        const url = safeHref(raw);
        if (!url) return;
        usable += 1;
        rows.push({
          key: `${record.id}:link${index}`,
          title: (raw.split('/').pop() ?? '').split('?')[0] || 'Linked document',
          kind: 'Saved link',
          url,
          equipment: record.name,
          recordId: record.id,
        });
      });
      if (usable === 0) withoutFile += 1;
    });
    rows.sort((a, b) => a.equipment.localeCompare(b.equipment) || a.title.localeCompare(b.title));
    return { documents: rows, missing: withoutFile };
  }, [snapshot, vessel]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return documents;
    return documents.filter((row) =>
      [row.title, row.kind, row.equipment].join(' ').toLowerCase().includes(needle),
    );
  }, [documents, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, Row[]>();
    filtered.forEach((row) => {
      const list = map.get(row.recordId) ?? [];
      list.push(row);
      map.set(row.recordId, list);
    });
    return [...map.entries()];
  }, [filtered]);

  return (
    <InfoShell title="Manuals & Documents" vessel={vessel} onBack={onBack} backLabel="Find Information">
      <div className="flex items-center gap-2 rounded-2xl border-2 border-[#C3CBD5] bg-white px-3 focus-within:border-[#12294A]">
        <Search size={19} className="shrink-0 text-[#52606D]" aria-hidden />
        <label htmlFor="document-search" className="sr-only">
          Search documents on this boat
        </label>
        <input
          id="document-search"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search manuals and documents"
          className="min-h-12 w-full min-w-0 bg-transparent text-[16px] font-semibold text-[#17212B] placeholder:text-[#8A94A3] focus:outline-none"
        />
      </div>

      {error ? (
        <div className="mt-3">
          <InfoError message={error} onRetry={() => void load()} />
        </div>
      ) : loading ? (
        <div className="mt-3">
          <InfoLoading label="Gathering this boat's documents…" />
        </div>
      ) : documents.length === 0 ? (
        <div className="mt-3">
          <InfoEmpty
            title="No documents saved for this boat"
            detail="Manuals and diagrams appear here once they are uploaded to an equipment record. Nothing is generated."
          />
        </div>
      ) : (
        <>
          {missing > 0 ? (
            <p className="mt-3 rounded-xl border border-[#E5DCC4] bg-[#FBF6EA] px-3 py-2 text-[13px] font-semibold text-[#7A5A15]">
              {missing} equipment {missing === 1 ? 'record has' : 'records have'} no document attached yet.
            </p>
          ) : null}
          {filtered.length === 0 ? (
            <div className="mt-3">
              <InfoEmpty title="No documents matched" detail={`Nothing matches "${query.trim()}".`} />
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {grouped.map(([recordId, rows]) => (
                <section key={recordId} aria-label={rows[0]?.equipment || 'Equipment'}>
                  <button
                    type="button"
                    onClick={() => void onOpenEquipment(recordId)}
                    className="text-left text-[15px] font-black tracking-tight underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
                    style={{ color: MAINTENANCE_NAVY }}
                  >
                    {rows[0]?.equipment || 'Equipment'}
                  </button>
                  <ul className="mt-2 space-y-2">
                    {rows.map((row) => (
                      <li key={row.key}>
                        <a
                          href={row.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex w-full min-h-[64px] items-center gap-3 rounded-xl border border-[#DDE3EA] bg-white px-3 py-2.5 transition-colors active:bg-[#F4F6F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
                        >
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#EDF0F4]">
                            <FileText size={20} className="text-[#52606D]" aria-hidden />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-bold text-[#17212B]">{row.title}</span>
                            <span className="mt-0.5 block truncate text-[12px] font-semibold text-[#52606D]">{row.kind}</span>
                          </span>
                          <ExternalLink size={18} className="shrink-0 text-[#8A94A3]" aria-hidden />
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </InfoShell>
  );
}
