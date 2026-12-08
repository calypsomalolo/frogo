/**
 * Commission report detail — the seven numbered sections for one boat, one trip,
 * one day.
 *
 * The crew roster (section 1) must be confirmed before the commission
 * calculation and everything after it opens — a report that was already
 * approved before this confirmation step existed stays fully visible.
 *
 * No financial figure is invented here. Until the protected Square connection is
 * complete the sales section shows the pending message and the calculation shows
 * zeroes derived from zero sales, clearly labelled as awaiting Square.
 */

import * as React from 'react';
import {
  ROSTER_REQUIRED_MESSAGE,
  SQUARE_PENDING_MESSAGE,
  buildPayoutLines,
  calculateCommission,
  eligibleMembers,
  findCaptain,
  formatMoney,
  type CommissionReport,
} from '@/lib/commissionCore';
import { Notice, PrimaryButton, SectionCard, StatTile, StatusPill } from './CommissionUi';
import { SquareReportImportButton } from './SquareReportImportButton';

interface Props {
  report: CommissionReport;
  isAdmin: boolean;
  canReviewCrew: boolean;
  squareConnected: boolean;
  squareImportBusy: boolean;
  squareImportMessage: string | null;
  onBack: () => void;
  onToggleEligible: (employeeKey: string, eligible: boolean) => void;
  onAddCrew: (name: string, positionTitle: string, employeeId: string, reason: string) => string | null;
  onRemoveCrew: (employeeKey: string, reason: string) => void;
  onAutoFillAgain: () => void;
  onConfirmCrew: () => void;
  onUnlockCrew: (reason: string) => void;
  confirming: boolean;
  confirmError: string | null;
  onImportSquare: () => void;
  onSaveDraft: () => void;
  onApprove: () => void;
  saving: boolean;
  saveError: string | null;
}

function formatDateLabel(date: string): string {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatTimestamp(iso: string): string {
  if (iso.trim().length === 0) return 'Not saved yet';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Pacific/Honolulu',
    timeZoneName: 'short',
  });
}

