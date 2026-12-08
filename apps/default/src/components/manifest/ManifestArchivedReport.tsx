import { useEffect, useRef, useState } from 'react';
import { buildFinalManifestHtml, manifestReportFileName } from '@/lib/manifestFinalHtml';
import { loadManifestArchiveState, loadManifestReportSource, reopenManifestTrip, type SavedManifestArchive } from '@/lib/manifestArchive';
import { loadManifestCheckIn, type LoadedManifestCheckIn } from '@/lib/manifestCheckins';
import { CaptainsTabsScreen } from './CaptainsTabsScreen';
import { ManifestFinishPanel } from './ManifestFinishPanel';

export function ManifestArchivedReport({ checkInKey, onClose }: { checkInKey: string; onClose: () => void }) {
  const [archive, setArchive] = useState<SavedManifestArchive | null>(null);
  const [preview, setPreview] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [finishOpen, setFinishOpen] = useState(false);
  const [confirmReopen, setConfirmReopen] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [reopened, setReopened] = useState<LoadedManifestCheckIn | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setPreview('');
    const load = async () => {
      try {
        const state = await loadManifestArchiveState(checkInKey);
        if (!state.completed) throw new Error('This trip is active. Return to the Library and open its guest tabs there.');
        if (state.archive) {
          if (!cancelled) setArchive(state.archive);
          return;
        }
        const { source } = await loadManifestReportSource(checkInKey);
        const html = buildFinalManifestHtml(source, { version: 1, finalizedAt: '', finalizedBy: '', checkInKey, fileName: manifestReportFileName(source.checkIn) }, true);
        if (!cancelled) {
          setArchive(null);
          setPreview(html);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'The report could not be opened. Retry.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [checkInKey, retry]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, []);

  const download = () => {
    if (!archive) return;
    const url = URL.createObjectURL(new Blob([archive.html], { type: 'text/html;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = archive.meta.fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  };

  const print = () => {
    setError('');
    try {
      const target = frame.current?.contentWindow;
      if (!target) throw new Error('Report is still loading. Try Print again.');
      target.focus();
      target.print();
    } catch {
      setError('Printing could not open on this device. Download the HTML report and print it from your browser.');
    }
  };

  const reopen = async () => {
    if (reopening) return;
    setReopening(true);
    setError('');
    try {
      await reopenManifestTrip(checkInKey);
      const loaded = await loadManifestCheckIn(checkInKey);
      if (!loaded) throw new Error('The trip reopened but its saved guest tabs could not be loaded. Refresh the Library and try again.');
      setConfirmReopen(false);
      setReopened(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reopen this trip. No archived data was changed.');
    } finally {
      setReopening(false);
    }
  };

  const html = archive?.html || preview;
  return <div className="fixed inset-0 z-[10600] flex flex-col" role="dialog" aria-modal="true" aria-label="Historical Manifest report" style={{ background: '#FFFFFF', color: '#111111', colorScheme: 'light' }}>
    <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-stone-300 px-4 py-3">
      <button type="button" onClick={onClose} className="min-h-12 rounded-xl border-2 border-black px-4 text-sm font-black focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2" style={{ background: '#FBF7EF', color: '#111111' }}>Close</button>
      <div className="min-w-0 flex-1"><h2 className="text-lg font-black">{archive ? 'Final Manifest Report' : 'Historical Manifest'}</h2><p className="text-xs">{archive ? 'Read-only historical snapshot' : 'Check-in complete · Final report pending'}</p></div>
      {archive && <><button type="button" onClick={download} className="min-h-12 rounded-xl border-2 border-black px-4 text-sm font-black" style={{ background: '#FBF7EF', color: '#111111' }}>Download HTML</button><button type="button" onClick={print} disabled={loading} className="min-h-12 rounded-xl border-2 border-black px-4 text-sm font-black disabled:opacity-40" style={{ background: '#FBF7EF', color: '#111111' }}>Print</button><button type="button" onClick={() => setConfirmReopen(true)} className="min-h-12 rounded-xl border-2 border-black px-4 text-sm font-black" style={{ background: '#FFFBEB', color: '#111111' }}>View / Reopen Guest Tabs</button></>}
    </header>
    {!archive && !loading && preview && <div className="shrink-0 border-b border-stone-300 p-4 text-sm"><p>This session predates final HTML archival. This preview does not change saved data.</p><button type="button" onClick={() => setFinishOpen(true)} className="mt-2 min-h-12 rounded-xl border-2 border-black px-4 font-black" style={{ background: '#FBF7EF', color: '#111111' }}>Open Guest Tabs</button></div>}
    {error && <div role="alert" className="shrink-0 border-b border-red-700 p-4 text-sm font-bold text-red-700"><p>{error}</p><button type="button" onClick={() => setRetry((value) => value + 1)} className="min-h-11 px-4 underline">Retry report</button></div>}
    {loading ? <div className="min-h-0 flex-1 space-y-4 p-6" aria-label="Loading report"><div className="h-28 animate-pulse rounded-xl bg-stone-100" /><div className="h-64 animate-pulse rounded-xl bg-stone-100" /></div> : html ? <iframe ref={frame} srcDoc={html} title="Completed Manifest trip record" sandbox="allow-same-origin allow-modals" className="min-h-0 w-full flex-1 border-0 bg-white" /> : null}
    {confirmReopen && <div className="fixed inset-0 z-[10700] flex items-end bg-black/45 sm:items-center sm:justify-center sm:p-6"><section className="w-full rounded-t-3xl border-2 border-black bg-white p-5 sm:max-w-md sm:rounded-3xl"><h3 className="text-xl font-black">Reopen Trip?</h3><p className="mt-2 text-sm">The original session, parties, guest tabs, items, quantities, notes, and tab statuses will remain in place. The historical HTML stays saved. You can edit only after reopening, then use End Trip &amp; Archive Manifest to create an updated final report.</p><button type="button" onClick={() => void reopen()} disabled={reopening} className="mt-5 min-h-14 w-full rounded-xl border-4 px-4 text-base font-black disabled:opacity-40" style={{ borderColor: '#C2410C', background: '#FF7A00', color: '#000000', boxShadow: '0 4px 0 #9A3412' }}>{reopening ? 'Reopening trip…' : 'Confirm Reopen Trip'}</button><button type="button" onClick={() => setConfirmReopen(false)} disabled={reopening} className="mt-3 min-h-12 w-full rounded-xl border-2 border-black bg-white px-4 text-sm font-black">Cancel</button></section></div>}
    {finishOpen && <div className="fixed inset-0 z-[10700] flex flex-col" style={{ background: '#FFFFFF', color: '#111111' }}><ManifestFinishPanel checkInKey={checkInKey} finalizedBy="" onBack={() => setFinishOpen(false)} onFinished={() => { setFinishOpen(false); setRetry((value) => value + 1); }} /></div>}
    {reopened && <CaptainsTabsScreen checkIn={reopened.checkIn} parties={reopened.parties} onFinishTrip={async () => { setReopened(null); setRetry((value) => value + 1); }} onBack={() => setReopened(null)} />}
  </div>;
}
