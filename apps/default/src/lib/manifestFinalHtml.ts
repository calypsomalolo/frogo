import { BOATS } from '@/stores/logbookStore';
import { TRIP_LABELS, isStayOnboardTrip, type ManifestCheckIn, type ManifestParty } from './manifestCheckins';
import { TAB_CATEGORIES, type TabSnapshot } from './manifestTabs';
import type { ManifestCaptainLog } from './manifestCaptainLog';

export interface ManifestReportSource {
  checkIn: ManifestCheckIn;
  parties: ManifestParty[];
  tabs: Record<string, TabSnapshot>;
  captain: string;
  captainLookupFailed: boolean;
  captainsLog: ManifestCaptainLog;
  sessionName: string;
  notes: Record<string, string[]>;
}
export interface ManifestArchiveMeta {
  version: 1;
  finalizedAt: string;
  finalizedBy: string;
  fileName: string;
  checkInKey: string;
}

function esc(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function multiline(value: unknown): string { return esc(value).replace(/\r?\n/g, '<br>'); }
export function manifestHawaiiStamp(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.toLocaleString('en-US', { timeZone: 'Pacific/Honolulu', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })} HST`;
}
function tripDate(date: string): string {
  const parsed = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? date : parsed.toLocaleDateString('en-US', { timeZone: 'Pacific/Honolulu', year: 'numeric', month: 'long', day: 'numeric' });
}
function table(headers: string[], data: unknown[][]): string {
  if (!data.length) return '<p>No records saved.</p>';
  return `<div class="table-wrap"><table class="grid"><thead><tr>${headers.map((header) => `<th scope="col">${esc(header)}</th>`).join('')}</tr></thead><tbody>${data.map((row) => `<tr>${row.map((cell) => `<td>${multiline(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function section(title: string, body: string): string { return body ? `<section><h2>${esc(title)}</h2>${body}</section>` : ''; }
function pairs(data: Array<[string, unknown]>): string { return table(['Detail', 'Recorded value'], data.filter(([, value]) => value !== '' && value != null)); }
function booked(party: ManifestParty): number { return party.bookedCount || party.adjustment?.bookedCount || party.passengerCount; }
function number(party: ManifestParty): string { return party.partyNumber > 0 ? String(party.partyNumber) : 'Unnumbered group'; }
function countAt(party: ManifestParty, key: string): number {
  if (party.noShow || party.passengerCount === 0) return 0;
  return Math.max(0, Math.min(party.passengerCount, party.destinationCheckIns[key]?.returned ?? 0));
}
function noShowDetail(party: ManifestParty): string {
  if (party.noShow) return [party.noShow.outcome, party.noShow.otherReason, manifestHawaiiStamp(party.noShow.recordedAt), party.noShow.recordedBy ? `Recorded by ${party.noShow.recordedBy}` : ''].filter(Boolean).join('\n');
  if (booked(party) > party.passengerCount) return `${booked(party) - party.passengerCount} not attending per size adjustment${party.adjustment?.nonAttendingNames.length ? `\n${party.adjustment.nonAttendingNames.join(', ')}` : ''}`;
  return 'None recorded';
}

/** Use saved stage keys to preserve timestamps, but omit stops never used on this trip. */
export function manifestReportStages(checkIn: ManifestCheckIn, parties: ManifestParty[]): Array<{ key: string; label: string }> {
  const malolo = checkIn.boatId === 'malolo' && checkIn.tripKey !== 'charter';
  const boatKey = checkIn.destinations.includes('Boat Check-In') ? 'Boat Check-In' : checkIn.destinations.includes('Boarding') ? 'Boarding' : checkIn.destinations[malolo && checkIn.destinations[0] === 'Shop Check-In' ? 1 : 0] || 'Boat Check-In';
  const stages = malolo ? [{ key: 'Shop Check-In', label: 'Shop Check-In' }, { key: boatKey, label: 'Boat Check-In' }] : [{ key: boatKey, label: 'Boat Check-In' }];
  if (isStayOnboardTrip(checkIn.boatId, checkIn.tripKey)) return stages;
  const first = checkIn.destinations[0] === 'Shop Check-In' ? 2 : 1;
  checkIn.destinations.slice(first).forEach((key, index) => {
    const used = Boolean(checkIn.destinationCompletion[key]) || parties.some((party) => Boolean(party.destinationCheckIns[key]?.checkedInAt) && (party.destinationCheckIns[key]?.returned ?? 0) > 0);
    if (!used) return;
    const named = key.replace(/^Snorkel (?:Destination|Stop) \d+\s*[·:]/i, '').trim();
    const location = /destination pending/i.test(named) ? 'Location not recorded' : named;
    stages.push({ key, label: `Destination ${index + 1} - ${location}` });
  });
  return stages;
}
export function manifestReportFileName(checkIn: ManifestCheckIn): string {
  return `Manifest_${checkIn.boatId}_${checkIn.tripDate}_${checkIn.checkInKey.slice(0, 8)}_FINAL.html`.replace(/[^a-zA-Z0-9._-]/g, '_');
}

// Same standalone document/table/print pattern as the Incident Report final HTML.
const DOCUMENT_STYLES = `
@page { size: Letter; margin: 0.6in; }
:root { color-scheme: light; }
* { box-sizing: border-box; }
html, body { background: #fff; color: #000; margin: 0; }
body { font: 14px/1.55 Arial, Helvetica, sans-serif; padding: 24px; }
main { max-width: 1080px; margin: 0 auto; }
header { border-bottom: 3px solid #000; padding-bottom: 20px; margin-bottom: 24px; }
.brand { font-size: 12px; font-weight: 700; letter-spacing: 2px; }
h1 { font: 700 30px/1.15 Georgia, serif; margin: 12px 0; }
h2 { font-size: 18px; margin: 28px 0 12px; border-bottom: 1px solid #000; padding-bottom: 8px; }
h3 { font-size: 15px; margin: 20px 0 8px; }
p { margin: 8px 0; }
.summary { border: 2px solid #000; padding: 16px; }
.metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; margin: 16px 0; }
.metric strong { display: block; font-size: 28px; font-variant-numeric: tabular-nums; }
.metric span { display: block; font-size: 12px; font-weight: 700; }
.table-wrap { width: 100%; overflow-x: auto; }
table.grid { width: 100%; border-collapse: collapse; font-size: 12px; margin: 8px 0; }
table.grid th, table.grid td { border: 1px solid #bbb; text-align: left; vertical-align: top; padding: 9px; overflow-wrap: anywhere; }
table.grid th { color: #000; background: #f3f3f3; font-weight: 700; }
table.grid tr { break-inside: avoid; }
thead { display: table-header-group; }
.caption, footer { font-size: 11px; }
footer { border-top: 1px solid #000; padding-top: 12px; margin-top: 32px; }
h2, h3 { break-after: avoid; }
@media (max-width: 600px) { body { padding: 16px; } h1 { font-size: 25px; } .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); } table.grid { font-size: 11px; } table.grid th, table.grid td { padding: 6px; } }
@media print { body { padding: 0; font-size: 11px; } main { max-width: none; } .table-wrap { overflow: visible; } table.grid { font-size: 9px; table-layout: fixed; } table.grid th, table.grid td { padding: 5px; } .summary { break-inside: avoid; } }
`;

function captainLogSections(log: ManifestCaptainLog): string {
  const notice = `<p>${esc(log.message)}</p>`;
  const provenance = log.provenance.map(([label, value]): [string, string] => [label, label === 'Source last saved' && value !== 'Not recorded' ? manifestHawaiiStamp(value) || value : value]);
  const operating = notice + (log.available ? pairs([...provenance, ...log.operations]) + '<p class="caption">Copied from the original Captain\'s Daily Log when preparing this report. The original log is not modified. Captain\'s Log PAX and Manifest counts are retained separately. Day-level notes and conditions are not asserted to belong only to this trip.</p>' : '');
  const weather = log.weather.length ? pairs(log.weather) + '<p class="caption">Conditions and units are preserved as recorded. No speed, visibility, or direction was inferred. Destination conditions are scoped to the matching trip; day-level conditions are labeled separately.</p>' : '<p>Weather and ocean conditions unavailable: no applicable conditions could be read from the Captain\'s Log.</p>';
  const destinations = log.destinations.length ? log.destinations.map((stop, index) => `<h3>DESTINATION ${index + 1}</h3>${pairs(stop.details)}`).join('') : '<p>Destination information unavailable: no visited destinations were recorded in the applicable Captain\'s Log trip fields.</p>';
  return section('CAPTAIN\'S LOG / OPERATING CONDITIONS', operating) + section('WEATHER & OCEAN CONDITIONS', weather) + section('DESTINATION INFORMATION', destinations);
}

export function buildFinalManifestHtml(source: ManifestReportSource, meta: ManifestArchiveMeta, preview = false): string {
  const { checkIn, parties, tabs, captain, notes } = source;
  const vessel = BOATS.find((boat) => boat.id === checkIn.boatId)?.name ?? checkIn.boatId;
  const transferredParties = checkIn.boatId === 'malolo' ? parties.filter((party) => party.transferredToCalypso === true) : [];
  const operationalParties = parties.filter((party) => !transferredParties.includes(party));
  const transferredPassengers = transferredParties.reduce((sum, party) => sum + party.passengerCount, 0);
  const stages = manifestReportStages(checkIn, parties);
  const boatStage = stages.find((stage) => stage.label === 'Boat Check-In')?.key ?? 'Boarding';
  const lastStage = stages[stages.length - 1]?.key ?? boatStage;
  const totalBooked = parties.reduce((sum, party) => sum + booked(party), 0);
  const totalAboard = operationalParties.reduce((sum, party) => sum + countAt(party, boatStage), 0);
  const totalAdjusted = operationalParties.reduce((sum, party) => sum + (party.noShow ? 0 : party.passengerCount), 0);
  const fullNoShows = operationalParties.filter((party) => party.noShow).reduce((sum, party) => sum + booked(party), 0);
  const partialAbsences = operationalParties.filter((party) => !party.noShow).reduce((sum, party) => sum + Math.max(0, booked(party) - party.passengerCount), 0);
  const totalNoShows = fullNoShows;
  const tabEntries = operationalParties.map((party) => ({ party, tab: tabs[party.nodeId ?? ''] }));
  const opened = tabEntries.filter(({ tab }) => tab?.opened).length;
  const unpaid = tabEntries.filter(({ tab }) => tab?.opened && !tab.paid).length;
  const exceptions: unknown[][] = [];
  if (source.captainLookupFailed) exceptions.push(['Captain\'s Log', source.captainsLog.message]);
  if (parties.length !== checkIn.totalParties) exceptions.push(['Roster count', `Saved session lists ${checkIn.totalParties} parties; ${parties.length} saved party records were available.`]);
  if (totalAboard !== totalAdjusted) exceptions.push(['Boarding count', `${totalAboard} confirmed aboard, ${totalAdjusted} expected after adjustments. Review check-in history for gaps.`]);
  if (unpaid) exceptions.push(['Guest Tabs', `${unpaid} opened tab(s) were not marked paid ${preview ? 'in this preview' : 'when this report was finalized'}. No payment status was inferred.`]);
  if (checkIn.destinationPlan === 'one_destination' && stages.filter((stage) => stage.label.startsWith('Destination')).length > 1) exceptions.push(['Destination plan', 'The saved plan says one destination, but check-in records exist for an additional destination. Those records are preserved in the history.']);
  for (const note of notes.session ?? []) exceptions.push(['Manifest note', note]);
  for (const party of parties) {
    const label = `Party ${number(party)} - ${party.partyName}`;
    if (transferredParties.includes(party)) {
      exceptions.push([label, `Transferred to Calypso · ${party.passengerCount} ${party.passengerCount === 1 ? 'passenger' : 'passengers'}`]);
      continue;
    }
    if (party.adjustment) exceptions.push([label, `Party size: ${party.adjustment.bookedCount} booked → ${party.adjustment.attendingCount} attending\n${manifestHawaiiStamp(party.adjustment.adjustedAt)}${party.adjustment.adjustedBy ? ` by ${party.adjustment.adjustedBy}` : ''}${party.adjustment.nonAttendingNames.length ? `\nNot attending: ${party.adjustment.nonAttendingNames.join(', ')}` : ''}`]);
    if (party.noShow) exceptions.push([label, `No-show\n${noShowDetail(party)}`]);
    for (const note of notes[party.nodeId ?? ''] ?? []) exceptions.push([label, note]);
    for (const stage of stages) {
      const record = party.destinationCheckIns[stage.key];
      if (stage.key === 'Shop Check-In' && party.maloloShopStatus === 'no_show') { exceptions.push([label, 'Shop no-show recorded. Boat attendance is recorded separately.']); continue; }
      if (!party.noShow && party.passengerCount > 0 && (record?.returned ?? 0) < party.passengerCount) exceptions.push([label, `${stage.label}: ${record?.returned ?? 0} of ${party.passengerCount} checked in.`]);
    }
  }
  for (const change of checkIn.groupChanges) exceptions.push(['Group change', `${change.detail}\n${manifestHawaiiStamp(change.at)}${change.by ? ` by ${change.by}` : ''}`]);
  const summary = `<div class="summary"><h2 style="margin-top:0">Trip Summary</h2><p><strong>${esc(vessel)} · ${esc(TRIP_LABELS[checkIn.tripKey])} · ${esc(tripDate(checkIn.tripDate))}</strong></p><div class="metrics">${[['Booked passengers', totalBooked], ['Confirmed aboard', totalAboard], ['Recorded no-shows', totalNoShows], ['Final adjusted count', totalAdjusted]].map(([label, value]) => `<div class="metric"><strong>${esc(value)}</strong><span>${esc(label)}</span></div>`).join('')}</div><p>${parties.length} parties. ${stages.length} recorded check-in stages. ${opened} Guest Tabs opened; ${tabEntries.filter(({ tab }) => tab?.paid).length} paid; ${unpaid} not marked paid.</p><p>${fullNoShows} passengers in recorded no-show parties; ${partialAbsences} additional passengers not attending per size adjustments.</p><p>Final-stage confirmed aboard: ${parties.reduce((sum, party) => sum + countAt(party, lastStage), 0)}. Crew count: ${checkIn.crewCount}.</p><p class="caption">${preview ? 'Historical preview only. No final HTML archive has been saved for this session.' : `Finalized ${esc(manifestHawaiiStamp(meta.finalizedAt))}${meta.finalizedBy ? ` by ${esc(meta.finalizedBy)}` : ''}. Frozen historical record; viewing does not update the session.`}</p></div>`;
  const transferSection = transferredParties.length > 0
    ? section('Transferred to Calypso', `<p>Transferred to Calypso: ${transferredParties.length} ${transferredParties.length === 1 ? 'party' : 'parties'} / ${transferredPassengers} ${transferredPassengers === 1 ? 'passenger' : 'passengers'}.</p>${table(['Party', 'Passengers'], transferredParties.map((party) => [`Party ${number(party)} - ${party.partyName}`, party.passengerCount]))}`)
    : '';
  const info = pairs([
    ['Vessel', vessel], ['Trip type', TRIP_LABELS[checkIn.tripKey]], ['Trip date', tripDate(checkIn.tripDate)],
    ['Manifest / session name', source.sessionName], ['Captain', captain || 'Not recorded'],
    ['Total booked passengers', totalBooked], ['Total passengers actually aboard', totalAboard],
    ['Total no-shows', totalNoShows], ['Additional not attending per size adjustment', partialAbsences], ['Final adjusted passenger count', totalAdjusted],
    ['Crew count', checkIn.crewCount], ['Check-in completed', manifestHawaiiStamp(checkIn.completedAt)],
    ['Session started', manifestHawaiiStamp(checkIn.createdAt)], ['Started by', checkIn.startedBy],
    ['Manifest sources', checkIn.sourceFiles.map((file) => `${file.fileName}${file.bookingBoat ? ` (${file.bookingBoat})` : ''}`).join('\n') || checkIn.sourceFileName],
    ['Destination plan', checkIn.destinationPlan === 'one_destination' ? 'One snorkel destination' : checkIn.destinationPlan === 'two_destinations' ? 'Two snorkel destinations' : 'Recorded stages shown below'],
  ]);
  const partyRows = parties.map((party) => [number(party), `${party.partyName}${party.passengerNames.length ? `\n${party.passengerNames.map((person) => person.fullName).join(', ')}` : ''}`, booked(party), party.adjustment || booked(party) !== party.passengerCount ? party.passengerCount : 'Unchanged', countAt(party, lastStage), party.noShow ? 'No-show' : party.passengerCount === 0 ? 'Not attending' : stages.every((stage) => (stage.key === 'Shop Check-In' && party.maloloShopStatus === 'no_show') || (party.destinationCheckIns[stage.key]?.returned ?? 0) >= party.passengerCount) ? 'All stages confirmed' : 'See history / exceptions', noShowDetail(party), (notes[party.nodeId ?? ''] ?? []).join('\n') || 'None recorded']);
  const history = stages.map((stage) => `<h3>${esc(stage.label)}</h3><p class="caption">${checkIn.destinationCompletion[stage.key] ? `Stage completed ${esc(manifestHawaiiStamp(checkIn.destinationCompletion[stage.key].completedAt))}` : 'Stage completion not recorded.'}</p>${table(['Party', 'Party name', 'Count checked in', 'Status', 'Check-in time (Hawaii)', 'Crew'], parties.map((party) => { const record = party.destinationCheckIns[stage.key]; const checked = Boolean(record && party.passengerCount > 0 && record.returned >= party.passengerCount); return [number(party), party.partyName, record ? `${record.returned} / ${party.passengerCount}` : `0 / ${party.passengerCount}`, stage.key === 'Shop Check-In' && party.maloloShopStatus === 'no_show' ? 'Shop no-show; boat attendance recorded separately' : checked ? 'Checked in' : party.noShow ? 'No-show' : party.passengerCount === 0 ? 'Not attending' : 'Not recorded / incomplete', record?.checkedInAt ? manifestHawaiiStamp(record.checkedInAt) : 'Not recorded', record?.checkedInBy || 'Not recorded']; }))}`).join('');
  const guestTabs = tabEntries.map(({ party, tab }) => {
    const noPurchases = Boolean(tab?.closed && !tab.paid && tab.items.length === 0);
    const status = noPurchases ? 'Closed — No Purchases' : !tab?.opened ? 'No tab opened' : tab.paid ? 'Closed / paid' : tab.closed ? 'Closed / unpaid' : 'Open / unpaid';
    const items = tab?.items.length ? table(['Category', 'Item / custom description', 'Quantity'], tab.items.map((item) => [TAB_CATEGORIES[item.category] || 'Other', item.name, item.quantity])) : '<p>No items recorded.</p>';
    return `<h3>Party ${esc(number(party))} - ${esc(party.partyName)}</h3>${pairs([['Tab opened', tab?.opened ? 'Yes' : 'No'], ['Final tab status', status], ['Closed', tab?.closed ? 'Yes' : 'No'], ['Closed at (Hawaii)', tab?.closed ? manifestHawaiiStamp(tab.closedAt) : ''], ['Paid', tab?.paid ? 'Yes' : 'No'], ['Paid at', tab?.paid ? manifestHawaiiStamp(tab.paidAt) : ''], ['Paid by', tab?.paid ? tab.paidBy : '']])}${items}`;
  }).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; base-uri 'none'; form-action 'none'"><title>${esc(vessel)} - Completed Manifest - ${esc(checkIn.tripDate)}</title><style>${DOCUMENT_STYLES}</style></head><body><main><header><div class="brand">FROGos · MANIFEST LIBRARY</div><h1>${preview ? 'Manifest Historical Preview' : 'Completed Manifest Report'}</h1><p>${esc(source.sessionName)}</p></header>${summary}${transferSection}${section('Trip Information', info)}${captainLogSections(source.captainsLog)}${section('Party Information', table(['Party', 'Primary guest / party name', 'Original size', 'Adjusted size', 'Final aboard', 'Check-in status', 'No-show / reason', 'Crew notes'], partyRows) + '<p class="caption">Original sizes use saved booked counts when available, otherwise the saved party size. Final aboard counts use the last recorded check-in stage, excluding recorded no-shows.</p>')}${section('Check-In History', history)}${section('Onboard Guest Tabs', guestTabs)}${section('Notes / Exceptions', exceptions.length ? table(['Record', 'Recorded notes / exceptions'], exceptions) : '<p>No notes or exceptions recorded.</p>')}${section('Reviewed Charter Passengers', checkIn.reviewedPassengers.length ? table(['Passenger'], checkIn.reviewedPassengers.map((person) => [person.fullName])) : '')}<footer>All timestamps are Hawaii Standard Time (Pacific/Honolulu). Guest Tab item prices are intentionally excluded. ${preview ? 'Preview is not a finalized archive.' : 'Final HTML saved in the Manifest Library.'}</footer></main></body></html>`;
}
