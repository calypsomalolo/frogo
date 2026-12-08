import { useCallback, useEffect, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import type { GenesisNode } from '@/lib/genesis-data';
import { getFieldValue } from '@/lib/genesis-data/fields';
import { formatHawaiiTime, type ManifestCheckIn, type ManifestParty } from '@/lib/manifestCheckins';
import { groupTabItems, markTabOpen, removeTabItem, saveTabItem, setTabClosed, setTabPayment, tabFromRows, type TabCategory, type TabItem } from '@/lib/manifestTabs';
import { subscribeToProject, readProjectRows, PARTIES_PROJECT_ID } from '@/lib/manifestSync';

const PAPER = '#FBF7EF';
const INK = '#111111';
const PAID = '#0F766E';
const BORDER = '#C9C2B8';
const ITEM_CHOICES = ['Drink', 'Towel', 'Shirt', 'Hat', 'Photo package', 'Dramamine', 'Wetsuit Rental'] as const;

function tabRowsForManifest(rows: GenesisNode[], manifestKey?: string): GenesisNode[] {
  if (!manifestKey) return rows;
  return rows.filter((row) =>
    getFieldValue(row, '/attributes/@mpmid') === manifestKey
    || getFieldValue(row, '/attributes/@tikey') === manifestKey,
  );
}

export function usePartyTabRows(manifestKey?: string) {
  const [rows, setRows] = useState<GenesisNode[] | null>(null);
  const [error, setError] = useState('');

  // Captain screens bind to one manifest session. Switching sessions clears the
  // old snapshot before registering a listener for the next one, while crew
  // screens without a key retain their shared all-manifest source.
  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setError('');
    const apply = (latest: GenesisNode[]) => {
      if (cancelled) return;
      setRows(tabRowsForManifest(latest, manifestKey));
      setError('');
    };
    void readProjectRows(PARTIES_PROJECT_ID).then(apply).catch(() => {
      if (!cancelled) setError('Tab sync unavailable. Retry to load the saved tab view.');
    });
    const unsubscribe = subscribeToProject(PARTIES_PROJECT_ID, apply, 5000);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [manifestKey]);

  const refresh = useCallback(async () => {
    try {
      const latest = await readProjectRows(PARTIES_PROJECT_ID);
      setRows(tabRowsForManifest(latest, manifestKey));
      setError('');
    } catch {
      setError('Tab sync unavailable. Showing the last saved view. Refresh to retry.');
    }
  }, [manifestKey]);

  return { rows, error, refresh };
}

