// Reusable Equipment Detail Card: one piece of equipment, its own records only.
//
// Identity and service history come from the existing Fleet Maintenance services.
// Photographs, specifications, common parts, documents and suppliers come from the
// FLEET EQUIPMENT LIBRARY row this card was opened from, and every edit is saved back
// to that row. Nothing is invented and no maintenance record, schedule or hour reading
// is ever written here.
//
// Work orders stay the single source of truth: completed and open work both come from
// the same Fleet Maintenance project, matched through the identity rule in
// recurringMaintenance (equipment id first, then vessel + stated side + equipment name).
// The only record this card writes back to Fleet Maintenance is the equipment id, and
// only when the operator asks for it on an unambiguous open work order.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Camera, CheckCircle2, ChevronDown, ChevronRight, ClipboardList, Clock3, ExternalLink,
  Gauge, Image as ImageIcon, Loader2, Pencil, Plus, RefreshCw, Star, Trash2, TriangleAlert, Truck, Wrench, X,
} from 'lucide-react';
import { MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';
import { type EngineBoat, type LatestEngineHours } from '@/lib/engineData';
import {
  blanks,
  loadEquipmentScope,
  normalize,
  normalize as normalizePair,
  sideOf,
  type EquipmentScope,
  type EquipmentScopeSeed,
  type EquipmentSide,
} from '@/lib/recurringMaintenance';
import { type ServiceForecast } from '@/lib/serviceForecast';
import { isCompleteStatus, statusLabel } from '@/lib/workOrderStatusUpdates';
import { loadPhotosForWorkOrders, type WorkOrderPhoto } from '@/lib/workOrderPhotos';
import { updateNode } from '@/lib/genesis-data';
import { getCachedNodes } from '@/lib/rowCache';
import {
  loadEquipmentRecord,
  peekEquipmentRecord,
  saveEquipmentDocuments,
  saveEquipmentParts,
  saveEquipmentPhotos,
  type EquipmentRecord,
} from '@/lib/equipmentLibrary';
import { uploadFile } from '@/lib/genesis-data';
import { loadIndexedEngineHours } from '@/lib/engineHoursIndex';
import { peekRememberedReading, rememberReading } from '@/stores/engineHoursReadingsStore';
import { DeferredImage } from '@/components/DeferredImage';
import {
  describeService,
  loadEngineServiceHistory,
  recordAttachments,
  type EngineServiceEntry,
  type EquipmentServiceHistory,
} from '@/lib/equipmentServiceHistory';
import { EquipmentEditSheet } from '@/components/EquipmentEditSheet';
import { EquipmentPartsEditor } from '@/components/EquipmentPartsEditor';
import { EquipmentDocumentsSection } from '@/components/EquipmentDocumentsSection';
import {
  CumminsEnginePhoto,
  CumminsManufacturerDocument,
  CumminsSpecifications,
  CumminsTechnicalDetails,
} from '@/components/CumminsEngineReference';
import { isCalypsoMainEngine } from '@/lib/cumminsQsk19';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';

type ServiceStatus = 'On Schedule' | 'Due Soon' | 'Overdue' | 'Not recorded';

const vesselLabel = (value: string) => (value || '').replace(/\bquicksilver\b/gi, 'QuickSilver');

const sideWords: Record<EquipmentSide, string> = {
  Port: 'Port Side',
  Starboard: 'Starboard Side',
  Generator: 'Generator',
  Other: 'Vessel-wide',
};

/** A library row states its own identity, so its card opens before any work order exists. */
function seedFromRecord(record: EquipmentRecord | null): EquipmentScopeSeed | null {
  if (!record) return null;
  const side: EquipmentSide = record.side === 'Port' || record.side === 'Starboard' || record.side === 'Generator'
    ? record.side
    : 'Other';
  return {
    boat: record.vessel || '',
    side,
    item: record.name,
    system: record.category,
    equipmentId: (record.equipmentId || '').trim(),
  };
}

const ENGINE_BOAT_NAMES: Record<string, EngineBoat> = {
  calypso: 'Calypso',
  malolo: 'Malolo',
  quicksilver: 'Quicksilver',
};

/** The engine a main-engine record tracks, or null for anything that is not a main engine. */
function engineSideFor(record: EquipmentRecord | null, boat: string): { boat: EngineBoat; side: 'port' | 'starboard' } | null {
  if (!record) return null;
  if ((record.category || '').toLowerCase() !== 'main engines') return null;
  const name = (record.name || '').toLowerCase();
  const side = record.side === 'Port' || /\bport\b/.test(name)
    ? 'port'
    : record.side === 'Starboard' || /\bstarboard\b/.test(name)
      ? 'starboard'
      : null;
  const engineBoat = ENGINE_BOAT_NAMES[(record.vessel || boat || '').trim().toLowerCase()];
  if (!side || !engineBoat) return null;
  return { boat: engineBoat, side };
}

/** The main engine a record stands for, worked out before its record has finished loading. */
function engineFromSeed(recordId: string | undefined, equipmentKey: string, boat: string): { boat: EngineBoat; side: 'port' | 'starboard' } | null {
  const cached = recordId ? peekEquipmentRecord(recordId) : null;
  if (cached) return engineSideFor(cached, boat);
  const name = (equipmentKey || '').toLowerCase();
  const side = /\bport\b/.test(name) || /-port\b/.test(name) ? 'port' : /\bstarboard\b|\bstbd\b/.test(name) || /-stbd\b/.test(name) ? 'starboard' : null;
  const engineBoat = ENGINE_BOAT_NAMES[(boat || '').trim().toLowerCase()];
  return side && engineBoat ? { boat: engineBoat, side } : null;
}

const displayDate = (value: string) => {
  const iso = (value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const parts = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12)));
};

const hoursText = (value: string) => `${value} hrs`;

/** Date and time of day, so two logs saved on the same day can be told apart. */
const displayStamp = (value: string) => {
  const text = (value || '').trim();
  if (!text) return '';
  const parsed = Date.parse(text);
  if (Number.isNaN(parsed)) return displayDate(text);
  const hasTime = /\d{2}:\d{2}/.test(text);
  if (!hasTime) return displayDate(text);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(parsed));
};

/**
 * Status comes only from the existing schedule result. No local date or hour
 * cutoff is invented here: "due-now" is when the existing schedule says it is due,
 * and an item the schedule cannot compute shows "Not recorded".
 */
function statusOf(forecast: ServiceForecast | undefined): ServiceStatus {
  if (!forecast) return 'Not recorded';
  if (forecast.status === 'overdue') return 'Overdue';
  if (forecast.status === 'due-now') return 'Due Soon';
  if (forecast.status === 'ready') return 'On Schedule';
  return 'Not recorded';
}

const statusTone: Record<ServiceStatus, { chip: string; icon: typeof CheckCircle2 }> = {
  'On Schedule': { chip: 'border-emerald-300 bg-emerald-50 text-emerald-900', icon: CheckCircle2 },
  'Due Soon': { chip: 'border-amber-300 bg-amber-50 text-amber-900', icon: Clock3 },
  Overdue: { chip: 'border-red-300 bg-red-50 text-red-900', icon: TriangleAlert },
  'Not recorded': { chip: 'border-gray-300 bg-gray-100 text-gray-700', icon: Gauge },
};