export function CommissionReportDetail({
  report,
  isAdmin,
  canReviewCrew,
  squareConnected,
  squareImportBusy,
  squareImportMessage,
  onBack,
  onToggleEligible,
  onAddCrew,
  onRemoveCrew,
  onAutoFillAgain,
  onConfirmCrew,
  onUnlockCrew,
  confirming,
  confirmError,
  onImportSquare,
  onSaveDraft,
  onApprove,
  saving,
  saveError,
}: Props) {
  const calculation = calculateCommission(report.roster, report.sales);
  const payouts = buildPayoutLines(report.roster, calculation);
  const captain = findCaptain(report.roster);
  const eligible = eligibleMembers(report.roster);
  const salesPending = report.sales.source === 'pending';
  const isApproved = report.status === 'Approved';
  const hasAudit = report.audit.length > 0;
  const locked = report.crewConfirmed;
  /* Sections 2+ (sales, calculation, payouts, audit, save/approve) only open
     once the crew roster has been confirmed — or for a report that was
     already approved before this confirmation step existed. */
  const calculationUnlocked = locked || isApproved;

  const [newName, setNewName] = React.useState('');
  const [newPosition, setNewPosition] = React.useState('');
  const [newEmployeeId, setNewEmployeeId] = React.useState('');
  const [addError, setAddError] = React.useState<string | null>(null);
  const [pendingRemoveKey, setPendingRemoveKey] = React.useState<string | null>(null);
  const [removeReason, setRemoveReason] = React.useState('');
  const [unlocking, setUnlocking] = React.useState(false);
  const [unlockReason, setUnlockReason] = React.useState('');
  const [reviewing, setReviewing] = React.useState(false);

  function handleAdd() {
    if (newName.trim().length === 0) return;
    const reason = window.prompt(`Why is ${newName.trim()} being added to this roster?`, '') ?? '';
    const error = onAddCrew(newName, newPosition, newEmployeeId, reason);
    if (error != null) {
      setAddError(error);
      return;
    }
    setAddError(null);
    setNewName('');
    setNewPosition('');
    setNewEmployeeId('');
  }

  function confirmRemove(employeeKey: string) {
    setPendingRemoveKey(employeeKey);
    setRemoveReason('');
  }

  function submitRemove() {
    if (pendingRemoveKey == null) return;
    onRemoveCrew(pendingRemoveKey, removeReason);
    setPendingRemoveKey(null);
    setRemoveReason('');
  }

  function submitUnlock() {
    onUnlockCrew(unlockReason);
    setUnlocking(false);
    setUnlockReason('');
  }

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-black/20 bg-white px-3 text-xs font-bold text-black hover:bg-black/5"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="15 18 9 12 15 6" />
          </svg>
          Back to trips
        </button>
        <StatusPill
          status={
            isApproved
              ? 'Approved'
              : calculation.rosterRequired
                ? 'Crew Roster Required'
                : locked
                  ? 'Crew Confirmed'
                  : 'Draft'
          }
        />
      </div>

      {locked && (
        <Notice tone="ok">
          Crew confirmed for {report.boat} — {report.trip}.{' '}
          {report.confirmedBy.trim().length > 0 && `Confirmed by ${report.confirmedBy}.`}
        </Notice>
      )}

      <div className="rounded-2xl border border-black/20 bg-white p-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          <div className="flex items-center gap-1.5">
            <span
              className={`h-2 w-2 rounded-full ${squareConnected ? 'bg-emerald-500' : 'bg-slate-300'}`}
              aria-hidden="true"
            />
            <span className="font-semibold text-black/70">
              {squareConnected ? 'Square connected' : 'Square not connected'}
            </span>
          </div>
          <span className="text-black/40">
            Last synchronization:{' '}
            <span className="font-semibold tabular-nums text-black/60">
              {report.lastSyncAt.trim().length > 0 ? formatTimestamp(report.lastSyncAt) : 'Never synced'}
            </span>
          </span>
        </div>
      </div>

      <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4">
        <h2 className="text-lg font-bold leading-tight text-emerald-900">
          {report.boat} · {report.trip}
        </h2>
        <p className="mt-1 text-xs text-emerald-700/60">{formatDateLabel(report.date)}</p>
        <p className="mt-2 text-xs text-emerald-700/50">
          Captain: <span className="font-semibold text-emerald-800">{captain?.employeeName ?? 'Not assigned'}</span>
          {' · '}
          Eligible staff: <span className="font-semibold tabular-nums text-emerald-800">{eligible.length}</span>
        </p>
      </div>

      {/* 1 — Roster */}
      <SectionCard
        step={1}
        title="Captain and crew roster"
        subtitle={
          locked
            ? 'Confirmed roster for this date, boat and trip.'
            : 'Auto-filled from the Homebase schedule for this date, boat and trip. Review, then confirm.'
        }
      >
        {report.roster.length === 0 ? (
          <Notice tone="warn">{ROSTER_REQUIRED_MESSAGE} No published Homebase assignments were found for this trip.</Notice>
        ) : (
          <ul className="space-y-2">
            {report.roster.map((member) => {
              const canToggle = canReviewCrew && !isApproved && !locked;
              return (
                <li
                  key={member.employeeKey}
                  className="flex items-center justify-between gap-3 rounded-xl border border-black/20 bg-white px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-black">{member.employeeName}</p>
                    <p className="truncate text-[11px] text-black/50">
                      {member.positionTitle}
                      {member.employeeId.trim().length > 0 && <span className="text-black/35"> · ID {member.employeeId}</span>}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {member.isCaptain && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700 ring-1 ring-emerald-300">
                          Captain
                        </span>
                      )}
                      {member.isTrainee && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 ring-1 ring-amber-300">
                          Trainee
                        </span>
                      )}
                      {member.manual && (
                        <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sky-700 ring-1 ring-sky-300">
                          Added by admin
                        </span>
                      )}
                      {member.overridden && (
                        <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-black/60 ring-1 ring-black/20">
                          Eligibility changed
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <label className="flex min-h-11 items-center gap-2 text-[11px] font-semibold text-black/60">
                      <input
                        type="checkbox"
                        checked={member.eligible}
                        disabled={!canToggle}
                        onChange={(event) => onToggleEligible(member.employeeKey, event.target.checked)}
                        className="h-4 w-4 accent-emerald-600"
                        aria-label={`Include ${member.employeeName} in the commission split`}
                      />
                      In split
                    </label>
                    {member.manual && canToggle && (
                      <button
                        type="button"
                        onClick={() => confirmRemove(member.employeeKey)}
                        aria-label={`Remove ${member.employeeName}`}
                        className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-black/40 hover:text-red-600"
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                          <line x1="18" y1="6" x2="6" y2="18" />
                          <line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {isAdmin && !isApproved && !locked && (
          <div className="mt-3 rounded-xl border border-black/20 bg-black/5 p-3">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-black/45">
              Correct the roster before confirming
            </p>
            <div className="space-y-2">
              <div>
                <label htmlFor="crew-name" className="mb-1 block text-[11px] font-semibold text-black/60">
                  Crew member name
                </label>
                <input
                  id="crew-name"
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  autoComplete="off"
                  className="w-full rounded-lg border border-black/20 bg-white px-3 py-2 text-sm text-black placeholder:text-black/30"
                  placeholder="Full name"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="crew-position" className="mb-1 block text-[11px] font-semibold text-black/60">
                    Position
                  </label>
                  <input
                    id="crew-position"
                    value={newPosition}
                    onChange={(event) => setNewPosition(event.target.value)}
                    autoComplete="off"
                    className="w-full rounded-lg border border-black/20 bg-white px-3 py-2 text-sm text-black placeholder:text-black/30"
                    placeholder="Deckhand"
                  />
                </div>
                <div>
                  <label htmlFor="crew-id" className="mb-1 block text-[11px] font-semibold text-black/60">
                    Employee ID
                  </label>
                  <input
                    id="crew-id"
                    value={newEmployeeId}
                    onChange={(event) => setNewEmployeeId(event.target.value)}
                    autoComplete="off"
                    inputMode="text"
                    className="w-full rounded-lg border border-black/20 bg-white px-3 py-2 text-sm text-black placeholder:text-black/30"
                    placeholder="Optional"
                  />
                </div>
              </div>
              {addError != null && <Notice tone="error">{addError}</Notice>}
              <PrimaryButton variant="outline" onClick={handleAdd} disabled={newName.trim().length === 0}>
                Add crew member
              </PrimaryButton>
            </div>
          </div>
        )}

        {pendingRemoveKey != null && (
          <div className="mt-3 rounded-xl border border-red-300 bg-red-50 p-3">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-red-700">
              Remove this crew member from the roster?
            </p>
            <input
              value={removeReason}
              onChange={(event) => setRemoveReason(event.target.value)}
              autoComplete="off"
              placeholder="Reason (optional)"
              className="mb-2 w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm text-black placeholder:text-black/30"
            />
            <div className="flex gap-2">
              <div className="flex-1">
                <PrimaryButton variant="outline" onClick={() => setPendingRemoveKey(null)}>
                  Cancel
                </PrimaryButton>
              </div>
              <div className="flex-1">
                <PrimaryButton onClick={submitRemove}>Remove</PrimaryButton>
              </div>
            </div>
          </div>
        )}

        {!isApproved && (
          <div className="mt-3.5 space-y-2 border-t border-black/10 pt-3.5">
            {confirmError != null && <Notice tone="error">{confirmError}</Notice>}
            {!locked ? (
              <>
                <PrimaryButton variant="outline" onClick={onAutoFillAgain}>
                  Auto-Fill Crew Again From Homebase
                </PrimaryButton>
                <PrimaryButton onClick={onConfirmCrew} busy={confirming} disabled={report.roster.length === 0}>
                  Confirm Crew Roster
                </PrimaryButton>
                <p className="text-[11px] text-black/45">
                  Confirming the roster unlocks the commission calculation below.
                </p>
              </>
            ) : (
              isAdmin &&
              (unlocking ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-amber-800">
                    Why does this roster need correction?
                  </p>
                  <input
                    value={unlockReason}
                    onChange={(event) => setUnlockReason(event.target.value)}
                    autoComplete="off"
                    placeholder="Reason"
                    className="mb-2 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-black placeholder:text-black/30"
                  />
                  <div className="flex gap-2">
                    <div className="flex-1">
                      <PrimaryButton variant="outline" onClick={() => setUnlocking(false)}>
                        Cancel
                      </PrimaryButton>
                    </div>
                    <div className="flex-1">
                      <PrimaryButton onClick={submitUnlock}>Unlock</PrimaryButton>
                    </div>
                  </div>
                </div>
              ) : (
                <PrimaryButton variant="outline" onClick={() => setUnlocking(true)}>
                  Unlock Roster For Corrections
                </PrimaryButton>
              ))
            )}
          </div>
        )}
      </SectionCard>

      {!calculationUnlocked && (
        <Notice tone="info">
          Confirm the crew roster above to open the commission calculation, payouts and approval steps.
        </Notice>
      )}

      {calculationUnlocked && (
        <>
          {/* 2 — Square sales */}
          <SectionCard
            step={2}
            title="Square sales"
            subtitle={salesPending ? 'Awaiting the secure Square connection.' : 'Read-only figures from Square.'}
            accent="sky"
          >
            {salesPending ? (
              <Notice tone="info">{SQUARE_PENDING_MESSAGE}</Notice>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <StatTile label="Retail total" value={formatMoney(calculation.retailTotal)} tone="sky" />
                  <StatTile label="Wetsuits total" value={formatMoney(calculation.wetsuitsTotal)} tone="sky" />
                  <StatTile label="Photo sales" value={formatMoney(calculation.photoTotal)} tone="amber" />
                  <StatTile label="Credit card tips" value={formatMoney(calculation.creditCardTips)} tone="positive" />
                </div>

                {report.lineItems.some((line) => line.commissionClass === 'Photo Sales') && (
                  <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-amber-800">
                      Photo sales itemized
                    </p>
                    <ul className="space-y-1.5">
                      {report.lineItems
                        .filter((line) => line.commissionClass === 'Photo Sales')
                        .map((line, index) => (
                          <li
                            key={`photo-${line.uid}-${index}`}
                            className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-white px-2.5 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-black/80">
                                {line.variationName.trim().length > 0
                                  ? `${line.name} — ${line.variationName}`
                                  : line.name}
                              </p>
                              <p className="text-[10px] text-black/40">qty {line.quantity}</p>
                            </div>
                            <p className="shrink-0 text-xs font-bold tabular-nums text-amber-700">
                              {formatMoney(line.net)}
                            </p>
                          </li>
                        ))}
                    </ul>
                    <p className="mt-2 text-right text-xs font-bold tabular-nums text-amber-800">
                      Photo revenue total: {formatMoney(calculation.photoTotal)}
                    </p>
                  </div>
                )}

                {report.financials != null && (
                  <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <StatTile label="Gross sales" value={formatMoney(report.financials.grossSales)} tone="muted" />
                    <StatTile label="Discounts" value={formatMoney(report.financials.discounts)} tone="muted" />
                    <StatTile label="Refunds" value={formatMoney(report.financials.refunds)} tone="muted" />
                    <StatTile label="Net sales" value={formatMoney(report.financials.netSales)} tone="muted" />
                    <StatTile label="Sales tax" value={formatMoney(report.financials.salesTax)} tone="muted" />
                  </div>
                )}

                {reviewing && (
                  <div className="mt-2.5 overflow-x-auto rounded-xl border border-black/20 bg-white">
                    {report.lineItems.length === 0 ? (
                      <p className="p-3 text-xs text-black/45">No itemized lines were recorded for this date.</p>
                    ) : (
                      <table className="w-full min-w-[560px] text-left text-xs">
                        <thead>
                          <tr className="border-b border-black/10 text-[10px] uppercase tracking-wider text-black/45">
                            <th className="px-2.5 py-2 font-semibold">Item</th>
                            <th className="px-2.5 py-2 text-right font-semibold">Qty</th>
                            <th className="px-2.5 py-2 text-right font-semibold">Gross</th>
                            <th className="px-2.5 py-2 text-right font-semibold">Discount</th>
                            <th className="px-2.5 py-2 text-right font-semibold">Refunds</th>
                            <th className="px-2.5 py-2 text-right font-semibold">Net</th>
                            <th className="px-2.5 py-2 text-right font-semibold">Tax</th>
                            <th className="px-2.5 py-2 text-right font-semibold">Class</th>
                          </tr>
                        </thead>
                        <tbody>
                          {report.lineItems.map((line, index) => (
                            <tr key={`${line.uid}-${index}`} className="border-b border-black/5">
                              <td className="max-w-[180px] px-2.5 py-2">
                                <p className="truncate font-semibold text-black/85">
                                  {line.variationName.trim().length > 0
                                    ? `${line.name} — ${line.variationName}`
                                    : line.name}
                                </p>
                              </td>
                              <td className="px-2.5 py-2 text-right tabular-nums text-black/70">{line.quantity}</td>
                              <td className="px-2.5 py-2 text-right tabular-nums text-black/70">{formatMoney(line.gross)}</td>
                              <td className="px-2.5 py-2 text-right tabular-nums text-black/70">{formatMoney(line.discount)}</td>
                              <td className="px-2.5 py-2 text-right tabular-nums text-black/70">{line.refunds == null ? 'Not recorded' : formatMoney(line.refunds)}</td>
                              <td className="px-2.5 py-2 text-right font-semibold tabular-nums text-black">{formatMoney(line.net)}</td>
                              <td className="px-2.5 py-2 text-right tabular-nums text-black/70">{line.salesTax == null ? 'Not recorded' : formatMoney(line.salesTax)}</td>
                              <td className="px-2.5 py-2 text-right text-[10px] text-black/50">{line.commissionClass}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </>
            )}

            {squareImportMessage != null && (
              <div role="status" aria-live="polite" className="mt-2">
                <Notice tone={squareImportBusy ? 'info' : 'warn'}>{squareImportMessage}</Notice>
              </div>
            )}

            <div className="mt-3 space-y-2">
              <SquareReportImportButton importing={squareImportBusy} disabled={isApproved || saving || confirming} onImport={onImportSquare} />
              <PrimaryButton
                variant="outline"
                onClick={() => setReviewing((current) => !current)}
                disabled={salesPending || report.lineItems.length === 0}
              >
                {reviewing ? 'Hide Itemized Sales' : 'Review Transactions'}
              </PrimaryButton>
              {!squareConnected && isAdmin && (
                <p className="mt-2 text-[11px] text-black/45">
                  This import checks the production connection directly when pressed.
                </p>
              )}
            </div>
          </SectionCard>

          {/* 3 — Calculation */}
          <SectionCard step={3} title="Commission calculation" subtitle="Retail 10 percent, wetsuits 50 percent, tips split evenly.">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <StatTile label="Retail commission pool (10%)" value={formatMoney(calculation.retailPool)} tone="positive" />
              <StatTile label="Wetsuit commission pool (50%)" value={formatMoney(calculation.wetsuitPool)} tone="positive" />
              <StatTile label="Total eligible staff" value={String(calculation.eligibleCount)} />
              <StatTile label="Credit card tips" value={formatMoney(calculation.creditCardTips)} />
            </div>

            {calculation.rosterRequired ? (
              <div className="mt-2.5">
                <Notice tone="warn">{ROSTER_REQUIRED_MESSAGE}</Notice>
              </div>
            ) : (
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <StatTile label="Commission per staff" value={formatMoney(calculation.commissionPerEligible)} tone="positive" />
                <StatTile label="Tip share per staff" value={formatMoney(calculation.tipSharePerEligible)} tone="positive" />
                <StatTile label="Total per staff" value={formatMoney(calculation.totalPerEligible)} tone="amber" />
              </div>
            )}
          </SectionCard>

          {/* 4 — Payouts */}
          <SectionCard step={4} title="Individual payout list" subtitle="Every eligible crew member, including the captain.">
            {payouts.length === 0 ? (
              <Notice tone="warn">{ROSTER_REQUIRED_MESSAGE}</Notice>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px] text-left text-xs">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wider text-black/45">
                      <th className="pb-2 pr-3 font-semibold">Crew member</th>
                      <th className="pb-2 pr-3 text-right font-semibold">Commission</th>
                      <th className="pb-2 pr-3 text-right font-semibold">Tip share</th>
                      <th className="pb-2 text-right font-semibold">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payouts.map((line) => (
                      <tr key={line.employeeKey} className="border-t border-black/10">
                        <td className="max-w-[160px] py-2.5 pr-3">
                          <p className="truncate font-semibold text-black">{line.employeeName}</p>
                          <p className="truncate text-[10px] text-black/45">{line.positionTitle}</p>
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-black/80">{formatMoney(line.commission)}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-black/80">{formatMoney(line.tipShare)}</td>
                        <td className="py-2.5 text-right font-bold tabular-nums text-emerald-700">{formatMoney(line.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          {/* 5 — Audit */}
          <SectionCard
            step={5}
            title="Square transaction audit"
            subtitle="Order, payment and refund IDs behind these totals."
            accent="slate"
          >
            {!hasAudit ? (
              <p className="text-xs text-black/45">
                {salesPending
                  ? 'Transaction details appear once Square sales data is loaded.'
                  : 'No Square transactions were recorded for this date.'}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {report.audit.map((entry, index) => (
                  <li
                    key={`${entry.squareId}-${index}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-black/20 bg-white px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-semibold text-black/85">{entry.label}</p>
                      <p className="truncate font-mono text-[10px] text-black/40">
                        {entry.kind} · {entry.squareId}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[11px] font-bold tabular-nums text-black">{formatMoney(entry.amount)}</p>
                      <p className="text-[10px] text-black/40">{entry.classification}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          {/* 6 and 7 — Save and approve */}
          <SectionCard step={6} title="Save and approve" subtitle={`Last updated ${formatTimestamp(report.lastUpdated)}`}>
            {saveError != null && (
              <div className="mb-2.5">
                <Notice tone="error">{saveError}</Notice>
              </div>
            )}
            <div className="space-y-2">
              <PrimaryButton variant="outline" onClick={onSaveDraft} busy={saving}>
                Save Draft
              </PrimaryButton>
              <PrimaryButton onClick={onApprove} busy={saving} disabled={calculation.rosterRequired || isApproved}>
                {isApproved ? 'Report approved' : 'Approve Commission Report'}
              </PrimaryButton>
            </div>
            {calculation.rosterRequired && (
              <p className="mt-2 text-[11px] text-black/45">
                A report cannot be approved until at least one eligible crew member is on the roster.
              </p>
            )}
            {report.lastUpdatedBy.trim().length > 0 && (
              <p className="mt-2 text-[11px] text-black/40">Last updated by {report.lastUpdatedBy}</p>
            )}
          </SectionCard>
        </>
      )}
    </div>
  );
}
