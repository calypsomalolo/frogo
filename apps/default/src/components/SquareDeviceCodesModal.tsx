import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronRight, ClipboardList, Copy, Pencil, Search, Trash2 } from 'lucide-react';

import { BackLink } from '@/components/BackLink';
import { useGenesisRole } from '@/lib/genesis-auth';
import {
  listSquareDeviceCodes,
  testSquareLocations,
  type SquareDeviceCodeStatus,
} from '@/lib/squareConnection';
import {
  useDeviceCodesStore,
  isDeviceCodeSyncStale,
  type CachedDeviceCode,
} from '@/stores/deviceCodesStore';
import {
  readSharedDeviceCodes,
  persistSharedSync,
  createManualDeviceCode,
  updateManualDeviceCode,
  deleteManualDeviceCode,
  normalizeDeviceCode,
  isValidDeviceCode,
} from '@/lib/squareDeviceCodesCloud';
import { MAINTENANCE_NAVY, FROGO_MARK, vesselPhoto } from '@/config/maintenanceHome';
import { VESSEL_NAMES, type VesselName } from '@/stores/maintenanceSelectionStore';

// ─── Square Device Code Library ──────────────────────────────────────────────
// Crew pick a boat, then see that boat's device codes grouped by trip, each with
// its own Copy Code button. The layout, typography, tiles and header reuse the
// Maintenance home screen and the Documents panels, so this reads as one more
// Frog OS screen rather than a separate design. Records, permissions and the
// Square read path are unchanged.

const SYNC_REFRESH_MS = 24 * 60 * 60 * 1000;
const PAGE_BG = '#F7F8FA';
const BORDER = '#DDE3EA';
const INK = '#17212B';
const MUTED = '#52606D';
const GREEN = '#2E7D4F';
const GREEN_SHADE = '#21603B';

/** The stored vessel values keep their existing spelling; only the label is capitalised. */
const VESSEL_LABEL: Record<VesselName, string> = {
  Calypso: 'Calypso',
  Malolo: 'Malolo',
  Quicksilver: 'QuickSilver',
};
const labelFor = (name: string) => VESSEL_LABEL[name as VesselName] ?? name;

/** Maps any stored vessel spelling (Square location name, manual entry) to a tile. */
function matchVessel(value: string | null | undefined): VesselName | null {
  if (value == null) return null;
  const needle = value.trim().toLowerCase();
  if (needle.length === 0) return null;
  const direct = VESSEL_NAMES.find((name) => name.toLowerCase() === needle);
  if (direct) return direct;
  return VESSEL_NAMES.find((name) => needle.includes(name.toLowerCase())) ?? null;
}

const STATUS_META: Record<SquareDeviceCodeStatus | 'MANUAL', { label: string; text: string; bg: string; border: string }> = {
  UNPAIRED: { label: 'Available', text: '#1B5E20', bg: '#E7F4E9', border: '#BCDCC1' },
  PAIRED: { label: 'Paired', text: '#173A63', bg: '#E8F0FA', border: '#C2D5EC' },
  EXPIRED: { label: 'Expired', text: '#8A2B20', bg: '#FDF3F1', border: '#E8C9C4' },
  UNKNOWN: { label: 'Unavailable', text: '#52606D', bg: '#F1F4F8', border: '#DDE3EA' },
  MANUAL: { label: 'Manual', text: '#7A4E06', bg: '#FDF6E7', border: '#EBD9AC' },
};

