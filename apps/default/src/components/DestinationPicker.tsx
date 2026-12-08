import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { addDestination, listDestinations, type SnorkelDestination } from '@/lib/snorkelDestinationsDB';
import { MOORING_MAP_TITLE, MOORING_MAP_URL } from '@/lib/mooringMap';

/** How long to wait for the map iframe to fire its load event before falling back to a link. */
const MAP_LOAD_TIMEOUT_MS = 8000;

/**
 * Full-screen, mobile-friendly destination picker shared by every Snorkel
 * Destination field on every boat. Reads and writes the one shared destination
 * list (snorkelDestinationsDB) so a destination added here shows up in every
 * future Captain's Log, on every boat.
 */
export function DestinationPicker({
  open,
  label,
  onClose,
  onSelect,
}: {
  open: boolean;
  label: string;
  onClose: () => void;
  onSelect: (name: string) => void;
}) {
  const [destinations, setDestinations] = useState<SnorkelDestination[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);
  const [mapStatus, setMapStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setAdding(false);
    setNewName('');
    setError('');
    setMapStatus('loading');
    let cancelled = false;
    setLoading(true);
    listDestinations()
      .then((list) => {
        if (!cancelled) setDestinations(list);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load the destination list. Check your connection and try again.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    const mapFailTimer = window.setTimeout(() => {
      if (!cancelled) setMapStatus((prev) => (prev === 'loaded' ? prev : 'failed'));
    }, MAP_LOAD_TIMEOUT_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(mapFailTimer);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return destinations;
    return destinations.filter((d) => d.name.toLowerCase().includes(q));
  }, [destinations, query]);

  if (!open) return null;

  const handleSaveNew = async () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setSaving(true);
    setError('');
    try {
      const created = await addDestination(trimmed);
      setDestinations((prev) =>
        prev.some((d) => d.name.toLowerCase() === created.name.toLowerCase())
          ? prev
          : [...prev, created].sort((a, b) => a.name.localeCompare(b.name)),
      );
      setAdding(false);
      setNewName('');
      onSelect(created.name);
      onClose();
    } catch {
      setError('Could not save that destination. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col bg-white text-[#111]" role="dialog" aria-modal="true" aria-label={label}>
      <header className="flex min-h-16 items-center justify-between gap-3 border-b border-[#ddd] px-4">
        <div className="min-w-0">
          <p className="truncate text-sm font-black">{label}</p>
          <p className="truncate text-xs text-[#666]">Choose a destination or add a new one</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close destination picker"
          className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-xl border border-[#ddd] text-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
        >
          ✕
        </button>
      </header>

      <div className="border-b border-[#ddd] p-3">
        <button
          type="button"
          onClick={() => {
            setAdding(true);
            setError('');
          }}
          className="min-h-12 w-full rounded-xl border-2 border-[#111] bg-white text-sm font-black text-[#111] shadow-sm active:bg-[#f2f2f2]"
        >
          + Add a Destination
        </button>
        {adding && (
          <div className="mt-3 rounded-xl border border-[#ddd] p-3">
            <label htmlFor="new-destination-name" className="block text-xs font-bold text-[#555]">
              New destination name
            </label>
            <input
              id="new-destination-name"
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Molokini Crater"
              className="mt-1 min-h-11 w-full rounded-lg border border-[#ccc] px-3 text-[15px] text-[#111]"
            />
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setAdding(false);
                  setNewName('');
                }}
                className="min-h-11 rounded-xl border border-[#ccc] text-sm font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSaveNew()}
                disabled={!newName.trim() || saving}
                className="min-h-11 rounded-xl bg-[#111] text-sm font-black text-white disabled:opacity-40"
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="border-b border-[#ddd] p-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search destinations"
          aria-label="Search destinations"
          className="min-h-11 w-full rounded-lg border border-[#ccc] px-3 text-[15px] text-[#111]"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        {loading && <p className="p-3 text-sm text-[#666]">Loading destinations…</p>}
        {!loading && error && (
          <p role="alert" className="p-3 text-sm font-bold text-red-600">
            {error}
          </p>
        )}
        {!loading && !error && filtered.length === 0 && (
          <p className="p-3 text-sm text-[#666]">
            {query ? `No destinations match "${query}". Add it above.` : 'No destinations yet. Add the first one above.'}
          </p>
        )}
        {!loading &&
          !error &&
          filtered.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => {
                onSelect(d.name);
                onClose();
              }}
              className={cn(
                'mb-2 min-h-12 w-full rounded-xl border border-[#e2e2e2] bg-[#f7f7f7] px-4 text-left text-[15px] font-bold text-[#111]',
                'active:bg-[#eee]',
              )}
            >
              {d.name}
            </button>
          ))}

        <div className="mt-5 border-t border-[#ddd] pt-4">
          <p className="text-sm font-black text-[#111]">Mooring Map</p>
          <p className="mt-0.5 text-xs text-[#666]">
            Mālama Kai Foundation mooring buoys. Pan and zoom to explore locations near Maui.
          </p>
          <div className="mt-2 overflow-hidden rounded-xl border border-[#ddd] bg-[#f7f7f7]">
            {mapStatus !== 'failed' ? (
              <iframe
                key={open ? 'open' : 'closed'}
                src={MOORING_MAP_URL}
                title={MOORING_MAP_TITLE}
                className="h-[420px] w-full sm:h-[560px]"
                style={{ border: 0, display: 'block' }}
                loading="lazy"
                allow="fullscreen; geolocation"
                allowFullScreen
                onLoad={() => setMapStatus('loaded')}
                onError={() => setMapStatus('failed')}
              />
            ) : (
              <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 p-6 text-center">
                <p className="text-sm text-[#666]">The mooring map could not load here.</p>
                <a
                  href={MOORING_MAP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-12 w-full max-w-xs items-center justify-center rounded-xl border-2 border-[#111] bg-white px-4 text-sm font-black text-[#111] shadow-sm active:bg-[#f2f2f2]"
                >
                  Open Mooring Map ↗
                </a>
              </div>
            )}
          </div>
          {mapStatus !== 'failed' && (
            <a
              href={MOORING_MAP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-block text-xs font-bold text-[#111] underline"
            >
              Open in full screen ↗
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
