export type WorkRestCategory = 'Work' | 'Rest' | 'Rest (Unverified)' | 'Other Duty' | 'Unknown' | 'Work / duty' | 'Off duty' | 'Actual sleep' | 'Other activity';

export interface WorkRestActivity {
  id: string;
  start: string;
  end: string;
  category: WorkRestCategory;
  activity: string;
  notes: string;
  scheduledSuggestion?: boolean;
  evidenceSource?: 'Homebase schedule' | 'Captain’s Log' | 'Manual';
  sourceReference?: string;
  sourceVerified?: boolean;
  updatedAt?: string;
  updatedBy?: string;
  auditTrail?: Array<{ at: string; by: string; change: string; from?: string; to?: string }>;
  generatedUnverifiedRest?: boolean;
  worksheetCode?: 'W' | 'O' | 'F' | 'D' | 'S' | 'R' | 'A';
}

export interface WorkRestHistory {
  id: string;
  folderId: string;
  reportId: string;
  vessel: string;
  incidentDate: string;
  incidentTime: string;
  amPm: 'AM' | 'PM' | '';
  personName: string;
  personRole: string;
  homebaseEmployeeId?: string;
  personAddress?: string;
  personPhone?: string;
  phoneType?: string;
  personEmail?: string;
  dateOfBirth?: string;
  vesselWorkDuration?: string;
  overallWorkDuration?: string;
  industryExperience?: string;
  periodStart: string;
  periodEnd: string;
  activities: WorkRestActivity[];
  additionalComments: string;
  personConfirmed: boolean;
  signature: string;
  signatureDate: string;
  status: 'Draft' | 'Complete';
  reviewNeeded: boolean;
  reviewReason: string;
  createdAt: string;
  savedAt: string;
  savedBy: string;
}

export interface WorkRestIntervalIssue {
  kind: 'gap' | 'overlap' | 'unverified' | 'unknown';
  start: string;
  end: string;
  detail: string;
}

const HAWAII_ZONE = 'Pacific/Honolulu';
const HAWAII_OFFSET = '-10:00';

function to24Hour(time: string, amPm: string): string {
  const raw = (time || '').trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!match) return '';
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const marker = (match[3] || amPm || '').toUpperCase();
  if (minute > 59 || hour > 23) return '';
  if (marker === 'PM' && hour < 12) hour += 12;
  if (marker === 'AM' && hour === 12) hour = 0;
  if (marker && hour > 23) return '';
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function incidentInstant(date: string, time: string, amPm: string): Date | null {
  const dateOnly = (date || '').slice(0, 10);
  const clock = to24Hour(time, amPm);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly) || !clock) return null;
  const result = new Date(`${dateOnly}T${clock}:00${HAWAII_OFFSET}`);
  if (Number.isNaN(result.getTime()) || toHawaiiLocalInput(result.toISOString()) !== `${dateOnly}T${clock}`) return null;
  return result;
}

export function workRestPeriod(date: string, time: string, amPm: string): { start: string; end: string } | null {
  const end = incidentInstant(date, time, amPm);
  if (!end) return null;
  return { start: new Date(end.getTime() - 96 * 60 * 60 * 1000).toISOString(), end: end.toISOString() };
}

export function formatHawaiiDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || 'Not set';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: HAWAII_ZONE,
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(date);
}