function formatTimestamp(iso: string | null): string {
  if (iso == null || iso.length === 0) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** A small clipboard helper with a textarea fallback for non-secure contexts. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to legacy path */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    // execCommand returns false when the browser refuses the copy; report that
    // as a failure so the button never claims "Copied" over an empty clipboard.
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

interface Props {
  onClose: () => void;
}

export function SquareDeviceCodesModal({ onClose }: Props) {
  /* Crew, captains and managers read the stored list without touching Square.
   * Only an administrator runs a sync, which talks to Square through the
   * protected connection, or adds/edits/removes manual device codes. The token
   * never reaches this component. */
  const isAdmin = useGenesisRole() === 'admin';

  const {
    codes,
    locationNames,
    lastSyncedAt,
    lastError,
    syncing,
    recordSync,
    setCodes,
    beginSync,
    recordSyncError,
  } = useDeviceCodesStore();

  const [vessel, setVessel] = useState<VesselName | null>(null);
  const [query, setQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [crudError, setCrudError] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const copyTimer = useRef<number | null>(null);

  const [form, setForm] = useState({ vessel: 'Calypso', trip: '', deviceName: '', code: '' });
  /* The stored vessel spelling of the row being edited, so a save keeps the
   * record's original vessel value instead of a re-derived label. */
  const [editingVessel, setEditingVessel] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Frog OS Device Codes';
  }, []);

  /** A record belongs to a boat by its manual vessel, or by its Square location name. */
  const vesselOf = useMemo(() => {
    return (code: CachedDeviceCode): VesselName | null =>
      matchVessel(code.vessel) ??
      matchVessel(code.locationName) ??
      matchVessel(locationNames[code.locationId]);
  }, [locationNames]);

  const perVessel = useMemo(() => {
    const counts = new Map<VesselName, Map<string, number>>();
    for (const name of VESSEL_NAMES) counts.set(name, new Map());
    for (const code of codes) {
      const name = vesselOf(code);
      if (name == null) continue;
      const trips = counts.get(name)!;
      const trip = (code.trip ?? '').trim() || 'Trip not set';
      trips.set(trip, (trips.get(trip) ?? 0) + 1);
    }
    return counts;
  }, [codes, vesselOf]);

  /** Codes for the open boat, grouped by trip, filtered by the search field. */
  const tripGroups = useMemo(() => {
    if (vessel == null) return [];
    const q = query.trim().toLowerCase();
    const groups = new Map<string, CachedDeviceCode[]>();
    for (const code of codes) {
      if (vesselOf(code) !== vessel) continue;
      if (q.length > 0) {
        const haystack = `${code.name} ${code.trip ?? ''} ${code.code} ${labelFor(vessel)}`.toLowerCase();
        if (!haystack.includes(q)) continue;
      }
      const trip = (code.trip ?? '').trim() || 'Trip not set';
      const list = groups.get(trip) ?? [];
      list.push(code);
      groups.set(trip, list);
    }
    return Array.from(groups.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([trip, items]) => ({ trip, items: items.sort((a, b) => a.name.localeCompare(b.name)) }));
  }, [codes, query, vessel, vesselOf]);

  const totalForVessel = useMemo(
    () => (vessel == null ? 0 : Array.from(perVessel.get(vessel)?.values() ?? []).reduce((sum, n) => sum + n, 0)),
    [perVessel, vessel],
  );

  async function handleSync() {
    if (!isAdmin) return;
    beginSync();
    setSyncError(null);
    const [codeRes, locRes] = await Promise.all([listSquareDeviceCodes(), testSquareLocations()]);
    if (codeRes.ok) {
      const names: Record<string, string> = {};
      for (const loc of locRes.locations) {
        if (loc?.id && (loc.name ?? '').trim().length > 0) {
          names[loc.id] = (loc.name ?? loc.business_name ?? '').trim();
        } else if (loc?.id && (loc.business_name ?? '').trim().length > 0) {
          names[loc.id] = loc.business_name!.trim();
        }
      }
      const syncedAt = new Date().toISOString();
      try {
        await persistSharedSync({ deviceCodes: codeRes.deviceCodes, locationNames: names, syncedAt });
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'Could not save the synced list.';
        recordSyncError(reason);
        setSyncError(`Square read succeeded, but the shared list could not be saved: ${reason}`);
        return;
      }
      recordSync({ codes: codeRes.deviceCodes, locationNames: names, syncedAt });
    } else {
      const reason = codeRes.error ?? 'Square did not respond.';
      recordSyncError(reason);
      setSyncError(reason);
    }
  }

  async function refreshFromProject() {
    setCrudError(null);
    try {
      const { codes: sharedCodes, meta } = await readSharedDeviceCodes();
      const cached: CachedDeviceCode[] = sharedCodes.map((c) => ({
        id: c.id,
        name: c.name,
        code: c.code,
        deviceId: c.deviceId,
        locationId: c.locationId,
        status: c.status,
        pairBy: c.pairBy,
        pairedAt: c.pairedAt,
        syncedAt: meta.lastSyncedAt,
        usable: c.usable,
        source: c.source,
        vessel: c.vessel,
        trip: c.trip,
        locationName: c.locationName,
      }));
      const names = sharedCodes.reduce<Record<string, string>>(
        (acc, c) =>
          c.locationId && c.locationName ? { ...acc, [c.locationId]: c.locationName } : acc,
        {},
      );
      setCodes({ codes: cached, locationNames: names, lastSyncedAt: meta.lastSyncedAt, lastError: meta.lastError });
    } catch (err) {
      setCrudError(err instanceof Error ? err.message : 'Could not refresh the library.');
    }
  }

  async function handleCopy(key: string, raw: string) {
    const ok = await copyText(normalizeDeviceCode(raw));
    if (!ok) {
      setCopyError('This device would not let the code be copied. Select the code text and copy it by hand.');
      return;
    }
    setCopyError(null);
    setCopiedKey(key);
    if (copyTimer.current != null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopiedKey(null), 2200);
  }

  function openCreateForm() {
    setCrudError(null);
    setEditingId(null);
    setEditingVessel(null);
    setForm({ vessel: vessel ?? VESSEL_NAMES[0], trip: '', deviceName: '', code: '' });
    setManaging(true);
  }

  function openEditForm(code: CachedDeviceCode) {
    setCrudError(null);
    setEditingId(code.id);
    const stored = (code.vessel ?? '').trim();
    setEditingVessel(stored.length > 0 ? stored : (vesselOf(code) ?? VESSEL_NAMES[0]));
    setForm({
      vessel: vesselOf(code) ?? VESSEL_NAMES[0],
      trip: code.trip ?? '',
      deviceName: code.name,
      code: code.code,
    });
    setManaging(true);
  }

  function closeForm() {
    setEditingId(null);
    setEditingVessel(null);
  }

  /* The header Back walks the library one level at a time: Management returns
   * to the library screen it was opened from, a boat's codes return to the boat
   * list, and the boat list returns to Crew Resources (which owns this view). */
  function handleBack() {
    if (managing) {
      closeForm();
      setManaging(false);
      return;
    }
    if (vessel != null) {
      setVessel(null);
      return;
    }
    onClose();
  }

  async function handleSaveForm(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setFormBusy(true);
    setCrudError(null);
    try {
      const picked = form.vessel.trim();
      /* Keep the row's original stored spelling when its vessel is unchanged. */
      const original = editingVessel?.trim() ?? '';
      const vesselValue =
        editingId != null && original.length > 0 && matchVessel(original) === picked ? original : picked;
      const input = {
        vessel: vesselValue,
        trip: form.trip.trim(),
        deviceName: form.deviceName.trim(),
        code: normalizeDeviceCode(form.code),
      };
      if (!isValidDeviceCode(input.code)) {
        throw new Error('Device code must be exactly 12 letters or numbers.');
      }
      if (editingId != null) await updateManualDeviceCode(editingId, input);
      else await createManualDeviceCode(input);
      await refreshFromProject();
      closeForm();
    } catch (err) {
      setCrudError(err instanceof Error ? err.message : 'Could not save the record.');
    } finally {
      setFormBusy(false);
    }
  }

  async function handleDelete(code: CachedDeviceCode) {
    if (!isAdmin) return;
    if (!window.confirm(`Delete the ${code.name} code for ${code.trip ?? 'this trip'}? This cannot be undone.`)) return;
    setCrudError(null);
    try {
      await deleteManualDeviceCode(code.id);
      await refreshFromProject();
    } catch (err) {
      setCrudError(err instanceof Error ? err.message : 'Could not delete the record.');
    }
  }

  /* Load the shared project once on open, so every crew device shows the same
   * administrator-synced list even before this browser has cached it. */
  useEffect(() => {
    let cancelled = false;
    void readSharedDeviceCodes()
      .then(({ codes: sharedCodes, meta }) => {
        if (cancelled) return;
        const cached: CachedDeviceCode[] = sharedCodes.map((c) => ({
          id: c.id,
          name: c.name,
          code: c.code,
          deviceId: c.deviceId,
          locationId: c.locationId,
          status: c.status,
          pairBy: c.pairBy,
          pairedAt: c.pairedAt,
          syncedAt: meta.lastSyncedAt,
          usable: c.usable,
          source: c.source,
          vessel: c.vessel,
          trip: c.trip,
          locationName: c.locationName,
        }));
        setCodes({
          codes: cached,
          locationNames: sharedCodes.reduce<Record<string, string>>(
            (acc, c) =>
              c.locationId && c.locationName ? { ...acc, [c.locationId]: c.locationName } : acc,
            {},
          ),
          lastSyncedAt: meta.lastSyncedAt,
          lastError: meta.lastError,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Automatic sync: only an administrator refreshes Square. Crew members never
   * trigger a read; they simply see the last successfully stored list. */
  const autoSyncedRef = useRef(false);
  useEffect(() => {
    if (!isAdmin) return;
    if (autoSyncedRef.current) return;
    if (isDeviceCodeSyncStale(lastSyncedAt)) {
      autoSyncedRef.current = true;
      void handleSync();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, lastSyncedAt]);

  /* Time-bounded automatic refresh every 24 hours while the library stays open. */
  useEffect(() => {
    if (!isAdmin) return;
    const interval = window.setInterval(() => {
      if (isDeviceCodeSyncStale(lastSyncedAt)) void handleSync();
    }, SYNC_REFRESH_MS);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, lastSyncedAt]);

  useEffect(() => {
    return () => {
      if (copyTimer.current != null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const errorText = syncError ?? lastError;

  return (
    <div
      className="fixed inset-0 z-[9990] overflow-y-auto overscroll-contain text-[#17212B] [color-scheme:light]"
      style={{ background: PAGE_BG }}
    >
      {/* Same navy header as the Maintenance screens: Back on the left, mark and title in the middle. */}
      <header
        className="sticky top-0 z-30"
        style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}
      >
        <div className="mx-auto grid w-full max-w-[430px] grid-cols-[auto_1fr_44px] items-start gap-2 px-3 pb-3 pt-2.5 md:max-w-[820px]">
          {/* One Back control for the whole library, same as the Maintenance header. */}
          <BackLink
            onBack={handleBack}
            ariaLabel={vessel != null ? 'Back to the boat list' : 'Back to Crew Resources'}
            className="mt-1 border-white/25 px-2.5 text-[15px] text-white/90 hover:bg-white/10"
          />
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#7BC96F]">
              <img src={FROGO_MARK} alt="" className="h-11 w-11 object-cover" />
            </span>
            <h1 className="min-w-0 text-left leading-none text-white">
              <span className="block truncate text-[15px] font-bold tracking-[0.18em] text-white/70">FROG OS</span>
              <span className="mt-1 block truncate text-[24px] font-black tracking-tight">Device Codes</span>
            </h1>
          </div>
          <span aria-hidden className="h-11 w-11" />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[430px] px-4 pb-14 pt-5 md:max-w-[820px]">
        {vessel == null ? (
          <section aria-labelledby="choose-boat">
            <h2 id="choose-boat" className="text-[19px] font-black tracking-tight" style={{ color: MAINTENANCE_NAVY }}>
              Choose a Boat
            </h2>
            <p className="mt-1 text-[13px] font-semibold" style={{ color: MUTED }}>
              Tap a boat to see its Square device codes.
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2.5 md:gap-4">
              {VESSEL_NAMES.map((name) => (
                <VesselTile
                  key={name}
                  name={name}
                  boatLabel={labelFor(name)}
                  codeCount={Array.from(perVessel.get(name)?.values() ?? []).reduce((sum, n) => sum + n, 0)}
                  onSelect={() => {
                    setQuery('');
                    setCopiedKey(null);
                    setVessel(name);
                  }}
                />
              ))}
            </div>

            {errorText ? (
              <div role="status" className="mt-4 rounded-xl border border-[#E8C9C4] bg-[#FDF3F1] px-3 py-2.5">
                <p className="text-[13px] font-semibold" style={{ color: '#8A2B20' }}>
                  Could not read Square: {errorText}
                </p>
              </div>
            ) : null}
          </section>
        ) : (
          <section aria-labelledby="boat-codes">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id="boat-codes" className="text-[19px] font-black tracking-tight" style={{ color: MAINTENANCE_NAVY }}>
                  {labelFor(vessel)}
                </h2>
                <p className="mt-1 text-[13px] font-semibold" style={{ color: MUTED }}>
                  {totalForVessel === 0
                    ? 'No codes stored yet'
                    : `${totalForVessel} code${totalForVessel === 1 ? '' : 's'} · ${tripGroups.length} trip${tripGroups.length === 1 ? '' : 's'}`}
                </p>
              </div>
            </div>

            <label className="mt-4 flex min-h-12 items-center gap-2 rounded-xl border bg-white px-3" style={{ borderColor: BORDER }}>
              <Search size={18} className="shrink-0" style={{ color: MUTED }} aria-hidden="true" />
              <span className="sr-only">Search codes for {labelFor(vessel)}</span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search trip, device or code"
                autoComplete="off"
                inputMode="search"
                className="min-h-11 min-w-0 flex-1 bg-transparent text-[15px] font-semibold outline-none placeholder:font-medium"
                style={{ color: INK }}
              />
            </label>

            {isAdmin ? (
              <button
                type="button"
                onClick={openCreateForm}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border-2 bg-white px-4 py-3.5 text-[15px] font-black transition-colors hover:bg-[#F1F4F8] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/25 motion-reduce:transition-none"
                style={{ borderColor: MAINTENANCE_NAVY, color: MAINTENANCE_NAVY }}
              >
                <ClipboardList size={18} aria-hidden="true" />
                Manage Device Codes
              </button>
            ) : null}

            {errorText ? (
              <div role="status" className="mt-3 rounded-xl border border-[#E8C9C4] bg-[#FDF3F1] px-3 py-2.5">
                <p className="text-[13px] font-semibold" style={{ color: '#8A2B20' }}>
                  Could not read Square: {errorText}
                </p>
                {isAdmin ? (
                  <button
                    type="button"
                    onClick={handleSync}
                    className="mt-1.5 min-h-11 rounded-lg px-3 text-[13px] font-extrabold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
                    style={{ color: MAINTENANCE_NAVY }}
                  >
                    Try again
                  </button>
                ) : null}
              </div>
            ) : null}

            {crudError ? (
              <p role="alert" className="mt-3 rounded-xl border border-[#E8C9C4] bg-[#FDF3F1] px-3 py-2.5 text-[13px] font-semibold" style={{ color: '#8A2B20' }}>
                {crudError}
              </p>
            ) : null}

            {copyError ? (
              <p role="alert" className="mt-3 rounded-xl border border-[#EBD9AC] bg-[#FDF6E7] px-3 py-2.5 text-[13px] font-semibold" style={{ color: '#7A4E06' }}>
                {copyError}
              </p>
            ) : null}

            <div className="mt-4 space-y-6">
              {tripGroups.length === 0 ? (
                <div className="rounded-2xl border-2 border-dashed bg-white p-6 text-center" style={{ borderColor: BORDER }}>
                  <p className="text-[15px] font-black" style={{ color: MAINTENANCE_NAVY }}>
                    {query.trim().length > 0 ? 'No match for that search' : `No codes for ${labelFor(vessel)} yet`}
                  </p>
                  <p className="mt-1.5 text-[13px] font-medium leading-relaxed" style={{ color: MUTED }}>
                    {query.trim().length > 0
                      ? 'Try a different trip name or clear the search.'
                      : isAdmin
                        ? 'Tap Manage Device Codes to add one.'
                        : 'An administrator will add this boat\u2019s codes.'}
                  </p>
                </div>
              ) : (
                tripGroups.map((group) => (
                  <div key={group.trip}>
                    <div className="mb-2 flex items-center gap-2">
                      <h3 className="text-[15px] font-black uppercase tracking-wide" style={{ color: MAINTENANCE_NAVY }}>
                        {group.trip}
                      </h3>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-black tabular-nums" style={{ color: MUTED, border: `1px solid ${BORDER}` }}>
                        {group.items.length}
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {group.items.map((code) => (
                        <DeviceCard
                          key={code.id}
                          code={code}
                          copied={copiedKey === code.id}
                          onCopy={() => void handleCopy(code.id, code.code)}
                          isAdmin={isAdmin}
                          onEdit={() => openEditForm(code)}
                          onDelete={() => void handleDelete(code)}
                        />
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>

            <p className="mt-6 px-1 text-center text-[11px] font-medium leading-relaxed" style={{ color: MUTED }}>
              {isAdmin
                ? `Square codes were last read ${lastSyncedAt ? formatTimestamp(lastSyncedAt) : 'never'}. Square device setup still happens in Square.`
                : 'Read-only library. Ask an administrator to change a code.'}
            </p>
          </section>
        )}
      </main>

      {managing ? (
        <ManageSheet
          isAdmin={isAdmin}
          editingId={editingId}
          form={form}
          setForm={setForm}
          busy={formBusy}
          codes={codes}
          vesselOf={vesselOf}
          onSave={handleSaveForm}
          onDone={() => {
            closeForm();
            setManaging(false);
          }}
          onCancelEdit={closeForm}
          onEdit={openEditForm}
          onDelete={(code) => void handleDelete(code)}
          onSync={() => void handleSync()}
          syncing={syncing}
          lastSyncedAt={lastSyncedAt}
          error={crudError}
        />
      ) : null}
    </div>
  );
}

/** One vessel tile, drawn exactly like the Maintenance home screen's tiles. */
function VesselTile({
  name,
  boatLabel,
  codeCount,
  onSelect,
}: {
  name: VesselName;
  boatLabel: string;
  codeCount: number;
  onSelect: () => void;
}) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const photo = vesselPhoto(name);
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={`Open ${boatLabel} device codes`}
      className="flex min-h-[140px] flex-col overflow-hidden rounded-2xl bg-white text-left transition-transform duration-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/30 motion-reduce:transition-none"
      style={{ border: `3px solid ${BORDER}`, boxShadow: '0 4px 14px -10px rgba(18,41,74,0.4)' }}
    >
      <div className="relative flex h-[92px] w-full items-center justify-center overflow-hidden bg-white p-2 sm:h-[128px] sm:p-3">
        {photoFailed || !photo ? (
          <div className="flex h-full w-full items-center justify-center rounded-lg" style={{ background: '#EEF2F7' }}>
            <span className="text-2xl font-black" style={{ color: MAINTENANCE_NAVY }}>
              {name.slice(0, 2).toUpperCase()}
            </span>
          </div>
        ) : (
          <img
            src={photo}
            alt={`${boatLabel} logo`}
            loading="eager"
            decoding="async"
            onError={() => setPhotoFailed(true)}
            className="mx-auto block h-full w-full object-contain"
            style={{ objectFit: 'contain', objectPosition: 'center' }}
          />
        )}
      </div>
      <div className="flex min-h-[50px] items-center gap-1.5 px-3 py-2.5">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-extrabold" style={{ color: INK }}>
            {boatLabel}
          </span>
          <span className="block text-[11px] font-semibold tabular-nums" style={{ color: MUTED }}>
            {codeCount === 0 ? 'No codes' : `${codeCount} code${codeCount === 1 ? '' : 's'}`}
          </span>
        </span>
        <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center">
          <ChevronRight size={20} style={{ color: MAINTENANCE_NAVY }} />
        </span>
      </div>
    </button>
  );
}

/** One device card: trip, device, code, and a large Copy Code button that turns green when copied. */
function DeviceCard({
  code,
  copied,
  onCopy,
  isAdmin,
  onEdit,
  onDelete,
}: {
  code: CachedDeviceCode;
  copied: boolean;
  onCopy: () => void;
  isAdmin: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const meta = STATUS_META[code.status] ?? STATUS_META.UNKNOWN;
  const copyable =
    code.code.trim().length > 0 &&
    (code.source === 'manual' || code.status === 'UNPAIRED' || code.status === 'PAIRED');
  const isManual = code.source === 'manual';

  return (
    <article
      className="overflow-hidden rounded-2xl bg-white p-4 shadow-[0_6px_18px_-12px_rgba(18,41,74,0.6)]"
      style={{ border: `1px solid ${BORDER}` }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-black uppercase tracking-wide" style={{ color: MUTED }}>
            {code.trip?.trim() || 'Trip not set'}
          </p>
          <p className="mt-1 truncate text-[17px] font-black leading-tight" style={{ color: INK }}>
            {code.name}
          </p>
        </div>
        <span
          className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-black"
          style={{ color: meta.text, background: meta.bg, border: `1px solid ${meta.border}` }}
        >
          {meta.label}
        </span>
      </div>

      {copyable ? (
        <>
          <code
            className="mt-3 block select-all break-all rounded-xl px-3 py-2.5 text-[18px] font-black tracking-[0.08em] tabular-nums"
            style={{ background: '#F1F4F8', color: MAINTENANCE_NAVY }}
          >
            {normalizeDeviceCode(code.code)}
          </code>
          <button
            type="button"
            onClick={onCopy}
            aria-live="polite"
            className="mt-3 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl px-4 text-[17px] font-black text-white transition-transform duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-offset-2 motion-reduce:transition-none"
            style={{
              background: copied ? GREEN : MAINTENANCE_NAVY,
              border: `2px solid ${copied ? GREEN_SHADE : MAINTENANCE_NAVY}`,
              boxShadow: `0 12px 24px -18px ${copied ? GREEN_SHADE : MAINTENANCE_NAVY}`,
            }}
          >
            {copied ? (
              <>
                <Check size={20} strokeWidth={3} aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy size={20} strokeWidth={2.4} aria-hidden="true" />
                Copy Code
              </>
            )}
          </button>
        </>
      ) : (
        <p className="mt-3 rounded-xl px-3 py-3 text-[13px] font-semibold" style={{ background: '#F1F4F8', color: MUTED }}>
          {code.status === 'EXPIRED'
            ? 'This code has expired and can no longer be used.'
            : code.status === 'UNKNOWN'
              ? 'Square has not confirmed a usable state for this code.'
              : 'No usable code is stored for this device.'}
        </p>
      )}

      {copyable && code.pairBy ? (
        <p className="mt-2 text-[12px] font-semibold" style={{ color: MUTED }}>
          {code.status === 'PAIRED' ? 'Already paired \u00b7 re-signs in to its terminal' : `Use by ${formatTimestamp(code.pairBy)}`}
        </p>
      ) : null}

      {isAdmin && isManual ? (
        <div className="mt-3 flex gap-2 border-t pt-3" style={{ borderColor: BORDER }}>
          <button
            type="button"
            onClick={onEdit}
            className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border bg-white text-[14px] font-bold transition-colors hover:bg-[#F1F4F8] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/25"
            style={{ borderColor: BORDER, color: INK }}
          >
            <Pencil size={16} aria-hidden="true" />
            Edit
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border bg-white text-[14px] font-bold transition-colors hover:bg-[#FDF3F1] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#8A2B20]/25"
            style={{ borderColor: '#E8C9C4', color: '#8A2B20' }}
          >
            <Trash2 size={16} aria-hidden="true" />
            Remove
          </button>
        </div>
      ) : null}
    </article>
  );
}

/** Administrator sheet: add or edit a manual code, and run the Square read. Same white card language. */
function ManageSheet({
  isAdmin,
  editingId,
  form,
  setForm,
  busy,
  codes,
  vesselOf,
  onSave,
  onDone,
  onCancelEdit,
  onEdit,
  onDelete,
  onSync,
  syncing,
  lastSyncedAt,
  error,
}: {
  isAdmin: boolean;
  editingId: string | null;
  form: { vessel: string; trip: string; deviceName: string; code: string };
  setForm: React.Dispatch<React.SetStateAction<{ vessel: string; trip: string; deviceName: string; code: string }>>;
  busy: boolean;
  codes: CachedDeviceCode[];
  vesselOf: (code: CachedDeviceCode) => VesselName | null;
  onSave: (e: React.FormEvent) => void;
  /** Leaves the panel, back to the library screen it was opened from. */
  onDone: () => void;
  /** Drops an in-progress edit and stays in the panel. */
  onCancelEdit: () => void;
  onEdit: (code: CachedDeviceCode) => void;
  onDelete: (code: CachedDeviceCode) => void;
  onSync: () => void;
  syncing: boolean;
  lastSyncedAt: string | null;
  error: string | null;
}) {
  const manual = useMemo(
    () =>
      codes
        .filter((c) => c.source === 'manual')
        .sort(
          (a, b) =>
            `${vesselOf(a) ?? ''} ${a.trip ?? ''} ${a.name}`.localeCompare(
              `${vesselOf(b) ?? ''} ${b.trip ?? ''} ${b.name}`,
            ),
        ),
    [codes, vesselOf],
  );

  const field =
    'min-h-12 w-full rounded-xl border bg-white px-3 text-[15px] font-semibold outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/20';

  return (
    <div className="fixed inset-0 z-[9991] flex items-end justify-center sm:items-center" style={{ background: 'rgba(8,18,34,0.55)' }}>
      <div
        role="dialog"
        aria-label="Manage device codes"
        className="flex max-h-[92dvh] w-full max-w-[560px] flex-col overflow-hidden rounded-t-2xl bg-white sm:rounded-2xl"
        style={{ border: `1px solid ${BORDER}` }}
      >
        <div className="shrink-0 border-b px-4 py-3" style={{ borderColor: BORDER }}>
          <div className="flex min-w-0 items-center justify-between gap-2">
            <h2 className="min-w-0 truncate text-[18px] font-black" style={{ color: MAINTENANCE_NAVY }}>
              Manage Device Codes
            </h2>
            <BackLink
              onBack={onDone}
              ariaLabel="Back to the device code library"
              className="px-2.5"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8 pt-4">
          {!isAdmin ? (
            <p className="rounded-xl px-3 py-3 text-[13px] font-semibold" style={{ background: '#F1F4F8', color: MUTED }}>
              Only administrators can change device codes.
            </p>
          ) : (
            <>
              <form onSubmit={onSave} className="space-y-3">
                <div>
                  <label htmlFor="dc-vessel" className="mb-1 block text-[12px] font-black uppercase tracking-wide" style={{ color: MUTED }}>
                    Boat
                  </label>
                  <select
                    id="dc-vessel"
                    value={form.vessel}
                    onChange={(e) => setForm((f) => ({ ...f, vessel: e.target.value }))}
                    className={field}
                    style={{ borderColor: BORDER, color: INK }}
                  >
                    {VESSEL_NAMES.map((name) => (
                      <option key={name} value={name}>
                        {labelFor(name)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="dc-trip" className="mb-1 block text-[12px] font-black uppercase tracking-wide" style={{ color: MUTED }}>
                    Trip
                  </label>
                  <input
                    id="dc-trip"
                    type="text"
                    value={form.trip}
                    onChange={(e) => setForm((f) => ({ ...f, trip: e.target.value }))}
                    placeholder="e.g. AM Snorkel"
                    required
                    autoComplete="off"
                    className={field}
                    style={{ borderColor: BORDER, color: INK }}
                  />
                </div>
                <div>
                  <label htmlFor="dc-device" className="mb-1 block text-[12px] font-black uppercase tracking-wide" style={{ color: MUTED }}>
                    Device name
                  </label>
                  <input
                    id="dc-device"
                    type="text"
                    value={form.deviceName}
                    onChange={(e) => setForm((f) => ({ ...f, deviceName: e.target.value }))}
                    placeholder="e.g. Boat Phone"
                    required
                    autoComplete="off"
                    className={field}
                    style={{ borderColor: BORDER, color: INK }}
                  />
                </div>
                <div>
                  <label htmlFor="dc-code" className="mb-1 block text-[12px] font-black uppercase tracking-wide" style={{ color: MUTED }}>
                    Device code
                  </label>
                  <input
                    id="dc-code"
                    type="text"
                    value={form.code}
                    onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                    placeholder="EHF4 6PVQ G7JG"
                    required
                    maxLength={17}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    className={`${field} font-mono tracking-[0.08em] uppercase`}
                    style={{ borderColor: BORDER, color: INK }}
                  />
                  <p className="mt-1 text-[12px] font-medium" style={{ color: MUTED }}>
                    Exactly 12 letters or numbers. Spaces are removed when saved.
                  </p>
                </div>

                {error ? (
                  <p role="alert" className="rounded-xl border border-[#E8C9C4] bg-[#FDF3F1] px-3 py-2.5 text-[13px] font-semibold" style={{ color: '#8A2B20' }}>
                    {error}
                  </p>
                ) : null}

                <div className="flex gap-2 pt-1">
                  {editingId != null ? (
                    <button
                      type="button"
                      onClick={onCancelEdit}
                      className="min-h-12 flex-1 rounded-xl border bg-white px-4 text-[15px] font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/25"
                      style={{ borderColor: BORDER, color: INK }}
                    >
                      Cancel
                    </button>
                  ) : null}
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-12 flex-1 rounded-xl px-4 text-[15px] font-black text-white transition-transform active:scale-[0.99] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-offset-2 motion-reduce:transition-none"
                    style={{ background: MAINTENANCE_NAVY, border: `2px solid ${MAINTENANCE_NAVY}` }}
                  >
                    {busy ? 'Saving…' : editingId != null ? 'Save Changes' : 'Add Code'}
                  </button>
                </div>
              </form>

              <div className="mt-6">
                <h3 className="text-[13px] font-black uppercase tracking-wide" style={{ color: MUTED }}>
                  Manual codes ({manual.length})
                </h3>
                <div className="mt-2 space-y-2">
                  {manual.length === 0 ? (
                    <p className="rounded-xl px-3 py-3 text-[13px] font-semibold" style={{ background: '#F1F4F8', color: MUTED }}>
                      No manual codes yet. Use the form above to add one.
                    </p>
                  ) : (
                    manual.map((code) => (
                      <div
                        key={code.id}
                        className="flex items-center gap-2 rounded-xl border bg-white px-3 py-2.5"
                        style={{ borderColor: BORDER }}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14px] font-black" style={{ color: INK }}>
                            {code.name}
                          </p>
                          <p className="truncate text-[12px] font-semibold" style={{ color: MUTED }}>
                            {labelFor(vesselOf(code) ?? VESSEL_NAMES[0])} · {code.trip || 'Trip not set'}
                          </p>
                          <p className="truncate font-mono text-[12px] font-bold tracking-[0.08em]" style={{ color: MUTED }}>
                            {normalizeDeviceCode(code.code)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onEdit(code)}
                          aria-label={`Edit ${code.name}`}
                          className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border bg-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/25"
                          style={{ borderColor: BORDER, color: INK }}
                        >
                          <Pencil size={17} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(code)}
                          aria-label={`Remove ${code.name}`}
                          className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border bg-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#8A2B20]/25"
                          style={{ borderColor: '#E8C9C4', color: '#8A2B20' }}
                        >
                          <Trash2 size={17} aria-hidden="true" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="mt-6 border-t pt-4" style={{ borderColor: BORDER }}>
                <h3 className="text-[13px] font-black uppercase tracking-wide" style={{ color: MUTED }}>
                  Square
                </h3>
                <p className="mt-1 text-[12px] font-medium leading-relaxed" style={{ color: MUTED }}>
                  Last read {lastSyncedAt ? formatTimestamp(lastSyncedAt) : 'never'}. A read never changes Square and never removes manual codes.
                </p>
                <button
                  type="button"
                  onClick={onSync}
                  disabled={syncing}
                  className="mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border bg-white px-4 text-[15px] font-bold disabled:opacity-60 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/25"
                  style={{ borderColor: BORDER, color: INK }}
                >
                  <ArrowRight size={17} aria-hidden="true" />
                  {syncing ? 'Reading Square…' : 'Read Square codes now'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
