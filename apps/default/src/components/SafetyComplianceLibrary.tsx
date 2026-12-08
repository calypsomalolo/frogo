import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadSafetyDrillsAcrossVessels, loadMonthlySafetyRequirements, extractLock, type MonthlySafetyRequirement, type SafetyDrillsRecord } from '@/lib/safetyDrillsDB';
import { loadQuarterlyDrillsAcrossVessels, extractLock as extractDrillLock, type QuarterlyDrillRecord } from '@/lib/quarterlyDrillsDB';
import { SafetyOfficialViewer } from '@/components/SafetyOfficialViewer';

/* Consolidated, searchable Safety Compliance Library.
 * One place for every finalized Safety Inspection and Safety Drill across all
 * three vessels, grouped by record type and vessel, searchable by vessel,
 * type, completion date, responsible personnel, and document ID. */

const VESSELS = ['Calypso', 'Malolo', 'Quicksilver'] as const;
type VesselName = (typeof VESSELS)[number];

function normalizeVessel(value: string): VesselName {
  const lower = value.trim().toLowerCase();
  if (lower === 'calypso') return 'Calypso';
  if (lower === 'malolo') return 'Malolo';
  return 'Quicksilver';
}

function formatDate(value: string): string {
  if (!value) return '—';
  const d = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

interface ConsolidatedRecord {
  key: string;
  kind: 'inspection' | 'drill';
  vessel: VesselName;
  date: string;
  person: string;
  finalStatus: 'InProgress' | 'Final';
  documentId: string;
  officialHtml: string;
  formData: string;
  finalDoc: {
    title: string;
    documentId: string;
    html: string;
    pdfBase64: string;
    pdfMediaUrl?: string;
    fileNameBase: string;
    finalizedBy: string;
    finalizedAt: string;
    addenda: Array<{ authoredBy: string; note: string; dated: string }>;
  } | null;
}

function parseAddenda(formData: string): Array<{ authoredBy: string; note: string; dated: string }> {
  try {
    const parsed = JSON.parse(formData) as { addenda?: Array<{ authoredBy: string; note: string; dated: string }> };
    return parsed.addenda ?? [];
  } catch {
    return [];
  }
}

interface VesselAccent {
  color: string;
  bg: string;
  border: string;
}

const VESSEL_ACCENT: Record<VesselName, VesselAccent> = {
  Calypso: { color: '#0e7490', bg: 'rgba(14,116,144,0.10)', border: 'rgba(14,116,144,0.28)' },
  Malolo: { color: '#15803d', bg: 'rgba(21,128,61,0.10)', border: 'rgba(21,128,61,0.28)' },
  Quicksilver: { color: '#6d28d9', bg: 'rgba(109,40,217,0.10)', border: 'rgba(109,40,217,0.28)' },
};

const PAPER = '#FBF7EF';
const SURFACE = '#FFFDF9';
const INK = '#22201D';
const INK_SOFT = '#5F594F';
const HAIRLINE = 'rgba(34,32,29,0.10)';
const INK_FAINT = 'rgba(95,89,79,0.85)';

export function SafetyComplianceLibrary({ onClose }: { onClose: () => void }) {
  const [inspections, setInspections] = useState<SafetyDrillsRecord[]>([]);
  const [drills, setDrills] = useState<QuarterlyDrillRecord[]>([]);
  const [monthly, setMonthly] = useState<MonthlySafetyRequirement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [openRecord, setOpenRecord] = useState<ConsolidatedRecord | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ins, dri, mon] = await Promise.all([loadSafetyDrillsAcrossVessels(), loadQuarterlyDrillsAcrossVessels(), loadMonthlySafetyRequirements()]);
      setInspections(ins);
      setDrills(dri);
      setMonthly(mon);
    } catch {
      setError('The Safety Compliance Library could not load your records right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const consolidated = useMemo<ConsolidatedRecord[]>(() => {
    const fromInspection = (r: SafetyDrillsRecord): ConsolidatedRecord => {
      const lock = r.formData ? extractLock(r.formData) : null;
      const final = r.finalStatus === 'Final';
      const addenda = parseAddenda(r.formData);
      return {
        key: `inspection:${r.recordId || r.nodeId}`,
        kind: 'inspection',
        vessel: normalizeVessel(r.vessel || 'Calypso'),
        date: r.date,
        person: r.person || 'Crew member',
        finalStatus: r.finalStatus,
        documentId: lock?.documentId ?? '',
        officialHtml: r.officialHtml ?? '',
        formData: r.formData,
        finalDoc: final && lock && r.officialHtml
          ? {
              title: 'Safety Inspection',
              documentId: lock.documentId,
              html: r.officialHtml,
              pdfBase64: '',
              pdfMediaUrl: lock.pdfMediaUrl,
              fileNameBase: `${normalizeVessel(r.vessel)}-Safety-Inspection-${lock.documentId}`,
              finalizedBy: lock.finalizedBy ?? '',
              finalizedAt: lock.finalizedAt ?? '',
              addenda,
            }
          : null,
      };
    };

    const fromDrill = (r: QuarterlyDrillRecord): ConsolidatedRecord => {
      const lock = r.formData ? extractDrillLock(r.formData) : null;
      const final = r.finalStatus === 'Final';
      const addenda = parseAddenda(r.formData);
      return {
        key: `drill:${r.recordId || r.nodeId}`,
        kind: 'drill',
        vessel: normalizeVessel(r.vessel || 'Calypso'),
        date: r.date,
        person: r.captain || 'Captain',
        finalStatus: r.finalStatus,
        documentId: lock?.documentId ?? '',
        officialHtml: r.officialHtml ?? '',
        formData: r.formData,
        finalDoc: final && lock && r.officialHtml
          ? {
              title: 'Safety Drill',
              documentId: lock.documentId,
              html: r.officialHtml,
              pdfBase64: '',
              fileNameBase: `${normalizeVessel(r.vessel)}-Safety-Drill-${lock.documentId}`,
              finalizedBy: lock.finalizedBy ?? '',
              finalizedAt: lock.finalizedAt ?? '',
              addenda,
            }
          : null,
      };
    };

    const all = [...inspections.map(fromInspection), ...drills.map(fromDrill)];
    return all.sort((a, b) => b.date.localeCompare(a.date));
  }, [inspections, drills]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return consolidated;
    return consolidated.filter((r) => {
      const hay = [
        r.vessel,
        r.kind === 'inspection' ? 'safety inspection' : 'safety drill' + (r.date ? '' : ''),
        formatDate(r.date),
        r.person,
        r.documentId,
        r.finalStatus === 'Final' ? 'locked' : 'open',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [consolidated, query]);

  const groups = useMemo(() => {
    const byKind = new Map<'inspection' | 'drill', ConsolidatedRecord[]>();
    for (const r of filtered) {
      const list = byKind.get(r.kind) ?? [];
      list.push(r);
      byKind.set(r.kind, list);
    }
    return byKind;
  }, [filtered]);

  const totals = useMemo(() => {
    const finalized = consolidated.filter((r) => r.finalStatus === 'Final').length;
    return { total: consolidated.length, finalized };
  }, [consolidated]);

  if (openRecord) {
    return openRecord.finalDoc ? (
      <SafetyOfficialViewer
        title={openRecord.finalDoc.title}
        documentId={openRecord.finalDoc.documentId}
        html={openRecord.finalDoc.html}
        pdfBase64={openRecord.finalDoc.pdfBase64}
        pdfMediaUrl={openRecord.finalDoc.pdfMediaUrl}
        fileNameBase={openRecord.finalDoc.fileNameBase}
        addenda={openRecord.finalDoc.addenda}
        onBack={() => setOpenRecord(null)}
        onExit={() => setOpenRecord(null)}
      />
    ) : (
      <button onClick={() => setOpenRecord(null)} className="fixed inset-0 z-[11010]" />
    );
  }

  return (
    <div className="fixed inset-0 z-[11000] flex flex-col" style={{ background: PAPER }}>
      {/* Header */}
      <header className="shrink-0 border-b" style={{ background: SURFACE, borderColor: HAIRLINE }}>
        <div className="flex items-center gap-2 px-2 pt-2 pb-1.5">
          <button
            onClick={onClose}
            aria-label="Back to library"
            className="flex min-h-12 min-w-12 shrink-0 items-center gap-1 rounded-xl px-2 text-[14px] font-bold active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
            style={{ color: INK_SOFT }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
            Back
          </button>
          <h1 className="min-w-0 flex-1 truncate text-center text-[17px] font-bold" style={{ color: INK }}>
            Safety Compliance Library
          </h1>
          <button
            onClick={refresh}
            disabled={loading}
            aria-label="Refresh records"
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-[12px] font-bold active:scale-95 disabled:opacity-60"
            style={{ background: 'rgba(95,89,79,0.07)', border: `1px solid ${HAIRLINE}`, color: INK_SOFT }}
          >
            {loading ? (
              <span className="h-3 w-3 animate-spin rounded-full border-2" style={{ borderColor: 'rgba(95,89,79,0.25)', borderTopColor: INK_SOFT }} />
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12a9 9 0 1 1-9-9c2.5 0 4.8 1 6.5 2.6L21 8" />
                <path d="M21 3v5h-5" />
              </svg>
            )}
          </button>
        </div>

        {/* Search */}
        <div className="px-3 pb-3">
          <div className="flex items-center gap-2 rounded-xl border px-3" style={{ background: PAPER, borderColor: HAIRLINE }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={INK_SOFT} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
              <circle cx="11" cy="11" r="7" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search vessel, type, date, person, or document ID"
              aria-label="Search safety records"
              className="h-11 w-full bg-transparent text-[15px] outline-none"
              style={{ color: INK }}
            />
            {query && (
              <button onClick={() => setQuery('')} aria-label="Clear search" className="shrink-0 min-h-9 min-w-9 rounded-full text-sm font-bold" style={{ color: INK_SOFT }}>✕</button>
            )}
          </div>
          <p className="mt-2 px-1 text-[12px] font-semibold" style={{ color: INK_FAINT }}>
            {totals.finalized} of {totals.total} record{totals.total !== 1 ? 's' : ''} finalized{query ? ` · ${filtered.length} match${filtered.length !== 1 ? 'es' : ''}` : ''}
          </p>
        </div>
      </header>

      {/* Body */}
      <main className="min-h-0 flex-1 overflow-y-auto px-3 pb-16 pt-3" style={{ scrollbarWidth: 'thin' }}>
        {error && (
          <div className="mb-3 rounded-2xl border p-4 text-center" style={{ background: 'rgba(143,69,38,0.07)', borderColor: 'rgba(143,69,38,0.25)', color: '#7c3a1e' }}>
            <p className="text-[14px] font-bold">{error}</p>
            <button onClick={refresh} className="mt-2 min-h-11 rounded-xl px-4 text-[13px] font-bold" style={{ background: 'rgba(143,69,38,0.12)', color: '#7c3a1e' }}>Try again</button>
          </div>
        )}

        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-2xl border" style={{ background: SURFACE, borderColor: HAIRLINE }} />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl px-4 py-12 text-center" style={{ background: SURFACE, border: `1px dashed ${HAIRLINE}` }}>
            <p className="text-[15px] font-bold" style={{ color: INK }}>
              {query ? 'No records match your search.' : 'No Safety records yet.'}
            </p>
            <p className="mt-1.5 text-[13px]" style={{ color: INK_SOFT }}>
              {query ? 'Try a different vessel, date, person, or document ID.' : 'Finalized Safety Inspections and Safety Drills appear here.'}
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {(['inspection', 'drill'] as const).map((kind) => {
              const records = groups.get(kind) ?? [];
              if (records.length === 0) return null;
              return (
                <section key={kind}>
                  <h2 className="mb-2.5 px-1 text-[12px] font-bold uppercase" style={{ color: INK_SOFT, letterSpacing: '0.04em' }}>
                    {kind === 'inspection' ? 'Safety Inspections' : 'Safety Drills'}
                  </h2>
                  <div className="space-y-2.5">
                    {VESSELS.filter((v) => records.some((r) => r.vessel === v)).map((vessel) => {
                      const vesselRecords = records.filter((r) => r.vessel === vessel);
                      const accent = VESSEL_ACCENT[vessel];
                      const requirement = monthly.find((m) => m.vessel.toLowerCase() === vessel.toLowerCase());
                      return (
                        <div key={vessel} className="overflow-hidden rounded-2xl border" style={{ background: SURFACE, borderColor: HAIRLINE }}>
                          <div className="flex items-center gap-2 px-3 py-2" style={{ background: accent.bg, borderBottom: `1px solid ${HAIRLINE}` }}>
                            <span className="h-2 w-2 rounded-full" style={{ background: accent.color }} />
                            <span className="text-[13px] font-bold" style={{ color: accent.color }}>{vessel}</span>
                            <span className="ml-auto text-[12px] font-semibold" style={{ color: INK_SOFT }}>
                              {vesselRecords.filter((r) => r.finalStatus === 'Final').length}/{vesselRecords.length} finalized
                            </span>
                          </div>
                          <div className="flex items-center gap-2 px-3 py-1.5" style={{ borderBottom: `1px solid ${HAIRLINE}`, background: PAPER }}>
                            <span className="text-[12px]" style={{ color: INK_SOFT }}>Monthly inspection</span>
                            {kind === 'inspection' && requirement && requirement.nextDueDate ? (
                              <span className="text-[12px] font-bold" style={{ color: accent.color }}>next due {formatDate(requirement.nextDueDate)}</span>
                            ) : kind === 'inspection' && requirement && requirement.lastSatisfiedMonth ? (
                              <span className="text-[12px] font-bold" style={{ color: accent.color }}>satisfied · {requirement.lastSatisfiedMonth}</span>
                            ) : kind === 'inspection' ? (
                              <span className="text-[12px] font-semibold" style={{ color: INK_SOFT }}>no archived inspection yet</span>
                            ) : null}
                          </div>
                          <div className="divide-y" style={{ borderColor: HAIRLINE }}>
                            {vesselRecords.map((r) => {
                              const isFinal = r.finalStatus === 'Final';
                              return (
                                <button
                                  key={r.key}
                                  onClick={() => setOpenRecord(r)}
                                  disabled={!isFinal}
                                  aria-label={isFinal ? `View ${r.kind === 'inspection' ? 'Safety Inspection' : 'Safety Drill'} ${r.documentId || formatDate(r.date)}` : `${r.kind === 'inspection' ? 'Safety Inspection' : 'Safety Drill'} in progress`}
                                  className="flex w-full items-center gap-3 px-3 py-3 text-left active:scale-[0.995] disabled:cursor-not-allowed"
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="flex items-center gap-2 text-[15px] font-bold" style={{ color: INK }}>
                                      <span className="truncate">{r.kind === 'inspection' ? 'Safety Inspection' : 'Safety Drill'}</span>
                                      <span className="shrink-0 text-[12px] font-semibold" style={{ color: INK_SOFT }}>{formatDate(r.date)}</span>
                                    </p>
                                    <p className="mt-0.5 truncate text-[13px]" style={{ color: INK_SOFT }}>
                                      {r.person}
                                    </p>
                                    {isFinal && r.documentId && (
                                      <p className="mt-0.5 truncate text-[12px] font-semibold" style={{ color: INK_SOFT, letterSpacing: '0.02em' }}>
                                        {r.documentId}
                                      </p>
                                    )}
                                  </div>
                                  <span
                                    className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold"
                                    style={isFinal ? { background: 'rgba(34,32,29,0.85)', color: '#fff' } : { background: 'rgba(21,128,61,0.10)', color: '#15803d' }}
                                  >
                                    {isFinal ? '🔒 Locked' : 'Open'}
                                  </span>
                                  {isFinal && (
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={INK_SOFT} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                                      <polyline points="9 18 15 12 9 6" />
                                    </svg>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