export function toHawaiiLocalInput(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: HAWAII_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const get = (key: string) => parts.find((part) => part.type === key)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

export function localHawaiiToInstant(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const timestamp = new Date(`${value}:00${HAWAII_OFFSET}`).getTime();
  if (!Number.isFinite(timestamp) || toHawaiiLocalInput(new Date(timestamp).toISOString()) !== value) return null;
  return timestamp;
}

export function workRestIssues(history: Pick<WorkRestHistory, 'periodStart' | 'periodEnd' | 'activities'>): WorkRestIntervalIssue[] {
  const start = new Date(history.periodStart).getTime();
  const end = new Date(history.periodEnd).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return [{ kind: 'unknown', start: history.periodStart || '', end: history.periodEnd || '', detail: 'The saved 96-hour interval has an invalid start or end. Correct the incident date and time, then recreate this history.' }];
  }
  const ranges = history.activities
    .map((activity) => ({ activity, start: localHawaiiToInstant(activity.start), end: localHawaiiToInstant(activity.end) }))
    .filter((range): range is { activity: WorkRestActivity; start: number; end: number } => range.start != null && range.end != null && range.end > range.start && range.end > start && range.start < end)
    .map((range) => ({ ...range, start: Math.max(range.start, start), end: Math.min(range.end, end) }));
  const points = [...new Set([start, end, ...ranges.flatMap((range) => [range.start, range.end])])].sort((a, b) => a - b);
  const issues: WorkRestIntervalIssue[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const from = points[index];
    const to = points[index + 1];
    if (to <= from) continue;
    const active = ranges.filter((range) => range.start < to && range.end > from);
    if (!active.length) {
      issues.push({ kind: 'gap', start: new Date(from).toISOString(), end: new Date(to).toISOString(), detail: 'No activity is recorded for this interval. Review it; blank time is not assumed to be rest.' });
      continue;
    }
    const categories = [...new Set(active.map((range) => normalizedCategory(range.activity.category)))];
    if (categories.length > 1) {
      issues.push({ kind: 'overlap', start: new Date(from).toISOString(), end: new Date(to).toISOString(), detail: `Conflicting activity categories overlap: ${[...new Set(active.map((range) => range.activity.category))].join(', ')}. Review the evidence and times.` });
    }
  }
  return issues;
}

export function clipWorkRestHistoryActivities(history: WorkRestHistory): WorkRestHistory {
  const start = new Date(history.periodStart).getTime();
  const end = new Date(history.periodEnd).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return history;
  return {
    ...history,
    activities: history.activities.map((activity) => {
      const activityStart = localHawaiiToInstant(activity.start);
      const activityEnd = localHawaiiToInstant(activity.end);
      if (activityStart == null || activityEnd == null || activityEnd <= activityStart || activityEnd <= start || activityStart >= end) return activity;
      const clippedStart = Math.max(start, activityStart);
      const clippedEnd = Math.min(end, activityEnd);
      if (clippedStart === activityStart && clippedEnd === activityEnd) return activity;
      return { ...activity, start: toHawaiiLocalInput(new Date(clippedStart).toISOString()), end: toHawaiiLocalInput(new Date(clippedEnd).toISOString()) };
    }),
  };
}

export function fillUnverifiedRestGaps(history: WorkRestHistory): WorkRestHistory {
  const gaps = workRestIssues(history).filter((issue) => issue.kind === 'gap');
  if (!gaps.length) return history;
  const additions: WorkRestActivity[] = gaps.map((gap) => ({
    id: crypto.randomUUID(),
    start: toHawaiiLocalInput(gap.start),
    end: toHawaiiLocalInput(gap.end),
    category: 'Rest (Unverified)',
    activity: 'Unconfirmed interval',
    notes: 'No source confirms rest during this interval. Review and reclassify.',
    evidenceSource: 'Manual',
    sourceVerified: false,
    updatedAt: new Date().toISOString(),
    updatedBy: 'Manager',
    generatedUnverifiedRest: true,
  }));
  return { ...history, activities: [...history.activities, ...additions] };
}

