/**
 * TEMPORARY: Phase 2B.1 verification console. Runs the harness when told to and shows the
 * PASS/FAIL lines. It does not auto-run, so a live stock write only happens on a click.
 * Deleted together with the harness when verification is finished.
 */

import { useEffect, useState } from 'react';
import { runPhase2B1Verification, type HarnessReport } from '@/lib/inventoryTestHarness';
import { clearReport, loadReport, saveReport } from '@/lib/inventoryTestLog';

export default function InventoryVerificationConsole({ onBack }: { onBack: () => void }) {
  const [report, setReport] = useState<HarnessReport | null>(() => loadReport<HarnessReport>());
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);

  useEffect(() => {
    /* The previous run stays on screen until a new one starts, so a reload never hides a result. */
  }, []);

  const run = async () => {
    setRunning(true);
    setError('');
    const startedAt = new Date().toISOString();
    try {
      const result = await runPhase2B1Verification();
      setReport(result);
      saveReport({ ...result, ranAt: startedAt });
      // eslint-disable-next-line no-console
      console.info('PHASE2B1_START', startedAt, 'PHASE2B1_REPORT', JSON.stringify(result));
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'The harness failed to run.';
      setError(message);
      // eslint-disable-next-line no-console
      console.error('PHASE2B1_START', startedAt, 'PHASE2B1_ERROR', message);
    } finally {
      setRunning(false);
    }
  };

  const passed = report?.checks.filter((check) => check.pass).length ?? 0;
  const total = report?.checks.length ?? 0;

  return (
    <div className="fixed inset-0 z-[9950] overflow-y-auto bg-white p-4 text-[13px]">
      <button type="button" onClick={onBack} className="mb-3 min-h-11 rounded-lg border px-3 font-bold">
        Back
      </button>
      <h1 className="text-[18px] font-bold">Phase 2B.1 verification</h1>
      <p className="mt-1 text-[12px] text-gray-600">
        {running
          ? 'Running against live Inventory Stock…'
          : report
            ? `${passed} of ${total} checks passed.`
            : 'Not run yet. Nothing has been written to Inventory Stock.'}
      </p>
      {error && <p className="mt-2 rounded border border-red-300 bg-red-50 p-2 text-red-800">{error}</p>}
      <button
        type="button"
        onClick={() => void run()}
        disabled={running}
        className="mt-3 min-h-11 rounded-lg bg-black px-4 font-bold text-white disabled:opacity-40"
      >
        {running ? 'Running…' : 'Run verification'}
      </button>
      <button
        type="button"
        onClick={() => {
          clearReport();
          setReport(null);
        }}
        disabled={running}
        className="ms-2 mt-3 min-h-11 rounded-lg border px-4 font-bold disabled:opacity-40"
      >
        Clear
      </button>

      {report && (
        <>
          <p className="mt-3 font-bold">
            Cleanup: {report.cleanupDetail} Inventory Stock now holds {report.rowsRemaining} row(s).
          </p>
          <ol className="mt-3 space-y-2">
            {report.checks.map((check, index) => (
              <li
                key={`${index}-${check.name}`}
                className="rounded-lg border p-2"
                style={{
                  borderColor: check.pass ? '#86c99a' : '#e5a19a',
                  background: check.pass ? '#f2fbf4' : '#fdf3f2',
                }}
              >
                <span className="font-bold">{check.pass ? 'PASS' : 'FAIL'}</span> - {check.name}
                <div className="mt-1 text-[12px] text-gray-700">{check.detail}</div>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
