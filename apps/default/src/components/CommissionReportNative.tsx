/**
 * Commission Reports — the live page.
 *
 * The outer shell (dark navy card, emerald title bar, close button) and both
 * existing entry points are unchanged; only the interior is now real. Roster data
 * comes from the protected Homebase schedule, sales from the protected read-only
 * Square connection, and every figure shown is either calculated from those
 * sources or plainly reported as pending. Nothing is estimated or invented.
 */

import * as React from 'react';
import { hawaiiToday, SQUARE_PENDING_MESSAGE } from '@/lib/commissionCore';
import { useCommissionReports } from '@/hooks/useCommissionReports';
import { verifyManagerPasscode } from '@/lib/managerPasscode';
import { useSquareConnectionStore } from '@/stores/squareConnectionStore';
import { CommissionAdminPanel } from './commission/CommissionAdminPanel';
import { SquareConnectionPanel } from './SquareConnectionPanel';
import { CommissionReportDetail } from './commission/CommissionReportDetail';
import { BoatSelection } from './commission/BoatSelection';
import { TripSelection } from './commission/TripSelection';
import { Notice, PrimaryButton, SkeletonRows } from './commission/CommissionUi';
import { FrogoLibraryTheme } from './FrogoLibraryTheme';

interface Props {
  onClose: () => void;
}

type Tab = 'reports' | 'admin';