export function workRestReviewIssues(history: Pick<WorkRestHistory, 'periodStart' | 'periodEnd' | 'activities'>): WorkRestIntervalIssue[] {
  const issues = workRestIssues(history);
  const periodStart = new Date(history.periodStart).getTime();
  const periodEnd = new Date(history.periodEnd).getTime();
  if (!Number.isFinite(periodStart) || !Number.isFinite(periodEnd) || periodEnd <= periodStart) return issues;
  if (periodEnd - periodStart !== 96 * 60 * 60 * 1000) {
    issues.push({ kind: 'unknown', start: history.periodStart, end: history.periodEnd, detail: 'This saved window is not exactly 96 elapsed hours. Correct the incident date and time, then recreate this history.' });
  }
  for (const activity of history.activities) {
    const start = localHawaiiToInstant(activity.start);
    const end = localHawaiiToInstant(activity.end);
    if (start == null || end == null || end <= start) {
      issues.push({ kind: 'unknown', start: new Date(periodStart).toISOString(), end: new Date(periodEnd).toISOString(), detail: `Activity “${activity.activity || activity.category}” has a missing or invalid start/end time.` });
      continue;
    }
    if (end <= periodStart || start >= periodEnd) {
      issues.push({ kind: 'unknown', start: new Date(periodStart).toISOString(), end: new Date(periodEnd).toISOString(), detail: `Activity “${activity.activity || activity.category}” is outside the required 96-hour interval and should be removed or corrected.` });
      continue;
    }
    if (activity.category === 'Rest (Unverified)') {
      issues.push({ kind: 'unverified', start: new Date(Math.max(start, periodStart)).toISOString(), end: new Date(Math.min(end, periodEnd)).toISOString(), detail: 'This interval is explicitly unverified rest. Confirm or reclassify it before completion.' });
    } else if (activity.category === 'Unknown' || activity.category === 'Off duty' || activity.category === 'Other activity') {
      issues.push({ kind: 'unknown', start: new Date(Math.max(start, periodStart)).toISOString(), end: new Date(Math.min(end, periodEnd)).toISOString(), detail: activity.category === 'Off duty' ? 'Off duty is not proof of rest. Confirm rest or classify this time as other duty or unknown.' : 'This interval needs a specific work, rest, or other-duty classification.' });
    } else if (activity.sourceVerified !== true || !activity.sourceReference?.trim()) {
      issues.push({ kind: 'unverified', start: new Date(Math.max(start, periodStart)).toISOString(), end: new Date(Math.min(end, periodEnd)).toISOString(), detail: 'Add a source reference and mark this work, rest, or other-duty interval as reviewed before completion.' });
    }
    if (activity.scheduledSuggestion) {
      issues.push({ kind: 'unverified', start: new Date(Math.max(start, periodStart)).toISOString(), end: new Date(Math.min(end, periodEnd)).toISOString(), detail: 'A schedule is not a clock-in/clock-out record. Remove this suggestion or enter the actual verified interval separately.' });
    }
  }
  return issues.sort((a, b) => a.start.localeCompare(b.start));
}

export interface WorkRestTotals {
  periodMinutes: number;
  coveredMinutes: number;
  workMinutes: number;
  restMinutes: number;
  otherDutyMinutes: number;
  unknownMinutes: number;
  conflictMinutes: number;
}

function normalizedCategory(category: WorkRestCategory): 'work' | 'rest' | 'other' | 'unknown' {
  if (category === 'Work' || category === 'Work / duty') return 'work';
  if (category === 'Rest' || category === 'Actual sleep') return 'rest';
  if (category === 'Other Duty') return 'other';
  return 'unknown';
}

export function workRestTotals(history: Pick<WorkRestHistory, 'periodStart' | 'periodEnd' | 'activities'>): WorkRestTotals {
  const start = new Date(history.periodStart).getTime();
  const end = new Date(history.periodEnd).getTime();
  const totals: WorkRestTotals = {
    periodMinutes: Number.isFinite(start) && Number.isFinite(end) && end > start ? (end - start) / 60000 : 0,
    coveredMinutes: 0, workMinutes: 0, restMinutes: 0, otherDutyMinutes: 0, unknownMinutes: 0, conflictMinutes: 0,
  };
  if (!totals.periodMinutes) return totals;
  const ranges = history.activities.map((activity) => {
    const from = localHawaiiToInstant(activity.start);
    const to = localHawaiiToInstant(activity.end);
    return from == null || to == null || to <= from ? null : { from: Math.max(start, from), to: Math.min(end, to), category: normalizedCategory(activity.category) };
  }).filter((item): item is { from: number; to: number; category: 'work' | 'rest' | 'other' | 'unknown' } => item !== null && item.to > item.from);
  const points = [...new Set([start, end, ...ranges.flatMap((range) => [range.from, range.to])])].sort((a, b) => a - b);
  for (let index = 0; index < points.length - 1; index += 1) {
    const from = points[index];
    const to = points[index + 1];
    if (to <= from) continue;
    const active = ranges.filter((range) => range.from < to && range.to > from);
    if (!active.length) continue;
    const minutes = (to - from) / 60000;
    totals.coveredMinutes += minutes;
    const categories = new Set(active.map((range) => range.category));
    if (categories.size > 1) {
      totals.conflictMinutes += minutes;
      continue;
    }
    const category = active[0].category;
    if (category === 'work') totals.workMinutes += minutes;
    else if (category === 'rest') totals.restMinutes += minutes;
    else if (category === 'other') totals.otherDutyMinutes += minutes;
    else totals.unknownMinutes += minutes;
  }
  return totals;
}

function printActivityCode(activity: WorkRestActivity): string {
  return activity.worksheetCode || '?';
}

