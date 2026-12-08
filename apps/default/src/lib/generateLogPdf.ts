/**
 * generateLogPdf.ts — builds a valid ASCII PDF (PDF 1.4) from Captain's Log data.
 *
 * No external library required. Output is a Blob with MIME type "application/pdf".
 * All text uses standard PDF Helvetica fonts (no embedding needed).
 */

/* ── PDF builder: low-level byte assembly with xref ── */

type PdfObj = { id: number; bytes: Uint8Array };

function encode(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

/* ── PDF text operators ── */

function esc(s: string): string {
  return (s ?? '').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/\r/g, '');
}

function T(x: number, y: number, text: string, font: string, sz: number): string {
  return `BT\n${font} ${sz} Tf\n${x} ${y} Td\n(${esc(text)}) Tj\nET\n`;
}

function L(x1: number, y: number, x2: number): string {
  return `${x1} ${y} m ${x2} ${y} l S\n`;
}

/* ── Format helpers ── */

function fmt(d: string): string {
  const [y, m, day] = d.split('-');
  return `${m}/${day}/${y}`;
}

function chk(v: string): string {
  if (v === 'pass' || v === '✓ Pass') return 'PASS';
  if (v === 'fail' || v === '✗ Fail') return 'FAIL';
  return '____';
}

const ML = 36;
const RH = ML + 540;
const LH = 12; // section header line height step

function H(text: string, y: number): string { return T(ML, y, text, '/F2', 11); }
function B(text: string, x: number, y: number): string { return T(x, y, text, '/F2', 8.5); }
function N(text: string, x: number, y: number): string { return T(x, y, text, '/F1', 8.5); }
function S(text: string, x: number, y: number): string { return T(x, y, text, '/F1', 7); }

/* ── Row helpers ── */

function row(label: string, val: string, x: number, y: number): string {
  return B(label + ': ', x, y) + N((val || '____'), x + label.length * 5 + 8, y);
}

function row2(l1: string, v1: string, l2: string, v2: string, x: number, y: number): string {
  let s = B(l1 + ': ', x, y);
  s += N((v1 || '____'), x + l1.length * 5 + 8, y);
  s += B('  ' + l2 + ': ', x + 200, y);
  s += N((v2 || '____'), x + 210 + l2.length * 5, y);
  return s;
}

/* ── Main content ── */

