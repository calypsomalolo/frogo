/**
 * Bridge: Captain's Log (IndexedDB/LogData) → Boat Log Library (logbookStore/DailyLog).
 *
 * Every time the Captain saves a daily log, this module converts the raw LogData
 * fields into the seven HTML sections the MonthlyBookView renders, then upserts
 * into the Zustand store so the library shelves update immediately.
 */

import { useLogbookStore, type BoatId, type DailyLog, type LogStatus } from '@/stores/logbookStore';

const checkToField = (c: '' | 'pass' | 'fail'): string =>
  c === 'pass' ? '✓ Pass' : c === 'fail' ? '✗ Fail' : '';

const esc = (s: string | undefined | null) =>
  (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const tag = (label: string, value: string) =>
  `<div style="margin-bottom:2px"><b>${esc(label)}:</b> ${esc(value)}</div>`;

const checkTag = (label: string, val: string) =>
  `<div style="margin-bottom:1px;display:inline-block;margin-right:12px"><b>${esc(label)}:</b> <span style="color:${val.includes('✓') ? '#059669' : val.includes('✗') ? '#dc2626' : '#6b7280'}">${esc(val)}</span></div>`;

type LogData = Record<string, unknown>;

function get(log: LogData, key: string): string {
  return String(log[key] ?? '').trim();
}

function getCheck(log: LogData, key: string): string {
  return checkToField((log[key] ?? '') as '' | 'pass' | 'fail');
}

/* ── Build each section as HTML ── */

function buildCrewTrips(log: LogData): string {
  const parts: string[] = [];
  parts.push(tag('Captain', get(log, 'captain')));
  parts.push(tag('1st Mate', get(log, 'firstMate')));
  parts.push(tag('2nd Mate', get(log, 'secondMate')));
  parts.push(tag('Crew', get(log, 'crew')));
  parts.push(tag('PAX', get(log, 'pax')));
  const t1d = get(log, 't1depart'); const t1r = get(log, 't1return');
  const t2d = get(log, 't2depart'); const t2r = get(log, 't2return');
  const t3d = get(log, 't3depart'); const t3r = get(log, 't3return');
  /* The added harbor pair and Whale Watch trips belong to QuickSilver only. */
  const isQS = String(log['vessel'] ?? '').toLowerCase() === 'quicksilver';
  const t4d = isQS ? get(log, 't4depart') : '';
  const t4r = isQS ? get(log, 't4return') : '';
  const whaleWatch = isQS
    ? [1, 2, 3, 4]
      .map(n => ({ n, pax: get(log, `ww${n}Pax`), crew: get(log, `ww${n}Crew`) }))
      .filter(w => w.pax || w.crew)
    : [];
  if (t1d || t1r) parts.push(`<div style="margin-top:6px"><b>Trip 1:</b> Depart ${t1d || '—'} · Return ${t1r || '—'}</div>`);
  if (t2d || t2r) parts.push(`<div><b>Trip 2:</b> Depart ${t2d || '—'} · Return ${t2r || '—'}</div>`);
  if (t3d || t3r) parts.push(`<div><b>Trip 3:</b> Depart ${t3d || '—'} · Return ${t3r || '—'}</div>`);
  if (t4d || t4r) parts.push(`<div><b>Trip 4:</b> Depart ${t4d || '—'} · Return ${t4r || '—'}</div>`);
  for (const w of whaleWatch) {
    parts.push(`<div style="margin-top:6px"><b>Whale Watch ${w.n}:</b> PAX ${w.pax || '—'} · Crew ${w.crew || '—'}</div>`);
  }
  return parts.join('');
}

function buildEngineRoom(log: LogData): string {
  const buildEngine = (side: string, fuel: string, added: string, oil: string, psi: string, gear: string, cool: string, temp: string, rud: string, rpm: string, vdc: string, drip: string, mnt: string, hrs: string) =>
    `<div style="margin-bottom:10px;border:1px solid #4a3520;border-radius:6px;padding:8px">
      <div style="font-weight:800;font-style:italic;margin-bottom:4px">${side} Engine</div>
      <div style="font-size:12px">Fuel: ${fuel || '—'} · Added: ${added || '—'} · Hours: ${hrs || '—'}</div>
      <div style="font-size:12px">Oil: ${oil} · PSI: ${psi || '—'} · Gear: ${gear || '—'}</div>
      <div style="font-size:12px">Coolant: ${cool} · Temp: ${temp || '—'}°</div>
      <div style="font-size:12px">Rudder: ${rud} · RPM: ${rpm || '—'} · VDC: ${vdc || '—'}</div>
      <div style="font-size:12px">Dripless: ${drip} · Mounts: ${mnt}</div>
    </div>`;

  const genBlock = (num: number, oil: string, psi: string, cool: string, out: string) =>
    `<div style="margin-bottom:6px;border:1px solid #4a3520;border-radius:4px;padding:6px">
      <div style="font-weight:800;font-style:italic;margin-bottom:2px">Generator ${num}</div>
      <div style="font-size:12px">Oil: ${oil} · PSI: ${psi || '—'} · Coolant: ${cool} · Output: ${out || '—'}</div>
    </div>`;

  return [
    buildEngine('Port', get(log, 'fuel'), get(log, 'fuelAdded'), getCheck(log, 'oilLevel'), get(log, 'oilPSI'),
      get(log, 'gearOil'), getCheck(log, 'coolant'), get(log, 'temp'), getCheck(log, 'rudder'), get(log, 'rpm'),
      get(log, 'vdc'), getCheck(log, 'dripless'), getCheck(log, 'engMounts'), get(log, 'portEngHrs')),
    buildEngine('Stbd', get(log, 'stbdFuel'), get(log, 'stbdFuelAdded'), getCheck(log, 'stbdOilLevel'), get(log, 'stbdOilPSI'),
      get(log, 'stbdGearOil'), getCheck(log, 'stbdCoolant'), get(log, 'stbdTemp'), getCheck(log, 'stbdRudder'), get(log, 'stbdRpm'),
      get(log, 'stbdVdc'), getCheck(log, 'stbdDripless'), getCheck(log, 'stbdEngMounts'), get(log, 'stbdEngHrs')),
    genBlock(1, getCheck(log, 'genOil'), get(log, 'genPSI'), getCheck(log, 'genCoolant'), get(log, 'genOutput')),
    genBlock(2, getCheck(log, 'gen2Oil'), get(log, 'gen2PSI'), getCheck(log, 'gen2Coolant'), get(log, 'gen2Output')),
  ].join('');
}

function buildSafetyChecks(log: LogData): string {
  const items: string[] = [];
  const equip = [
    ['Bilge Pumps', 'bilgePumps'], ['High H2O Alarms', 'h2oAlarms'], ['Sea Fire', 'seaFire'],
    ['Radar', 'radar'], ['GPS', 'gps'], ['AIS', 'ais'], ['Fire Ext Brackets', 'fireBracket'],
    ['Loud Hailer', 'loudHailer'], ['Horn', 'horn'], ['Compass Light', 'compassLight'],
    ['Nav Lights', 'navLights'], ['N.U.C. Lights', 'nucLights'], ['Monitor VHF 16', 'monVhf16'],
    ['Water Tight Hatches', 'waterTight'], ['Windlass', 'windlass'], ['Fire Pump', 'firePump'],
    ['AED', 'aed'], ['O2', 'o2'], ['Wipers', 'wipers'], ['Boat Hook', 'boatHook'],
    ['Dive Flag', 'diveFlag'], ['Permit Flag', 'permitFlag'], ['Inverter', 'inverter'],
    ['Anchor Shackle', 'anchorShackle'], ['Stern Ladder', 'sternLadder'],
    ['Spectra Line', 'spectraLine'], ['Glass Seals', 'glassSeals'],
  ];
  for (const [label, key] of equip) items.push(checkTag(label, getCheck(log, key)));
  items.push(`<div style="margin-top:8px">${tag('Safety Briefings', get(log, 'safetyBriefings'))}</div>`);
  items.push(checkTag('Crew Briefing', getCheck(log, 'crewBriefing')));
  items.push(checkTag('PAX Briefing', getCheck(log, 'paxBriefing')));
  items.push(checkTag('Escape Hatches', getCheck(log, 'escapeHatches')));
  items.push(checkTag('Emergency Lights', getCheck(log, 'emergLights')));
  items.push(checkTag('Clear Path to Life Preservers', getCheck(log, 'clearPath')));
  items.push(checkTag('Pump Out Lazarettes', getCheck(log, 'pumpLazarettes')));
  items.push(tag('Crew Safety Briefing', get(log, 'crewSafetyBriefing')));
  return items.join('');
}

function buildSnorkelLog(log: LogData): string {
  const parts: string[] = [];
  for (const n of [1, 2]) {
    const p = n === 2 ? 's2' : 's1';
    const dest = get(log, `${p}dest`);
    const ti = get(log, `${p}timeIn`);
    const to = get(log, `${p}timeOut`);
    const wind = get(log, `${p}wind`);
    const vis = get(log, `${p}vis`);
    const cur = get(log, `${p}current`);
    const moor = get(log, `${p}mooring`);
    if (dest || ti || to) {
      parts.push(`<div style="margin-bottom:8px;border:1px solid #4a3520;border-radius:4px;padding:6px">
        <div style="font-weight:800;font-style:italic;margin-bottom:3px">Snorkel ${n}</div>
        <div style="font-size:12px">Dest: ${dest || '—'} · In: ${ti || '—'} · Out: ${to || '—'}</div>
        <div style="font-size:12px">Wind: ${wind || '—'} · Vis: ${vis || '—'} · Current: ${cur || '—'}</div>
        <div style="font-size:12px">Mooring: ${moor || '—'}</div>
      </div>`);
    }
  }
  return parts.join('') || '<div style="color:#6B5340;font-style:italic">No snorkel trips recorded</div>';
}

function buildCleaningEOD(log: LogData): string {
  const items: string[] = [];
  const svc = [
    ['Trash', 'trash'], ['CBM', 'cbm'], ['Black Water Pump Out', 'blackWater'],
    ['Overboard', 'overboard'], ['Dock Station', 'dockStation'], ['Water Filled', 'waterFilled'],
    ['Water Amount', 'waterAmount'], ['Shop Inventory/Restock', 'shopRestock'], ['Bar', 'bar'],
    ['Tables/Windows', 'tablesWindows'], ['Deck Sweep/Hose Down', 'deckSweep'], ['DBR/Paperwork', 'dbr'],
  ];
  for (const [label, key] of svc) {
    if (key === 'waterAmount') items.push(tag(label, get(log, key)));
    else items.push(checkTag(label, getCheck(log, key)));
  }
  return items.join('');
}

function buildNotesProjects(log: LogData): string {
  const parts: string[] = [];
  /* Dinner Cruise */
  const dcPax = get(log, 'dcPax'); const dcCap = get(log, 'dcCaptain');
  const dcCrew = get(log, 'dcCrew'); const dcMus = get(log, 'dcMusician');
  const dcEntered = get(log, 'dcEntryStamp');
  if (dcPax || dcCap || dcCrew || dcMus) {
    parts.push(`<div style="margin-bottom:8px;border:1px solid #4a3520;border-radius:4px;padding:6px">
      <div style="font-weight:800;font-style:italic;margin-bottom:2px">Dinner Cruise</div>
      <div style="font-size:12px">PAX: ${dcPax || '—'} · Captain: ${dcCap || '—'} · Crew: ${dcCrew || '—'} · Musician: ${dcMus || '—'}</div>
      ${dcEntered ? `<div style="font-size:11px">Entered: ${dcEntered}</div>` : ''}
    </div>`);
  }
  /* VHF Radio */
  parts.push('<div style="font-weight:800;font-style:italic;margin-bottom:3px">VHF Radio Check Out</div>');
  parts.push(checkTag('Radio 1', getCheck(log, 'radio1')));
  parts.push(checkTag('Radio 2', getCheck(log, 'radio2')));
  parts.push(checkTag('Radio 3', getCheck(log, 'radio3')));
  parts.push(checkTag('Radio 4', getCheck(log, 'radio4')));
  parts.push(tag('AM Aloha Bucks', get(log, 'amAloha')));
  parts.push(tag('DC Aloha Bucks', get(log, 'dcAloha')));
  /* EPIRB */
  parts.push(`<div style="margin-top:6px">${checkTag('EPIRB Test', getCheck(log, 'epirbTest'))} ${tag('EPIRB Date', get(log, 'epirbDate'))}</div>`);
  parts.push(tag('Initials', get(log, 'initials')));
  parts.push(tag('Weather', get(log, 'weather')));
  parts.push(tag('Sea State', get(log, 'seaState')));
  parts.push(tag('Wind', get(log, 'wind')));
  if (get(log, 'notes')) parts.push(`<div style="margin-top:6px"><b>Notes:</b><br/>${esc(get(log, 'notes'))}</div>`);
  if (get(log, 'sideProjects')) parts.push(`<div style="margin-top:6px"><b>Side Projects:</b><br/>${esc(get(log, 'sideProjects'))}</div>`);
  return parts.join('');
}

function buildCaptainReview(log: LogData): string {
  const parts: string[] = [];
  if (get(log, 'opsNotes')) parts.push(`<div style="margin-bottom:8px"><b>Operations Notes:</b><br/>${esc(get(log, 'opsNotes'))}</div>`);
  if (get(log, 'incidents')) parts.push(`<div style="margin-bottom:8px"><b>Incidents:</b><br/>${esc(get(log, 'incidents'))}</div>`);
  if (get(log, 'maintenance')) parts.push(`<div style="margin-bottom:8px"><b>Maintenance:</b><br/>${esc(get(log, 'maintenance'))}</div>`);
  parts.push(tag('Last Edited', get(log, 'lastEdited')));
  parts.push(tag('Last Edited By', get(log, 'lastEditedBy')));
  parts.push(`<div style="margin-top:12px;border-top:1px solid #4a3520;padding-top:8px">
    <div style="font-size:16px;font-family:Georgia,serif;color:#D4C5A0">_________________________</div>
    <div style="font-size:11px;color:#8B7355">Captain's Signature</div>
  </div>`);
  return parts.join('');
}

export function logDataToSections(log: LogData): DailyLog['sections'] {
  return {
    crewTrips: buildCrewTrips(log),
    engineRoom: buildEngineRoom(log),
    safetyChecks: buildSafetyChecks(log),
    snorkelTripLog: buildSnorkelLog(log),
    cleaningEndOfDay: buildCleaningEOD(log),
    notesProjects: buildNotesProjects(log),
    captainReview: buildCaptainReview(log),
  };
}

export function mapStatus(logStatus: string): LogStatus {
  switch (logStatus) {
    case 'Complete': return 'complete';
    case 'Signed': return 'complete';
    case 'Active': return 'in_progress';
    case 'Draft': return 'in_progress';
    default: return 'in_progress';
  }
}

export function countTrips(log: LogData): number {
  let n = 0;
  if (String(log['t1depart'] ?? '').trim() || String(log['t1return'] ?? '').trim()) n++;
  if (String(log['t2depart'] ?? '').trim() || String(log['t2return'] ?? '').trim()) n++;
  if (String(log['t3depart'] ?? '').trim() || String(log['t3return'] ?? '').trim()) n++;
  if (String(log['vessel'] ?? '').toLowerCase() === 'quicksilver'
    && (String(log['t4depart'] ?? '').trim() || String(log['t4return'] ?? '').trim())) n++;
  return n;
}

export function countOpenIssues(log: LogData): number {
  let n = 0;
  const checkFields = [
    'trash', 'cbm', 'blackWater', 'overboard', 'dockStation', 'waterFilled', 'shopRestock', 'bar',
    'tablesWindows', 'deckSweep', 'dbr', 'oilLevel', 'coolant', 'rudder', 'dripless', 'engMounts',
    'bilgePumps', 'h2oAlarms', 'seaFire', 'radar', 'gps', 'ais', 'fireBracket', 'loudHailer', 'horn',
    'compassLight', 'navLights', 'nucLights', 'monVhf16', 'waterTight', 'windlass', 'firePump', 'aed',
    'o2', 'wipers', 'boatHook', 'diveFlag', 'permitFlag', 'inverter', 'anchorShackle', 'sternLadder',
    'spectraLine', 'glassSeals', 'crewBriefing', 'paxBriefing', 'escapeHatches', 'emergLights', 'clearPath',
    'pumpLazarettes', 'genOil', 'genCoolant', 'radio1', 'radio2', 'radio3', 'radio4', 'epirbTest',
  ];
  for (const k of checkFields) {
    if (log[k] === 'fail') n++;
  }
  return n;
}

export function syncLogToLibrary(boatId: BoatId, logDate: string, logData: LogData, htmlContent?: string): void {
  const store = useLogbookStore.getState();
  const recordId = String(logData['id'] ?? `${boatId}_${logDate}`);
  const dailyLog: DailyLog = {
    id: `${boatId}_${logDate}`,
    boatId,
    date: logDate,
    status: mapStatus(String(logData['status'] ?? 'Draft')),
    captain: String(logData['captain'] ?? ''),
    crew: String(logData['crew'] ?? ''),
    trips: countTrips(logData),
    pax: Number(logData['pax']) || 0,
    openIssues: countOpenIssues(logData),
    lastUpdated: new Date().toISOString(),
    syncStatus: 'synced',
    htmlContent: htmlContent || undefined,
    recordId,
    recordType: "Captain's Log",
    sections: logDataToSections(logData),
  };
  store.upsertLog(dailyLog);
}
