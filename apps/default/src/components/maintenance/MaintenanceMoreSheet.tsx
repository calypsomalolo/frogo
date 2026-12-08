import { useEffect } from 'react';
import {
  BarChart3,
  CalendarDays,
  ClipboardList,
  FileText,
  Library,
  ShipWheel,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import { ServiceSettingsPanel } from '@/components/ServiceSettingsPanel';
import { EpirbRenewalSettingsPanel } from '@/components/EpirbRenewalSettingsPanel';
import type { ServiceSetting } from '@/lib/serviceSettings';

export interface MaintenanceMoreOption {
  id: string;
  label: string;
  detail: string;
  icon: 'status' | 'calendar' | 'library' | 'map' | 'briefing' | 'settings';
  onSelect: () => void;
}

const ICONS = {
  status: BarChart3,
  calendar: CalendarDays,
  library: Library,
  map: ShipWheel,
  briefing: FileText,
  settings: SlidersHorizontal,
} as const;

/**
 * The advanced maintenance tools, kept out of the five everyday buttons so the home
 * screen stays simple. Every entry calls the same screen the old maintenance dashboard did.
 */
export function MaintenanceMoreSheet({ options, vessel, serviceSettings, onSettingsSaved, onClose }: { options: MaintenanceMoreOption[]; vessel: string; serviceSettings: ServiceSetting[]; onSettingsSaved: () => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[9998] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="maintenance-more-title">
      <button type="button" aria-label="Close advanced maintenance tools" onClick={onClose} className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div className="relative flex max-h-[85vh] w-full max-w-[430px] flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-[520px] sm:rounded-3xl">
        <header className="flex items-center gap-3 border-b border-gray-200 px-4 py-4">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-black uppercase tracking-[0.22em]" style={{ color: '#52606D' }}>
              Frog OS Maintenance
            </p>
            <h2 id="maintenance-more-title" className="text-lg font-extrabold" style={{ color: '#17212B' }}>
              Advanced tools
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex min-h-12 min-w-12 items-center justify-center rounded-xl text-gray-600 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
          >
            <X size={22} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
          {options.map((option) => {
            const Icon = ICONS[option.icon] ?? ClipboardList;
            return (
              <button
                key={option.id}
                type="button"
                onClick={option.onSelect}
                className="flex w-full items-center gap-3 rounded-2xl px-2 py-3 text-left transition-colors hover:bg-[#F4F7FA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]/40"
              >
                <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: '#EDF2F7', color: MAINTENANCE_NAVY }}>
                  <Icon size={21} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-extrabold" style={{ color: '#17212B' }}>
                    {option.label}
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-snug" style={{ color: '#52606D' }}>
                    {option.detail}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {options.some((option) => option.icon === 'settings') ? (
          <section aria-labelledby="maintenance-settings-title" className="max-h-[45vh] shrink-0 overflow-y-auto overscroll-contain border-t border-gray-200 bg-[#F7F9FB] px-3 py-4">
            <h3 id="maintenance-settings-title" className="px-1 text-[13px] font-black uppercase tracking-wide" style={{ color: MAINTENANCE_NAVY }}>
              Service intervals for {vessel}
            </h3>
            <p className="mt-1 px-1 text-[12.5px] leading-snug" style={{ color: '#52606D' }}>
              Set how many hours or days between services. These settings drive the due forecasts.
            </p>
            <ServiceSettingsPanel settings={serviceSettings} onSaved={onSettingsSaved} />
            <EpirbRenewalSettingsPanel />
          </section>
        ) : null}
      </div>
    </div>
  );
}