function buildStream(log: Record<string, string>, boatName: string): string {
  const lines: string[] = [];
  let y = 740;

  function add(str: string) { lines.push(str); }
  function nl(dy: number) { y -= dy; }

  add(T(ML, y, boatName.toUpperCase() + ' — DAILY VESSEL OPERATION LOG', '/F2', 14));
  nl(20); add(L(ML, y, RH)); nl(16);

  add(B('Date: ', ML, y) + N(fmt(log.logDate), ML + 38, y));
  add(B('PAX: ', ML + 180, y) + N(log.pax || '____', ML + 215, y));
  nl(16);

  add(B('Captain: ', ML, y) + N(log.captain || '_______________', ML + 55, y));
  add(B('1st Mate: ', ML + 240, y) + N(log.firstMate || '_______________', ML + 305, y));
  nl(14);
  add(B('2nd Mate: ', ML, y) + N(log.secondMate || '_______________', ML + 70, y));
  add(B('Crew: ', ML + 250, y) + N(log.crew || '_______________', ML + 290, y));
  nl(18);

  /* Engines */
  add(H('ENGINES', y)); nl(LH); add(L(ML, y, RH)); nl(14);

  add(B('Port Engine', ML, y)); nl(12);
  y = addEngineRows(lines, log, 'port', ML + 8, y);
  nl(8);
  add(B('STBD Engine', ML, y)); nl(12);
  y = addEngineRows(lines, log, 'stbd', ML + 8, y);
  nl(14);

  /* Generators */
  add(H('GENERATORS', ML, y)); nl(LH); add(L(ML, y, RH)); nl(14);

  add(B('Gen 1: ', ML, y));
  add(N(`Oil: ${chk(log.genOil)}  PSI: ${log.genPSI || '____'}  Cool: ${chk(log.genCoolant)}  Out: ${log.genOutput || '____'}`, ML + 50, y));
  nl(12);
  add(B('Gen 2: ', ML, y));
  add(N(`Oil: ${chk(log.gen2Oil)}  PSI: ${log.gen2PSI || '____'}  Cool: ${chk(log.gen2Coolant)}  Out: ${log.gen2Output || '____'}`, ML + 50, y));
  nl(16);

  /* Equipment */
  add(H('EQUIPMENT CHECKS', ML, y)); nl(LH); add(L(ML, y, RH)); nl(13);

  const eq = equipItems(log);
  for (let i = 0; i < eq.length; i++) {
    const col = i % 3;
    const cx = ML + col * 176;
    if (col === 0 && i > 0) nl(11);
    add(B(eq[i][0] + ': ', cx, y) + N(eq[i][1], cx + eq[i][0].length * 4.8 + 6, y));
  }
  nl(18);

  /* Safety */
  add(H('SAFETY', ML, y)); nl(LH); add(L(ML, y, RH)); nl(13);
  add(row('Safety Briefings', log.safetyBriefings, ML, y)); nl(11);
  add(B('Crew Briefing: ', ML, y) + N(chk(log.crewBriefing), ML + 90, y));
  add(B('PAX Briefing: ', ML + 200, y) + N(chk(log.paxBriefing), ML + 285, y)); nl(11);
  add(B('Escape Hatches: ', ML, y) + N(chk(log.escapeHatches), ML + 105, y)); nl(11);
  add(row('Crew Safety Briefing', log.crewSafetyBriefing, ML, y)); nl(11);
  add(row('Topic Discussed', log.topicDiscussed, ML, y)); nl(16);

  /* Service */
  add(H('SERVICE', ML, y)); nl(LH); add(L(ML, y, RH)); nl(13);
  const sv = serviceItems(log);
  for (let i = 0; i < sv.length; i++) {
    const col = i % 3;
    const cx = ML + col * 176;
    if (col === 0 && i > 0) nl(11);
    add(B(sv[i][0] + ': ', cx, y) + N(sv[i][1], cx + sv[i][0].length * 4.8 + 6, y));
  }
  nl(18);

  /* Trips */
  add(H('TRIPS', ML, y)); nl(LH); add(L(ML, y, RH)); nl(13);
  add(row2('Trip 1 Depart', log.t1depart, 'Trip 1 Return', log.t1return, ML, y)); nl(11);
  add(row2('Trip 2 Depart', log.t2depart, 'Trip 2 Return', log.t2return, ML, y)); nl(11);
  add(row2('Trip 3 Depart', log.t3depart, 'Trip 3 Return', log.t3return, ML, y)); nl(18);

  /* Snorkel */
  add(H('SNORKEL DESTINATIONS', ML, y)); nl(LH); add(L(ML, y, RH)); nl(13);
  y = addSnorkelBlock(lines, log, 1, ML, y);
  nl(8);
  y = addSnorkelBlock(lines, log, 2, ML, y);
  nl(14);

  /* Dinner Cruise */
  add(H('DINNER CRUISE', ML, y)); nl(LH); add(L(ML, y, RH)); nl(13);
  add(row('DC PAX', log.dcPax, ML, y)); nl(11);
  add(B('Captain: ', ML, y) + N(log.dcCaptain || '____', ML + 60, y));
  add(B('Crew: ', ML + 200, y) + N(log.dcCrew || '____', ML + 240, y));
  add(B('Musician: ', ML + 340, y) + N(log.dcMusician || '____', ML + 400, y));
  nl(11);
  add(N('Entered: ' + (String(log.dcEntryStamp ?? '').trim() || '____'), ML, y));
  nl(16);

  /* VHF Radio */
  add(H('VHF RADIO CHECK OUT', ML, y)); nl(LH); add(L(ML, y, RH)); nl(13);
  add(B('Radio 1: ', ML, y) + N(chk(log.radio1), ML + 55, y));
  add(B('Radio 2: ', ML + 150, y) + N(chk(log.radio2), ML + 205, y));
  add(B('Radio 3: ', ML + 300, y) + N(chk(log.radio3), ML + 355, y));
  add(B('Radio 4: ', ML + 450, y) + N(chk(log.radio4), ML + 505, y));
  nl(12);
  add(B('AM Aloha: ', ML, y) + N(log.amAloha || '____', ML + 70, y));
  add(B('DC Aloha: ', ML + 200, y) + N(log.dcAloha || '____', ML + 270, y));
  nl(12);
  add(B('EPIRB Test: ', ML, y) + N(chk(log.epirbTest), ML + 78, y));
  add(B('Date: ', ML + 200, y) + N(log.epirbDate || '____', ML + 240, y));
  add(B('Init: ', ML + 340, y) + N(log.initials || '____', ML + 370, y));
  nl(12);
  add(row('Notes', log.notes, ML, y)); nl(11);
  add(row('Side Projects', log.sideProjects, ML, y));
  nl(20);

  /* Maintenance */
  add(S('Main engine oil, fuel filters, Racor, and generator oil change every 250 hrs.', ML, y)); nl(10);
  add(S('Impellers and pencil zincs changed every 750 hrs. Transmission oil change every 1000 hrs.', ML, y)); nl(10);
  add(S('EPIRB tested and checked every month. LOG ALL ITEMS IN MAINTENANCE LOG IN SHEETS.', ML, y));
  nl(16);

  /* Footer */
  add(L(ML, y, RH)); nl(12);
  add(S(`Printed ${new Date().toLocaleDateString()} — ${boatName} Captain Daily Log`, ML, y));

  return lines.join('\n');
}