function StatusPill({ status }: { status: ServiceStatus }) {
  const tone = statusTone[status];
  const Icon = tone.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-black ${tone.chip}`}>
      <Icon size={14} />{status}
    </span>
  );
}

/** One collapsible card section. Touch-friendly header, closed or open on tap. */
function Fold({
  title, subtitle, count, open, onToggle, action, children,
}: {
  title: string;
  subtitle?: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex min-h-14 flex-1 items-center gap-2 px-4 text-left active:bg-gray-50"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-base font-black text-black">{title}</span>
            {subtitle && <span className="mt-0.5 block text-xs font-semibold text-gray-500">{subtitle}</span>}
          </span>
          {typeof count === 'number' && count > 0 && (
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-black text-gray-700">{count}</span>
          )}
          {open ? <ChevronDown size={20} className="shrink-0 text-gray-500" /> : <ChevronRight size={20} className="shrink-0 text-gray-500" />}
        </button>
        {action}
      </div>
      {open && <div className="border-t border-gray-100 p-4">{children}</div>}
    </section>
  );
}

function Value({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-[#F7F8FA] p-3">
      <dt className="text-[10px] font-black uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="mt-1 break-words text-sm font-extrabold text-black">{value || 'Not recorded'}</dd>
    </div>
  );
}

export type EquipmentCardProps = {
  boat: string;
  equipmentKey: string;
  onBack: () => void;
  onAddWorkOrder: (prefill: { boat: string; system: string; equipmentName: string; equipmentId: string; side: EquipmentSide }) => void;
  onOpenRecord: (row: MaintenanceRow) => void;
  /** Library row this card was opened from; its specifications and media are read from it. */
  recordId?: string;
  /** Changes when a work order was just saved, so the card re-reads its own work orders. */
  refreshToken?: number;
};

type SectionId = 'photo' | 'manufacturer' | 'status' | 'specs' | 'parts' | 'documents' | 'open' | 'history';

/** The Fleet Maintenance project itself: work orders are read from here, never copied. */
const WORK_ORDER_PROJECT = '474wkz2BmbpiHfbW';
/** The one work-order column this card may write: the equipment id that links a record to its equipment. */
const WORK_ORDER_EQUIPMENT_ID_FIELD = '@eqid1';

/**
 * Work orders photographed before the photo register existed keep their URLs in the
 * work order's own photo column. Read only, so those photographs stay visible.
 */
const photoUrlsIn = (documents: string) =>
  (documents || '')
    .split(/[\n,]+/)
    .map((entry) => entry.trim())
    .filter((entry) => /^https?:\/\//i.test(entry));

const openDate = (row: MaintenanceRow) => (row.due || '').slice(0, 10);

export function EquipmentDetailCard({ boat, equipmentKey, onBack, onAddWorkOrder, onOpenRecord, recordId, refreshToken = 0 }: EquipmentCardProps) {
  // The record the library already read paints the card at once, so the name, id,
  // vessel and specifications never wait on maintenance history or photographs.
  const [record, setRecord] = useState<EquipmentRecord | null>(() => peekEquipmentRecord(recordId));
  const [scope, setScope] = useState<EquipmentScope | null>(null);
  const [photos, setPhotos] = useState<{ id: string; url: string; fileName: string; uploadedAt: string }[]>([]);
  /** Work-order photographs, grouped by the work order they were filed against. */
  const [orderPhotos, setOrderPhotos] = useState<Map<string, WorkOrderPhoto[]>>(new Map());
  /** When each work order was created, as the work-order project itself records it. */
  const [createdAt, setCreatedAt] = useState<Map<string, string>>(new Map());
  /** Only the skeleton waits: it shows until the record itself is known. */
  const [loading, setLoading] = useState(() => !peekEquipmentRecord(recordId));
  /** True while maintenance records, photographs and service history are still arriving. */
  const [historyLoading, setHistoryLoading] = useState(true);
  const [error, setError] = useState('');
  /** A maintenance read that failed hides only the maintenance area, never the card. */
  const [historyError, setHistoryError] = useState('');
  const [tab, setTab] = useState<'history' | 'details'>('history');
  const [open, setOpen] = useState<Record<SectionId, boolean>>({
    photo: true, manufacturer: true, status: true, specs: false, parts: false, documents: false, open: true, history: true,
  });
  const [linking, setLinking] = useState('');
  const [linkMessage, setLinkMessage] = useState('');
  const [linkError, setLinkError] = useState('');
  const [editing, setEditing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [photoStatus, setPhotoStatus] = useState('');
  const [viewing, setViewing] = useState<number | null>(null);
  const [viewingOrderPhoto, setViewingOrderPhoto] = useState<{ row: MaintenanceRow; photo: WorkOrderPhoto } | null>(null);
  /** Main-engine records resolved onto this card beyond the existing matcher, read only. */
  const [engineHistory, setEngineHistory] = useState<EquipmentServiceHistory | null>(null);
  /**
   * The engine this card tracks, taken from the library row before its load finishes so
   * the hour read starts with the first paint instead of after it.
   */
  const seedEngine = useMemo(() => engineFromSeed(recordId, equipmentKey, boat), [recordId, equipmentKey, boat]);
  /** The newest valid engine hours read from this boat's Captain's Logs, read only. */
  const [engineHours, setEngineHours] = useState<LatestEngineHours | null>(null);
  const [engineHoursLoading, setEngineHoursLoading] = useState(() => seedEngine != null);
  /** A log read that failed is not the same as a boat with no reading, so they read differently. */
  const [engineHoursUnavailable, setEngineHoursUnavailable] = useState(false);
  /** Bumping this re-reads the Captain's Logs without reloading the rest of the card. */
  const [engineHoursRefresh, setEngineHoursRefresh] = useState(0);

  /** Each load gets a run id so a slow older response can never overwrite a newer one. */
  const loadingRun = useRef(0);

  /**
   * Two stages, so a tap paints at once:
   *  1. identity, specifications and photograph resolve from the record the library
   *     already holds (or one project read), and the skeleton is replaced at once;
   *  2. maintenance records, photographs and engine history fill in behind it.
   * A failure in stage 2 says so in the history area only; the rest of the card stays.
   */
  const load = async () => {
    const run = ++loadingRun.current;
    const cached = peekEquipmentRecord(recordId);
    if (cached) {
      setRecord(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setHistoryLoading(true);
    setHistoryError('');
    setError('');
    setEngineHistory(null);
    // Stage 1 decides the identity, so only its failure is reported as a card failure.
    let libraryRecord: EquipmentRecord | null = cached;
    try {
      libraryRecord = recordId ? cached ?? (await loadEquipmentRecord(recordId)) : null;
      if (loadingRun.current !== run) return;
    } catch {
      if (loadingRun.current !== run) return;
      setError('This equipment card could not be loaded. Check the connection and try again.');
      setLoading(false);
      setHistoryLoading(false);
      return;
    }
    try {
      if (libraryRecord) setRecord(libraryRecord);
      setLoading(false);
      // The maintenance scope (work orders, settings, forecasts, history) and the
      // work-order read start together instead of one after the other.
      const scopePromise = loadEquipmentScope(boat, equipmentKey, libraryRecord?.linkedKey ?? '', seedFromRecord(libraryRecord));
      const [next, orderNodes] = await Promise.all([scopePromise, getCachedNodes(WORK_ORDER_PROJECT)]);
      if (loadingRun.current !== run) return;
      const created = new Map<string, string>();
      for (const node of orderNodes) created.set(node.id, node.createdAt ?? '');
      setCreatedAt(created);
      if (!next) {
        setScope(null);
        setOrderPhotos(new Map());
        setPhotos([]);
        return;
      }
      setScope(next);
      // Everything from here only ADDS detail to a card that is already usable, so no
      // request below keeps the identity, specifications, or the records already shown
      // waiting: the history spinner stops as soon as the records are on screen.
      setHistoryLoading(false);
      // A main engine also owns the records that cover both engines in one visit. That
      // lookup only reads the work orders; nothing on them is written.
      const engineSide = next.side === 'Port' || next.side === 'Starboard' ? next.side : null;
      const historyPromise = engineSide
        ? loadEngineServiceHistory(next.boat, engineSide, next.equipmentId, next.rows).catch(() => null)
        : Promise.resolve(null);
      const orderIds = new Set<string>();
      for (const row of next.rows) orderIds.add(row.id);
      // Photographs belong to their own work order: ONE read of the photo register covers
      // every order already on this card, instead of one full project read per work order.
      const register = new Map<string, WorkOrderPhoto[]>();
      try {
        for (const photo of await loadPhotosForWorkOrders([...orderIds])) {
          const owner = photo.workOrderId;
          if (!owner) continue;
          const list = register.get(owner) ?? [];
          list.push(photo);
          register.set(owner, list);
        }
      } catch {
        // A register that cannot be read leaves the card without order photographs,
        // never without the card itself.
      }
      if (loadingRun.current !== run) return;
      // The photo register first, then any older URL still stored on the work order's own
      // photo column. Both are read only, so looking at a work order never changes it.
      const photosFor = (rows: typeof next.rows, extra: Map<string, WorkOrderPhoto[]>) => {
        const byOrder = new Map<string, WorkOrderPhoto[]>(extra);
        for (const row of rows) {
          const usable = (register.get(row.id) ?? []).filter((photo) => /\S/.test(photo.url));
          const seen = new Set(usable.map((photo) => photo.url));
          const fromRow: WorkOrderPhoto[] = photoUrlsIn(row.documents)
            .filter((url) => !seen.has(url))
            .map((url, index) => ({
              id: `row-${row.id}-${index}`,
              url,
              attachmentId: '',
              fileName: 'Work order photo',
              uploadedAt: '',
              caption: '',
              workOrderId: row.id,
            }));
          byOrder.set(row.id, [...usable, ...fromRow]);
        }
        return byOrder;
      };
      const ownPhotos = photosFor(next.rows, new Map());
      setOrderPhotos(ownPhotos);
      setPhotos(next.rows.flatMap((row) => ownPhotos.get(row.id) ?? []).map((photo) => ({ id: photo.id, url: photo.url, fileName: photo.fileName, uploadedAt: photo.uploadedAt })));
      // The wider engine match is the last thing to land, and it only adds the shared
      // records and their own photographs.
      const history = await historyPromise;
      if (loadingRun.current !== run) return;
      const historyPhotos = photosFor([], ownPhotos);
      for (const entry of [...(history?.completed ?? []), ...(history?.open ?? [])]) {
        if (historyPhotos.has(entry.row.id)) continue;
        historyPhotos.set(entry.row.id, (register.get(entry.row.id) ?? []).filter((photo) => /\S/.test(photo.url)));
      }
      setOrderPhotos(historyPhotos);
      setEngineHistory(history);
    } catch {
      if (loadingRun.current !== run) return;
      // The identity is already on screen, so only the maintenance area reports the failure.
      if (libraryRecord != null || cached != null) {
        setHistoryError('Maintenance records, work orders and history could not be loaded. Check the connection and try again.');
      } else {
        setError('This equipment card could not be loaded. Check the connection and try again.');
      }
    } finally {
      if (loadingRun.current === run) {
        setLoading(false);
        setHistoryLoading(false);
      }
    }
  };

  useEffect(() => { void load(); }, [boat, equipmentKey, recordId, refreshToken]);
  useEffect(() => {
    const refresh = () => void load();
    window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
  }, [boat, equipmentKey, recordId, refreshToken]);

  // Engine hours come from the boat's Captain's Logs every time the card opens, so the
  // newest saved reading shows without waiting for any automation. Read only.
  const engineRef = engineSideFor(record, boat) ?? seedEngine;
  const engineBoat = engineRef?.boat;
  const engineSide = engineRef?.side;
  /**
   * The reading this device already saw for this engine. It is paint, not truth: the
   * card shows it with its own date so an older figure is never read as the current
   * one, and the live read below replaces it as soon as the logs answer. Remounting the
   * card (leaving and reopening the same engine) paints from here on the first frame.
   */
  const [prevEngine, setPrevEngine] = useState(() =>
    engineBoat && engineSide
      ? { boat: engineBoat, side: engineSide, reading: peekRememberedReading(engineBoat, engineSide) }
      : null,
  );
  if (engineBoat && engineSide && (prevEngine?.boat !== engineBoat || prevEngine?.side !== engineSide)) {
    setPrevEngine({ boat: engineBoat, side: engineSide, reading: peekRememberedReading(engineBoat, engineSide) });
  }
  const remembered = engineBoat && engineSide && prevEngine?.boat === engineBoat && prevEngine?.side === engineSide
    ? prevEngine.reading
    : null;

  useEffect(() => {
    if (!engineBoat || !engineSide) {
      setEngineHours(null);
      setEngineHoursUnavailable(false);
      setEngineHoursLoading(false);
      return;
    }
    let active = true;
    setEngineHoursLoading(true);
    setEngineHoursUnavailable(false);
    // One in-memory index over the Captain's Log rows (shared cache, revalidated by
    // revision), so the latest valid reading per engine is picked without rescanning
    // the log history on every card open.
    loadIndexedEngineHours(engineBoat, engineSide)
      .then((next) => {
        if (!active) return;
        setEngineHours(next);
        if (next.hours) {
          rememberReading(engineBoat, engineSide, {
            hours: next.hours,
            logDate: next.logDate,
            updatedAt: next.updatedAt,
          });
        }
      })
      .catch(() => {
        if (active) {
          setEngineHours(null);
          setEngineHoursUnavailable(true);
        }
      })
      .finally(() => { if (active) setEngineHoursLoading(false); });
    return () => { active = false; };
  }, [engineBoat, engineSide, refreshToken, engineHoursRefresh]);

  /**
   * The live figure once the logs answer, otherwise the one this device last saw. A log
   * read that returns no reading at all does not hide the figure this device already
   * holds: it is still the last true reading, labelled with its own date.
   */
  const shownHours = engineHours?.hours ? null : remembered;
  const hoursLogDate = engineHours?.hours ? engineHours.logDate : shownHours?.logDate ?? '';
  const hoursUpdatedAt = engineHours?.hours ? engineHours.updatedAt : shownHours?.updatedAt ?? '';

  const rows = scope?.rows ?? [];

  /**
   * Completed service, newest first. For a main engine this includes the records that
   * cover both engines in one visit; for anything else it is the same list as before.
   */
  const completed = useMemo<EngineServiceEntry[]>(() => {
    if (engineHistory) return engineHistory.completed;
    return rows
      .filter((row) => isCompleteStatus(row.status))
      .map((row): EngineServiceEntry => ({
        row,
        date: (row.lastServiced || '').slice(0, 10) || (row.history.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] ?? ''),
        match: 'own',
        hours: /^\d+(\.\d+)?$/.test(row.lastServiceHours || row.hours || '') ? (row.lastServiceHours || row.hours) : '',
      }))
      .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry.date))
      .sort((left, right) => right.date.localeCompare(left.date));
  }, [engineHistory, rows]);

  const openRows = useMemo<MaintenanceRow[]>(() => {
    if (engineHistory) return engineHistory.open.map((entry) => entry.row);
    const remaining: MaintenanceRow[] = rows.filter((row) => !isCompleteStatus(row.status));
    return remaining.sort((left, right) => {
      const leftDate = (left.due || '9999-12-31').slice(0, 10);
      const rightDate = (right.due || '9999-12-31').slice(0, 10);
      return leftDate.localeCompare(rightDate) || (left.item || left.title).localeCompare(right.item || right.title);
    });
  }, [engineHistory, rows]);

  /** Main-engine records whose side the data cannot settle, kept visible instead of assigned. */
  const reviewRows = engineHistory?.unassigned ?? [];

  /** Open work orders whose record states no equipment id, so this card could claim them with the operator's approval. */
  const unlinkedOpen = useMemo(
    () => openRows.filter((row) => !(row.equipmentId || '').trim()),
    [openRows],
  );
  const lastService = completed[0] ?? null;
  const forecast = scope?.forecast;
  const status = statusOf(forecast);
  /** Maintenance arrives after the card is already on screen, so it says what is still coming. */
  const historyPending = historyLoading && !scope && !historyError;
  /** Each recurring item the existing calculation reports for this equipment, interval by interval. */
  const services = scope?.services ?? [];

  // Only fields that actually hold a value are shown, so an equipment type never
  // displays another type's figures.
  const specs = useMemo(() => {
    if (!record) return [] as { label: string; value: string }[];
    const fromRecord: [string, string][] = [
      ['Manufacturer', record.manufacturer],
      ['Model', record.model],
      ['Serial number', record.serial],
      ['Manufacturer part number', record.partNumber],
      ['Location aboard', record.location],
      ['Port / starboard', record.side],
      ['Installed', record.installationDate ? displayDate(record.installationDate) : ''],
      ['Rated power', record.ratedPower],
      ['Rated RPM', record.rpm],
      ['Voltage', record.voltage],
      ['Oil capacity', record.oilCapacity],
      ['Coolant capacity', record.coolantCapacity],
      ['Transmission fluid capacity', record.transmissionFluid],
      ['Fluid capacities', record.fluidCapacities],
      ['Operating hours', record.operatingHours],
      ['Equipment status', record.status],
    ];
    const extra = (record.otherSpecs || '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [head, ...rest] = line.split('|').map((part) => part.trim());
        return rest.length ? { label: head, value: rest.join(' | ') } : { label: 'Specification', value: head };
      });
    return [...fromRecord.filter(([, value]) => value).map(([label, value]) => ({ label, value })), ...extra];
  }, [record]);

  const legacyParts = useMemo(
    () => (record?.parts ?? '').split('\n').map((line) => line.trim()).filter(Boolean),
    [record],
  );

  const gallery = useMemo(() => {
    const library = record ? [...(record.mainPhoto ? [record.mainPhoto] : []), ...record.photos] : [];
    const seen = new Set(library);
    const fromOrders = photos.map((photo) => photo.url).filter((url) => url && !seen.has(url));
    return [...library, ...fromOrders];
  }, [record, photos]);

  const heroPhoto = gallery[0] ?? '';
  const isManufacturerEngine = isCalypsoMainEngine(record?.equipmentId || '');
  const partCount = (record?.partsList.length ?? 0) + legacyParts.length;
  const documentCount = record?.documentsList.length ?? 0;

  const sideForTitle: EquipmentSide = scope ? scope.side : 'Other';
  const title = record?.name || scope?.equipment || 'Equipment';
  const manufacturerModel = [record?.manufacturer, record?.model].filter(Boolean).join(' ');
  const equipmentIdShown = record?.equipmentId || scope?.equipmentId || '';

  /**
   * A card may only offer the id link for one unlinked work order when every part of the
   * identity agrees: same vessel, a stated side, the equipment name, and exactly one open
   * work order left carrying no id. Two candidates means this card cannot tell them apart.
   */
  const canLinkEquipmentId = Boolean(record && scope)
    && equipmentIdShown.trim().length > 0
    && sideForTitle !== 'Other'
    && normalizePair(scope?.boat || '') === normalizePair(record?.vessel || '')
    && normalizePair(scope?.item || '') === normalizePair(record?.name || '')
    && unlinkedOpen.length === 1;

  /**
   * Writes the library's permanent equipment id onto one open work order, so the two
   * are linked by id from then on. Only offered for a record whose vessel, stated side
   * and equipment name already match this card, so no association is guessed.
   */
  const linkWorkOrder = async (row: MaintenanceRow) => {
    const value = equipmentIdShown.trim();
    if (!value) return;
    // Re-check the row itself immediately before writing: it must still be this card's
    // vessel, still state this card's side, still name this equipment, and still carry
    // no equipment id of its own. Anything else would attach the id to the wrong unit.
    const sameVessel = normalizePair(row.boat || '') === normalizePair(record?.vessel || scope?.boat || boat);
    const sameEquipment = normalizePair(row.item || '') === normalizePair(record?.name || scope?.item || '');
    const rowSide = sideOf(row.side || '', `${row.item} ${row.title} ${row.system}`);
    const statedRowSide = blanks.has(normalize(row.side || '')) ? null : rowSide;
    const stillUnlinked = !(row.equipmentId || '').trim();
    if (!sameVessel || !sameEquipment || !statedRowSide || statedRowSide !== sideForTitle || !stillUnlinked) {
      setLinkMessage('');
      setLinkError('This work order no longer matches this equipment. Reopen the card and check it before linking.');
      return;
    }
    setLinking(row.id);
    setLinkError('');
    setLinkMessage('');
    try {
      const result = await updateNode(WORK_ORDER_PROJECT, row.id, { [`/attributes/${WORK_ORDER_EQUIPMENT_ID_FIELD}`]: value });
      if (result.ignoredKeys.length) throw new Error('The equipment ID was not stored on that work order.');
      setLinkMessage('Work order linked to this equipment by its equipment ID.');
      await load();
    } catch (cause) {
      setLinkError(cause instanceof Error ? cause.message : 'That work order could not be linked. Check the connection and try again.');
    } finally {
      setLinking('');
    }
  };

  const toggle = (section: SectionId) => setOpen((current) => ({ ...current, [section]: !current[section] }));

  /** Uploads a permanent photograph to this equipment record, then saves its URL there. */
  const uploadEquipmentPhoto = async (file: File, asMain: boolean) => {
    if (!record) return;
    setUploading(true);
    setPhotoError('');
    setPhotoStatus('');
    try {
      const stored = await uploadFile(file);
      const saved = asMain
        ? await saveEquipmentPhotos(record, stored.url, record.photos)
        : await saveEquipmentPhotos(record, record.mainPhoto, [...record.photos, stored.url]);
      setRecord(saved);
      setPhotoStatus(asMain ? 'Main photograph saved to this equipment.' : 'Photograph added to this equipment.');
    } catch (cause) {
      setPhotoError(cause instanceof Error ? cause.message : 'The photograph was not saved. Check the connection and try again.');
    } finally {
      setUploading(false);
    }
  };

  const removeAdditionalPhoto = async (url: string) => {
    if (!record) return;
    setUploading(true);
    setPhotoError('');
    setPhotoStatus('');
    try {
      const saved = await saveEquipmentPhotos(record, record.mainPhoto, record.photos.filter((photo) => photo !== url));
      setRecord(saved);
      setPhotoStatus('Photograph removed from this equipment.');
    } catch (cause) {
      setPhotoError(cause instanceof Error ? cause.message : 'The photograph was not removed. Check the connection and try again.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="fleet-paper fixed inset-0 z-[9991] overflow-hidden bg-[#F7F8FA] text-gray-900">
      <div className="mx-auto flex h-full max-w-[820px] flex-col">
        <header className="sticky top-0 z-20 border-b border-gray-200 bg-white px-4 py-3 shadow-sm" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
          <div className="flex min-h-12 items-center gap-3">
            <button type="button" onClick={onBack} aria-label="Back" className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-2.5 text-[15px] font-bold text-gray-900 active:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500">
              <ArrowLeft size={20} aria-hidden="true" />
              Back
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[10px] font-black uppercase tracking-[0.24em] text-gray-500">
                {vesselLabel(record?.vessel || boat)} / {record?.category || 'Equipment'}
              </p>
              <h1 className="truncate text-xl font-black text-black">{title}</h1>
            </div>
            {record && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="flex min-h-11 items-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3 text-xs font-black text-gray-900 active:bg-gray-50"
              >
                <Pencil size={15} />Edit
              </button>
            )}
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-10 pt-4">
          {loading ? (
            <div className="space-y-3">
              <div className="h-56 animate-pulse rounded-2xl bg-gray-200 motion-reduce:animate-none" />
              <div className="h-32 animate-pulse rounded-2xl bg-gray-200 motion-reduce:animate-none" />
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-red-300 bg-red-50 p-5 text-sm font-semibold text-red-900">
              <p>{error}</p>
              <button type="button" onClick={() => void load()} className="mt-3 flex min-h-11 items-center gap-2 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-4 text-sm font-black text-[#17212B]"><RefreshCw size={16} />Try again</button>
            </div>
          ) : !scope && !record ? (
            <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center">
              <Wrench className="mx-auto text-gray-400" />
              <p className="mt-3 font-extrabold text-black">This equipment has no maintenance records yet</p>
              <p className="mt-1 text-sm text-gray-600">Records that name this equipment will appear here.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {historyPending && (
                <p role="status" className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-600">
                  <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden />
                  Loading maintenance history and hours in the background
                </p>
              )}
              {historyError && (
                <p role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-900">
                  {historyError}
                  <button type="button" onClick={() => void load()} className="flex min-h-9 items-center gap-1.5 rounded-lg border border-red-300 bg-white px-2.5 font-black text-red-900">
                    <RefreshCw size={13} aria-hidden />Try again
                  </button>
                </p>
              )}
              {/* 1. Equipment photo and identity */}
              <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
                <div className="relative aspect-[16/10] w-full bg-gray-100">
                  {heroPhoto ? (
                    <button type="button" onClick={() => setViewing(0)} className="h-full w-full" aria-label="View photograph full screen">
                      <DeferredImage src={heroPhoto} alt={`${title} on ${vesselLabel(record?.vessel || boat)}`} eager />
                    </button>
                  ) : isManufacturerEngine ? (
                    <div className="h-full w-full px-3 py-3">
                      <CumminsEnginePhoto />
                    </div>
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gray-100 text-gray-500">
                      <ImageIcon size={34} />
                      <p className="px-6 text-center text-sm font-bold">No equipment photo on file</p>
                    </div>
                  )}
                  <div className="absolute left-3 top-3"><StatusPill status={status} /></div>
                  {record && (
                    <label className="absolute bottom-3 right-3 flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-white/95 px-3 text-xs font-black text-gray-900 shadow">
                      {uploading ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" /> : <Camera size={16} />}
                      {uploading ? 'SAVING...' : heroPhoto ? 'REPLACE PHOTO' : 'ADD PHOTO'}
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        disabled={uploading}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.target.value = '';
                          if (file) void uploadEquipmentPhoto(file, true);
                        }}
                      />
                    </label>
                  )}
                </div>
                {(photoError || photoStatus) && (
                  <p role={photoError ? 'alert' : 'status'} className={`border-t px-4 py-3 text-sm font-semibold ${photoError ? 'border-red-200 bg-red-50 text-red-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
                    {photoError || photoStatus}
                  </p>
                )}
                <div className="p-4 md:p-5">
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-500">{manufacturerModel || 'Manufacturer not recorded'}</p>
                  <h2 className="mt-1 text-2xl font-black leading-7 text-black">{title}</h2>
                  <p className="mt-1 text-sm font-bold text-gray-700">
                    {vesselLabel(record?.vessel || boat)} · {sideWords[sideForTitle]} · {record?.category || scope?.system || 'System not recorded'}
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <Value label="Vessel" value={vesselLabel(record?.vessel || boat)} />
                    <Value label="Location" value={record?.location || ''} />
                    <Value label="Serial" value={record?.serial || ''} />
                    <Value label="Equipment ID" value={equipmentIdShown} />
                    <Value label="Hours on gauge" value={engineRef ? (engineHours?.hours ? hoursText(engineHours.hours) : engineHoursLoading ? 'Reading log…' : 'Not recorded') : record?.currentHours != null ? `${record.currentHours.toLocaleString('en-US')} hrs` : 'Not recorded'} />
                    <Value label="Equipment status" value={record?.status || ''} />
                    <Value label="Maintenance records" value={rows.length ? `${rows.length} record${rows.length === 1 ? '' : 's'}` : 'None yet'} />
                  </div>
                  {!record && (
                    <p className="mt-3 rounded-xl bg-[#F7F8FA] p-3 text-xs font-semibold text-gray-600">
                      This card was opened from a maintenance record, which carries no library record. Add the equipment to the FLEET EQUIPMENT LIBRARY to record its photographs, specifications, parts and documents.
                    </p>
                  )}
                </div>
              </section>

              {/* Manufacturer engine image: shown at the top of both Calypso main engine cards. */}
              {isManufacturerEngine && heroPhoto && (
                <section className="rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
                  <p className="mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#8A6B2E]">Cummins QSK19 MCRS</p>
                  <CumminsEnginePhoto />
                </section>
              )}

              {gallery.length > 0 && (
                <Fold title="Photographs" count={gallery.length} open={open.photo} onToggle={() => toggle('photo')} subtitle="Saved on this equipment record">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {gallery.map((url, index) => (
                      <div key={`${url}-${index}`} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                        <button type="button" onClick={() => setViewing(index)} className="block h-28 w-full" aria-label="View photograph full screen">
                          <img src={url} alt={`${title} photograph ${index + 1}`} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                        </button>
                        <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                          <span className="truncate text-[11px] font-black uppercase tracking-wide text-gray-500">{index === 0 ? 'Main' : 'Additional'}</span>
                          {record && index > 0 && record.photos.includes(url) && (
                            <button
                              type="button"
                              onClick={() => void removeAdditionalPhoto(url)}
                              disabled={uploading}
                              aria-label="Remove this photograph"
                              className="flex min-h-9 min-w-9 items-center justify-center rounded-lg text-gray-500 active:bg-gray-100"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  {record && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-gray-300 bg-white px-3 text-xs font-black text-gray-900 active:bg-gray-50">
                        <Plus size={15} />ADD PHOTOGRAPH
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          disabled={uploading}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (file) void uploadEquipmentPhoto(file, false);
                          }}
                        />
                      </label>
                      {record.photos[0] && (
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={async () => {
                            setUploading(true);
                            setPhotoError('');
                            try {
                              const promoted = record.photos[0];
                              const rest = [record.mainPhoto, ...record.photos.slice(1)].filter(Boolean);
                              const saved = await saveEquipmentPhotos(record, promoted, rest);
                              setRecord(saved);
                              setPhotoStatus('Main photograph changed.');
                            } catch (cause) {
                              setPhotoError(cause instanceof Error ? cause.message : 'The photograph was not changed.');
                            } finally {
                              setUploading(false);
                            }
                          }}
                          className="flex min-h-11 items-center gap-2 rounded-xl border border-gray-300 bg-white px-3 text-xs font-black text-gray-900 active:bg-gray-50"
                        >
                          <Star size={15} />USE FIRST ADDITIONAL AS MAIN
                        </button>
                      )}
                    </div>
                  )}
                </Fold>
              )}

              {/* Live engine hours: the newest Captain's Log reading for this engine. */}
              {engineRef && (
                <section className="overflow-hidden rounded-2xl border border-[#E6DCC0] bg-[#FFFDF7]">
                  <div className="flex items-start justify-between gap-3 border-b border-[#E6DCC0] px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-[10px] font-black uppercase tracking-[0.16em] text-[#8A6B2E]">Current engine hours</p>
                      <p className="sr-only">Reading source: the newest saved Captain's Log for this engine.</p>
                      <p className="mt-1 text-sm font-black text-black">{engineRef.side === 'port' ? 'Port' : 'Starboard'} Main Engine</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEngineHoursRefresh((current) => current + 1)}
                      aria-label="Re-read this engine's hours from the Captain's Log"
                      className="mt-1 flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[#E6DCC0] bg-white text-[#8A6B2E] active:bg-gray-50"
                    >
                      <Gauge size={18} />
                    </button>
                  </div>
                  <div className="p-4">
                    {engineHoursLoading && !engineHours && !shownHours ? (
                      <div className="h-10 w-40 animate-pulse rounded-lg bg-[#EFE7D2] motion-reduce:animate-none" />
                    ) : engineHoursUnavailable && !shownHours ? (
                      <p className="text-lg font-black text-black">Log unavailable</p>
                    ) : (
                      <p className={`text-3xl font-black tabular-nums leading-none text-black transition-opacity ${engineHours && engineHours.hours ? '' : shownHours ? 'opacity-70' : ''}`}>
                        {(engineHours?.hours || shownHours?.hours) && !(engineHoursUnavailable && !engineHours)
          ? `${engineHours?.hours || shownHours?.hours} hrs`
          : 'Not recorded'}
                      </p>
                    )}
                    {shownHours && !engineHours?.hours && (
                      <p className="mt-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#8A6B2E]">
                        {engineHoursUnavailable ? 'Last saved reading' : 'Last saved reading - checking the log for a newer one'}
                      </p>
                    )}
                    <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <Value label="Source" value="Captain's Log" />
                      <Value label="Date of reading" value={!engineHoursUnavailable && hoursLogDate ? displayDate(hoursLogDate) : 'Not recorded'} />
                      <Value label="Last updated" value={!engineHoursUnavailable && hoursUpdatedAt ? displayStamp(hoursUpdatedAt) : 'Not recorded'} />
                    </dl>
                    {engineHoursUnavailable && !engineHoursLoading && (
                      <p className="mt-3 text-xs font-semibold text-gray-600">
                        The Captain's Logs could not be read just now. Nothing about this equipment changed; tap the gauge above to try again.
                        {shownHours ? ' The figure above is the last reading this device saw, not a fresh one.' : ''}
                      </p>
                    )}
                    {!engineHoursUnavailable && engineHours && !engineHours.reading && !shownHours && !engineHoursLoading && (
                      <p className="mt-3 text-xs font-semibold text-gray-600">
                        No {engineRef.boat} Captain's Log has a saved {engineRef.side === 'port' ? 'port' : 'starboard'} engine-hour reading yet. The card fills in as soon as one is saved, and it never borrows a figure from anywhere else.
                      </p>
                    )}
                  </div>
                </section>
              )}

              {/* Manufacturer specifications from the Cummins ratings sheet. Read-only reference. */}
              {isManufacturerEngine && (
                <Fold
                  title="Manufacturer specifications"
                  open={open.manufacturer}
                  onToggle={() => toggle('manufacturer')}
                  subtitle="Cummins QSK19 MCRS ratings sheet"
                >
                  <div className="space-y-3">
                    <CumminsSpecifications />
                    <CumminsTechnicalDetails />
                  </div>
                </Fold>
              )}

              {/* 2. Current maintenance status */}
              <Fold title="Current maintenance status" open={open.status} onToggle={() => toggle('status')} subtitle="From the existing maintenance schedule and service settings" action={<span className="pr-3"><StatusPill status={status} /></span>}>
                <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Value label="Last service" value={lastService ? displayDate(lastService.date) : ''} />
                  <Value label="Hours at service" value={lastService?.hours ? hoursText(lastService.hours) : ''} />
                  <Value label="Service performed" value={lastService?.row.lastServiceWork || lastService?.row.item || lastService?.row.title || ''} />
                  <Value label="Performed by" value={lastService?.row.person || ''} />
                  <Value label="Next scheduled service" value={displayDate(forecast?.effectiveDueDate || forecast?.calendarDueDate || forecast?.estimatedDueDate || forecast?.manualDueDate || '')} />
                  <Value label="Next hour threshold" value={forecast?.nextServiceHours != null ? hoursText(String(forecast.nextServiceHours)) : ''} />
                  <Value label="Service interval" value={forecast?.intervalText || ''} />
                  <Value label="Hours remaining" value={forecast?.hoursRemaining != null ? hoursText(String(forecast.hoursRemaining)) : ''} />
                </dl>
                {forecast?.message && <p className="mt-2 text-xs font-semibold text-gray-500">{forecast.message}</p>}
                {services.length > 1 && (
                  <div className="mt-3">
                    <p className="text-[10px] font-black uppercase tracking-wide text-gray-500">Service intervals on this equipment</p>
                    <ul className="mt-2 divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200">
                      {services.map((item) => (
                        <li key={item.key} className="p-3">
                          <p className="text-sm font-black text-black">{item.serviceType}</p>
                          <p className="mt-0.5 text-xs font-semibold text-gray-600">
                            {item.lastServiceDate ? `Last ${displayDate(item.lastServiceDate)}` : 'No completed service recorded'}
                            {item.nextDueDate ? ` · Next ${displayDate(item.nextDueDate)}` : ''}
                            {item.nextThresholdText ? ` · ${item.nextThresholdText}` : ''}
                          </p>
                          <p className="mt-0.5 text-xs font-bold text-gray-700">{item.status}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Fold>

              {/* 3. Technical specifications */}
              <Fold
                title="Technical specifications"
                count={specs.length}
                open={open.specs}
                onToggle={() => toggle('specs')}
                subtitle="Saved on this equipment record"
                action={record ? (
                  <button type="button" onClick={() => setEditing(true)} aria-label="Edit equipment information" className="mr-2 flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-gray-300 text-gray-700 active:bg-gray-50">
                    <Pencil size={16} />
                  </button>
                ) : undefined}
              >
                {specs.length ? (
                  <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {specs.map((spec, index) => <Value key={`${spec.label}-${index}`} label={spec.label} value={spec.value} />)}
                  </dl>
                ) : (
                  <p className="rounded-xl bg-[#F7F8FA] p-4 text-sm font-semibold text-gray-600">
                    No specifications are recorded for this equipment yet.
                  </p>
                )}
                {record && (
                  <button type="button" onClick={() => setEditing(true)} className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white text-sm font-black text-gray-900 active:bg-gray-50">
                    <Pencil size={16} />Edit equipment information
                  </button>
                )}
              </Fold>

              {/* 4. Common replacement parts and suppliers */}
              <Fold title="Common parts and suppliers" count={partCount} open={open.parts} onToggle={() => toggle('parts')} subtitle="Reference only. Nothing is ordered from here.">
                {record ? (
                  <div className="space-y-3">
                    <EquipmentPartsEditor
                      record={record}
                      onSave={(parts) => saveEquipmentParts(record, parts)}
                      onChange={setRecord}
                    />
                    {legacyParts.length > 0 && (
                      <div className="rounded-xl border border-gray-200 bg-[#F7F8FA] p-3">
                        <p className="text-[10px] font-black uppercase tracking-wide text-gray-500">Earlier parts note</p>
                        <ul className="mt-1 space-y-1">
                          {legacyParts.map((line, index) => (
                            <li key={`${line}-${index}`} className="break-words text-sm font-semibold text-gray-800">{line}</li>
                          ))}
                        </ul>
                        <p className="mt-2 text-[11px] font-semibold text-gray-500">Kept as recorded. Move any part you want to track into the list above.</p>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="rounded-xl bg-[#F7F8FA] p-4 text-sm font-semibold text-gray-600">No parts are recorded for this equipment yet.</p>
                )}
              </Fold>

              {/* 5. Equipment documents */}
              <Fold title="Equipment documents" count={documentCount} open={open.documents} onToggle={() => toggle('documents')} subtitle="Manuals, diagrams and instructions">
                {record ? (
                  <div className="space-y-3">
                    {isManufacturerEngine && <CumminsManufacturerDocument />}
                    <EquipmentDocumentsSection
                      record={record}
                      onSave={(documents) => saveEquipmentDocuments(record, documents)}
                      onChange={setRecord}
                    />
                  </div>
                ) : (
                  <p className="rounded-xl bg-[#F7F8FA] p-4 text-sm font-semibold text-gray-600">Documents are kept on the equipment's library record. This card has no library record yet.</p>
                )}
              </Fold>

              {/* 6. Add to Work Order */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => onAddWorkOrder({
                    boat: record?.vessel || scope?.boat || boat,
                    system: scope?.system || record?.category || '',
                    equipmentName: record?.name || scope?.item || title,
                    equipmentId: equipmentIdShown,
                    side: record ? seedFromRecord(record)?.side ?? sideForTitle : sideForTitle,
                  })}
                  className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-[#C6A86A] bg-[#FDF8EC] px-4 text-sm font-black text-[#17212B] active:opacity-80"
                >
                  <Plus size={18} />Add to Work Order
                </button>
                <button
                  type="button"
                  onClick={() => setTab('details')}
                  className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-gray-300 bg-white px-4 text-sm font-black text-gray-900 active:bg-gray-50"
                >
                  <ClipboardList size={18} />Equipment details
                </button>
              </div>

              {/* 6b. Open work orders for this equipment, read from Fleet Maintenance */}
              <Fold title="Open work orders" count={openRows.length} open={open.open} onToggle={() => { setLinkError(''); setLinkMessage(''); toggle('open'); }} subtitle={engineHistory ? 'Active work orders on this engine, including work opened for both engines' : 'Active work orders on this equipment only'}>
                {(linkError || linkMessage) && (
                  <p role={linkError ? 'alert' : 'status'} className={`mb-3 rounded-xl p-3 text-sm font-semibold ${linkError ? 'bg-red-50 text-red-900' : 'bg-emerald-50 text-emerald-900'}`}>
                    {linkError || linkMessage}
                  </p>
                )}
                {openRows.length ? (
                  <ul className="space-y-2">
                    {openRows.map((row) => (
                      <li key={row.id} className="overflow-hidden rounded-xl border border-gray-200">
                        <button type="button" onClick={() => onOpenRecord(row)} className="flex w-full min-h-12 items-start gap-3 p-3 text-left active:bg-gray-50">
                          <div className="min-w-0 flex-1">
                            <p className="break-words text-sm font-black text-black">{row.item || row.title}</p>
                            <p className="mt-1 text-xs font-semibold text-gray-600">
                              {(createdAt.get(row.id) || '').slice(0, 10)
                                ? `Created ${displayDate(createdAt.get(row.id) || '')}`
                                : 'Creation date not recorded'}
                            </p>
                            <p className="mt-1 text-xs font-semibold text-gray-600">
                              {openDate(row) ? `Target date ${displayDate(openDate(row))}` : 'No target date recorded'}
                              {row.priority ? ` · ${row.priority.charAt(0).toUpperCase()}${row.priority.slice(1)} priority` : ''}
                            </p>
                            <p className="mt-1 text-xs font-bold text-gray-700">{statusLabel(row.status)}</p>
                          </div>
                          <ChevronRight className="mt-1 shrink-0 text-gray-400" size={18} />
                        </button>
                        {canLinkEquipmentId && !(row.equipmentId || '').trim() && (
                          <div className="border-t border-gray-100 px-3 py-2">
                            <p className="text-[11px] font-semibold text-gray-600">
                              This work order records no equipment ID. It matches this card by vessel, side and equipment name.
                            </p>
                            <button
                              type="button"
                              disabled={linking === row.id}
                              onClick={() => void linkWorkOrder(row)}
                              className="mt-1 flex min-h-10 items-center gap-1.5 rounded-lg border border-gray-300 px-3 text-xs font-black text-gray-900 active:bg-gray-50 disabled:opacity-60"
                            >
                              {linking === row.id ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" /> : <Wrench size={14} />}
                              Link by equipment ID
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="rounded-xl border border-dashed border-gray-300 p-5 text-center">
                    <ClipboardList className="mx-auto text-gray-400" />
                    <p className="mt-2 text-sm font-extrabold text-black">No open work orders for this equipment</p>
                    <p className="mt-1 text-xs font-semibold text-gray-500">Work orders created with Add to Work Order appear here until they are completed.</p>
                  </div>
                )}
                {canLinkEquipmentId && unlinkedOpen.length > 0 && (
                  <p className="mt-3 text-[11px] font-semibold text-gray-500">
                    {unlinkedOpen.length} open {unlinkedOpen.length === 1 ? 'work order has' : 'work orders have'} no equipment ID. Until one is linked, this card finds it by vessel, side and equipment name.
                  </p>
                )}
              </Fold>

              {/* 7. Service history, newest first */}
              <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
                <div className="flex gap-1 border-b border-gray-200 p-2" role="tablist" aria-label="Equipment card sections">
                  {(['history', 'details'] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={tab === value}
                      onClick={() => setTab(value)}
                      className={`min-h-12 flex-1 rounded-xl px-3 text-sm font-black ${tab === value ? 'bg-[#FDF8EC] text-[#17212B]' : 'text-gray-700 hover:bg-gray-100'}`}
                    >
                      {value === 'history' ? 'Service History' : 'Service Details'}
                    </button>
                  ))}
                </div>
                <div className="p-3 md:p-4">
                  {tab === 'history' ? (
                    completed.length ? (
                      <ol className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200">
                        {completed.map((entry, index) => {
                          const entryPhotos = orderPhotos.get(entry.row.id) ?? [];
                          const detail = describeService(entry.row);
                          const files = recordAttachments(entry.row).filter((file) => !entryPhotos.some((photo) => photo.url === file.url));
                          return (
                            <li key={entry.row.id}>
                              <button type="button" onClick={() => onOpenRecord(entry.row)} className="flex w-full items-start gap-3 p-4 text-left active:bg-gray-50">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                                    <span className="text-sm font-black text-black">{displayDate(entry.date)}{index === 0 ? ' (Most Recent)' : ''}</span>
                                    {entry.match === 'own' && entry.hours && (
                                      <span className="text-xs font-bold text-gray-600">{hoursText(entry.hours)} at service</span>
                                    )}
                                    {entry.match === 'shared' && (
                                      <span className="rounded-full bg-[#FDF8EC] px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-[#7A5B18]">
                                        Both engines{entry.hours ? ` · ${hoursText(entry.hours)} on this engine` : ''}
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-1 text-sm font-bold text-gray-900">{detail.work}</p>
                                  {entry.row.parts && (
                                    <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-gray-600">
                                      <span className="font-black text-gray-700">Parts: </span>{entry.row.parts}
                                    </p>
                                  )}
                                  {entry.row.notes && <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-xs leading-5 text-gray-600">{entry.row.notes}</p>}
                                  <p className="mt-1 text-xs font-semibold text-gray-500">{detail.person || 'Performed by not recorded'} · {statusLabel(entry.row.status)}</p>
                                  <p className="mt-1 text-[11px] font-semibold text-gray-500">
                                    Work order {entry.row.id.slice(0, 8)} · tap to open the original record
                                  </p>
                                  {entryPhotos.length > 0 || files.length > 0 ? (
                                    <p className="mt-1 text-xs font-bold text-gray-500">
                                      {entryPhotos.length + files.length} {(entryPhotos.length + files.length) === 1 ? 'attachment' : 'attachments'}
                                    </p>
                                  ) : null}
                                </div>
                                <ChevronRight className="mt-1 shrink-0 text-gray-400" size={18} />
                              </button>
                              {entryPhotos.length > 0 && (
                                <div className="flex flex-wrap gap-2 px-4 pb-3">
                                  {entryPhotos.map((photo) => (
                                    <button
                                      key={photo.id}
                                      type="button"
                                      onClick={() => setViewingOrderPhoto({ row: entry.row, photo })}
                                      className="h-20 w-20 overflow-hidden rounded-lg border border-gray-200 bg-gray-100"
                                      aria-label="View work order photograph full screen"
                                    >
                                      <img src={photo.url} alt={`Work order photograph: ${entry.row.item || entry.row.title}`} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                                    </button>
                                  ))}
                                </div>
                              )}
                              {files.length > 0 && (
                                <ul className="flex flex-wrap gap-2 px-4 pb-3">
                                  {files.map((file, fileIndex) => (
                                    <li key={`${entry.row.id}-file-${fileIndex}`}>
                                      <a
                                        href={file.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs font-bold text-[#17212B]"
                                      >
                                        <ExternalLink size={13} /> {file.photo ? 'Photo' : 'Attachment'} {fileIndex + 1}
                                      </a>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                    ) : (
                      <div className="rounded-xl border border-dashed border-gray-300 p-6 text-center">
                        <Clock3 className="mx-auto text-gray-400" />
                        <p className="mt-2 text-sm font-extrabold text-black">No completed service recorded for this equipment yet</p>
                        <p className="mt-1 text-xs font-semibold text-gray-500">Work orders filed against this equipment show here automatically.</p>
                      </div>
                    )
                  ) : null}
                  {tab === 'history' && reviewRows.length > 0 && (
                    <div className="mt-3 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] p-3">
                      <div className="flex items-start gap-2">
                        <TriangleAlert size={16} className="mt-0.5 shrink-0 text-[#7A5B18]" />
                        <div className="min-w-0">
                          <p className="text-sm font-black text-[#17212B]">Needs review: engine side not settled</p>
                          <p className="mt-0.5 text-xs font-semibold text-[#5C4A22]">
                            These main engine records either do not say which engine they belong to, disagree with themselves about it, or have no service date. They are shown on neither engine card until someone settles them on the original work order. Records that clearly name only one engine stay with that engine and are not listed here.
                          </p>
                        </div>
                      </div>
                      <ul className="mt-2 space-y-2">
                        {reviewRows.map((row) => (
                          <li key={row.id}>
                            <button type="button" onClick={() => onOpenRecord(row)} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-[#E4D9BC] bg-white px-3 py-2 text-left active:bg-[#F7F2E4]">
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-extrabold text-black">{row.item || row.title}</span>
                                <span className="mt-0.5 block text-xs font-semibold text-gray-600">
                                  {row.system || 'System not recorded'}
                                  {row.lastServiced ? ` · ${displayDate(row.lastServiced)}` : ''}
                                  {` · ${statusLabel(row.status)}`}
                                </span>
                              </span>
                              <ChevronRight size={17} className="shrink-0 text-gray-400" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {tab !== 'history' && (
                    <div className="space-y-4">
                      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <Value label="Equipment" value={title} />
                        <Value label="Vessel" value={vesselLabel(record?.vessel || boat)} />
                        <Value label="Category" value={record?.category || scope?.system || ''} />
                        <Value label="Side / position" value={sideWords[sideForTitle]} />
                        <Value label="Equipment ID" value={equipmentIdShown} />
                        <Value label="Records on file" value={String(rows.length)} />
                      </dl>
                      {record?.notes && (
                        <div className="rounded-xl bg-[#F7F8FA] p-3">
                          <p className="text-[10px] font-black uppercase tracking-wide text-gray-500">Notes</p>
                          <p className="mt-1 whitespace-pre-wrap break-words text-sm font-semibold text-gray-800">{record.notes}</p>
                        </div>
                      )}
                      <div>
                        <p className="text-xs font-black uppercase tracking-wide text-gray-500">Open work on this equipment</p>
                        {openRows.length ? (
                          <ul className="mt-2 space-y-2">
                            {openRows.map((row) => (
                              <li key={row.id}>
                                <button type="button" onClick={() => onOpenRecord(row)} className="flex w-full min-h-12 items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-3 text-left active:bg-gray-50">
                                  <span className="min-w-0">
                                    <span className="block truncate text-sm font-extrabold text-black">{row.item || row.title}</span>
                                    <span className="mt-0.5 block text-xs font-semibold text-gray-500">{statusLabel(row.status)}{row.due ? ` · due ${displayDate(row.due)}` : ''}</span>
                                  </span>
                                  <ChevronRight size={17} className="shrink-0 text-gray-400" />
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-2 rounded-xl bg-[#F7F8FA] p-3 text-sm font-semibold text-gray-600">No open work is recorded for this equipment.</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </section>

              <p className="flex items-center gap-1.5 px-1 text-[11px] font-semibold text-gray-500">
                <Truck size={13} />
                {engineHistory
                  ? 'History comes from the existing Fleet Maintenance records for this engine, including work filed against both engines. A record is never shown on both cards unless it says it covered both.'
                  : 'History is limited to this equipment only. Port and starboard, or engine and generator, are never combined.'}
              </p>
            </div>
          )}
        </main>
      </div>

      {editing && record && (
        <EquipmentEditSheet
          record={record}
          onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setRecord(saved);
            setEditing(false);
            setOpen((current) => ({ ...current, specs: true }));
          }}
        />
      )}

      {viewing != null && gallery[viewing] && (
        <div className="fleet-photo-stage fixed inset-0 z-[10001] flex flex-col bg-black">
          <div className="flex items-center justify-between px-4 py-3" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
            <p className="truncate text-sm font-black text-white">{title} · {viewing + 1} of {gallery.length}</p>
            <button type="button" onClick={() => setViewing(null)} aria-label="Close photograph" className="flex min-h-11 min-w-11 items-center justify-center rounded-xl bg-white/15 text-white">
              <X size={22} />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center p-2">
            <img src={gallery[viewing]} alt={`${title} photograph ${viewing + 1}`} className="max-h-full max-w-full object-contain" />
          </div>
          <div className="flex items-center justify-center gap-3 px-4 pb-6 pt-2">
            <button
              type="button"
              disabled={viewing === 0}
              onClick={() => setViewing((current) => (current == null ? 0 : Math.max(0, current - 1)))}
              className="min-h-12 rounded-xl bg-white/15 px-5 text-sm font-black text-white disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={viewing >= gallery.length - 1}
              onClick={() => setViewing((current) => (current == null ? 0 : Math.min(gallery.length - 1, current + 1)))}
              className="min-h-12 rounded-xl bg-white/15 px-5 text-sm font-black text-white disabled:opacity-40"
            >
              Next
            </button>
            <a href={gallery[viewing]} target="_blank" rel="noreferrer" className="flex min-h-12 items-center gap-1 rounded-xl bg-white px-4 text-sm font-black text-black">
              <ExternalLink size={15} />Open
            </a>
          </div>
        </div>
      )}

      {viewingOrderPhoto && (
        <div className="fleet-photo-stage fixed inset-0 z-[10002] flex flex-col bg-black">
          <div className="flex items-center justify-between px-4 py-3" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
            <p className="truncate text-sm font-black text-white">Work order photograph · {viewingOrderPhoto.row.item || viewingOrderPhoto.row.title}</p>
            <button type="button" onClick={() => setViewingOrderPhoto(null)} aria-label="Close work order photograph" className="flex min-h-11 min-w-11 items-center justify-center rounded-xl bg-white/15 text-white">
              <X size={22} />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center p-2">
            <img src={viewingOrderPhoto.photo.url} alt={`Work order photograph: ${viewingOrderPhoto.row.item || viewingOrderPhoto.row.title}`} className="max-h-full max-w-full object-contain" />
          </div>
          <div className="flex items-center justify-center px-4 pb-6 pt-2">
            <a href={viewingOrderPhoto.photo.url} target="_blank" rel="noreferrer" className="flex min-h-12 items-center gap-1 rounded-xl bg-white px-4 text-sm font-black text-black">
              <ExternalLink size={15} />Open full size
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