function AdminUnlock({ onUnlock }: { onUnlock: () => void }) {
  const [pin, setPin] = React.useState('');
  const [error, setError] = React.useState(false);
  const [checking, setChecking] = React.useState(false);

  async function handleDigit(digit: string) {
    if (pin.length >= 4 || checking) return;
    const next = pin + digit;
    setPin(next);
    setError(false);
    if (next.length === 4) {
      setChecking(true);
      const valid = await verifyManagerPasscode(next);
      setChecking(false);
      if (valid) {
        onUnlock();
        return;
      }
      setError(true);
      setTimeout(() => setPin(''), 500);
    }
  }

  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'];

  return (
    <div className="mx-auto w-full max-w-xs rounded-2xl border border-emerald-300 bg-emerald-50 p-4">
      <p className="text-center text-[11px] font-bold uppercase tracking-widest text-emerald-700">Manager controls</p>
      <p className="mt-1 text-center text-xs text-emerald-700/60">Enter the 4-digit passcode</p>

      <div className="flex justify-center gap-3.5 py-4">
        {[0, 1, 2, 3].map((index) => {
          const filled = index < pin.length;
          const dotClass = error
            ? 'border-red-600 bg-red-600'
            : filled
              ? 'border-emerald-600 bg-emerald-600'
              : 'border-black/20 bg-transparent';
          return <div key={index} className={`h-3 w-3 rounded-full border-2 transition-colors ${dotClass}`} />;
        })}
      </div>

      <p
        className={`mb-1 text-center text-[11px] font-semibold text-red-600 transition-opacity ${error ? 'opacity-100' : 'opacity-0'}`}
      >
        Incorrect passcode
      </p>

      <div className="grid grid-cols-3 gap-1.5">
        {digits.map((digit, index) => {
          if (digit === '') return <div key={index} />;
          const isBack = digit === 'back';
          return (
            <button
              key={index}
              type="button"
              aria-label={isBack ? 'Delete last digit' : `Digit ${digit}`}
              onClick={() => (isBack ? setPin((p) => p.slice(0, -1)) : void handleDigit(digit))}
              className="min-h-11 rounded-xl border border-black/20 bg-white text-base font-bold text-black hover:bg-black/5"
            >
              {isBack ? '⌫' : digit}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function QuicksilverComingSoon({ onBack }: { onBack: () => void }) {
  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        aria-label="Back to boat selection"
        className="flex min-h-12 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-bold text-slate-700 transition-all hover:text-slate-900 active:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
      >
        <span aria-hidden="true">‹</span>
        <span>Back</span>
      </button>
      <section className="rounded-3xl border border-gray-200 bg-white p-6 text-center shadow-sm">
        <h2 className="text-xl font-black text-black">Quicksilver Commission Reports — Coming Soon</h2>
        <p className="mt-2 text-sm text-gray-600">
          Quicksilver commission reports are not available yet. Check back soon.
        </p>
      </section>
    </div>
  );
}

export function CommissionReportNative({ onClose }: Props): React.ReactElement {
  const state = useCommissionReports();
  const squareConnected = useSquareConnectionStore((s) => s.connected);

  const [tab, setTab] = React.useState<Tab>('reports');
  const [isAdmin, setIsAdmin] = React.useState(false);
  const [openKey, setOpenKey] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [confirming, setConfirming] = React.useState(false);
  const [confirmError, setConfirmError] = React.useState<string | null>(null);
  const [selectedBoat, setSelectedBoat] = React.useState<string | null>(null);
  const [showSquareConnection, setShowSquareConnection] = React.useState(false);

  const openReport = state.reports.find((report) => report.reportKey === openKey) ?? null;
  const actingBy = isAdmin ? 'Manager View' : 'Crew View';

  async function handleSave(status: 'Draft' | 'Approved') {
    if (openReport == null) return;
    setSaving(true);
    setSaveError(null);
    const error = await state.saveReport(openReport.reportKey, status, actingBy);
    setSaving(false);
    if (error != null) setSaveError(error);
  }

  async function handleConfirmCrew() {
    if (openReport == null) return;
    setConfirming(true);
    setConfirmError(null);
    const error = await state.confirmCrew(openReport.reportKey, actingBy);
    setConfirming(false);
    if (error != null) setConfirmError(error);
  }

  function closeReport() {
    setOpenKey(null);
    setSaveError(null);
    setConfirmError(null);
  }

  return (
    <FrogoLibraryTheme>
      <>
      <div className="fixed inset-0 z-[9990] bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div
        className="fixed inset-4 z-[9999] flex flex-col overflow-hidden rounded-2xl shadow-2xl shadow-black/20"
        style={{
          background: 'linear-gradient(145deg, #fafaf9 0%, #f5f5f4 100%)',
          border: '1.5px solid rgba(0,0,0,0.15)',
        }}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-emerald-300/60 bg-emerald-50 px-4 py-3.5">
          <div className="flex items-center gap-2">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="20" x2="18" y2="10" />
              <line x1="12" y1="20" x2="12" y2="4" />
              <line x1="6" y1="20" x2="6" y2="14" />
            </svg>
            <span
              className="text-sm font-bold uppercase tracking-widest text-emerald-700"
              style={{ fontFamily: 'Fredoka One, sans-serif' }}
            >
              Commission Reports
            </span>
          </div>
          <button onClick={onClose} aria-label="Close commission reports" className="flex min-h-12 min-w-12 items-center justify-center rounded-xl text-emerald-600 transition-colors hover:bg-emerald-50 hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 border-b border-black/10 bg-white px-3 py-2">
          <button
            type="button"
            onClick={() => setTab('reports')}
            className={`min-h-11 rounded-lg px-3 text-xs font-bold uppercase tracking-wider transition-colors ${
              tab === 'reports' ? 'bg-emerald-100 text-emerald-700' : 'text-black/50 hover:text-black'
            }`}
          >
            Reports
          </button>
          <button
            type="button"
            onClick={() => setTab('admin')}
            className={`min-h-11 rounded-lg px-3 text-xs font-bold uppercase tracking-wider transition-colors ${
              tab === 'admin' ? 'bg-emerald-100 text-emerald-700' : 'text-black/50 hover:text-black'
            }`}
          >
            Manager
          </button>
          <div className="ml-auto pr-1">
            <button
              type="button"
              onClick={() => void state.reload()}
              aria-label="Reload commission reports"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-black/45 hover:text-emerald-600"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="23 4 23 10 17 10" />
                <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
              </svg>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-3.5">
          {state.squareImportMessage != null && (
            <div role="status" aria-live="polite" className="mb-3.5">
              <Notice tone={state.squareImportBusy ? 'info' : 'warn'}>{state.squareImportMessage}</Notice>
            </div>
          )}
          {!squareConnected && (
            <div className="mb-3.5">
              <Notice tone="info">{SQUARE_PENDING_MESSAGE}</Notice>
              {isAdmin && (
                <div className="mt-2">
                  <PrimaryButton
                    variant="outline"
                    onClick={() => {
                      setTab('admin');
                      setShowSquareConnection(true);
                    }}
                  >
                    Square Connection
                  </PrimaryButton>
                </div>
              )}
            </div>
          )}

          {state.loadError != null && (
            <div className="mb-3.5">
              <Notice tone="error">{state.loadError}</Notice>
              <div className="mt-2">
                <PrimaryButton variant="outline" onClick={() => void state.reload()}>
                  Try again
                </PrimaryButton>
              </div>
            </div>
          )}

          {tab === 'reports' && (
            <>
              {state.loading ? (
                <SkeletonRows count={4} />
              ) : openReport != null ? (
                <CommissionReportDetail
                  report={openReport}
                  isAdmin={isAdmin}
                  canReviewCrew
                  squareConnected={squareConnected}
                  squareImportBusy={state.squareImportBusy}
                  squareImportMessage={state.squareImportMessage}
                  saving={saving}
                  saveError={saveError}
                  confirming={confirming}
                  confirmError={confirmError}
                  onBack={closeReport}
                  onToggleEligible={(employeeKey, eligible) =>
                    state.setRosterEligibility(openReport.reportKey, employeeKey, eligible, actingBy)
                  }
                  onAddCrew={(name, position, employeeId, reason) =>
                    state.addManualCrew(openReport.reportKey, name, position, employeeId, actingBy, reason)
                  }
                  onRemoveCrew={(employeeKey, reason) =>
                    state.removeManualCrew(openReport.reportKey, employeeKey, actingBy, reason)
                  }
                  onAutoFillAgain={() => {
                    const error = state.autoFillAgain(openReport.reportKey, actingBy);
                    if (error != null) setSaveError(error);
                  }}
                  onConfirmCrew={() => void handleConfirmCrew()}
                  onUnlockCrew={(reason) => state.unlockConfirmedCrew(openReport.reportKey, actingBy, reason)}
                  onImportSquare={() => void state.importSquareReport(openReport.reportKey, actingBy, isAdmin)}
                  onSaveDraft={() => void handleSave('Draft')}
                  onApprove={() => void handleSave('Approved')}
                />
              ) : selectedBoat === null ? (
                <BoatSelection onSelectBoat={(boat) => setSelectedBoat(boat)} />
              ) : selectedBoat === 'Quicksilver' ? (
                <QuicksilverComingSoon onBack={() => setSelectedBoat(null)} />
              ) : (
                <>
                  {!isAdmin && (
                    <div className="mb-3.5">
                      <Notice tone="info">
                        Crew view: rosters and calculations are visible, and Square data can be synced. Roster
                        corrections and approvals need the manager passcode on the Manager tab.
                      </Notice>
                    </div>
                  )}
                  <TripSelection
                    boat={selectedBoat}
                    onBack={() => setSelectedBoat(null)}
                    onSelectTrip={(trip) => {
                      const key = state.openOrCreateReport(
                        '',
                        { date: hawaiiToday(), boat: selectedBoat, trip, roster: [] },
                        actingBy,
                      );
                      setSaveError(null);
                      setConfirmError(null);
                      setOpenKey(key);
                    }}
                  />
                </>
              )}
            </>
          )}

          {tab === 'admin' && (
            <>
              {!isAdmin ? (
                <AdminUnlock onUnlock={() => setIsAdmin(true)} />
              ) : (
                <div className="space-y-3.5">
                  <section className="rounded-2xl border border-sky-300 bg-sky-50/70 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold uppercase tracking-widest text-sky-800">Square Connection</p>
                        <p className="mt-0.5 text-xs text-black/50">
                          Calypso AM Snorkel only. Read-only connection, diagnostics and location check.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowSquareConnection((open) => !open)}
                        aria-expanded={showSquareConnection}
                        className="min-h-11 shrink-0 rounded-xl bg-sky-600 px-4 text-xs font-bold uppercase tracking-wider text-white transition-colors hover:bg-sky-700 active:bg-sky-800"
                      >
                        {showSquareConnection ? 'Hide Square Connection' : 'Open Square Connection'}
                      </button>
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-black/40">
                      Manager controls only. Square is read only here; commission processing stays off until the connection
                      and the Calypso location are verified.
                    </p>
                  </section>

                  {showSquareConnection && <SquareConnectionPanel />}

                  <CommissionAdminPanel
                    mappings={state.mappings}
                    catalog={state.catalog}
                    catalogLoading={state.catalogLoading}
                    catalogError={state.catalogError}
                    unassignedNotice={state.unassignedNotice}
                    squareDiagnostics={null}
                    onLoadCatalog={() => void state.loadCatalog()}
                    onClassify={state.classifyItem}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>
      </>
    </FrogoLibraryTheme>
  );
}