function addEngineRows(
  lines: string[],
  log: Record<string, string>,
  side: 'port' | 'stbd',
  x: number,
  y: number,
): number {
  const p = side === 'stbd';
  const fuel = (p ? log.stbdFuel : log.fuel) || '';
  const fuelAdd = (p ? log.stbdFuelAdded : log.fuelAdded) || '';
  const oil = chk(p ? log.stbdOilLevel : log.oilLevel);
  const psi = (p ? log.stbdOilPSI : log.oilPSI) || '';
  const gear = (p ? log.stbdGearOil : log.gearOil) || '';
  const cool = chk(p ? log.stbdCoolant : log.coolant);
  const temp = (p ? log.stbdTemp : log.temp) || '';
  const rud = chk(p ? log.stbdRudder : log.rudder);
  const rpm = (p ? log.stbdRpm : log.rpm) || '';
  const vdc = (p ? log.stbdVdc : log.vdc) || '';
  const drip = chk(p ? log.stbdDripless : log.dripless);
  const mnt = chk(p ? log.stbdEngMounts : log.engMounts);
  const hrs = (p ? log.stbdEngHrs : log.portEngHrs) || '';

  const rows: [string, string, string, string][] = [
    ['Fuel', fuel, 'Fuel Added', fuelAdd],
    ['Oil Level', oil, 'Oil PSI', psi],
    ['Gear Oil', gear, '', ''],
    ['Coolant', cool, 'Temp', temp],
    ['Rudder', rud, '', ''],
    ['RPM', rpm, 'VDC', vdc],
    ['Dripless', drip, '', ''],
    ['Eng Mounts', mnt, 'Eng Hrs', hrs],
  ];

  for (const [l1, v1, l2, v2] of rows) {
    let line = B(l1 + ': ', x, y) + N(v1, x + l1.length * 5 + 8, y);
    if (l2) {
      line += B('  ' + l2 + ': ', x + 170, y) + N(v2, x + 180 + l2.length * 5, y);
    }
    lines.push(line);
    y -= 11;
  }
  return y;
}

function addSnorkelBlock(
  lines: string[],
  log: Record<string, string>,
  n: 1 | 2,
  x: number,
  y: number,
): number {
  const p = n === 2;
  const dest = (p ? log.s2dest : log.s1dest) || '';
  const ti = (p ? log.s2timeIn : log.s1timeIn) || '';
  const to = (p ? log.s2timeOut : log.s1timeOut) || '';
  const wind = (p ? log.s2wind : log.s1wind) || '';
  const vis = (p ? log.s2vis : log.s1vis) || '';
  const cur = (p ? log.s2current : log.s1current) || '';
  const moor = (p ? log.s2mooring : log.s1mooring) || '';

  lines.push(B(`Snorkel Destination ${n}`, x, y)); y -= 11;
  lines.push(B('Dest: ', x + 8, y) + N(dest, x + 48, y)); y -= 11;
  lines.push(B('Time In: ', x + 8, y) + N(ti, x + 62, y) +
    B('Time Out: ', x + 180, y) + N(to, x + 248, y)); y -= 11;
  lines.push(B('Wind: ', x + 8, y) + N(wind, x + 48, y) +
    B('Vis: ', x + 150, y) + N(vis, x + 178, y) +
    B('Current: ', x + 260, y) + N(cur, x + 312, y)); y -= 11;
  lines.push(B('Mooring: ', x + 8, y) + N(moor, x + 64, y));
  y -= 11;
  return y;
}

