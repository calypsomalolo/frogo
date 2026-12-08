import * as React from 'react';
import { captainLogImportRoster, retrieveCommissionSquareImport } from '@/lib/commissionSquareImport';
import { loadSavedReports, saveCommissionReport } from '@/lib/commissionCloud';
import { calculateCommission, type CommissionReport } from '@/lib/commissionCore';

export function useCommissionSquareImport(reports: CommissionReport[], setReports: React.Dispatch<React.SetStateAction<CommissionReport[]>>) {
  const [squareImportBusy, setBusy] = React.useState(false);
  const [squareImportMessage, setMessage] = React.useState<string | null>(null);
  const [unassignedNotice, setUnassigned] = React.useState<Array<{ catalogObjectId: string; name: string; amount: number }>>([]);
  const active = React.useRef(false);
  const currentReports = React.useRef(reports);
  currentReports.current = reports;

  const importSquareReport = React.useCallback(async (reportKey: string, by: string, _manager: boolean) => {
    if (active.current) { setMessage('A Square import is already in progress.'); return; }
    active.current = true;
    setBusy(true);
    setMessage('Syncing Square Data…');
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('Square synchronization requires a live connection. Existing sales were preserved.');
      const selected = currentReports.current.find((report) => report.reportKey === reportKey);
      if (!selected) throw new Error('Select a commission report before synchronizing.');
      if (selected.status === 'Approved') throw new Error('Approved commission reports cannot be overwritten.');
      if (selected.boat.trim().toLowerCase() !== 'calypso' || selected.trip.trim().toLowerCase() !== 'am snorkel') throw new Error('The Calypso AM Snorkel Square location can only be imported into that trip report.');
      const result = await retrieveCommissionSquareImport(selected.date);
      if (!result.transactionCount) {
        setMessage(`Square returned no completed transactions for ${selected.date} in Pacific/Honolulu. Previous sales and the last successful synchronization time were not changed.`);
        return;
      }
      const stored = (await loadSavedReports()).get(reportKey);
      if (!stored?.nodeId) throw new Error('Save this report as a draft before importing Square transactions. No new report was created.');
      if (stored.status !== 'Draft') throw new Error('This report is no longer an editable draft. No sales were saved.');
      const latest = currentReports.current.find((report) => report.reportKey === reportKey);
      if (!latest || latest.status === 'Approved') throw new Error('The report is no longer an editable draft. No sales were saved.');
      if (JSON.stringify(latest) !== JSON.stringify(selected)) throw new Error('The report changed while Square was loading. No sales were saved; try again after finishing the edits.');
      if (stored.date !== selected.date || stored.boat !== selected.boat || stored.trip !== selected.trip) throw new Error('The saved draft does not match this trip. No sales were saved.');
      if (stored.lastUpdated !== selected.lastUpdated) throw new Error('The saved draft changed while Square was loading. Reload the report before importing.');
      const base = { ...latest, nodeId: stored.nodeId };
      let roster = await captainLogImportRoster(base);
      if (JSON.stringify(currentReports.current.find((report) => report.reportKey === reportKey)) !== JSON.stringify(latest)) throw new Error('The report changed while assignments were loading. No sales were saved; try again after finishing the edits.');
      if (base.crewConfirmed) {
        const assignmentSignature = (members: CommissionReport['roster']) => JSON.stringify(members.map((member) => ({ name: member.employeeName.trim().toLowerCase().replace(/[^a-z0-9]/g, ''), captain: member.isCaptain, eligible: member.eligible })).sort((a, b) => a.name.localeCompare(b.name)));
        if (assignmentSignature(roster) !== assignmentSignature(base.roster)) throw new Error("Captain's Log assignments differ from the confirmed crew. Unlock and review the crew before importing. No sales were saved.");
        roster = base.roster;
      }
      const calculation = calculateCommission(roster, result.sales);
      if (calculation.rosterRequired) throw new Error("No captain or crew is assigned in the Captain's Log. No sales were saved.");
      const syncAt = new Date().toISOString();
      const sales = { ...result.sales, lastSyncAt: syncAt };
      const next: CommissionReport = { ...base, roster, sales, lineItems: sales.lineItems, financials: sales.financials, audit: result.audit, lastSyncAt: syncAt, status: 'Draft', lastUpdatedBy: by };
      setMessage('Syncing Square Data… Saving transactions and employee payouts.');
      const saved = await saveCommissionReport(next, 'Draft', by);
      setReports((rows) => rows.map((row) => row.reportKey === reportKey ? { ...next, nodeId: saved.nodeId, lastUpdated: saved.lastUpdated } : row));
      setUnassigned(result.unassigned);
      const hst = new Date(syncAt).toLocaleString('en-US', { timeZone: 'Pacific/Honolulu', dateStyle: 'medium', timeStyle: 'short' });
      setMessage(`${result.transactionCount} transactions imported. Last successful synchronization: ${hst} HST.${result.unassigned.length ? ` ${result.unassigned.length} unclassified items are visible in Review Transactions but excluded from commission pools until classified.` : ''}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Square synchronization failed. No successful synchronization was recorded.');
    } finally {
      active.current = false;
      setBusy(false);
    }
  }, [setReports]);

  return { squareImportBusy, squareImportMessage, importSquareReport, unassignedNotice };
}
