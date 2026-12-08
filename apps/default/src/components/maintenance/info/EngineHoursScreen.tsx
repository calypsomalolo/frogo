import { useEffect, useMemo, useState } from 'react';
import { Gauge } from 'lucide-react';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import { loadLatestEngineHours, type EngineBoat, type EngineSide } from '@/lib/engineData';
import {
  forecastFor,
  loadInfoSnapshot,
  recordedDate,
  workOrdersForVessel,
  type InfoSnapshot,
} from '@/lib/informationCenter';
import type { ServiceForecast } from '@/lib/serviceForecast';
import { safeHref } from '@/lib/genesis-links';
import { MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';
import { InfoEmpty, InfoError, InfoLoading, InfoShell, InfoSection } from './InfoShell';

const ENGINE_BOAT: Record<string, EngineBoat> = {
  calypso: 'Calypso',
  malolo: 'Malolo',
  quicksilver: 'Quicksilver',
};

const METER_LABEL: Record<string, string> = {
  port: 'Port main engine',
  starboard: 'Starboard main engine',
  generator1: 'Generator 1',
  generator2: 'Generator 2',
};

type Reading = {
  meter: string;
  hours: string;
  logDate: string;
  updatedAt: string;
};

type Props = {
  vessel: string;
  onBack: () => void;
  onOpenRecord: (rowId: string) => void;
};

/**
 * Engine hours. Every number here comes from the existing Captain's Log reader and the
 * existing service forecast engine: a recorded reading is labelled as recorded, and an
 * estimate is labelled as an estimate. Nothing is calculated a second way.
 */
export function EngineHoursScreen({ vessel, onBack, onOpenRecord }: Props) {
  const [snapshot, setSnapshot] = useState<InfoSnapshot | null>(null);
  const [readings, setReadings] = useState<Record<string, Reading>>({});
  const [missing, setMissing] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [forecastProblem, setForecastProblem] = useState('');

  // A quiet refresh keeps what is already on screen while the saved change is re-read.
  const load = async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!quiet) setLoading(true);
    setError('');
    // The forecast read and the Captain's Log read are independent: one failing must not
    // hide the other, so each is caught and reported separately.
    let problem = '';
    try {
      setSnapshot(await loadInfoSnapshot());
    } catch {
      setSnapshot(null);
      problem = 'Service forecasts could not be loaded. Recorded readings are still shown.';
    }
    try {
      const engineBoat = ENGINE_BOAT[vessel.trim().toLowerCase()];
      if (!engineBoat) {
        setReadings({});
        setError('');
      } else {
        const sides: Array<[string, EngineSide]> = [
          ['port', 'port'],
          ['starboard', 'starboard'],
        ];
        // Each engine is read on its own, so one failed read leaves the other engine's
        // recorded hours visible instead of blanking every reading on the boat.
        const settled = await Promise.allSettled(
          sides.map(async ([meter, side]) => {
            const latest = await loadLatestEngineHours(engineBoat, side);
            const reading: Reading = {
              meter,
              hours: latest.hours,
              logDate: latest.logDate,
              updatedAt: latest.updatedAt,
            };
            return [meter, reading] as const;
          }),
        );
        const loaded: Record<string, Reading> = {};
        let failed = 0;
        settled.forEach((result) => {
          if (result.status === 'fulfilled') loaded[result.value[0]] = result.value[1];
          else failed += 1;
        });
        // An engine with no usable reading inside a log that WAS read is reported here, so a
        // blank number never looks like a recorded zero.
        const unusable = sides
          .map(([meter]) => meter)
          .filter((meter) => loaded[meter] && !loaded[meter].hours);
        setReadings(loaded);
        setMissing(unusable);
        setError(failed === 0 ? '' : `The Captain's Log could not be read for ${failed === 1 ? 'one engine' : 'both engines'}. Anything shown below is what was recorded; nothing is estimated in its place.`);
      }
    } catch {
      setReadings({});
      setError("The Captain's Log could not be read. Check the connection and try again.");
    } finally {
      setForecastProblem(problem);
      if (!quiet) setLoading(false);
    }
  };
  useEffect(() => {
    void load();
    // A new Captain's Log reading or a saved service record refreshes these numbers in place.
    const refresh = () => void load({ quiet: true });
    window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const meterRows = useMemo(() => {
    if (!snapshot) return [] as Array<{ meter: string; rows: Array<{ rowId: string; title: string; forecast: ServiceForecast }> }>;
    const rows = workOrdersForVessel(snapshot, vessel);
    const byMeter = new Map<string, Array<{ rowId: string; title: string; forecast: ServiceForecast }>>();
    rows.forEach((row) => {
      const forecast = forecastFor(snapshot, row.id);
      if (!forecast || !forecast.meter) return;
      const list = byMeter.get(forecast.meter) ?? [];
      list.push({ rowId: row.id, title: row.item || row.title || 'Maintenance item', forecast });
      byMeter.set(forecast.meter, list);
    });
    return [...byMeter.entries()]
      .map(([meter, items]) => ({
        meter,
        rows: items.sort(
          (a, b) => (a.forecast.hoursRemaining ?? Number.POSITIVE_INFINITY) - (b.forecast.hoursRemaining ?? Number.POSITIVE_INFINITY),
        ),
      }))
      .sort((a, b) => a.meter.localeCompare(b.meter));
  }, [snapshot, vessel]);

  const anyReadings = Object.keys(readings).length > 0;

  return (
    <InfoShell title="Engine Hours" vessel={vessel} onBack={onBack} backLabel="Find Information">
      {loading ? (
        <InfoLoading label="Reading the Captain's Log…" />
      ) : (
        <>
          {error ? (
            <p
              role="status"
              className="mb-3 rounded-xl border border-[#F0D9A8] bg-[#FDF8EC] px-3 py-2.5 text-[12px] font-semibold text-[#6B4E12]"
            >
              {error}
            </p>
          ) : null}
          {forecastProblem ? (
            <div className="mb-3">
              <InfoError message={`${forecastProblem} The next-service forecasts may be incomplete.`} onRetry={() => void load()} />
            </div>
          ) : null}
          {missing.length > 0 && !error ? (
            <p
              role="status"
              className="mb-3 rounded-xl border border-[#F0D9A8] bg-[#FDF8EC] px-3 py-2.5 text-[12px] font-semibold text-[#6B4E12]"
            >
              {missing.length === 1
                ? `One engine has no usable reading in the Captain's Log. It is shown as missing.`
                : 'Both engines are missing a usable reading in the Captain\'s Log. They are shown as missing, not as zero.'}
            </p>
          ) : null}
          <InfoSection title="Latest recorded readings">
            <p className="pt-2 text-[12px] font-semibold text-[#8A94A3]">
              Recorded readings below are the two main engines. Generator hours come from the same log and appear
              with their service items further down.
            </p>
            {anyReadings ? (
              <div className="py-1.5">
                {Object.entries(readings).map(([meter, reading]) => (
                  <div key={meter} className="border-b border-[#EDF0F4] py-2.5 last:border-b-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-[13px] font-bold text-[#52606D]">
                          <Gauge size={14} aria-hidden />
                          {METER_LABEL[meter] ?? meter}
                        </p>
                        <p className="mt-0.5 text-[12px] font-semibold text-[#8A94A3]">
                          Recorded in the Captain&apos;s Log
                        </p>
                      </div>
                      <p className="shrink-0 text-right text-[24px] font-black leading-none tabular-nums" style={{ color: MAINTENANCE_NAVY }}>
                        {reading.hours ? `${reading.hours} h` : '—'}
                      </p>
                    </div>
                    <p className="mt-1 text-[12px] font-semibold text-[#52606D]">
                      {reading.logDate
                        ? `Log date ${recordedDate(reading.logDate)}`
                        : 'Log date not recorded'}
                      {reading.updatedAt ? ` · Last edited ${recordedDate(reading.updatedAt)}` : ''}
                    </p>
                    {reading.hours ? null : (
                      <p className="mt-1 text-[12px] font-bold text-[#8E5C13]">
                        No usable reading is recorded for this engine in the latest log. Shown as missing, not as zero.
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-3 text-[13px] font-semibold text-[#52606D]">
                No engine-hour reading is recorded in the Captain&apos;s Log for this boat yet. Nothing is estimated here.
              </p>
            )}
          </InfoSection>

          <InfoSection title="Next service by hours">
            {meterRows.length === 0 ? (
              <p className="py-3 text-[13px] font-semibold text-[#52606D]">
                No hour-based service interval is set up for this boat&apos;s engines, so nothing is forecast.
              </p>
            ) : (
              <div className="py-1.5">
                {meterRows.map((group) => (
                  <div key={group.meter} className="border-b border-[#EDF0F4] py-2.5 last:border-b-0">
                    <p className="text-[14px] font-black" style={{ color: MAINTENANCE_NAVY }}>
                      {METER_LABEL[group.meter] ?? group.meter}
                    </p>
                    <ul className="mt-1 space-y-2">
                      {group.rows.map((item) => (
                        <li key={item.rowId}>
                          <button
                            type="button"
                            onClick={() => onOpenRecord(item.rowId)}
                            className="w-full min-h-11 rounded-lg px-1 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
                          >
                            <span className="flex items-baseline justify-between gap-2">
                              <span className="min-w-0 truncate text-[14px] font-bold text-[#17212B]">{item.title}</span>
                              <span className="shrink-0 text-[15px] font-black tabular-nums" style={{ color: forecastColor(item.forecast) }}>
                                {item.forecast.hoursRemaining != null
                                  ? `${Math.max(0, Math.round(item.forecast.hoursRemaining))} h left`
                                  : '—'}
                              </span>
                            </span>
                            <span className="mt-0.5 block text-[12px] font-semibold text-[#52606D]">
                              {describeForecast(item.forecast)}
                            </span>
                          </button>
                          <div className="mt-1 grid gap-0.5 px-1">
                            <span className="block text-[12px] font-bold text-[#17212B]">
                              {serviceRequirement(item.forecast)}
                            </span>
                            <span className="block text-[12px] font-bold text-[#17212B]">
                              {serviceBaseline(item.forecast)}
                            </span>
                            {readingSource(item.forecast)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </InfoSection>

          <InfoSection title="How to read this">
            <p className="py-2 text-[12px] font-medium text-[#52606D]">
              A recorded reading is the number written in the Captain&apos;s Log on the date shown. Hours remaining is
              the existing forecast, not a guarantee: it is marked as an estimate where it rests on past usage.
            </p>
          </InfoSection>
        </>
      )}
      {snapshot && !loading && snapshot.workOrders.length === 0 ? (
        <div className="mt-4">
          <InfoEmpty title="No maintenance records yet" detail="Next-service requirements appear once service items exist." />
        </div>
      ) : null}
    </InfoShell>
  );
}

/** The interval the existing forecast engine applied, stated as the requirement it is. */
function serviceRequirement(forecast: ServiceForecast) {
  if (forecast.nextServiceHours == null) {
    return forecast.intervalText
      ? `Next service requirement: hours not available (interval: ${forecast.intervalText}).`
      : 'Next service requirement: not set for this item.';
  }
  return `Next service requirement: ${Math.round(forecast.nextServiceHours)} h (hours at last service plus the service interval)`;
}

/** Hours at last service, exactly as the forecast engine recorded the baseline. */
function serviceBaseline(forecast: ServiceForecast) {
  if (forecast.baselineHours == null) {
    return forecast.baselineRange
      ? `Hours at last service: approximately ${forecast.baselineRange[0]}–${forecast.baselineRange[1]} h`
      : 'Hours at last service: not recorded.';
  }
  return `Hours at last service: ${Math.round(forecast.baselineHours)} h`;
}

/** The Captain's Log entry the latest reading came from, opened through the app's safe link check. */
function readingSource(forecast: ServiceForecast) {
  const href = safeHref(forecast.latestReadingSource);
  if (!href) return <span className="block text-[11px] font-semibold text-[#8A94A3]">Reading source: not recorded.</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="block min-h-11 pt-1 text-[11px] font-bold underline decoration-[#8A94A3] underline-offset-2"
      style={{ color: MAINTENANCE_NAVY }}
    >
      Reading source: open the Captain&apos;s Log entry
    </a>
  );
}

function forecastColor(forecast: ServiceForecast) {
  if (forecast.status === 'due-now' || forecast.status === 'overdue') return '#A8321F';
  if (forecast.stale) return '#8E5C13';
  return MAINTENANCE_NAVY;
}

function describeForecast(forecast: ServiceForecast) {
  const parts: string[] = [];
  if (forecast.nextServiceHours != null) parts.push(`Next service at ${Math.round(forecast.nextServiceHours)} h`);
  if (forecast.baselineHours != null) parts.push(`last service at ${Math.round(forecast.baselineHours)} h`);
  if (forecast.latestHours != null) parts.push(`reading ${Math.round(forecast.latestHours)} h`);
  if (forecast.latestReadingDate) parts.push(`read ${recordedDate(forecast.latestReadingDate)}`);
  if (forecast.dueKind === 'estimated' || forecast.estimatedDueDate) parts.push('estimate only');
  if (forecast.stale) parts.push('reading looks out of date');
  if (parts.length === 0) return forecast.message || 'Not enough recorded history to forecast.';
  return parts.join(' · ');
}