export function buildUsCgh96HourGridHtml(history: WorkRestHistory): string {
  const firstDate = toHawaiiLocalInput(history.periodStart).slice(0, 10);
  const lastDate = toHawaiiLocalInput(history.periodEnd).slice(0, 10);
  if (!firstDate || !lastDate) return '';
  const startDate = new Date(`${firstDate}T12:00:00-10:00`);
  const endDate = new Date(`${lastDate}T12:00:00-10:00`);
  const dates: string[] = [];
  for (let day = new Date(startDate); day <= endDate; day.setUTCDate(day.getUTCDate() + 1)) {
    dates.push(toHawaiiLocalInput(new Date(day.getTime() + 10 * 60 * 60 * 1000).toISOString()).slice(0, 10));
  }
  const incident = new Date(history.periodEnd).getTime();
  const periodStart = new Date(history.periodStart).getTime();
  const periodEnd = incident;
  const columns = Array.from({ length: 24 }, (_, hour) => {
    const label = `${String(hour || 24).padStart(2, '0')}00-${String(hour + 1).padStart(2, '0')}00`;
    return `<th>${esc(label)}</th>`;
  }).join('');
  const rows = dates.map((date, index) => {
    const cells = Array.from({ length: 24 }, (_, hour) => {
      const from = localHawaiiToInstant(`${date}T${String(hour).padStart(2, '0')}:00`);
      const to = localHawaiiToInstant(`${date}T${String((hour + 1) % 24).padStart(2, '0')}:00`)
        ?? (hour === 23 ? localHawaiiToInstant(`${new Date(new Date(`${date}T12:00:00-10:00`).getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)}T00:00`) : null);
      if (from == null) return '<td></td>';
      const cellEnd = to == null || to <= from ? from + 60 * 60 * 1000 : to;
      const marks = new Set<string>();
      for (const activity of history.activities) {
        const activityStart = localHawaiiToInstant(activity.start);
        const activityEnd = localHawaiiToInstant(activity.end);
        if (activityStart != null && activityEnd != null && Math.max(activityStart, periodStart, from) < Math.min(activityEnd, periodEnd, cellEnd)) marks.add(printActivityCode(activity));
      }
      if (incident >= from && incident < cellEnd) marks.add('X');
      return `<td>${esc([...marks].sort().join(' '))}</td>`;
    }).join('');
    const daysBeforeIncident = dates.length - index - 1;
    const relativeDay = daysBeforeIncident === 0 ? 'Day of Incident' : `${daysBeforeIncident} Day${daysBeforeIncident === 1 ? '' : 's'} Prior`;
    return `<tr><th>${esc(relativeDay)}<br>${esc(date)}</th>${cells}</tr>`;
  }).join('');
  return `<section class="uscg-history"><h2>Uploaded USCG form layout reference</h2><p class="worksheet-caveat">This HTML worksheet mirrors the uploaded Coast Guard Sector Western Alaska &amp; U.S. Arctic form's information fields and 24-hour grid. That PDF is regional and is not represented as an approved Hawaii form. The manager selects a worksheet code for each activity; an unset code prints as ?. No missing record is treated as sleep or rest.</p><table class="worksheet-details"><tbody><tr><th>Name of Vessel</th><td>${esc(history.vessel)}</td><th>Name of Individual Directly Involved</th><td>${esc(history.personName)}</td></tr><tr><th>Address</th><td>${esc(history.personAddress)}</td><th>Phone (specify type)</th><td>${esc([history.personPhone, history.phoneType].filter(Boolean).join(' · '))}</td></tr><tr><th>Email</th><td>${esc(history.personEmail)}</td><th>Date of birth</th><td>${esc(history.dateOfBirth)}</td></tr><tr><th>Position on this vessel</th><td>${esc(history.personRole)}</td><th>How long working on this vessel (this contract/season/trip)?</th><td>${esc(history.vesselWorkDuration)}</td></tr><tr><th>How long working on this vessel (overall)?</th><td>${esc(history.overallWorkDuration)}</td><th>Time working in this industry?</th><td>${esc(history.industryExperience)}</td></tr><tr><th>Date and time of incident (HST)</th><td>${esc(formatHawaiiDateTime(history.periodEnd))}</td><th>Exact 96-hour period</th><td>${esc(formatHawaiiDateTime(history.periodStart))} to ${esc(formatHawaiiDateTime(history.periodEnd))}</td></tr></tbody></table><p><strong>Incident report:</strong> ${esc(history.reportId)}</p><p><strong>Code key:</strong> X = time of incident; W = on watch; O = other vessel work; F = meal; D = alcoholic drink; S = sleep; R = recreation on board; A = free time ashore; ? = no code selected.</p><div class="grid-wrap"><table class="hour-grid"><thead><tr><th>Date · HST</th>${columns}</tr></thead><tbody>${rows}</tbody></table></div><p class="worksheet-caveat">The incident time is marked X in its HST clock-hour cell. Codes appear only when explicitly selected for an activity. Hour cells are a visual summary only; they do not replace exact start/end times or establish unrecorded rest.</p></section>`;
}

