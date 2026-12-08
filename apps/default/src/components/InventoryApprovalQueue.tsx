import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import {
  listQueue,
  preApprovalChecks,
  verifyJournal,
  recoverMissingJournal,
  type QueueItem,
} from '@/lib/inventoryApproval';
import { approvePost } from '@/lib/inventoryReceiving';
import { BackLink } from '@/components/BackLink';

type Status = 'loading' | 'ready' | 'error';
type ActioningRecord = { recordId: string; action: 'approve' | 'verify' | 'recover' } | null;

const STATE_TONE: Record<QueueItem['state'], { color: string; bg: string }> = {
  Draft: { color: '#486581', bg: '#f0f4f8' },
  'Awaiting approval': { color: '#8a5a00', bg: '#fff7e6' },
  Processing: { color: '#0b6e86', bg: '#e6f4f7' },
  'Partially processed': { color: '#8a5a00', bg: '#fff7e6' },
  'Reconciliation required': { color: '#8a2c22', bg: '#fdf3f2' },
  'Approved and reconciled': { color: '#0b6e4f', bg: '#eefaf4' },
};

function money(value: number | null): string {
  if (value == null) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
}

function formatHst(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Pacific/Honolulu',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export default function InventoryApprovalQueue({ onBack }: { onBack: () => void }) {
  const auth = useAuth();
  const managerIdentity =
    auth.user?.profile?.name ||
    auth.user?.profile?.email ||
    auth.user?.profile?.preferred_username ||
    '';

  const [status, setStatus] = useState<Status>('loading');
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [error, setError] = useState('');
  const [actioning, setActioning] = useState<ActioningRecord>(null);
  const [notice, setNotice] = useState('');
  const [noticeError, setNoticeError] = useState(false);

  const refresh = useCallback(async () => {
    setStatus('loading');
    setError('');
    try {
      setQueue(await listQueue());
      setStatus('ready');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const awaiting = useMemo(() => queue.filter((item) => item.state === 'Awaiting approval'), [queue]);
  const active = useMemo(
    () => queue.filter((item) => item.state === 'Processing' || item.state === 'Partially processed'),
    [queue],
  );
  const needsAttention = useMemo(
    () => queue.filter((item) => item.state === 'Reconciliation required'),
    [queue],
  );

  const runApprove = async (item: QueueItem) => {
    if (!managerIdentity) {
      setNoticeError(true);
      setNotice('Sign in to identify yourself before approving. No identity was found.');
      return;
    }
    const problems = preApprovalChecks(item);
    if (problems.length > 0) {
      setNoticeError(true);
      setNotice(`Cannot approve: ${problems.map((p) => p.message).join(' ')}`);
      return;
    }
    setActioning({ recordId: item.recordId, action: 'approve' });
    setNotice('');
    setNoticeError(false);
    try {
      const outcome = await approvePost(item.recordId, managerIdentity);
      setNotice(
        outcome.alreadyReceived
          ? 'This record is already fully received; no stock changed.'
          : `Posted ${outcome.linesApplied} line(s) into stock (${outcome.unitsApplied} units). State: ${outcome.state}.`,
      );
      await refresh();
    } catch (reason) {
      setNoticeError(true);
      setNotice(reason instanceof Error ? reason.message : 'Approval failed. Try again.');
    } finally {
      setActioning(null);
    }
  };

  const runVerify = async (item: QueueItem) => {
    setActioning({ recordId: item.recordId, action: 'verify' });
    setNotice('');
    setNoticeError(false);
    try {
      const result = await verifyJournal(item.recordId);
      if (result.ok) {
        setNotice('Verification passed: every landed line has a durable ledger journal row.');
      } else {
        setNoticeError(true);
        setNotice(
          `Verification found ${result.discrepancies.length} gap(s): ${result.discrepancies
            .map((d) => d.message)
            .join(' | ')}`,
        );
      }
    } catch (reason) {
      setNoticeError(true);
      setNotice(reason instanceof Error ? reason.message : 'Verification failed.');
    } finally {
      setActioning(null);
    }
  };

  const runRecover = async (item: QueueItem) => {
    if (!managerIdentity) {
      setNoticeError(true);
      setNotice('Sign in to identify yourself before recovering journal entries.');
      return;
    }
    setActioning({ recordId: item.recordId, action: 'recover' });
    setNotice('');
    setNoticeError(false);
    try {
      const result = await recoverMissingJournal(item.recordId, managerIdentity);
      setNotice(
        `Recovered ${result.recovered} missing journal row(s), skipped ${result.skipped} already posted, ${result.failed} failed. Stock was not re-applied.`,
      );
      await refresh();
    } catch (reason) {
      setNoticeError(true);
      setNotice(reason instanceof Error ? reason.message : 'Recovery failed.');
    } finally {
      setActioning(null);
    }
  };

  if (status === 'loading') {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-6" style={{ color: '#0b6e86' }}>
        <BackLink onBack={onBack} />
        <p className="text-sm" style={{ color: '#33415c' }}>Loading the approval queue…</p>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-6" style={{ color: '#0b6e86' }}>
        <BackLink onBack={onBack} />
        <div className="rounded-xl border p-4" style={{ borderColor: '#e5a19a', background: '#fdf3f2' }}>
          <p className="text-sm font-semibold" style={{ color: '#8a2c22' }}>Could not read the queue</p>
          <p className="mt-1 text-sm" style={{ color: '#8a2c22' }}>{error}</p>
        </div>
        <button type="button" onClick={() => void refresh()} className="min-h-11 w-full rounded-xl border text-sm font-bold" style={{ borderColor: '#b8d8e2', color: '#0b6e86' }}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6" style={{ color: '#0b6e86' }}>
      <div className="flex items-center justify-between">
        <BackLink onBack={onBack} />
        <button type="button" onClick={() => void refresh()} className="text-xs font-semibold" style={{ color: '#0b6e86' }}>
          Refresh
        </button>
      </div>

      <header>
        <h1 className="text-xl font-bold" style={{ color: '#12263a' }}>Receiving Approval Queue</h1>
        <p className="mt-1 text-sm" style={{ color: '#486581' }}>
          Crew-submitted receipts waiting for a manager to post them into stock. Stock never moves on crew submission.
        </p>
        {managerIdentity && (
          <p className="mt-2 text-xs" style={{ color: '#829ab1' }}>
            Approving as {managerIdentity}.
          </p>
        )}
      </header>

      <section className="grid grid-cols-3 gap-3">
        <QueueStat label="Awaiting approval" value={awaiting.length} tone={awaiting.length > 0 ? 'warn' : 'ok'} />
        <QueueStat label="Processing / partial" value={active.length} tone={active.length > 0 ? 'busy' : 'ok'} />
        <QueueStat label="Need reconciliation" value={needsAttention.length} tone={needsAttention.length > 0 ? 'bad' : 'ok'} />
      </section>

      {notice && (
        <p
          className="rounded-lg border p-3 text-sm"
          style={
            noticeError
              ? { borderColor: '#e5a19a', background: '#fdf3f2', color: '#8a2c22' }
              : { borderColor: '#b8d8e2', background: '#eef7fa', color: '#0b6e86' }
          }
        >
          {notice}
        </p>
      )}

      {queue.length === 0 ? (
        <div className="rounded-xl border p-8 text-center" style={{ borderColor: '#d9e2ec' }}>
          <p className="text-sm font-semibold" style={{ color: '#12263a' }}>No receiving records yet.</p>
          <p className="mt-1 text-sm" style={{ color: '#486581' }}>
            When the crew submits a goods-received receipt, it appears here for approval.
          </p>
        </div>
      ) : (
        <section className="space-y-3" aria-label="Receipts for approval">
          {queue.map((item) => {
            const tone = STATE_TONE[item.state];
            const busy = actioning?.recordId === item.recordId;
            return (
              <div key={item.recordId} className="rounded-xl border p-4" style={{ borderColor: '#d9e2ec', background: '#fff' }}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold" style={{ color: '#12263a' }}>
                      {item.vendor || 'Unknown supplier'}
                      {item.invoiceNumber ? ` · Invoice ${item.invoiceNumber}` : ''}
                    </p>
                    <p className="mt-0.5 truncate text-xs" style={{ color: '#829ab1' }}>
                      {item.invoiceDate ? `${item.invoiceDate} · ` : ''}
                      {item.location ? item.location : 'No location'}
                      {item.submittedBy ? ` · by ${item.submittedBy}` : ''}
                      {item.submittedAt ? ` · ${formatHst(item.submittedAt)}` : ''}
                    </p>
                    <p className="mt-1 text-xs" style={{ color: '#33415c' }}>
                      {item.lineCount} line(s) · {item.unitCount} units · wholesale {money(item.totalCost)}
                    </p>
                  </div>
                  <span
                    className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold"
                    style={{ color: tone.color, background: tone.bg }}
                  >
                    {item.state}
                  </span>
                </div>

                {item.discrepancies.length > 0 && (
                  <ul className="mt-2 space-y-1 border-t pt-2" style={{ borderColor: '#f0f0f0' }}>
                    {item.discrepancies.map((d, i) => (
                      <li key={i} className="text-xs" style={{ color: '#8a2c22' }}>
                        {d}
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-3 flex flex-wrap gap-2">
                  {item.state === 'Awaiting approval' && (
                    <button
                      type="button"
                      disabled={busy || !managerIdentity}
                      onClick={() => void runApprove(item)}
                      className="min-h-11 rounded-xl px-4 text-xs font-bold text-white disabled:opacity-40"
                      style={{ background: '#0b8a5f' }}
                    >
                      {busy ? 'Posting…' : 'Approve & post'}
                    </button>
                  )}
                  {(item.state === 'Reconciliation required' || item.state === 'Partially processed') && (
                    <button
                      type="button"
                      disabled={busy || !managerIdentity}
                      onClick={() => void runRecover(item)}
                      className="min-h-11 rounded-xl border px-4 text-xs font-bold disabled:opacity-40"
                      style={{ borderColor: '#b8d8e2', color: '#0b6e86' }}
                    >
                      {busy ? 'Recovering…' : 'Recover missing journal'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runVerify(item)}
                    className="min-h-11 rounded-xl border px-4 text-xs font-bold disabled:opacity-40"
                    style={{ borderColor: '#d9e2ec', color: '#33415c' }}
                  >
                    {busy && actioning?.action === 'verify' ? 'Verifying…' : 'Verify journal'}
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      <p className="text-[11px] leading-relaxed" style={{ color: '#8aa4b5' }}>
        Approving posts stock and journals the ledger, then marks the receipt reconciled only if the journal writes all
        landed. A failed approval leaves the receipt requiring reconciliation and never re-posts stock on its own. This
        reduces double-posting risk but does not provide server-side atomicity; a simultaneous second approval is still
        possible and is documented as an unresolved limitation.
      </p>
    </div>
  );
}

function QueueStat({ label, value, tone = 'ok' }: { label: string; value: number; tone?: 'ok' | 'warn' | 'bad' | 'busy' }) {
  const map = {
    ok: { color: '#12263a', bg: '#eef7fa', border: '#d9e2ec' },
    warn: { color: '#8a5a00', bg: '#fff7e6', border: '#e5c07a' },
    bad: { color: '#8a2c22', bg: '#fdf3f2', border: '#e5a19a' },
    busy: { color: '#0b6e86', bg: '#e6f4f7', border: '#9bd4e0' },
  };
  const c = map[tone];
  return (
    <div className="rounded-xl border p-3" style={{ borderColor: c.border, background: c.bg }}>
      <p className="text-2xl font-bold tabular-nums" style={{ color: c.color }}>{value}</p>
      <p className="mt-1 text-[11px] font-semibold uppercase tracking-wide" style={{ color: '#486581' }}>{label}</p>
    </div>
  );
}
