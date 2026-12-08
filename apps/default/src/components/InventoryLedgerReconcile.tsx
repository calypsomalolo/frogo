import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  importHistoricalLines,
  reconcileReceipts,
  type MissingJournal,
  type ReconciliationResult,
} from '@/lib/inventoryLedgerReconcile';
import { listQueue, type QueueItem } from '@/lib/inventoryApproval';
import { useAuth } from 'react-oidc-context';
import { useGenesisRole } from '@/lib/genesis-auth';
import { BackLink } from '@/components/BackLink';

type Status = 'loading' | 'ready' | 'error';

function money(value: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
}

function formatHst(iso: string): string {
  if (!iso) return 'never';
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'Pacific/Honolulu',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function InventoryLedgerReconcile({ onBack }: { onBack: () => void }) {
  const role = useGenesisRole();
  const auth = useAuth();
  const operatorIdentity =
    auth.user?.profile?.name ||
    auth.user?.profile?.email ||
    auth.user?.profile?.preferred_username ||
    '';
  const [status, setStatus] = useState<Status>('loading');
  const [result, setResult] = useState<ReconciliationResult | null>(null);
  const [queue, setQueue] = useState<QueueItem[] | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [approved, setApproved] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importNotice, setImportNotice] = useState('');

  const refresh = useCallback(async () => {
    setStatus('loading');
    setError('');
    try {
      const [next, nextQueue] = await Promise.all([reconcileReceipts(), listQueue()]);
      setResult(next);
      setQueue(nextQueue);
      setStatus('ready');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const importable = useMemo(() => result?.missing ?? [], [result]);

  const toggle = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAll = () => {
    setSelected((prev) => {
      if (prev.size === importable.length && importable.length > 0) return new Set();
      return new Set(importable.map((line) => line.transactionKey));
    });
  };

  const runImport = async () => {
    if (role !== 'admin') return;
    setImporting(true);
    setImportNotice('');
    try {
      const chosen = importable.filter((line) => selected.has(line.transactionKey));
      const outcome = await importHistoricalLines(chosen, operatorIdentity || 'Historical import');
      setImportNotice(
        `Imported ${outcome.written} line(s), skipped ${outcome.skipped} already posted, ${outcome.failed.length} failed. Historical journal rows were added without changing current stock.`,
      );
      setApproved(false);
      setSelected(new Set());
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setImporting(false);
    }
  };

  if (role !== 'admin') {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-6" style={{ color: '#0b6e86' }}>
        <BackLink onBack={onBack} />
        <p className="text-sm" style={{ color: '#33415c' }}>
          Ledger reconciliation is available to administrators only.
        </p>
      </div>
    );
  }

  if (status === 'loading') {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-6" style={{ color: '#0b6e86' }}>
        <BackLink onBack={onBack} />
        <p className="text-sm" style={{ color: '#33415c' }}>Scanning approved receipts and the perpetual ledger…</p>
      </div>
    );
  }

  if (status === 'error' || !result) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-6" style={{ color: '#0b6e86' }}>
        <BackLink onBack={onBack} />
        <div className="rounded-xl border p-4" style={{ borderColor: '#e5a19a', background: '#fdf3f2' }}>
          <p className="text-sm font-semibold" style={{ color: '#8a2c22' }}>Could not read the ledger</p>
          <p className="mt-1 text-sm" style={{ color: '#8a2c22' }}>{error}</p>
        </div>
        <button type="button" onClick={() => void refresh()} className="min-h-11 w-full rounded-xl border text-sm font-bold" style={{ borderColor: '#b8d8e2', color: '#0b6e86' }}>
          Try again
        </button>
      </div>
    );
  }

  const allSelected = importable.length > 0 && selected.size === importable.length;

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6" style={{ color: '#0b6e86' }}>
      <div className="flex items-center justify-between gap-3">
        <BackLink onBack={onBack} />
        <button type="button" onClick={() => void refresh()} className="text-xs font-semibold" style={{ color: '#0b6e86' }}>
          Refresh
        </button>
      </div>

      <header>
        <h1 className="text-xl font-bold" style={{ color: '#12263a' }}>Ledger Reconciliation</h1>
        <p className="mt-1 text-sm" style={{ color: '#486581' }}>
          Approved goods-received records matched against the perpetual ledger.
        </p>
      </header>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Approved receipts" value={String(result.approvedReceipts.length)} />
        <Stat label="Awaiting approval" value={String(queue?.filter((item) => item.state === 'Awaiting approval').length ?? 0)} tone={(queue?.some((item) => item.state === 'Awaiting approval') ?? false) ? 'warn' : 'ok'} />
        <Stat label="Processing" value={String(queue?.filter((item) => item.state === 'Processing' || item.state === 'Partially processed').length ?? 0)} tone={(queue?.some((item) => item.state === 'Processing' || item.state === 'Partially processed') ?? false) ? 'warn' : 'ok'} />
        <Stat label="Missing journal rows" value={String(result.missing.length)} tone={result.missing.length > 0 ? 'warn' : 'ok'} />
        <Stat label="Duplicate keys" value={String(result.duplicates.length)} tone={result.duplicates.length > 0 ? 'warn' : 'ok'} />
        <Stat label="Missing cost" value={String(result.missingCost.length)} tone={result.missingCost.length > 0 ? 'warn' : 'ok'} />
        <Stat label="Unmatched products" value={String(result.unmatched.length)} tone={result.unmatched.length > 0 ? 'warn' : 'ok'} />
      </section>

      <p className="text-xs" style={{ color: '#486581' }}>
        {(() => {
          const lastReconciled = queue
            ?.filter((item) => item.state === 'Approved and reconciled')
            .sort((a, b) => b.approvedAt.localeCompare(a.approvedAt))[0];
          return lastReconciled
            ? `Last successful reconciliation: ${formatHst(lastReconciled.approvedAt)}`
            : 'No receipt has been fully approved and reconciled yet.';
        })()}
      </p>

      {result.unmatched.length > 0 && (
        <div className="rounded-xl border p-4" style={{ borderColor: '#e5a19a', background: '#fdf3f2' }}>
          <p className="text-sm font-semibold" style={{ color: '#8a2c22' }}>
            {result.unmatched.length} landed line(s) have no product name or SKU and cannot be matched to a ledger row.
          </p>
        </div>
      )}

      <section className="rounded-xl border p-4" style={{ borderColor: '#d9e2ec', background: '#fff' }}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold" style={{ color: '#12263a' }}>Historical import preview</h2>
          {importable.length > 0 && (
            <button type="button" onClick={toggleAll} className="text-xs font-semibold" style={{ color: '#0b6e86' }}>
              {allSelected ? 'Clear all' : 'Select all'}
            </button>
          )}
        </div>
        <p className="mt-1 text-xs" style={{ color: '#486581' }}>
          {importable.length === 0
            ? 'Every landed line already has a ledger journal entry.'
            : `${importable.length} line(s) are missing from the ledger. Importing journals them without increasing stock, and cannot double-count a later opening balance.`}
        </p>
        {importable.length > 0 && (
          <>
            <p className="mt-2 text-sm font-semibold" style={{ color: '#12263a' }}>
              Total purchase value: {money(result.importValue)}
              {result.importUnpriced > 0 && (
                <span className="ml-2 text-xs font-normal" style={{ color: '#8a2c22' }}>
                  {result.importUnpriced} line(s) unpriced (never counted as zero)
                </span>
              )}
            </p>
            <div className="mt-3 max-h-72 space-y-2 overflow-y-auto overscroll-contain">
              {importable.map((line: MissingJournal) => (
                <label
                  key={line.transactionKey}
                  className="flex items-start gap-3 rounded-lg border p-3"
                  style={{ borderColor: '#d9e2ec' }}
                >
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={selected.has(line.transactionKey)}
                    onChange={() => toggle(line.transactionKey)}
                  />
                  <span className="min-w-0 flex-1 text-sm" style={{ color: '#33415c' }}>
                    <span className="font-semibold" style={{ color: '#12263a' }}>
                      {line.itemName || line.sku || 'Unnamed item'}
                    </span>
                    {' · '}
                    {line.quantity} {line.uom || 'units'}
                    {line.unitCost != null ? ` · ${money(line.unitCost)} each` : ' · no cost recorded'}
                    <br />
                    <span className="text-xs" style={{ color: '#829ab1' }}>
                      {line.vendor || 'Unknown supplier'}
                      {line.invoiceNumber ? ` · Invoice ${line.invoiceNumber}` : ''}
                      {' · record '}{line.recordId}
                      {line.pending ? ' · pending write' : ''}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </>
        )}
      </section>

      {importable.length > 0 && (
        <section className="rounded-xl border p-4" style={{ borderColor: '#d9e2ec', background: '#eef7fa' }}>
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={approved}
              onChange={(event) => setApproved(event.target.checked)}
            />
            <span className="text-sm" style={{ color: '#12263a' }}>
              I understand historical imports do not change current stock and are not proof of on-hand inventory, and I approve importing the selected lines.
            </span>
          </label>
          <button
            type="button"
            disabled={!approved || selected.size === 0 || importing}
            onClick={() => void runImport()}
            className="mt-3 min-h-11 w-full rounded-xl text-sm font-bold disabled:cursor-not-allowed disabled:opacity-40"
            style={{ background: '#0b6e86', color: '#fff' }}
          >
            {importing ? 'Importing…' : `Import ${selected.size} selected line(s)`}
          </button>
        </section>
      )}

      {importNotice && (
        <p className="rounded-lg border p-3 text-sm" style={{ borderColor: '#b8d8e2', background: '#eef7fa', color: '#0b6e86' }}>
          {importNotice}
        </p>
      )}
    </div>
  );
}

function Stat({ label, value, tone = 'ok' }: { label: string; value: string; tone?: 'ok' | 'warn' }) {
  const color = tone === 'warn' ? '#8a2c22' : '#12263a';
  const bg = tone === 'warn' ? '#fdf3f2' : '#eef7fa';
  return (
    <div className="rounded-xl border p-3" style={{ borderColor: tone === 'warn' ? '#e5a19a' : '#d9e2ec', background: bg }}>
      <p className="text-2xl font-bold tabular-nums" style={{ color }}>{value}</p>
      <p className="mt-1 text-[11px] font-semibold uppercase tracking-wide" style={{ color: '#486581' }}>{label}</p>
    </div>
  );
}
