import { useState } from 'react';
import { Check, Settings2 } from 'lucide-react';
import { createNode } from '@/lib/genesis-data';
import { SERVICE_SETTINGS_PROJECT_ID, type ServiceSetting } from '@/lib/serviceSettings';

type Props = { settings: ServiceSetting[]; onSaved: () => void };

export function ServiceSettingsPanel({ settings, onSaved }: Props) {
  const [open, setOpen] = useState(false);
  const [boat, setBoat] = useState('Calypso');
  const [component, setComponent] = useState('Main Engines');
  const [serviceType, setServiceType] = useState('Oil change');
  const [hourInterval, setHourInterval] = useState('');
  const [calendarIntervalDays, setCalendarIntervalDays] = useState('');
  const [meter, setMeter] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  async function save() {
    if (!boat || !component || !serviceType || (!hourInterval && !calendarIntervalDays)) {
      setMessage('Add a boat, component, service type, and at least one interval.');
      return;
    }
    setSaving(true);
    setMessage('');
    try {
      const fields: Record<string, string> = {
        '/text': `${boat} - ${component} - ${serviceType}`,
        '/attributes/@boatcf': boat,
        '/attributes/@compcf': component,
        '/attributes/@svcfcf': serviceType,
      };
      if (hourInterval) fields['/attributes/@hrint'] = hourInterval;
      if (calendarIntervalDays) fields['/attributes/@dayint'] = calendarIntervalDays;
      if (meter) fields['/attributes/@metercf'] = meter;
      if (notes) fields['/attributes/@notecf'] = notes;
      await createNode(SERVICE_SETTINGS_PROJECT_ID, fields);
      setMessage('Saved. Forecasts will use this setting after refresh.');
      setHourInterval('');
      setCalendarIntervalDays('');
      setNotes('');
      onSaved();
    } catch {
      setMessage('Could not save this setting. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  return <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
    <button type="button" onClick={() => setOpen((value) => !value)} className="flex min-h-11 w-full items-center justify-between text-left">
      <span><span className="flex items-center gap-2 text-sm font-black text-black"><Settings2 size={17} /> Service settings</span><span className="mt-1 block text-xs text-gray-500">{settings.length ? `${settings.length} saved configuration${settings.length === 1 ? '' : 's'}` : 'No saved configurations yet'}</span></span>
      <span className="text-xs font-black text-gray-500">{open ? 'Close' : 'Configure'}</span>
    </button>
    {open && <div className="mt-4 grid gap-3 border-t border-gray-100 pt-4 md:grid-cols-2">
      <label className="text-xs font-black text-gray-700">Boat<select value={boat} onChange={(event) => setBoat(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl bg-gray-50 px-3 text-sm font-bold"><option>Calypso</option><option>Malolo</option><option>Quicksilver</option></select></label>
      <label className="text-xs font-black text-gray-700">Component<input value={component} onChange={(event) => setComponent(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl bg-gray-50 px-3 text-sm font-bold" /></label>
      <label className="text-xs font-black text-gray-700">Service type<input value={serviceType} onChange={(event) => setServiceType(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl bg-gray-50 px-3 text-sm font-bold" /></label>
      <label className="text-xs font-black text-gray-700">Hour interval<input type="number" min="0" value={hourInterval} onChange={(event) => setHourInterval(event.target.value)} placeholder="Optional" className="mt-1 min-h-11 w-full rounded-xl bg-gray-50 px-3 text-sm font-bold" /></label>
      <label className="text-xs font-black text-gray-700">Calendar interval, days<input type="number" min="0" value={calendarIntervalDays} onChange={(event) => setCalendarIntervalDays(event.target.value)} placeholder="Optional" className="mt-1 min-h-11 w-full rounded-xl bg-gray-50 px-3 text-sm font-bold" /></label>
      <label className="text-xs font-black text-gray-700">Associated meter<select value={meter} onChange={(event) => setMeter(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl bg-gray-50 px-3 text-sm font-bold"><option value="">No meter selected</option><option value="port">Port engine</option><option value="starboard">Starboard engine</option><option value="generator1">Generator 1</option><option value="generator2">Generator 2</option></select></label>
      <label className="text-xs font-black text-gray-700 md:col-span-2">Notes<textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} className="mt-1 w-full rounded-xl bg-gray-50 px-3 py-2 text-sm font-bold" /></label>
      <div className="flex items-center gap-3 md:col-span-2"><button type="button" onClick={() => void save()} disabled={saving} className="flex min-h-11 items-center gap-2 rounded-xl bg-black px-4 text-sm font-black text-white disabled:opacity-50"><Check size={16} />{saving ? 'Saving' : 'Save setting'}</button>{message && <p className="text-xs font-bold text-gray-600">{message}</p>}</div>
    </div>}
  </section>;
}