function equipItems(log: Record<string, string>): [string, string][] {
  return [
    ['Bilge Pumps', chk(log.bilgePumps)],
    ['High H2O Alarms', chk(log.h2oAlarms)],
    ['Sea Fire', chk(log.seaFire)],
    ['Radar', chk(log.radar)],
    ['GPS', chk(log.gps)],
    ['AIS', chk(log.ais)],
    ['Fire Ext Brackets', chk(log.fireBracket)],
    ['Loud Hailer', chk(log.loudHailer)],
    ['Horn', chk(log.horn)],
    ['Compass Light', chk(log.compassLight)],
    ['Nav Lights', chk(log.navLights)],
    ['N.U.C. Lights', chk(log.nucLights)],
    ['Monitor VHF 16', chk(log.monVhf16)],
    ['Water Tight Hatches', chk(log.waterTight)],
    ['Windlass', chk(log.windlass)],
    ['Fire Pump', chk(log.firePump)],
    ['AED', chk(log.aed)],
    ['O2', chk(log.o2)],
    ['Wipers', chk(log.wipers)],
    ['Boat Hook', chk(log.boatHook)],
    ['Dive Flag', chk(log.diveFlag)],
    ['Permit Flag', chk(log.permitFlag)],
    ['Inverter', chk(log.inverter)],
    ['Anchor Shackle', chk(log.anchorShackle)],
    ['Stern Ladder Winch', chk(log.sternLadder)],
    ['Spectra Line', chk(log.spectraLine)],
    ['Glass Bottom Seals', chk(log.glassSeals)],
    ['Emerg Lights', chk(log.emergLights)],
    ['Clear Path', chk(log.clearPath)],
    ['Pump Lazarettes', chk(log.pumpLazarettes)],
  ];
}

function serviceItems(log: Record<string, string>): [string, string][] {
  return [
    ['Trash', chk(log.trash)],
    ['CBM', chk(log.cbm)],
    ['Black Water Pump', chk(log.blackWater)],
    ['Overboard', chk(log.overboard)],
    ['Dock Station', chk(log.dockStation)],
    ['Water Filled', chk(log.waterFilled)],
    ['Amount', log.waterAmount || '____'],
    ['Shop Restock', chk(log.shopRestock)],
    ['Bar', chk(log.bar)],
    ['Tables/Windows', chk(log.tablesWindows)],
    ['Deck Sweep', chk(log.deckSweep)],
    ['DBR/Paperwork', chk(log.dbr)],
  ];
}

/* ── Public API ── */

export function generateLogPdfBlob(
  log: Record<string, string>,
  boatName: string,
): Blob {
  const d: Record<string, string> = {};
  for (const k of Object.keys(log)) d[k] = log[k] ?? '';

  const stream = buildStream(d, boatName);
  const streamBytes = encode(stream);

  const obj4Header = encode(`<< /Length ${streamBytes.length} >>\nstream\n`);

  const allObjects: PdfObj[] = [
    { id: 1, bytes: encode('<< /Type /Catalog /Pages 2 0 R >>') },
    { id: 2, bytes: encode('<< /Type /Pages /Kids [3 0 R] /Count 1 >>') },
    {
      id: 3,
      bytes: encode(
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R ' +
        '/Resources << /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R >> >> >>',
      ),
    },
    {
      id: 4,
      bytes: concatBytes([obj4Header, streamBytes, encode('\nendstream')]),
    },
    { id: 5, bytes: encode('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>') },
    { id: 6, bytes: encode('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>') },
    { id: 7, bytes: encode('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique >>') },
  ];

  const header = encode('%PDF-1.4\n%\x80\x80\x80\x80\n');
  const parts: Uint8Array[] = [header];
  const offs: number[] = [];
  let pos = header.length;

  for (const o of allObjects) {
    offs.push(pos);
    const decl = encode(`${o.id} 0 obj\n`);
    const end = encode('\nendobj\n');
    parts.push(decl, o.bytes, end);
    pos += decl.length + o.bytes.length + end.length;
  }

  const xrefOff = pos;
  const n = allObjects.length + 1;
  let xref = `xref\n0 ${n}\n0000000000 65535 f \n`;
  for (const off of offs) {
    xref += String(off).padStart(10, '0') + ' 00000 n \n';
  }
  const trailer = `trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${xrefOff}\n%%EOF`;
  parts.push(encode(xref), encode(trailer));

  const total = parts.reduce((a, p) => a + p.length, 0);
  const buf = new Uint8Array(total);
  let p = 0;
  for (const part of parts) { buf.set(part, p); p += part.length; }

  return new Blob([buf], { type: 'application/pdf' });
}

function concatBytes(arrs: Uint8Array[]): Uint8Array {
  const len = arrs.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(len);
  let p = 0;
  for (const a of arrs) { out.set(a, p); p += a.length; }
  return out;
}
