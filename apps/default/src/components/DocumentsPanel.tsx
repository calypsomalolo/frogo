import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Building2,
  ChevronRight,
  FileCheck2,
  FileText,
  Percent,
  Wrench,
  X,
} from 'lucide-react';
import { UscgComplianceDocuments } from './UscgComplianceDocuments';
import { FrogoLibraryTheme } from './FrogoLibraryTheme';
import { RegulatoryDocumentVault } from './documents/RegulatoryDocumentVault';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import {
  REGULATORY_GROUPS,
  isRegulatoryGroup,
  type RegulatoryGroupId,
} from '@/lib/regulatoryDocumentRegister';
import type { DocumentCounts } from './documents/types';

export type { DocumentCounts } from './documents/types';

const INK = '#17212B';
const MUTED = '#52606D';
const HAIRLINE = '#DDE3EA';
const FILL = '#F5F8FB';

const LEGACY_COLOR = '#4B5563';

/* ── Types kept from the original panel: other modules import these ── */
export type DocCategory = 'commission' | 'boat-log' | 'maintenance';

export interface AppDocument {
  id: string;
  title: string;
  category: DocCategory;
  notes: string;
  date: string;
  vessel: string;
  fileName: string;
  fileUrl: string;
  createdAt: string;
  createdBy: string;
}

export type UserRole = 'manager' | 'captain' | 'crew' | 'guest';

/**
 * Records from the retired Boat Logs and Maintenance Logs categories are still
 * held in the workspace, so they stay reachable from the document index even
 * though the two tiles are gone from the Documents tab.
 */
export const CATEGORIES: { id: DocCategory; label: string; sub: string; icon: JSX.Element; color: string }[] = [
  {
    id: 'commission',
    label: 'Commission Reports',
    sub: 'View crew commission files',
    color: '#38bdf8',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /><polyline points="10 9 9 9 8 9" />
      </svg>
    ),
  },
  {
    id: 'boat-log',
    label: 'Boat Logs',
    sub: 'View daily vessel logs',
    color: '#22c55e',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1 .6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" />
        <path d="M19.38 20A11.6 11.6 0 0 0 21 14l-9-4-9 4c0 2.9.94 5.34 2.81 7.76" /><path d="M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6" />
      </svg>
    ),
  },
  {
    id: 'maintenance',
    label: 'Maintenance Logs',
    sub: 'View service and repair records',
    color: '#f59e0b',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
      </svg>
    ),
  },
];

/* ── Legacy document records ── 
   The Boat Logs and Maintenance Logs tiles are gone from this screen, but the
   records people already saved live here and must survive every reload. */
export type DocState = {
  docs: AppDocument[];
  addDoc: (doc: Omit<AppDocument, 'id' | 'createdAt'>) => void;
  updateDoc: (id: string, patch: Partial<AppDocument>) => void;
  removeDoc: (id: string) => void;
};

const newDocId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export const useDocStore = create<DocState>()(
  persist(
    (set) => ({
      docs: [],
      addDoc: (doc) =>
        set((state) => ({
          docs: [...state.docs, { ...doc, id: newDocId(), createdAt: new Date().toISOString() }],
        })),
      updateDoc: (id, patch) =>
        set((state) => ({ docs: state.docs.map((item) => (item.id === id ? { ...item, ...patch } : item)) })),
      removeDoc: (id) => set((state) => ({ docs: state.docs.filter((item) => item.id !== id) })),
    }),
    { name: 'frogo:documents', version: 1, partialize: (state) => ({ docs: state.docs }) },
  ),
);

function canEdit(role: UserRole): boolean { return role === 'manager'; }
function canView(role: UserRole): boolean { return role !== 'guest'; }


const GROUP_ICON: Record<RegulatoryGroupId, typeof FileText> = {
  'commercial-permits': FileCheck2,
  'liquor-licenses': BookOpen,
  insurance: FileCheck2,
  'business-licenses': Building2,
};

/* ── Page pieces, styled exactly like the Maintenance home screen ── */

function BackButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold text-white/90 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
    >
      <ArrowLeft size={20} aria-hidden="true" />
      Back
    </button>
  );
}

function DocumentHeader({ onBack, onExit, title }: { onBack: () => void; onExit: () => void; title: string }) {
  return (
    <header
      className="sticky top-0 z-30"
      style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}
    >
      <div className="mx-auto grid w-full max-w-[560px] grid-cols-[auto_1fr_auto] items-start gap-2 px-3 pb-3 pt-2.5 md:max-w-[820px]">
        <div className="mt-1"><BackButton onClick={onBack} label="Back" /></div>
        <div className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/12 text-white">
            <FileText size={22} />
          </span>
          <h1 className="min-w-0 text-left leading-none text-white">
            <span className="block truncate text-[15px] font-bold tracking-[0.18em] text-white/70">FROG OS</span>
            <span className="mt-1 block truncate text-[24px] font-black tracking-tight">{title}</span>
          </h1>
        </div>
        <button
          type="button"
          onClick={onExit}
          className="mt-1 flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold text-white/90 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <X size={19} aria-hidden="true" />
          Exit
        </button>
      </div>
    </header>
  );
}

