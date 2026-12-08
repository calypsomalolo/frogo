import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { FleetMaintenanceVesselMap } from '@/components/FleetMaintenanceVesselMap';
import { loadInfoSnapshot } from '@/lib/informationCenter';
import { MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';
import type { ServiceForecast } from '@/lib/serviceForecast';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { InfoEmpty, InfoError, InfoLoading, InfoShell, VesselLogo, vesselLabel } from './InfoShell';

type Props = {
  vessel: string;
  onBack: () => void;
  onOpenRecord: (row: MaintenanceRow) => void;
};

/**
 * Vessel Layout. This is the existing vessel map, opened on the chosen boat: the same
 * layout records, compartments and diagrams, with the same equipment links. The map is
 * handed a read-only flag, so a crew member looking for information cannot change a
 * record from this screen while selection and panning stay available.
 */
export function LayoutScreen({ vessel, onBack, onOpenRecord }: Props) {
  const [rows, setRows] = useState<MaintenanceRow[]>([]);
  const [forecasts, setForecasts] = useState<Map<string, ServiceForecast>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // A refresh after a save keeps the map that is already on screen instead of replacing it
  // with the loading state.
  const load = async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      // The same composed snapshot the other information screens read, so the map shows the
      // forecasts and work orders already on record and writes nothing.
      const snapshot = await loadInfoSnapshot();
      setRows(snapshot.workOrders);
      setForecasts(snapshot.forecasts);
    } catch {
      setError('The vessel layout could not be prepared. Check the connection and try again.');
    } finally {
      if (!quiet) setLoading(false);
    }
  };
  useEffect(() => {
    void load();
    // A layout record edited elsewhere shows here without leaving the screen.
    const refresh = () => void load({ quiet: true });
    window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) {
    return (
      <InfoShell title="Vessel Layout" vessel={vessel} onBack={onBack} backLabel="Find Information">
        <InfoError message={error} onRetry={() => void load()} />
      </InfoShell>
    );
  }
  if (loading) {
    return (
      <InfoShell title="Vessel Layout" vessel={vessel} onBack={onBack} backLabel="Find Information">
        <InfoLoading label="Opening this boat's layout…" />
      </InfoShell>
    );
  }
  // Nothing is invented here: when this boat has no layout records at all, the screen says so
  // instead of drawing an empty diagram the crew could mistake for completed work.
  if (rows.length === 0) {
    return (
      <InfoShell title="Vessel Layout" vessel={vessel} onBack={onBack} backLabel="Find Information">
        <InfoEmpty
          title="No layout records for this boat yet"
          detail="The vessel map fills in as equipment and compartments are recorded in the layout project."
        />
      </InfoShell>
    );
  }
  return (
    <div className="fixed inset-0 z-[9990] overflow-y-auto overscroll-contain bg-[#F4F6F9] text-[#17212B] [color-scheme:light]">
      {/* The map is drawn inside this frame rather than over it, so the boat's name, logo and
          one reliable way back stay visible while the crew reads the layout. */}
      <div
        className="sticky top-0 z-40 flex items-center gap-3 border-b border-[#DDE3EA] bg-white px-3 py-2.5"
        style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}
      >
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to Find Information"
          className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#DDE3EA] px-2.5 text-[13px] font-bold text-[#12294A] hover:bg-[#F4F6F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
        >
          <ArrowLeft size={18} aria-hidden />
          <span>Back</span>
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#52606D]">Vessel Layout</p>
          <p className="truncate text-[19px] font-black leading-tight text-[#12294A]">{vesselLabel(vessel)}</p>
        </div>
        <VesselLogo vessel={vessel} size={40} />
      </div>
      <FleetMaintenanceVesselMap
        embedded
        backLabel="Find Information"
        initialBoat={vessel as 'Calypso' | 'Malolo' | 'Quicksilver'}
        maintenanceRows={rows}
        serviceForecasts={forecasts}
        onBack={onBack}
        onAddServiceRecord={() => undefined}
        onNewWorkOrder={() => undefined}
        onOpenRecord={onOpenRecord}
        onLinkRecord={async () => undefined}
        readOnly
      />
    </div>
  );
}