export function PartyTabControl({ checkIn, party, label, rows, syncError, refresh, openOnMount = false, hideTrigger = false, onDismiss }: {
  checkIn: ManifestCheckIn; party: ManifestParty; label?: string;
  rows: GenesisNode[] | null; syncError: string; refresh: () => Promise<void>;
  openOnMount?: boolean; hideTrigger?: boolean; onDismiss?: () => void;
}) {
  const [open, setOpen] = useState(openOnMount);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState<TabItem | null>(null);
  const [selection, setSelection] = useState('');
  const [customDescription, setCustomDescription] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [reviewingClosure, setReviewingClosure] = useState(false);
  const auth = useAuth();
  const snapshot = rows && party.nodeId ? tabFromRows(rows, party.nodeId, checkIn.checkInKey) : null;
  const groupedItems = groupTabItems(snapshot?.items ?? []);
  let crewName = '';
  try {
    const crew = JSON.parse(sessionStorage.getItem('calypso-crew') ?? '{}') as { name?: string };
    crewName = typeof crew.name === 'string' ? crew.name.trim() : '';
  } catch { crewName = ''; }
  const signedInCrew = auth.isAuthenticated && Boolean(crewName);
  const canSettle = checkIn.status === 'completed' && signedInCrew && !syncError && Boolean(snapshot);
  useEffect(() => {
    if (!openOnMount) return;
    let cancelled = false;
    markTabOpen(checkIn, party)
      .then(() => { if (!cancelled) void refresh(); })
      .catch((err: unknown) => { if (!cancelled) setMessage(err instanceof Error ? err.message : 'Could not open this tab. Retry from the party tile.'); });
    return () => { cancelled = true; };
  }, [openOnMount, checkIn.checkInKey, party.nodeId, refresh]);
  const launch = () => {
    setOpen(true); setReviewingClosure(false); setMessage('');
    void markTabOpen(checkIn, party)
      .then(() => refresh())
      .catch((err: unknown) => setMessage(err instanceof Error ? err.message : 'Could not open this tab. Retry from the party tile.'));
  };
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setMessage('');
    try { await action(); await refresh(); }
    catch (err) { setMessage(err instanceof Error ? err.message : 'Could not save this tab. Refresh and try again.'); }
    finally { setBusy(false); }
  };
  const clearForm = () => { setEditing(null); setSelection(''); setCustomDescription(''); setQuantity('1'); };
  const edit = (item: TabItem) => {
    const choice = ITEM_CHOICES.find((option) => option.toLowerCase() === item.name.trim().toLowerCase());
    setEditing(item); setSelection(choice ?? 'Other'); setCustomDescription(choice ? '' : item.name);
    setQuantity(String(item.quantity));
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsedQuantity = Number(quantity);
    const name = selection === 'Other' ? customDescription.trim() : selection;
    if (!selection || !name || !Number.isInteger(parsedQuantity) || parsedQuantity < 1 || parsedQuantity > 9999) {
      setMessage(selection === 'Other' && !name ? 'Type the item name before adding it.' : 'Choose an item and enter a whole-number quantity from 1 to 9999.'); return;
    }
    const category: TabCategory = editing && editing.name.trim().toLowerCase() === name.toLowerCase() ? editing.category
      : selection === 'Drink' ? 'drink' : selection === 'Photo package' ? 'photo'
      : selection === 'Other' ? 'other' : 'retail';
    await run(async () => { await saveTabItem(checkIn, party, { itemId: editing?.itemId, name, category, quantity: parsedQuantity }); clearForm(); });
  };
  return (
    <>
      {!hideTrigger && <button type="button" onClick={launch} aria-label={`Open tab for party ${label ?? party.partyNumber}, ${party.partyName}`}
        className="mt-2 min-h-11 w-full rounded-xl border-2 px-2 text-xs font-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{ background: PAPER, borderColor: INK, color: INK }}>Open Tab</button>}
      {open && <div className="fixed inset-0 z-[11000] flex items-end justify-center bg-black/50 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={`Party ${label ?? party.partyNumber} tab`}>
        <section className="manifest-party-tab flex max-h-[96dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border-2 sm:max-h-[90vh] sm:rounded-2xl" style={{ background: PAPER, borderColor: INK, color: INK, colorScheme: 'light' }}>
          <header className="flex shrink-0 items-start justify-between gap-3 border-b px-4 py-3" style={{ borderColor: BORDER }}>
            <div className="min-w-0"><h2 className="truncate text-lg font-black">Party {label ?? party.partyNumber} · {party.partyName}</h2><p className="text-xs font-semibold">{checkIn.boatId.toUpperCase()} · {checkIn.tripDate} · {checkIn.tripKey.replace('_', ' ')}</p></div>
            <button type="button" onClick={() => { setOpen(false); onDismiss?.(); }} aria-label="Dismiss party tab window" className="min-h-11 min-w-11 rounded-lg border text-xl font-black" style={{ borderColor: INK }}>×</button>
          </header>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
            {syncError && <p role="alert" className="rounded-lg border border-red-500 p-2 text-sm font-bold text-red-700">{syncError} <button type="button" onClick={() => void refresh()} className="underline">Retry</button></p>}
            {!snapshot ? <div className="h-16 animate-pulse rounded-xl bg-stone-200" /> : <>
              <div className="rounded-xl border-2 p-3" style={{ borderColor: snapshot.paid ? PAID : BORDER, background: snapshot.paid ? '#E6F6F2' : '#FFFFFF' }}>
                <p className="text-sm font-black" style={{ color: snapshot.paid ? PAID : INK }}>{snapshot.paid ? 'PAID' : snapshot.closed ? 'Closed · Awaiting Square payment' : 'Open tab'}</p>
                {snapshot.paid && <p className="mt-1 text-xs font-bold" style={{ color: INK }}>Confirmed {formatHawaiiTime(snapshot.paidAt)} by {snapshot.paidBy || 'Crew member'}</p>}
              </div>
              {(reviewingClosure || snapshot.closed) ? <section aria-label="Square ring-up summary" className="space-y-3 rounded-xl border-2 bg-white p-4" style={{ borderColor: BORDER }}>
                <h3 className="text-base font-black">Items to ring up in Square POS</h3>
                <p className="text-sm">Identical items are combined. Ring up these quantities manually in Square. Closing this tab does not mark it Paid.</p>
                <ul className="divide-y" style={{ borderColor: BORDER }}>{groupedItems.map((item) => <li key={item.name.toLocaleLowerCase()} className="flex items-start justify-between gap-4 py-3">
                  <span className="min-w-0 break-words text-base font-bold">{item.name}</span>
                  <span className="shrink-0 text-lg font-black tabular-nums">× {item.quantity}</span>
                </li>)}</ul>
                {groupedItems.length === 0 && <p className="text-sm">No items on this tab.</p>}
                {!snapshot.closed && <div className="space-y-2">
                  <button type="button" disabled={busy || Boolean(syncError)} onClick={() => void run(async () => { await setTabClosed(checkIn, party, true, snapshot.items); setReviewingClosure(false); })} className="min-h-12 w-full rounded-lg border-2 bg-white px-4 text-sm font-black text-black disabled:opacity-40" style={{ borderColor: INK }}>{busy ? 'Saving…' : 'Confirm Close Tab'}</button>
                  <button type="button" onClick={() => { setReviewingClosure(false); setMessage(''); }} className="min-h-11 w-full rounded-lg border px-4 text-sm font-bold" style={{ borderColor: INK }}>Return to tab to correct items</button>
                </div>}
                {snapshot.closed && !snapshot.paid && <button type="button" disabled={busy || Boolean(syncError)} onClick={() => void run(() => setTabClosed(checkIn, party, false))} className="min-h-11 w-full rounded-lg border px-4 text-sm font-bold disabled:opacity-40" style={{ borderColor: INK }}>Reopen tab to correct items</button>}
              </section> : <>
                <div className="space-y-2">{snapshot.items.map((item) => <div key={item.itemId} className="rounded-xl border bg-white p-3" style={{ borderColor: BORDER }}>
                  <div className="flex items-start justify-between gap-2"><p className="min-w-0 break-words text-base font-bold">{item.name}</p><span className="shrink-0 text-lg font-black tabular-nums">× {item.quantity}</span></div>
                  <div className="mt-2 flex gap-2"><button type="button" onClick={() => edit(item)} disabled={busy} className="min-h-11 rounded-lg border px-4 text-sm font-bold" style={{ borderColor: INK }}>Edit</button><button type="button" onClick={() => { if (window.confirm(`Remove ${item.name} from this tab?`)) void run(() => removeTabItem(checkIn, party, item.itemId)); }} disabled={busy} className="min-h-11 rounded-lg border px-4 text-sm font-bold text-red-700" style={{ borderColor: '#B91C1C' }}>Remove</button></div>
                </div>)}</div>
                {snapshot.items.length === 0 && <p className="text-sm">No items yet. Add the first item below.</p>}
                <form onSubmit={(event) => void submit(event)} className="space-y-3 rounded-xl border bg-white p-3" style={{ borderColor: BORDER }}>
                  <h3 className="text-sm font-black">{editing ? 'Edit item' : 'Add item'}</h3>
                  <label className="block text-sm font-bold">Item<select required value={selection} onChange={(event) => { setSelection(event.target.value); setMessage(''); }} className="mt-1 min-h-11 w-full rounded-lg border px-3 text-base" style={{ borderColor: BORDER }}><option value="" disabled>Choose an item</option>{ITEM_CHOICES.map((choice) => <option key={choice} value={choice}>{choice}</option>)}<option value="Other">Other</option></select></label>
                  {selection === 'Other' && <label className="block text-sm font-bold">Item name<input required value={customDescription} onChange={(event) => { setCustomDescription(event.target.value); setMessage(''); }} placeholder="What should crew ring up in Square?" className="mt-1 min-h-11 w-full rounded-lg border px-3 text-base" style={{ borderColor: BORDER }} /><span className="mt-1 block text-xs font-normal">Required for Other. This name appears in the Close Tab summary.</span></label>}
                  <label className="block text-sm font-bold">Quantity<input required type="number" min="1" max="9999" step="1" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border px-3 text-base" style={{ borderColor: BORDER }} /></label>
                  <div className="flex gap-2"><button type="submit" disabled={busy || Boolean(syncError)} className="min-h-11 flex-1 rounded-lg bg-black px-4 text-sm font-black text-white disabled:opacity-40">{busy ? 'Saving…' : editing ? 'Save changes' : 'Add item'}</button>{editing && <button type="button" onClick={clearForm} className="min-h-11 rounded-lg border px-3 text-sm" style={{ borderColor: BORDER }}>Cancel</button>}</div>
                </form>
                <button type="button" disabled={busy || Boolean(syncError)} onClick={() => { if (editing) { setMessage('Save or cancel the item edit before closing.'); return; } setMessage(''); setReviewingClosure(true); }} className="min-h-12 w-full rounded-xl border-2 bg-white px-4 text-sm font-black text-black disabled:opacity-40" style={{ borderColor: INK }}>Close Tab</button>
              </>}
              {snapshot.closed && !snapshot.paid && checkIn.status !== 'completed' && <p className="text-sm font-bold">Finish the final snorkel destination before confirming payment.</p>}
              {snapshot.closed && checkIn.status === 'completed' && !signedInCrew && <p className="text-sm font-bold">Sign in with your crew account to confirm or correct payment.</p>}
              {snapshot.closed && checkIn.status === 'completed' && !auth.isAuthenticated && <button type="button" onClick={() => void auth.signinRedirect()} className="min-h-11 rounded-lg border px-4 text-sm font-bold" style={{ borderColor: INK }}>Sign in</button>}
              {snapshot.closed && checkIn.status === 'completed' && (snapshot.paid
                ? <button type="button" disabled={!canSettle || busy} onClick={() => { if (window.confirm('Correct this payment to Closed and unpaid?')) void run(() => setTabPayment(checkIn, party, false, crewName)); }} className="min-h-11 w-full rounded-xl border-2 px-4 text-sm font-black disabled:opacity-40" style={{ borderColor: PAID, color: PAID }}>Correct to Unpaid</button>
                : <button type="button" disabled={!canSettle || busy} onClick={() => { if (window.confirm('Have you rung up this tab and collected payment in Square?')) void run(() => setTabPayment(checkIn, party, true, crewName)); }} className="min-h-12 w-full rounded-xl px-4 text-sm font-black text-white disabled:opacity-40" style={{ background: PAID }}>Mark Paid</button>)}
            </>}
            {message && <p role="alert" className="text-sm font-bold text-red-700">{message}</p>}
          </div>
        </section>
      </div>}
    </>
  );
}