function ActionTile({
  label,
  detail,
  color,
  shade,
  icon,
  count,
  attention,
  onPress,
}: {
  label: string;
  detail: string;
  color: string;
  shade: string;
  icon: JSX.Element;
  count?: number;
  attention?: number;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      className="flex min-h-[76px] w-full items-center gap-3.5 rounded-2xl px-4 py-4 text-left text-white transition-transform duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-offset-2 motion-reduce:transition-none"
      style={{
        background: color,
        border: `2px solid ${shade}`,
        boxShadow: `0 12px 24px -18px ${shade}`,
        ['--tw-ring-color' as string]: color,
      }}
    >
      <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="min-w-0 truncate text-[19px] font-extrabold leading-tight">{label}</span>
          {count != null && count > 0 ? (
            <span className="shrink-0 rounded-full bg-white/25 px-2 py-0.5 text-[11px] font-black tabular-nums" aria-label={`${count} documents`}>
              {count}
            </span>
          ) : null}
        </span>
        <span className="mt-1 block text-[13px] font-medium leading-snug text-white">{detail}</span>
        {attention != null && attention > 0 ? (
          <span className="mt-1 flex items-center gap-1.5 text-[12px] font-bold text-white">
            <span aria-hidden className="h-2 w-2 rounded-full bg-white" />
            {attention} need{attention === 1 ? 's' : ''} attention
          </span>
        ) : null}
      </span>
      <ChevronRight size={20} aria-hidden className="shrink-0 text-white" />
    </button>
  );
}

