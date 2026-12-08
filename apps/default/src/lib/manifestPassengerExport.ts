import type { ArchivedPassengerSummary, ArchivedTable, PassengerTripReference } from './manifestPassengerArchive';

export interface PassengerSummaryExportRecord {
  reference: PassengerTripReference;
  summary: ArchivedPassengerSummary | null;
  error: string;
}
export const PASSENGER_ATTENDANCE_NOTE = 'Matches are by recorded name, not a verified identity; people sharing a name may be different guests.';
export const PASSENGER_TAB_NOTE = 'Party-level Guest Tab records. Prices are not shown. Closed and paid status are reported separately, exactly as saved.';
export const PASSENGER_NOTES_NOTE = 'Party notes include recorded adjustments, no-shows and crew notes. Manifest notes and group changes are trip context, not necessarily individual passenger events.';
export const PASSENGER_CONDITIONS_NOTE = 'Missing values are marked Not recorded. Conditions and units are preserved as saved. Day-level conditions are not asserted to be measurements at each snorkel spot.';

function esc(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function lines(value: string): string { return esc(value).replace(/\r?\n/g, '<br>'); }
function paragraph(value: string): string { return `<p>${lines(value)}</p>`; }
function pairs(values: Array<[string, string]>): string {
  return `<dl>${values.map(([key, value]) => `<div><dt>${esc(key)}</dt><dd>${lines(value || 'Not recorded')}</dd></div>`).join('')}</dl>`;
}
function table(value: ArchivedTable, title: string, empty: string): string {
  if (!value.rows.length) return paragraph(empty);
  return `<div class="table-wrap"><table><caption>${esc(title)}</caption><thead><tr>${value.headers.map((header) => `<th scope="col">${esc(header)}</th>`).join('')}</tr></thead><tbody>${value.rows.map((row) => `<tr>${row.map((cell) => `<td>${lines(cell || 'Not recorded')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function section(title: string, body: string): string { return `<section><h3>${esc(title)}</h3>${body}</section>`; }
function trip(record: PassengerSummaryExportRecord): string {
  const { reference, summary } = record;
  if (!summary) throw new Error('One of the selected trips could not be read. Retry history or select a readable trip before exporting.');
  const { index, passenger } = reference;
  return `<article><header class="trip"><h2>${esc(index.dateLabel)} | ${esc(index.vessel)} | ${esc(index.tripType)}</h2>${paragraph(`Party ${passenger.partyNumber} | ${passenger.partyName}`)}${paragraph('Manifest information is read-only from the original completed HTML. Captain’s Log source and availability are identified below. All saved timestamps are Hawaii Standard Time.')}</header>
${paragraph(summary.identityNotice)}
${section('Passenger / Party Information', pairs(summary.passenger))}
${section('Trip Information', pairs(summary.trip))}
${section("CAPTAIN'S LOG / OPERATING CONDITIONS", paragraph(summary.conditionsNotice) + pairs(summary.operating))}
${section('SNORKEL DESTINATION CONDITIONS', (summary.destinations.length ? summary.destinations.map((stop) => `<h4>${esc(stop.title)}</h4>${pairs(stop.details)}`).join('') : paragraph(summary.destinationNotice)) + paragraph(PASSENGER_CONDITIONS_NOTE))}
${section('WEATHER & OCEAN CONDITIONS', (summary.weather.length ? pairs(summary.weather) : paragraph('No applicable weather/ocean conditions were recorded or available.')) + paragraph(summary.weatherNotice))}
${section('Check-In History', summary.checkIns.length ? summary.checkIns.map((stage) => `<h4>${esc(stage.stage)}</h4>${paragraph(stage.completion)}${table(stage.table, stage.stage, 'No check-in record could be associated with this passenger’s party in the archive.')}`).join('') : paragraph('No check-in stages were recorded in this archive.'))}
${section('Onboard Guest Tab', (summary.tab.length ? pairs(summary.tab) : paragraph('No Guest Tab record could be associated with this passenger’s party.')) + '<h4>Items and Quantities</h4>' + table(summary.items, 'Archived Guest Tab items and quantities', 'No items recorded in the archived party tab.') + paragraph(PASSENGER_TAB_NOTE))}
${section('Notes', (summary.notes.length ? pairs(summary.notes) : paragraph('No notes or exceptions recorded for this party or trip.')) + paragraph(PASSENGER_NOTES_NOTE))}</article>`;
}
const styles = `
@page{size:Letter;margin:0.6in} :root{color-scheme:light} *{box-sizing:border-box}
html,body{margin:0;background:#fff;color:#000} body{font:14px/1.55 Arial,Helvetica,sans-serif;padding:24px}
main{max-width:1040px;margin:auto} .report{border-bottom:3px solid #000;padding-bottom:16px} .brand{font-size:12px;font-weight:bold;letter-spacing:2px}
h1{font:700 30px/1.2 Georgia,serif;margin:12px 0} h2{font-size:21px;margin:0 0 8px} h3{font-size:17px;border-bottom:1px solid #000;padding-bottom:8px;margin:24px 0 12px} h4{font-size:15px;margin:20px 0 12px}
article{margin:32px 0} .trip{border:2px solid #000;padding:16px} p{margin:8px 0;overflow-wrap:anywhere}
dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:12px 0} dl div{min-width:0;break-inside:avoid} dt{font-size:12px;font-weight:700} dd{margin:4px 0 0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.table-wrap{width:100%;overflow-x:auto} table{width:100%;border-collapse:collapse;font-size:12px;margin:12px 0} caption{text-align:left;font-size:12px;font-weight:bold;margin-bottom:8px} th,td{border:1px solid #bbb;text-align:left;vertical-align:top;padding:8px;overflow-wrap:anywhere;font-variant-numeric:tabular-nums} th{background:#f4f4f4;color:#000} tr{break-inside:avoid} thead{display:table-header-group} h2,h3,h4{break-after:avoid}
footer{border-top:1px solid #000;margin-top:32px;padding-top:12px;font-size:11px}
@media(max-width:600px){body{padding:16px}h1{font-size:25px}h2{font-size:18px}dl{grid-template-columns:1fr}th,td{padding:6px}}
@media print{body{padding:0;font-size:11px}main{max-width:none}article+article{break-before:page}.table-wrap{overflow:visible}table{font-size:9px;table-layout:fixed}th,td{padding:5px}dl{grid-template-columns:repeat(2,minmax(0,1fr))}.trip{break-inside:avoid}}
`;
export function buildPassengerSummaryHtml(name: string, records: PassengerSummaryExportRecord[], totalTripCount: number, allTrips: boolean): string {
  if (!records.length) throw new Error('No selected passenger records are available to export.');
  const count = new Set(records.map((record) => record.reference.nodeId)).size;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${esc(name)} - Passenger Summary</title><style>${styles}</style></head><body><main><header class="report"><div class="brand">FROGos | MANIFEST LIBRARY</div><h1>Passenger Summary</h1>${paragraph(name)}${paragraph(`${count} exported trip(s), ${records.length} party occurrence(s). ${allTrips ? 'All Trip History' : 'Selected individual trip'}. ${totalTripCount} matching archived trip(s) in Trip History.`)}${paragraph(PASSENGER_ATTENDANCE_NOTE)}${paragraph('Date | Vessel | Trip Type. Each party occurrence stays separate, including repeated names within the same Manifest.')}</header>${records.map(trip).join('')}<footer>Standalone passenger document. Original archived Manifests and Captain’s Logs were not modified. All saved timestamps are Hawaii Standard Time (Pacific/Honolulu). Open this HTML file in a browser to read or print it. Guest Tab prices are intentionally excluded.</footer></main></body></html>`;
}
function filename(name: string, records: PassengerSummaryExportRecord[]): string {
  const label = records.length === 1 ? records[0].reference.index.tripDate.slice(0, 10) : 'Trip_History';
  return `Passenger_${name}_${label}.html`.replace(/[^a-zA-Z0-9._-]/g, '_');
}
export function downloadPassengerHtml(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url; link.download = file.name;
  document.body.appendChild(link);
  try { link.click(); } finally { link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 60000); }
}
export function passengerHtmlFile(name: string, records: PassengerSummaryExportRecord[], totalTripCount: number, allTrips: boolean): File {
  return new File([buildPassengerSummaryHtml(name, records, totalTripCount, allTrips)], filename(name, records), { type: 'text/html;charset=utf-8' });
}
/** Share the document bytes, never a URL. HTML file sharing varies by browser and target app. */
export async function sharePassengerHtml(file: File): Promise<string> {
  try {
    if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Passenger Summary' });
      return 'HTML document handed to your device’s share interface.';
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return 'Share canceled. No records were changed.';
    downloadPassengerHtml(file);
    return 'This device could not share the HTML file. A full HTML download was requested instead. Open the saved file in a browser to read or print.';
  }
  downloadPassengerHtml(file);
  return 'This browser does not support sharing HTML files. A full HTML download was requested. Open the saved file in a browser to read or print.';
}