const esc = (value: unknown): string => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function activityAuditHtml(activity: WorkRestActivity): string {
  const source = `${activity.evidenceSource || 'Manual entry'}${activity.sourceReference ? ` · ${activity.sourceReference}` : ''}`;
  const edits = (activity.auditTrail || []).map((entry) => `${formatHawaiiDateTime(entry.at)} · ${entry.by} · ${entry.change}: ${entry.from || 'blank'} → ${entry.to || 'blank'}`).join(' | ');
  const edited = activity.updatedAt ? `${formatHawaiiDateTime(activity.updatedAt)} by ${activity.updatedBy || 'Manager'}` : 'No edits recorded';
  return `<br><small>Source: ${esc(source)} · ${activity.sourceVerified ? 'Source reviewed' : 'Not verified'} · Last edited ${esc(edited)}${edits ? `<br>Audit: ${esc(edits)}` : ''}</small>`;
}

export function buildWorkRestHistoryHtml(history: WorkRestHistory): string {
  const rows = history.activities.map((activity) => `<tr><td>${esc(activity.start.replace('T', ' '))}</td><td>${esc(activity.end.replace('T', ' '))}</td><td>${esc(activity.category)}</td><td>${esc(activity.worksheetCode || '?')}</td><td>${esc(activity.activity)}</td><td>${esc(activity.notes)}${activityAuditHtml(activity)}</td></tr>`).join('');
  const issues = workRestReviewIssues(history).map((issue) => `<li><strong>${esc(issue.kind.toUpperCase())}:</strong> ${esc(formatHawaiiDateTime(issue.start))} – ${esc(formatHawaiiDateTime(issue.end))}. ${esc(issue.detail)}</li>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>96-Hour Work/Rest History - ${esc(history.personName)}</title><style>@page{size:letter;margin:.55in}*{box-sizing:border-box}body{font:11pt/1.45 Arial,sans-serif;color:#172033;max-width:8in;margin:0 auto;padding:24px}h1{font:700 20pt Georgia,serif;margin:0 0 4px;color:#14305c}.label{font-size:9pt;text-transform:uppercase;letter-spacing:.08em;color:#526176}.notice{border:1px solid #bfdbfe;background:#eff6ff;padding:10px;margin:14px 0}.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 18px;margin:16px 0}.grid div{border-bottom:1px solid #cbd5e1;padding:4px 0}table{width:100%;border-collapse:collapse;font-size:9pt}th,td{border:1px solid #cbd5e1;padding:5px;text-align:left;vertical-align:top}th{background:#eef2f7;color:#14305c}.issues{border:1px solid #fbbf24;background:#fffbeb;padding:10px}.signature{margin-top:26px;border-bottom:1px solid #172033;min-height:28px}.footer{margin-top:24px;border-top:1px solid #cbd5e1;padding-top:8px;font-size:8pt;color:#64748b}.worksheet-caveat{border:1px solid #cbd5e1;background:#f8fafc;padding:8px;font-size:9pt}.worksheet-details{margin:12px 0;font-size:8pt}.worksheet-details th{text-align:left;min-width:110px}.worksheet-details td{min-width:100px;white-space:pre-wrap}.grid-wrap{overflow-x:auto}.hour-grid{min-width:1100px}.hour-grid th,.hour-grid td{font-size:6pt;padding:3px;text-align:center}.hour-grid thead th{writing-mode:vertical-rl;transform:rotate(180deg);height:76px}.hour-grid th:first-child{min-width:88px;writing-mode:initial;transform:none}@media print{body{padding:0}.grid-wrap{overflow:visible}.hour-grid{min-width:0}.hour-grid th,.hour-grid td{font-size:5.5pt;padding:2px}}</style></head><body><h1>96-Hour Work/Rest History</h1><p class="label">Company worksheet - not an official Coast Guard form</p><div class="notice">This record covers the 96 hours immediately before the incident, in Hawaii time. It is separate from CG-2692B and is not a testing or reporting deadline. A blank interval is not assumed to be rest.</div><div class="grid"><div><span class="label">Vessel</span><br>${esc(history.vessel)}</div><div><span class="label">Incident / Report ID</span><br>${esc(history.reportId)}</div><div><span class="label">Incident time</span><br>${esc(history.incidentDate)} ${esc(history.incidentTime)} ${esc(history.amPm)}</div><div><span class="label">Selected captain / crew member</span><br>${esc(history.personName)} · ${esc(history.personRole)}</div><div><span class="label">96-hour period begins</span><br>${esc(formatHawaiiDateTime(history.periodStart))}</div><div><span class="label">96-hour period ends</span><br>${esc(formatHawaiiDateTime(history.periodEnd))}</div></div><h2>Activity record</h2><table><thead><tr><th>Start (Hawaii time)</th><th>End (Hawaii time)</th><th>Category</th><th>Worksheet code</th><th>Work / activity</th><th>Notes</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No activity entries recorded.</td></tr>'}</tbody></table>${buildUsCgh96HourGridHtml(history)}${issues ? `<h2>Review intervals</h2><ul class="issues">${issues}</ul>` : ''}${history.additionalComments ? `<h2>Additional comments</h2><p>${esc(history.additionalComments)}</p>` : ''}<h2>Selected person's confirmation</h2><p>${history.personConfirmed ? 'Confirmed' : 'Not confirmed'}</p><div class="signature">${esc(history.signature)}</div><p>Signature · ${esc(history.signatureDate)}</p><p class="footer">Record ${esc(history.id)} · ${esc(history.status)} · saved ${esc(history.savedAt)} · Hawaii time (Pacific/Honolulu)</p></body></html>`;
}

export function buildWorkRestHistorySection(history: WorkRestHistory): string {
  const activityRows = history.activities.map((activity) => `<tr><td>${esc(activity.start.replace('T', ' '))}</td><td>${esc(activity.end.replace('T', ' '))}</td><td>${esc(activity.category)}</td><td>${esc(activity.worksheetCode || '?')}</td><td>${esc(activity.activity)}</td><td>${esc(activity.notes)}${activityAuditHtml(activity)}</td></tr>`).join('');
  const issues = workRestReviewIssues(history).map((issue) => `<li><strong>${esc(issue.kind.toUpperCase())}:</strong> ${esc(formatHawaiiDateTime(issue.start))} – ${esc(formatHawaiiDateTime(issue.end))}. ${esc(issue.detail)}</li>`).join('');
  return `<section class="block work-rest-history"><h2>96-Hour Work/Rest History - Company Worksheet</h2><p><strong>${esc(history.personName)}</strong> · ${esc(history.personRole)} · ${esc(history.vessel)} · Incident report ${esc(history.reportId)}</p><p>Period: ${esc(formatHawaiiDateTime(history.periodStart))} through ${esc(formatHawaiiDateTime(history.periodEnd))}</p><p>This company worksheet is not an official Coast Guard form, is separate from CG-2692B, and does not set a testing or reporting deadline. Blank time is not assumed to be rest.</p>${history.reviewNeeded ? `<p><strong>Review needed:</strong> ${esc(history.reviewReason || 'The medical-treatment answer changed after this history was saved.')}</p>` : ''}<table class="grid"><thead><tr><th>Start (Hawaii time)</th><th>End (Hawaii time)</th><th>Category</th><th>Worksheet code</th><th>Work / activity</th><th>Notes</th></tr></thead><tbody>${activityRows || '<tr><td colspan="6">No activity entries recorded.</td></tr>'}</tbody></table>${buildUsCgh96HourGridHtml(history)}${issues ? `<h3>Gaps, conflicts, and unverified intervals for review</h3><ul>${issues}</ul>` : ''}${history.additionalComments ? `<p><strong>Additional comments:</strong> ${esc(history.additionalComments)}</p>` : ''}<p>Person confirmed: ${history.personConfirmed ? 'Yes' : 'No'} · Signature: ${esc(history.signature)} · Date: ${esc(history.signatureDate)}</p></section>`;
}

export function isWorkRestHistoryComplete(history: WorkRestHistory): boolean {
  return workRestReviewIssues(history).length === 0
    && history.personConfirmed
    && Boolean(history.signature.trim())
    && Boolean(history.signatureDate);
}