/* ── Retired categories: records stay reachable, tiles do not ── */
function LegacyRecords({ docs }: { docs: AppDocument[] }) {
  if (docs.length === 0) return null;
  return (
    <details className="mt-6 rounded-2xl border" style={{ borderColor: HAIRLINE, background: '#FFFFFF' }}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-[13px] font-extrabold" style={{ color: MUTED }}>
        <Wrench size={15} aria-hidden />
        Older log records ({docs.length})
      </summary>
      <ul className="border-t px-4 py-2" style={{ borderColor: HAIRLINE }}>
        {docs.map((doc) => (
          <li key={doc.id} className="flex items-center justify-between gap-3 border-b py-2.5 last:border-b-0" style={{ borderColor: FILL }}>
            <span className="min-w-0">
              <span className="block truncate text-[14px] font-bold" style={{ color: INK }}>{doc.title}</span>
              <span className="block truncate text-[12px] font-semibold" style={{ color: MUTED }}>
                {CATEGORIES.find((item) => item.id === doc.category)?.label ?? doc.category}
                {doc.vessel ? ` · ${doc.vessel}` : ''}
              </span>
            </span>
            <span className="shrink-0 text-[12px] font-semibold" style={{ color: MUTED }}>{doc.date}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/* ── Main panel ── */
type PanelView = 'index' | 'uscg' | 'regulatory';

export function DocumentsPanel({
  onBack,
  initialCategory,
  userRole = 'manager',
  onOpenCommissionReports,
  documentCounts,
  legacyDocs = [],
}: {
  onBack: () => void;
  initialCategory?: DocCategory;
  userRole?: UserRole;
  onOpenCommissionReports?: () => void;
  documentCounts?: DocumentCounts;
  legacyDocs?: AppDocument[];
}) {
  const startRegulatory = isRegulatoryGroup(initialCategory as string | undefined) ? (initialCategory as unknown as RegulatoryGroupId) : null;
  const [view, setView] = useState<PanelView>(startRegulatory ? 'regulatory' : 'index');
  const [regulatoryGroupId, setRegulatoryGroupId] = useState<RegulatoryGroupId | null>(startRegulatory);

  const counts = documentCounts;
  const regulatoryTotal = counts ? REGULATORY_GROUPS.reduce((sum, group) => sum + (counts.regulatory[group.id]?.total ?? 0), 0) : null;
  const legacyRecords = useMemo(() => legacyDocs.filter((doc) => doc.category !== 'commission'), [legacyDocs]);
  const canManage = canEdit(userRole);

  if (view === 'uscg') {
    return (
      <FrogoLibraryTheme>
        <UscgComplianceDocuments onBack={() => setView('index')} userRole={userRole} />
      </FrogoLibraryTheme>
    );
  }

  if (view === 'regulatory') {
    return (
      <RegulatoryDocumentVault
        groupId={regulatoryGroupId}
        vessel="All"
        canManage={canManage}
        uploadedBy={userRole === 'manager' ? 'Manager' : 'Crew'}
        onBack={() => setView('index')}
      />
    );
  }

  if (!canView(userRole)) {
    return (
      <div className="fixed inset-0 z-[120] flex flex-col items-center justify-center bg-white px-6 text-center" style={{ color: INK, colorScheme: 'light' }}>
        <FileText size={40} style={{ color: MUTED }} aria-hidden />
        <p className="mt-3 text-[17px] font-black">Documents are limited</p>
        <p className="mt-1 text-[13px] font-medium" style={{ color: MUTED }}>Ask a manager for access.</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 flex min-h-12 items-center gap-2 rounded-xl px-5 text-[15px] font-black text-white"
          style={{ background: MAINTENANCE_NAVY }}
        >
          <ArrowLeft size={18} aria-hidden /> Back
        </button>
      </div>
    );
  }

  const openCommission = () => {
    if (onOpenCommissionReports) onOpenCommissionReports();
  };

  return (
    <div className="fixed inset-0 z-[120] overflow-y-auto overscroll-contain bg-white" style={{ color: INK, colorScheme: 'light' }}>
      <DocumentHeader onBack={onBack} onExit={onBack} title="Documents" />

      <main className="mx-auto w-full max-w-[430px] px-4 pb-16 pt-5 md:max-w-[820px]">
        <section aria-labelledby="document-types">
          <h2 id="document-types" className="text-[19px] font-black tracking-tight" style={{ color: MAINTENANCE_NAVY }}>
            What Do You Need?
          </h2>
          <p className="mt-1 text-[13px] font-semibold" style={{ color: MUTED }}>
            {regulatoryTotal == null ? 'Every licence, permit and certificate' : `${regulatoryTotal} document${regulatoryTotal === 1 ? '' : 's'} on file`}
          </p>

          <div className="mt-3.5 space-y-3">
            <ActionTile
              label="USCG Compliance"
              detail="Vessel certificates, inspections and compliance records"
              color="#1F6FB2"
              shade="#16568B"
              icon={<FileCheck2 size={28} strokeWidth={2.4} />}
              onPress={() => setView('uscg')}
            />
            <ActionTile
              label="Commission Reports"
              detail="Crew commission reports and payouts"
              color="#2E7D4F"
              shade="#21603B"
              icon={<Percent size={28} strokeWidth={2.4} />}
              onPress={openCommission}
            />
            {REGULATORY_GROUPS.map((group) => {
              const Icon = GROUP_ICON[group.id];
              const entry = counts?.regulatory[group.id];
              return (
                <ActionTile
                  key={group.id}
                  label={group.label}
                  detail={group.detail}
                  color={group.id === 'commercial-permits' ? '#DE7C10' : group.id === 'liquor-licenses' ? '#6B4CA0' : group.id === 'insurance' ? '#C4392B' : '#3F5C7A'}
                  shade={group.id === 'commercial-permits' ? '#B3610A' : group.id === 'liquor-licenses' ? '#52377D' : group.id === 'insurance' ? '#9B2A20' : '#2C4359'}
                  icon={<Icon size={28} strokeWidth={2.4} />}
                  count={entry?.total}
                  attention={entry?.attention}
                  onPress={() => { setRegulatoryGroupId(group.id); setView('regulatory'); }}
                />
              );
            })}
          </div>
        </section>

        <section aria-labelledby="status-key" className="mt-6">
          <h2 id="status-key" className="text-[19px] font-black tracking-tight" style={{ color: MAINTENANCE_NAVY }}>
            Status Colours
          </h2>
          <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: 'Current', dot: '#2E7D4F', fill: '#E8F4EC', text: '#1F5F3B' },
              { label: 'Expiring soon', dot: '#DE7C10', fill: '#FDF0DE', text: '#8A4E06' },
              { label: 'Expired', dot: '#C4392B', fill: '#FBEAE7', text: '#8A2B20' },
              { label: 'No expiration', dot: '#7A8794', fill: '#EEF1F5', text: '#41505E' },
            ].map((state) => (
              <li
                key={state.label}
                className="flex min-h-12 items-center gap-2 rounded-xl px-3 text-[13px] font-extrabold"
                style={{ background: state.fill, color: state.text }}
              >
                <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: state.dot }} />
                {state.label}
              </li>
            ))}
          </ul>
        </section>

        {legacyRecords.length > 0 ? <LegacyRecords docs={legacyRecords} /> : null}

        <p className="mt-5 flex items-start gap-1.5 text-[11px] font-semibold" style={{ color: MUTED }}>
          <span aria-hidden className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: LEGACY_COLOR }} />
          {canManage ? 'Managers can add, replace and download documents. Everyone else can view and download.' : 'A manager adds and replaces documents. You can view and download them.'}
        </p>
      </main>
    </div>
  );
}
