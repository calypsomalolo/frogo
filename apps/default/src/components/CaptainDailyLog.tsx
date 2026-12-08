import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { cn } from '@/lib/utils';
import { useCalendarStore, type Shift } from '@/stores/calendarStore';
import { fetchShiftsFromProject } from '@/lib/homebaseService';
import { saveLog, loadLog, verifyLogSaved, verifyLogEntrySaved, checkVersionConflict, syncOfflineLogs } from '@/lib/captainLogDB';
import { buildCaptainLogRecordId } from '@/lib/logLibraryCloud';
import { syncLogToLibrary } from '@/lib/logbookSync';
import { notifyEngineDataChanged } from '@/lib/engineData';
import { syncManifestDestinationsForCaptainLog } from '@/lib/manifestCheckins';
import { validateLogCompletion, getCompletionPercentage, getMissingRequiredFields, type MissingField } from '@/lib/captainLogValidation';
import { dinnerCruiseRequirements, dinnerCruiseBlocking, isNoMusician, isMusicianConfirmed, isDinnerCruiseLog, isDinnerCruiseWindowOpen, isHstDayOrLater, msUntilNextHstBoundary, formatHstStamp } from '@/lib/dinnerCruiseRequirements';
import { DinnerCruiseRequirementBanner } from '@/components/DinnerCruiseRequirementBanner';
import { missingLabels } from '@/components/captainLogLabels';
import { DinnerCruiseEntryPopup } from './DinnerCruiseEntryPopup';
import { AnalogFuelGauge } from './AnalogFuelGauge';
import { useTankStore } from '@/lib/useTankStore';
import { useFrogoUpdateProtection } from '@/lib/frogo-updates';
import { musicianForDate, useMusicianScheduleStore } from '@/stores/musicianScheduleStore';
import { Compass } from 'lucide-react';
import { useGenesisRole } from '@/lib/genesis-auth';
import { DestinationPicker } from './DestinationPicker';
import {
  TimePicker,
  CompassRosePicker,
  OptionListPicker,
  WIND_SPEED_OPTIONS,
  CURRENT_SPEED_OPTIONS,
  VISIBILITY_OPTIONS,
} from './ConditionsPicker';

export type BoatId = 'calypso' | 'malolo' | 'quicksilver';

export const BOAT_INFO: Record<BoatId, { name: string; hex: string; fullName: string }> = {
  calypso: { name: 'Calypso', hex: '#00A8C6', fullName: 'Calypso' },
  malolo: { name: 'Malolo', hex: '#34d399', fullName: 'Malolo' },
  quicksilver: { name: 'Quicksilver', hex: '#a78bfa', fullName: 'Quicksilver' },
};

type CheckVal = '' | 'pass' | 'fail';
function cycleCheck(v: CheckVal): CheckVal { return v === '' ? 'pass' : v === 'pass' ? 'fail' : ''; }
function checkToField(c: CheckVal): string { return c === 'pass' ? '✓ Pass' : c === 'fail' ? '✗ Fail' : ''; }
function fieldToCheck(s: string): CheckVal { return (s === '✓ Pass' || s === '✓ Check') ? 'pass' : s === '✗ Fail' ? 'fail' : ''; }

const COMPASS_DIR_LETTERS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']; // clockwise from North

/**
 * Splits a saved Wind/Current field value (e.g. "NE 15 kt", or "Calm"/"None")
 * into its direction and speed parts, so the direction (compass rose) and
 * speed (existing list picker) can be edited as two separate tappable
 * controls while the field itself keeps storing one combined string - this
 * is what keeps every previously saved direction and speed intact.
 */
function splitDirSpeed(value: string, calmLabel: string): { dir: string; speed: string } {
  const v = (value || '').trim();
  if (!v) return { dir: '', speed: '' };
  if (v === calmLabel) return { dir: calmLabel, speed: '' };
  const spaceIdx = v.indexOf(' ');
  if (spaceIdx === -1) {
    return COMPASS_DIR_LETTERS.includes(v) ? { dir: v, speed: '' } : { dir: '', speed: v };
  }
  const first = v.slice(0, spaceIdx);
  return COMPASS_DIR_LETTERS.includes(first)
    ? { dir: first, speed: v.slice(spaceIdx + 1).trim() }
    : { dir: '', speed: v };
}

/** Recombines a direction and speed back into the single saved Wind/Current field value. */
function joinDirSpeed(dir: string, speed: string, calmLabel: string): string {
  if (dir === calmLabel) return calmLabel;
  if (!dir) return speed;
  return speed ? `${dir} ${speed}` : dir;
}

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

interface LogData {
  id: string; status: string; vessel: BoatId; logDate: string;
  captain: string; firstMate: string; secondMate: string; crew: string; pax: string;
  trash: CheckVal; cbm: CheckVal; blackWater: CheckVal; overboard: CheckVal; dockStation: CheckVal;
  waterFilled: CheckVal; waterAmount: string; shopRestock: CheckVal; bar: CheckVal; tablesWindows: CheckVal;
  deckSweep: CheckVal; dbr: CheckVal;
  t1depart: string; t1return: string; t2depart: string; t2return: string; t3depart: string; t3return: string;
  /* A fourth harbor pair, added for Quicksilver. Empty on every other vessel. */
  t4depart: string; t4return: string;
  /* Quicksilver Whale Watch trips: passenger count and a hand-picked crew list. */
  ww1Pax: string; ww1Crew: string; ww2Pax: string; ww2Crew: string;
  ww3Pax: string; ww3Crew: string; ww4Pax: string; ww4Crew: string;
  portEngHrs: string; stbdEngHrs: string;
  fuel: string; fuelStart: string; fuelEnd: string; fuelAdded: string; fuelPercent: string;
  stbdFuel: string; stbdFuelAdded: string; stbdFuelPercent: string;
  oilLevel: CheckVal; oilPSI: string; gearOil: string; coolant: CheckVal; temp: string;
  rudder: CheckVal; rpm: string; vdc: string; dripless: CheckVal; engMounts: CheckVal;
  stbdOilLevel: CheckVal; stbdOilPSI: string; stbdGearOil: string; stbdCoolant: CheckVal; stbdTemp: string;
  stbdRudder: CheckVal; stbdRpm: string; stbdVdc: string; stbdDripless: CheckVal; stbdEngMounts: CheckVal;
  genOil: CheckVal; genPSI: string; genCoolant: CheckVal; genOutput: string;
  gen2Oil: CheckVal; gen2PSI: string; gen2Coolant: CheckVal; gen2Output: string;
  bilgePumps: CheckVal; h2oAlarms: CheckVal; seaFire: CheckVal; radar: CheckVal; gps: CheckVal;
  ais: CheckVal; fireBracket: CheckVal; loudHailer: CheckVal; horn: CheckVal; compassLight: CheckVal;
  navLights: CheckVal; nucLights: CheckVal; monVhf16: CheckVal; waterTight: CheckVal; windlass: CheckVal;
  firePump: CheckVal; aed: CheckVal; o2: CheckVal; wipers: CheckVal; boatHook: CheckVal;
  diveFlag: CheckVal; permitFlag: CheckVal; inverter: CheckVal; anchorShackle: CheckVal;
  sternLadder: CheckVal; spectraLine: CheckVal; glassSeals: CheckVal;
  safetyBriefings: string; crewBriefing: CheckVal; paxBriefing: CheckVal; escapeHatches: CheckVal;
  crewSafetyBriefing: string; topicDiscussed: string;
  emergLights: CheckVal; clearPath: CheckVal; pumpLazarettes: CheckVal;
  s1dest: string; s1timeIn: string; s1timeOut: string; s1wind: string; s1vis: string; s1current: string; s1mooring: string;
  s2dest: string; s2timeIn: string; s2timeOut: string; s2wind: string; s2vis: string; s2current: string; s2mooring: string;
  dcPax: string; dcCaptain: string; dcCrew: string; dcMusician: string;
  /* Dinner cruise: the captain typed the musician or chose No Musician on this log. */
  dcMusicianConfirmed: string;
  /* Dinner cruise: Hawaii-time stamp of the confirmed entry popup save. */
  dcEntryStamp: string;
  /* Malolo PM Snorkel */
  pmCaptain: string; pmFirstMate: string; pmSecondMate: string; pmCrew: string; pmPax: string;
  pmDest: string; pmTimeIn: string; pmTimeOut: string; pmWind: string; pmVis: string; pmCurrent: string; pmMooring: string;
  pm2Dest: string; pm2TimeIn: string; pm2TimeOut: string; pm2Wind: string; pm2Vis: string; pm2Current: string; pm2Mooring: string;
  /* Malolo Sunset Cocktail Cruise */
  ssCaptain: string; ssCrew: string; ssPax: string; ssMusician: string;
  ssDest: string; ssTimeIn: string; ssTimeOut: string;
  radio1: CheckVal; radio2: CheckVal; radio3: CheckVal; radio4: CheckVal;
  amAloha: string; dcAloha: string;
  epirbTest: CheckVal; epirbDate: string; initials: string; notes: string; sideProjects: string;
  weather: string; seaState: string; wind: string;
  opsNotes: string; incidents: string; maintenance: string;
  lastEdited: string; lastEditedBy: string; pdfUrl: string;
}

function emptyLog(boatId: BoatId, date: string): LogData {
  return {
    id:'', status:'Draft', vessel:boatId, logDate:date,
    captain:'', firstMate:'', secondMate:'', crew:'', pax:'',
    trash:'', cbm:'', blackWater:'', overboard:'', dockStation:'',
    waterFilled:'', waterAmount:'', shopRestock:'', bar:'', tablesWindows:'',
    deckSweep:'', dbr:'',
    t1depart:'', t1return:'', t2depart:'', t2return:'', t3depart:'', t3return:'', t4depart:'', t4return:'',
    ww1Pax:'', ww1Crew:'', ww2Pax:'', ww2Crew:'', ww3Pax:'', ww3Crew:'', ww4Pax:'', ww4Crew:'',
    portEngHrs:'', stbdEngHrs:'',
    fuel:'', fuelStart:'', fuelEnd:'', fuelAdded:'', fuelPercent:'',
    stbdFuel:'', stbdFuelAdded:'', stbdFuelPercent:'',
    oilLevel:'', oilPSI:'', gearOil:'', coolant:'', temp:'',
    rudder:'', rpm:'', vdc:'', dripless:'', engMounts:'',
    stbdOilLevel:'', stbdOilPSI:'', stbdGearOil:'', stbdCoolant:'', stbdTemp:'',
    stbdRudder:'', stbdRpm:'', stbdVdc:'', stbdDripless:'', stbdEngMounts:'',
    genOil:'', genPSI:'', genCoolant:'', genOutput:'',
    gen2Oil:'', gen2PSI:'', gen2Coolant:'', gen2Output:'',
    bilgePumps:'', h2oAlarms:'', seaFire:'', radar:'', gps:'',
    ais:'', fireBracket:'', loudHailer:'', horn:'', compassLight:'',
    navLights:'', nucLights:'', monVhf16:'', waterTight:'', windlass:'',
    firePump:'', aed:'', o2:'', wipers:'', boatHook:'',
    diveFlag:'', permitFlag:'', inverter:'', anchorShackle:'',
    sternLadder:'', spectraLine:'', glassSeals:'',
    safetyBriefings:'', crewBriefing:'', paxBriefing:'', escapeHatches:'',
    crewSafetyBriefing:'', topicDiscussed:'',
    emergLights:'', clearPath:'', pumpLazarettes:'',
    s1dest:'', s1timeIn:'', s1timeOut:'', s1wind:'', s1vis:'', s1current:'', s1mooring:'',
    s2dest:'', s2timeIn:'', s2timeOut:'', s2wind:'', s2vis:'', s2current:'', s2mooring:'',
    dcPax:'', dcCaptain:'', dcCrew:'', dcMusician:'', dcMusicianConfirmed:'', dcEntryStamp:'',
    pmCaptain:'', pmFirstMate:'', pmSecondMate:'', pmCrew:'', pmPax:'',
    pmDest:'', pmTimeIn:'', pmTimeOut:'', pmWind:'', pmVis:'', pmCurrent:'', pmMooring:'',
    pm2Dest:'', pm2TimeIn:'', pm2TimeOut:'', pm2Wind:'', pm2Vis:'', pm2Current:'', pm2Mooring:'',
    ssCaptain:'', ssCrew:'', ssPax:'', ssMusician:'',
    ssDest:'', ssTimeIn:'', ssTimeOut:'',
    radio1:'', radio2:'', radio3:'', radio4:'',
    amAloha:'', dcAloha:'',
    epirbTest:'', epirbDate:'', initials:'', notes:'', sideProjects:'',
    weather:'', seaState:'', wind:'',
    opsNotes:'', incidents:'', maintenance:'',
    lastEdited:'', lastEditedBy:'', pdfUrl:'',
  };
}

function parseLog(node: any): LogData | null {
  if (!node?.id) return null;
  const fv = node.fieldValues ?? {};
  const g = (k: string) => fv[k] ?? fv['/attributes/'+k] ?? '';
  return {
    id: node.id, status: g('@sttus')||'Draft', vessel: (g('@vessl')||'calypso') as BoatId,
    logDate: (g('@lgdat')||'').slice(0,10)||todayStr(),
    captain: g('@captn'), firstMate: g('@fstmte'), secondMate: g('@sndmte'), crew: g('@crew'), pax: g('@pax'),
    trash: fieldToCheck(g('@trash')), cbm: fieldToCheck(g('@cbm')), blackWater: fieldToCheck(g('@bkpmp')),
    overboard: fieldToCheck(g('@ovrbd')), dockStation: fieldToCheck(g('@dock')),
    waterFilled: fieldToCheck(g('@watrf')), waterAmount: g('@watam'), shopRestock: fieldToCheck(g('@shop')),
    bar: fieldToCheck(g('@bar')), tablesWindows: fieldToCheck(g('@tblwn')),
    deckSweep: fieldToCheck(g('@dkswp')), dbr: fieldToCheck(g('@dbr')),
    t1depart: g('@tr1dh'), t1return: g('@tr1rh'), t2depart: g('@tr2dh'), t2return: g('@tr2rh'),
    t3depart: g('@tr3dh'), t3return: g('@tr3rh'), t4depart: g('@tr4dh'), t4return: g('@tr4rh'),
    ww1Pax: g('@ww1pax'), ww1Crew: g('@ww1crw'), ww2Pax: g('@ww2pax'), ww2Crew: g('@ww2crw'),
    ww3Pax: g('@ww3pax'), ww3Crew: g('@ww3crw'), ww4Pax: g('@ww4pax'), ww4Crew: g('@ww4crw'),
    portEngHrs: g('@pengh'), stbdEngHrs: g('@sengh'),
    fuel: g('@fustr'), fuelStart: g('@fustr'), fuelEnd: g('@fuend'), fuelAdded: g('@fuadd'), fuelPercent: g('@fustr'),
    stbdFuel: g('@sbfue'), stbdFuelAdded: g('@sbfad'), stbdFuelPercent: g('@sbfue'),
    oilLevel: fieldToCheck(g('@enoil')), oilPSI: g('@oipsi'), gearOil: g('@gotmp'),
    coolant: fieldToCheck(g('@coolt')), temp: g('@temp'), rudder: fieldToCheck(g('@ruddr')),
    rpm: g('@rpm'), vdc: g('@vdc'), dripless: fieldToCheck(g('@drpls')), engMounts: fieldToCheck(g('@engmt')),
    stbdOilLevel: fieldToCheck(g('@sboil')), stbdOilPSI: g('@sboip'), stbdGearOil: g('@sbgeo'),
    stbdCoolant: fieldToCheck(g('@sbcool')), stbdTemp: g('@sbtmp'), stbdRudder: fieldToCheck(g('@sbrud')),
    stbdRpm: g('@sbrpm'), stbdVdc: g('@sbdvc'), stbdDripless: fieldToCheck(g('@sbdrp')), stbdEngMounts: fieldToCheck(g('@sbenm')),
    genOil: fieldToCheck(g('@genoi')), genPSI: g('@genps'), genCoolant: fieldToCheck(g('@gencl')), genOutput: g('@genop'),
    gen2Oil: fieldToCheck(g('@gn2oi')), gen2PSI: g('@gn2ps'), gen2Coolant: fieldToCheck(g('@gn2cl')), gen2Output: g('@gn2op'),
    bilgePumps: fieldToCheck(g('@bilge')), h2oAlarms: fieldToCheck(g('@h2oal')), seaFire: fieldToCheck(g('@seafr')),
    radar: fieldToCheck(g('@radar')), gps: fieldToCheck(g('@gps')),
    ais: fieldToCheck(g('@ais')), fireBracket: fieldToCheck(g('@fireb')), loudHailer: fieldToCheck(g('@loudh')),
    horn: fieldToCheck(g('@horn')), compassLight: fieldToCheck(g('@cmpls')),
    navLights: fieldToCheck(g('@navlt')), nucLights: fieldToCheck(g('@nuclt')), monVhf16: fieldToCheck(g('@monvh')),
    waterTight: fieldToCheck(g('@wthtc')), windlass: fieldToCheck(g('@anchr')),
    firePump: fieldToCheck(g('@firpm')), aed: fieldToCheck(g('@aed')), o2: fieldToCheck(g('@o2')),
    wipers: fieldToCheck(g('@wipers')), boatHook: fieldToCheck(g('@bthok')),
    diveFlag: fieldToCheck(g('@dvflg')), permitFlag: fieldToCheck(g('@pmflg')), inverter: fieldToCheck(g('@invrt')),
    anchorShackle: fieldToCheck(g('@ancsh')), sternLadder: fieldToCheck(g('@strlw')),
    spectraLine: fieldToCheck(g('@spctl')), glassSeals: fieldToCheck(g('@glsbt')),
    safetyBriefings: g('@sftbr'), crewBriefing: fieldToCheck(g('@crwsb')), paxBriefing: fieldToCheck(g('@paxsb')),
    escapeHatches: fieldToCheck(g('@eschh')),
    crewSafetyBriefing: g('@csbrf'), topicDiscussed: g('@topds'),
    emergLights: fieldToCheck(g('@emrlt')), clearPath: fieldToCheck(g('@clrpt')), pumpLazarettes: fieldToCheck(g('@pmpol')),
    s1dest: g('@sn1ds'), s1timeIn: g('@sn1ti'), s1timeOut: g('@sn1to'), s1wind: g('@sn1wd'),
    s1vis: g('@sn1vs'), s1current: g('@sn1cr'), s1mooring: g('@sn1mr'),
    s2dest: g('@sn2ds'), s2timeIn: g('@sn2ti'), s2timeOut: g('@sn2to'), s2wind: g('@sn2wd'),
    s2vis: g('@sn2vs'), s2current: g('@sn2cr'), s2mooring: g('@sn2mr'),
    dcPax: g('@dcpax'), dcCaptain: g('@dccap'), dcCrew: g('@dccrw'), dcMusician: g('@dcmus'),
    dcMusicianConfirmed: g('@dcmusc'), dcEntryStamp: g('@dcent'),
    pmCaptain: g('@pmcap'), pmFirstMate: g('@pmfm'), pmSecondMate: g('@pmsm'), pmCrew: g('@pmcrw'), pmPax: g('@pmpax'),
    pmDest: g('@pmdes'), pmTimeIn: g('@pmtin'), pmTimeOut: g('@pmtout'), pmWind: g('@pmwnd'),
    pmVis: g('@pmvis'), pmCurrent: g('@pmcur'), pmMooring: g('@pmmor'),
    pm2Dest: g('@pm2ds'), pm2TimeIn: g('@pm2ti'), pm2TimeOut: g('@pm2to'), pm2Wind: g('@pm2wd'),
    pm2Vis: g('@pm2vs'), pm2Current: g('@pm2cr'), pm2Mooring: g('@pm2mr'),
    ssCaptain: g('@sscap'), ssCrew: g('@sscrw'), ssPax: g('@sspax'), ssMusician: g('@ssmus'),
    ssDest: g('@ssdes'), ssTimeIn: g('@sstin'), ssTimeOut: g('@sstout'),
    radio1: fieldToCheck(g('@rad1')), radio2: fieldToCheck(g('@rad2')), radio3: fieldToCheck(g('@rad3')), radio4: fieldToCheck(g('@rad4')),
    amAloha: g('@amalb'), dcAloha: g('@dcalb'),
    epirbTest: fieldToCheck(g('@epirt')), epirbDate: (g('@epird')||'').slice(0,10),
    initials: g('@initl'), notes: g('@notes'), sideProjects: g('@sidpr'),
    weather: g('@weath'), seaState: g('@sea'), wind: g('@wind'),
    opsNotes: g('@opnot'), incidents: g('@incdt'), maintenance: g('@mtnce'),
    lastEdited: g('@lstedt'), lastEditedBy: g('@edtby'), pdfUrl: g('@pdfurl'),
  };
}

interface CaptainDailyLogProps { boatId: BoatId; onBack: () => void; initialDate?: string; initialCaptainName?: string; }

function isCompleted(s: string): boolean {
  return s === 'Complete' || s === 'Signed' || s === 'complete' || s === 'signed';
}

function useOnlineStatus() {
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  useEffect(() => {
    const up = () => setOnline(true);
    const dn = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', dn);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', dn); };
  }, []);
  return online;
}

/* ── Auto-fill helpers ── */

type AutoFillResult = {
  captain: string;
  firstMate: string;
  secondMate: string;
  crew: string;
  dcCaptain: string;
  dcCrew: string;
  /* Malolo PM Snorkel */
  pmCaptain: string;
  pmFirstMate: string;
  pmSecondMate: string;
  pmCrew: string;
  /* Malolo Sunset Cruise */
  ssCaptain: string;
  ssCrew: string;
  messages: string[];
  missing: string[];
};

function classifyShifts(shifts: Shift[], logDate: string, boatId: BoatId): AutoFillResult {
  const messages: string[] = [];
  const missing: string[] = [];
  const boatName = BOAT_INFO[boatId]?.name ?? boatId;

  /* Filter: matching vessel only, matching date */
  const regex = new RegExp(boatId, 'i');
  const vesselShifts = shifts.filter(s => {
    const vesselMatch = regex.test(s.vessel || '');
    const shiftDate = (s.date || '').slice(0, 10);
    const dateMatch = shiftDate === logDate;
    return vesselMatch && dateMatch;
  });

  const emptyResult: AutoFillResult = {
    captain: '', firstMate: '', secondMate: '', crew: '',
    dcCaptain: '', dcCrew: '',
    pmCaptain: '', pmFirstMate: '', pmSecondMate: '', pmCrew: '',
    ssCaptain: '', ssCrew: '',
    messages: [], missing: [],
  };

  if (vesselShifts.length === 0) {
    return {
      ...emptyResult,
      messages: [`No ${boatName} schedule data found for this date.`],
      missing: ['Captain', 'Crew'],
    };
  }

  /* Exclude seaman/engineer (same as MobileDashboard) */
  const isExcluded = (s: Shift) => /\b(seaman|engineer)\b/i.test(s.role);
  const eligible = vesselShifts.filter(s => !isExcluded(s));

  /* Captain classifier */
  const isCaptain = (s: Shift) => /\b(captain|capt)\b/i.test(s.role.toLowerCase());

  /* Mate classifiers */
  const isFirstMate = (s: Shift) => /\b(1st|first)[\s-]?mate\b/i.test(s.role.toLowerCase());
  const isSecondMate = (s: Shift) => /\b(2nd|second)[\s-]?mate\b/i.test(s.role.toLowerCase());

  /* ── Malolo: AM / PM / Sunset split ── */
  if (boatId === 'malolo') {
    /* Sunset: matches sunset, cocktail in role or department */
    const isSunset = (s: Shift) => {
      const r = s.role.toLowerCase().trim().replace(/\s+/g, ' ');
      const dept = (s.department || '').toLowerCase().trim().replace(/\s+/g, ' ');
      const combined = `${r} ${dept}`;
      return /sunset|cocktail/i.test(combined)
        || /\bSC\b/i.test(r) || /\bSC\b/i.test(dept)
        || /\bCC\b/i.test(r) || /\bCC\b/i.test(dept)
        || /\bSS\b/i.test(r) || /\bSS\b/i.test(dept)
        || r.includes('malolo sunset');
    };

    const isAM = (s: Shift) => {
      if (isSunset(s)) return false;
      if (/am/i.test(s.role)) return true;
      if (/pm/i.test(s.role)) return false;
      return /\bAM\b/i.test(s.startTime);
    };

    const isPM = (s: Shift) => {
      if (isSunset(s) || isAM(s)) return false;
      if (/pm/i.test(s.role)) return true;
      return /\bPM\b/i.test(s.startTime);
    };

    const amShifts = eligible.filter(isAM);
    const pmShifts = eligible.filter(isPM);
    const sunsetShifts = eligible.filter(isSunset);

    /* AM Snorkel */
    const amCaptains = amShifts.filter(isCaptain);
    const amFirstMates = amShifts.filter(isFirstMate);
    const amSecondMates = amShifts.filter(isSecondMate);
    const amCrew = amShifts.filter(s => !isCaptain(s) && !isFirstMate(s) && !isSecondMate(s));

    /* PM Snorkel */
    const pmCaptains = pmShifts.filter(isCaptain);
    const pmFirstMates = pmShifts.filter(isFirstMate);
    const pmSecondMates = pmShifts.filter(isSecondMate);
    const pmCrew = pmShifts.filter(s => !isCaptain(s) && !isFirstMate(s) && !isSecondMate(s));

    /* Sunset Cruise */
    const ssCaptains = sunsetShifts.filter(isCaptain);
    const ssCrew = sunsetShifts.filter(s => !isCaptain(s));

    const result: AutoFillResult = {
      ...emptyResult,
      captain: amCaptains.map(s => s.employeeName).join(', '),
      firstMate: amFirstMates.map(s => s.employeeName).join(', '),
      secondMate: amSecondMates.map(s => s.employeeName).join(', '),
      crew: amCrew.map(s => s.employeeName).join(', '),
      pmCaptain: pmCaptains.map(s => s.employeeName).join(', '),
      pmFirstMate: pmFirstMates.map(s => s.employeeName).join(', '),
      pmSecondMate: pmSecondMates.map(s => s.employeeName).join(', '),
      pmCrew: pmCrew.map(s => s.employeeName).join(', '),
      ssCaptain: ssCaptains.map(s => s.employeeName).join(', '),
      ssCrew: ssCrew.map(s => s.employeeName).join(', '),
      messages: [],
      missing: [],
    };

    /* Distribute crew into mate slots if no explicit mates */
    const distMates = (captains: string[], crewArr: Shift[]) => {
      let fm = '';
      let sm = '';
      let c = crewArr.map(s => s.employeeName).join(', ');
      if (crewArr.length >= 1) {
        fm = crewArr[0].employeeName;
        const rem = crewArr.slice(1);
        if (rem.length >= 1) {
          sm = rem[0].employeeName;
          c = rem.slice(1).map(s => s.employeeName).join(', ');
        } else { c = ''; sm = ''; }
      }
      return { fm, sm, c };
    };

    if (!result.firstMate && amCrew.length >= 1) {
      const d = distMates(amCaptains.map(s => s.employeeName), amCrew);
      result.firstMate = d.fm; result.secondMate = result.secondMate || d.sm; result.crew = d.c;
    }
    if (!result.pmFirstMate && pmCrew.length >= 1) {
      const d = distMates(pmCaptains.map(s => s.employeeName), pmCrew);
      result.pmFirstMate = d.fm; result.pmSecondMate = result.pmSecondMate || d.sm; result.pmCrew = d.c;
    }

    const dateDisplay = new Date(logDate + 'T12:00:00').toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
    });
    messages.push(`Auto-filled from Homebase schedule for ${dateDisplay}.`);

    if (!result.captain) missing.push('AM Captain');
    if (!result.pmCaptain) missing.push('PM Snorkel Captain');
    if (!result.ssCaptain) missing.push('Sunset Cruise Captain');

    return { ...result, messages, missing };
  }

  /* ── Original: Calypso / Quicksilver Snorkel + Dinner Cruise split ── */

  /* DC classifier: matches DC, Dinner Cruise, Dinner in role or department */
  const isDC = (s: Shift) => {
    const r = s.role.toLowerCase().trim().replace(/\s+/g, ' ');
    const stripped = r.replace(/[^a-z0-9\s]/g, '');
    const dept = (s.department || '').toLowerCase().trim().replace(/\s+/g, ' ');
    return /\bdc\b/i.test(r) || /\bdc\b/i.test(stripped)
      || r.includes('dinner cruise') || r.includes('dinner')
      || dept.includes('dinner cruise') || dept.includes('dinner')
      || /\bdc\b/i.test(dept);
  };

  const snorkelShifts = eligible.filter(s => !isDC(s));
  const dinnerShifts = eligible.filter(s => isDC(s));

  /* Snorkel classification */
  const snorkelCaptains = snorkelShifts.filter(isCaptain);
  const snorkelFirstMates = snorkelShifts.filter(isFirstMate);
  const snorkelSecondMates = snorkelShifts.filter(isSecondMate);
  const snorkelCrew = snorkelShifts.filter(s => !isCaptain(s) && !isFirstMate(s) && !isSecondMate(s));

  /* Dinner classification */
  const dinnerCaptains = dinnerShifts.filter(isCaptain);
  const dinnerCrew = dinnerShifts.filter(s => !isCaptain(s));

  /* Build results */
  const result: AutoFillResult = {
    ...emptyResult,
    captain: snorkelCaptains.map(s => s.employeeName).join(', '),
    firstMate: snorkelFirstMates.map(s => s.employeeName).join(', '),
    secondMate: snorkelSecondMates.map(s => s.employeeName).join(', '),
    crew: snorkelCrew.map(s => s.employeeName).join(', '),
    dcCaptain: dinnerCaptains.map(s => s.employeeName).join(', '),
    dcCrew: dinnerCrew.map(s => s.employeeName).join(', '),
  };

  /* If no explicit 1st/2nd mate found, distribute crew into mate slots */
  if (!result.firstMate && snorkelCrew.length >= 1) {
    result.firstMate = snorkelCrew[0].employeeName;
    const remaining = snorkelCrew.slice(1);
    if (!result.secondMate && remaining.length >= 1) {
      result.secondMate = remaining[0].employeeName;
      result.crew = remaining.slice(1).map(s => s.employeeName).join(', ');
    } else {
      result.crew = remaining.map(s => s.employeeName).join(', ');
    }
  } else if (!result.secondMate && snorkelCrew.length >= (result.firstMate ? 1 : 2)) {
    const startIdx = result.firstMate ? 0 : 1;
    result.secondMate = snorkelCrew[startIdx]?.employeeName || '';
    result.crew = snorkelCrew.slice(startIdx + 1).map(s => s.employeeName).join(', ');
  }

  /* Status messages */
  const dateDisplay = new Date(logDate + 'T12:00:00').toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
  });
  messages.push(`Auto-filled from Homebase schedule for ${dateDisplay}.`);

  if (!result.captain) missing.push('Captain');
  if (!result.firstMate && !result.secondMate && !result.crew) missing.push('Crew');
  if (!result.dcCaptain) missing.push('Dinner Cruise Captain');
  if (!result.dcCrew) missing.push('Dinner Cruise Crew');

  return { ...result, messages, missing };
}

/* ── Inline editable field component ── */

function bringFieldIntoView(element: HTMLElement) {
  window.setTimeout(() => element.scrollIntoView({ block: 'center', behavior: 'smooth' }), 200);
}

function InlineInput({ value, onChange, className, placeholder, type = 'text', fieldId, inputMode }: {
  value: string; onChange: (v: string) => void; className?: string; placeholder?: string; type?: string;
  fieldId?: string; inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
}) {
  return (
    <input
      id={fieldId}
      data-field-id={fieldId}
      type={type}
      inputMode={inputMode}
      value={value}
      onFocus={event => bringFieldIntoView(event.currentTarget)}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      className={cn(
        'w-full bg-transparent border-none outline-none px-0.5 min-w-0',
        'text-inherit font-inherit text-[15px]',
        className,
      )}
    />
  );
}

function InlineTextArea({ value, onChange, fieldId }: { value: string; onChange: (v: string) => void; fieldId?: string }) {
  return (
    <textarea
      id={fieldId}
      data-field-id={fieldId}
      value={value}
      onFocus={event => bringFieldIntoView(event.currentTarget)}
      onChange={event => onChange(event.target.value)}
      rows={3}
      className="w-full resize-y bg-transparent px-0.5 py-1 text-[15px] font-inherit text-inherit outline-none"
    />
  );
}

function InlineSelect({ value, onChange, options, fieldId }: {
  value: string; onChange: (v: string) => void; options: { id: string; label: string }[];
  fieldId?: string;
}) {
  return (
    <select
      id={fieldId}
      data-field-id={fieldId}
      value={value}
      onChange={e => onChange(e.target.value)}
      className="w-full bg-transparent border-none outline-none text-[15px] cursor-pointer min-h-[22px]"
    >
      <option value="">—</option>
      {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );
}

const WHALE_WATCH_TRIPS = [1, 2, 3, 4] as const;
type WhaleWatchTripNumber = (typeof WHALE_WATCH_TRIPS)[number];
type WhaleWatchField = `ww${WhaleWatchTripNumber}${'Pax' | 'Crew'}`;

/** Crew a Whale Watch trip can be staffed from: today's eligible shifts on this vessel. */
function whaleWatchCrewNames(shifts: Shift[], logDate: string, boatId: BoatId): string[] {
  const regex = new RegExp(boatId, 'i');
  const names = shifts
    .filter(s => regex.test(s.vessel || '') && (s.date || '').slice(0, 10) === logDate)
    .filter(s => !/\b(seaman|engineer)\b/i.test(s.role))
    .map(s => (s.employeeName || '').trim())
    .filter(Boolean);
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

/**
 * Crew list for one Whale Watch trip. Stored as the same comma-separated names the
 * rest of the log uses, so it reads back in every export without a parser.
 */
function WhaleWatchCrew({
  trip, names, roster, onChange, fieldId,
}: {
  trip: WhaleWatchTripNumber;
  names: string[];
  roster: string[];
  onChange: (value: string) => void;
  fieldId: string;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const label = `Whale Watch ${trip}`;
  const selected = names.map(n => n.trim()).filter(Boolean);
  /* A name saved earlier stays choosable even when today's roster no longer lists it. */
  const choices = [...new Set([...roster, ...selected])].sort((a, b) => a.localeCompare(b));

  const toggle = (name: string) => {
    const next = selected.includes(name)
      ? selected.filter(n => n !== name)
      : [...selected, name];
    onChange(next.join(', '));
  };

  return (
    <>
      <button
        type="button"
        id={fieldId}
        data-field-id={fieldId}
        onClick={() => setPickerOpen(true)}
        aria-label={`${label} — choose crew members`}
        className={cn(
          'w-full border-b-[1.8px] border-[#111] min-h-[22px] text-left',
          'text-[15px] font-extrabold italic',
          selected.length === 0 && 'text-gray-400 font-normal not-italic',
        )}
      >
        {selected.length > 0 ? selected.join(', ') : 'Tap to select crew'}
      </button>
      {pickerOpen && (
        <div className="fixed inset-0 z-[9999] flex flex-col bg-white text-[#111]" role="dialog" aria-modal="true" aria-label={`${label} crew`}>
          <header className="flex min-h-16 items-center justify-between gap-3 border-b border-[#ddd] px-4">
            <div className="min-w-0">
              <p className="truncate text-sm font-black">{label} — Crew Members</p>
              <p className="truncate text-xs text-[#666]">
                {selected.length === 0 ? 'No crew selected' : `${selected.length} selected`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              aria-label={`Close ${label} crew picker`}
              className="min-h-11 min-w-11 shrink-0 rounded-xl border border-[#ddd] text-lg"
            >
              ✕
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
            {choices.length === 0 ? (
              <p className="text-sm text-[#666]">No scheduled crew for this vessel on this date.</p>
            ) : (
              <ul className="space-y-2">
                {choices.map(name => {
                  const isOn = selected.includes(name);
                  return (
                    <li key={name}>
                      <button
                        type="button"
                        onClick={() => toggle(name)}
                        aria-pressed={isOn}
                        className={cn(
                          'flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border px-3 text-sm font-bold',
                          isOn ? 'border-[#111] bg-[#111] text-white' : 'border-[#ccc] bg-white text-[#111]',
                        )}
                      >
                        <span className="min-w-0 truncate text-left">{name}</span>
                        <span aria-hidden="true">{isOn ? '✓' : '+'}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="border-t border-[#ddd] p-4">
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              className="min-h-12 w-full rounded-xl bg-[#111] text-sm font-black text-white"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function WhaleWatchTrips({ log, roster, update, numberOnly }: {
  log: LogData;
  roster: string[];
  update: <K extends keyof LogData>(k: K, v: LogData[K]) => void;
  numberOnly: (value: string) => string;
}) {
  return (
    <div>
      {WHALE_WATCH_TRIPS.map((trip, index) => {
        const paxKey = `ww${trip}Pax` as WhaleWatchField;
        const crewKey = `ww${trip}Crew` as WhaleWatchField;
        const crewNames = String(log[crewKey] || '').split(',').map(n => n.trim()).filter(Boolean);
        return (
          <div key={trip} className={index === 0 ? '' : 'mt-3 border-t border-dashed border-[#bbb] pt-3'}>
            <div className="font-black italic m-0 mb-1 border-b border-[#555] pb-1">Whale Watch {trip}</div>
            <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
              <span className="whitespace-nowrap">Passenger Count:</span>
              <div className="border-b-[1.8px] border-[#111] min-h-[22px]">
                <InlineInput
                  fieldId={`field-${paxKey}`}
                  value={log[paxKey]}
                  onChange={v => update(paxKey, numberOnly(v))}
                  type="number"
                  inputMode="numeric"
                  placeholder="—"
                />
              </div>
            </div>
            <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic mt-1.5">
              <span className="whitespace-nowrap">Crew Members:</span>
              <WhaleWatchCrew
                trip={trip}
                names={crewNames}
                roster={roster}
                fieldId={`field-${crewKey}`}
                onChange={v => update(crewKey, v)}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CaptainLogPhoneStyles() {
  return (
    <style>{`
      @media (max-width: 767px) {
        .captain-log-phone { min-width: 0; overflow-x: clip; }
        .captain-log-phone .captain-log-sheet { padding: 1rem; border-radius: 1rem; }
        .captain-log-phone .captain-log-scroll { padding: .5rem .5rem calc(6.5rem + env(safe-area-inset-bottom)); }
        .captain-log-phone .captain-log-toolbar { align-items: flex-start; flex-wrap: wrap; gap: .65rem; padding: .75rem 1rem; }
        .captain-log-phone .captain-log-toolbar > div { flex-wrap: wrap; gap: .5rem; }
        .captain-log-phone .captain-log-toolbar input[type=\"date\"] { min-height: 44px; }
        .captain-log-phone .grid { grid-template-columns: minmax(0, 1fr) !important; }
        .captain-log-phone [class*='grid-cols-['] { grid-template-columns: minmax(0, 1fr) !important; }
        .captain-log-phone .captain-log-check-row { grid-template-columns: max-content minmax(0, 1fr) !important; }
        .captain-log-phone input,
        .captain-log-phone select,
        .captain-log-phone textarea,
        .captain-log-phone button { min-height: 44px; }
        .captain-log-phone input,
        .captain-log-phone select { padding-top: .35rem; padding-bottom: .35rem; }
        .captain-log-phone textarea { padding-top: .55rem; padding-bottom: .55rem; }
        .captain-log-phone .captain-log-section { margin: .6rem 0; border: 1px solid #d0d7de; border-radius: .9rem; background: #fff; overflow: hidden; }
        .captain-log-phone .captain-log-section > summary { display: flex; align-items: center; justify-content: space-between; min-height: 48px; padding: .7rem .9rem; cursor: pointer; color: #0f172a; font-size: .82rem; font-weight: 900; letter-spacing: .05em; text-transform: uppercase; list-style: none; }
        .captain-log-phone .captain-log-section > summary::-webkit-details-marker { display: none; }
        .captain-log-phone .captain-log-section > summary::after { content: '⌄'; font-size: 1.15rem; transition: transform .18s ease; }
        .captain-log-phone .captain-log-section[open] > summary::after { transform: rotate(180deg); }
        .captain-log-phone .captain-log-section > .captain-log-section-body { padding: .25rem .7rem .8rem; }
        .captain-log-phone .captain-log-mobile-actions { position: fixed; left: 0; right: 0; bottom: 0; z-index: 40; display: grid; grid-template-columns: 1fr 1fr; gap: .65rem; padding: .7rem 1rem calc(.7rem + env(safe-area-inset-bottom)); background: rgba(255,255,255,.96); border-top: 1px solid rgba(15,23,42,.14); box-shadow: 0 -10px 28px rgba(15,23,42,.14); transition: transform .18s ease; }
        .captain-log-phone:focus-within .captain-log-mobile-actions { transform: translateY(120%); }
        /* The mandatory requirement warning stays readable on narrow phones. */
        .captain-log-phone .dc-req-banner { padding: .35rem .4rem .2rem !important; }
      }
    `}</style>
  );
}

/* ── Main component ── */

export function CaptainDailyLog({ boatId, onBack, initialDate, initialCaptainName }: CaptainDailyLogProps) {
  const today = todayStr();
  const [logDate, setLogDate] = useState(initialDate || today);
  const [logId, setLogId] = useState('');
  const [log, setLog] = useState<LogData>(() => emptyLog(boatId, today));
  const [loaded, setLoaded] = useState(false);
  const [cloudVersion, setCloudVersion] = useState(0);
  const cloudVersionRef = useRef(0);
  const logIdRef = useRef('');
  const logRef = useRef(log);
  const activeLoadKeyRef = useRef('');
  const isDirtyRef = useRef(false);
  const online = useOnlineStatus();
  const calendarShifts = useCalendarStore(s => s.shifts);
  const musicianSchedule = useMusicianScheduleStore(s => s.schedule);
  /* The Homebase captain / crew are the roster's word, so only an app admin may override them here. */
  const isAdmin = useGenesisRole() === 'admin';

  /**
   * The dinner-cruise gate belongs to Calypso Dinner Cruise logs only. It is decided from the
   * Homebase roster for the day (a Dinner Cruise / DC shift) or from dinner row values already on
   * the log, so other Calypso trip types keep their existing validation untouched.
   */
  const dinnerCruiseActive = useMemo(
    () => isDinnerCruiseLog(boatId, calendarShifts, logDate, log as unknown as Record<string, unknown>),
    [boatId, calendarShifts, logDate, log],
  );
  const musicianArtistSwaps = useMusicianScheduleStore(s => s.artistSwaps);

  /* Auto-fill state */
  const [autoFillStatus, setAutoFillStatus] = useState<{ messages: string[]; missing: string[] } | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState<AutoFillResult | null>(null);
  /* Dinner cruise: the captain's own musician choice (typed by hand, or a tap on confirm / No Musician). */
  const [musicianConfirmedKey, setMusicianConfirmedKey] = useState('');
  const [finalizeBlocked, setFinalizeBlocked] = useState<string | null>(null);
  const [blockedFieldId, setBlockedFieldId] = useState('field-dcPax');
  const appliedSchedulePrefill = useRef('');
  /* Dinner cruise entry popup: Hawaii clock, Homebase retry, and the save handshake. */
  const [hstNow, setHstNow] = useState(() => new Date());
  const [homebaseRetrying, setHomebaseRetrying] = useState(false);
  const [popupSaving, setPopupSaving] = useState(false);
  const [popupError, setPopupError] = useState('');

  /* Save-on-close state */
  const [isDirty, setIsDirty] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'failed' | 'conflict'>('idle');
  const [saveError, setSaveError] = useState('');
  const [showUnsavedWarning, setShowUnsavedWarning] = useState(false);
  const [remoteUpdate, setRemoteUpdate] = useState<{ lastEditedBy: string; lastEditedDate: string } | null>(null);
  const [libraryMessage, setLibraryMessage] = useState<string | null>(null);
  const libraryMsgTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* Completion validation state */
  const [completionPct, setCompletionPct] = useState(0);
  const [missingFields, setMissingFields] = useState<MissingField[]>([]);
  const [showCompletionErrors, setShowCompletionErrors] = useState(false);
  const [completingLog, setCompletingLog] = useState(false);

  const boat = BOAT_INFO[boatId] ?? BOAT_INFO.calypso;

  const loadRequestRef = useRef(0);

  /* Load one cloud record only. Form state is cleared before every boat-date fetch. */
  const loadLogFn = useCallback(async (date: string) => {
    const dateOnly = date.slice(0, 10);
    const recordId = buildCaptainLogRecordId(boat.name, dateOnly);
    const loadKey = `${boatId}:${dateOnly}:${recordId}`;
    const requestId = ++loadRequestRef.current;
    const blank: LogData = { ...emptyLog(boatId, dateOnly), id: recordId, vessel: boatId, logDate: dateOnly };

    activeLoadKeyRef.current = loadKey;
    setLoaded(false);
    setLog(blank);
    logRef.current = blank;
    setLogId(recordId);
    logIdRef.current = recordId;
    setCloudVersion(0);
    cloudVersionRef.current = 0;
    setIsDirty(false);
    isDirtyRef.current = false;
    setSaveStatus('idle');
    setSaveError('');

    try {
      const result = await loadLog(boat.name, dateOnly);
      if (activeLoadKeyRef.current !== loadKey) return;
      if (requestId !== loadRequestRef.current) return;
      if (result && result.data) {
        const restored = result.data;
        const merged: LogData = { ...blank };
        for (const key of Object.keys(blank) as (keyof LogData)[]) {
          if (key in restored) (merged as any)[key] = restored[key];
        }
        merged.id = recordId;
        merged.vessel = boatId;
        merged.logDate = dateOnly;
        setLog(merged);
        logRef.current = merged;
        setCloudVersion(result.cloudVersion);
        cloudVersionRef.current = result.cloudVersion;
      }
    } catch (error) {
      if (requestId !== loadRequestRef.current) return;
      console.warn('Failed to load Captain’s Log', error);
    }
    if (requestId === loadRequestRef.current) setLoaded(true);
  }, [boatId, boat.name]);

  /* initial load + reload on date change */
  useEffect(() => { loadLogFn(logDate); }, [logDate, loadLogFn]);

  /* Cancel old boat/date work before any new record can populate or save. */
  useEffect(() => () => {
    activeLoadKeyRef.current = '';
    loadRequestRef.current += 1;
    isDirtyRef.current = false;
  }, [boatId, logDate]);

  useEffect(() => {
    const prefillKey = `${boatId}-${logDate}-${initialCaptainName || ''}`;
    if (!loaded || !initialCaptainName || appliedSchedulePrefill.current === prefillKey) return;
    const schedule = classifyShifts(calendarShifts, logDate, boatId);
    setLog(previous => ({
      ...previous,
      captain: String(previous.captain || '').trim() || initialCaptainName,
      firstMate: String(previous.firstMate || '').trim() || schedule.firstMate,
      secondMate: String(previous.secondMate || '').trim() || schedule.secondMate,
      crew: String(previous.crew || '').trim() || schedule.crew,
      dcCaptain: String(previous.dcCaptain || '').trim() || schedule.dcCaptain,
      dcCrew: String(previous.dcCrew || '').trim() || schedule.dcCrew,
      pmCaptain: String(previous.pmCaptain || '').trim() || schedule.pmCaptain,
      pmFirstMate: String(previous.pmFirstMate || '').trim() || schedule.pmFirstMate,
      pmSecondMate: String(previous.pmSecondMate || '').trim() || schedule.pmSecondMate,
      pmCrew: String(previous.pmCrew || '').trim() || schedule.pmCrew,
      ssCaptain: String(previous.ssCaptain || '').trim() || schedule.ssCaptain,
      ssCrew: String(previous.ssCrew || '').trim() || schedule.ssCrew,
    }));
    appliedSchedulePrefill.current = prefillKey;
    setIsDirty(true);
    isDirtyRef.current = true;
  }, [boatId, calendarShifts, initialCaptainName, loaded, logDate]);

  /* keep logRef in sync with log state */
  useEffect(() => { logRef.current = log; }, [log]);

  /* The musician the Homebase schedule suggests for this date. It is a hint only, never auto-applied. */
  const scheduleMusician = useMemo(
    () => (boatId === 'calypso' ? musicianForDate(musicianSchedule, logDate, musicianArtistSwaps) : ''),
    [boatId, musicianSchedule, logDate, musicianArtistSwaps],
  );

  const checkForRemoteChanges = useCallback(async () => {
    const result = await checkVersionConflict(boat.name, logDate, cloudVersionRef.current);
    if (result.conflict) {
      setRemoteUpdate({
        lastEditedBy: result.lastEditedBy || 'another captain',
        lastEditedDate: result.lastEditedDate,
      });
    }
  }, [boat.name, logDate]);

  const handleSyncLatestLog = useCallback(async () => {
    if (isDirtyRef.current) {
      setLibraryMessage('Save your changes before syncing so nothing is lost.');
      if (libraryMsgTimer.current) clearTimeout(libraryMsgTimer.current);
      libraryMsgTimer.current = setTimeout(() => setLibraryMessage(null), 3500);
      return;
    }
    setLibraryMessage('Syncing the newest shared log...');
    await loadLogFn(logDate);
    setRemoteUpdate(null);
    setLibraryMessage('✓ Synced with the newest shared Captain’s Log.');
    if (libraryMsgTimer.current) clearTimeout(libraryMsgTimer.current);
    libraryMsgTimer.current = setTimeout(() => setLibraryMessage(null), 3500);
  }, [loadLogFn, logDate]);

  useEffect(() => {
    const interval = window.setInterval(() => { checkForRemoteChanges(); }, 20000);
    return () => window.clearInterval(interval);
  }, [checkForRemoteChanges]);

  /* Save only when the displayed form still belongs to this boat-date cloud record. */
  const doSave = useCallback(async (data: LogData): Promise<boolean> => {
    const expectedRecordId = buildCaptainLogRecordId(boat.name, logDate);
    const expectedLoadKey = `${boatId}:${logDate}:${expectedRecordId}`;
    const recordMatches = activeLoadKeyRef.current === expectedLoadKey && logIdRef.current === expectedRecordId && data.id === expectedRecordId && data.vessel === boatId && data.logDate === logDate;
    if (!recordMatches) {
      setSaveStatus('failed');
      setSaveError('This form no longer matches the requested Captain’s Log. Reloading the correct record.');
      await loadLogFn(logDate);
      return false;
    }
    setSaveStatus('saving');
    setSaveError('');
    const now = new Date().toISOString();
    /* Dinner Cruise entries are always written: the saved row is what the record must carry,
       even when a newer shared version arrived without them. Other vessels keep every field as is. */
    const dinnerFields = boatId === 'calypso'
      ? { dcPax: data.dcPax, dcMusician: data.dcMusician, dcMusicianConfirmed: data.dcMusicianConfirmed, dcEntryStamp: data.dcEntryStamp, dcCaptain: data.dcCaptain, dcCrew: data.dcCrew }
      : {};
    const base = { ...data, id: expectedRecordId, vessel: boatId, logDate, lastEdited: now, lastEditedBy: data.lastEditedBy || 'Captain', completeFormData: JSON.stringify({ ...data, ...dinnerFields }) };
    /* QuickSilver stores its official daily log HTML with the record so the library export carries
       the added Trip 4 harbor pair and Whale Watch trips. Calypso and Malolo keep their existing
       save behavior unchanged. */
    const stamped = boatId === 'quicksilver'
      ? { ...base, htmlContent: generatePrintHtml(base, boat) }
      : base;
    try {
      const result = await saveLog(boat.name, logDate, stamped as unknown as Record<string, unknown>, cloudVersionRef.current);
      if (result.success && result.recordId !== expectedRecordId) {
        setSaveStatus('failed');
        setSaveError('The cloud record identity did not match this Captain’s Log. Reloading the correct record.');
        await loadLogFn(logDate);
        return false;
      }
      if (!result.success && result.conflict) {
        // Version conflict
        setSaveStatus('conflict');
        setSaveError(`A newer version (v${result.conflict.serverVersion}) was saved on another device by ${result.conflict.lastEditedBy}. Reload the newest version before continuing.`);
        return false;
      }
      if (result.cloudSaved) {
        // Cloud save confirmed
        setCloudVersion(result.version);
        cloudVersionRef.current = result.version;
        syncLogToLibrary(boatId, logDate, stamped as unknown as Record<string, unknown>, stamped.htmlContent);
        notifyEngineDataChanged();
        const manifestDestinationSyncs = [
          { tripKey: 'am_snorkel' as const, destinations: [stamped.s1dest, stamped.s2dest] },
          { tripKey: 'pm_snorkel' as const, destinations: [stamped.pmDest, stamped.pm2Dest] },
        ].filter((entry) => entry.destinations.some((destination) => destination.trim()));
        try {
          await Promise.all(
            manifestDestinationSyncs.map((entry) =>
              syncManifestDestinationsForCaptainLog(boatId, logDate, entry.tripKey, entry.destinations),
            ),
          );
        } catch (syncError) {
          console.warn('Captain’s Log saved but matching manifest destinations could not refresh yet.', syncError);
        }
        setSaveStatus('saved');
        setIsDirty(false);
        isDirtyRef.current = false;
        return true;
      }
      // Offline-only save
      setSaveStatus('saved');
      setIsDirty(false);
      isDirtyRef.current = false;
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn('Save failed', e);
      setSaveStatus('failed');
      setSaveError(msg);
      return false;
    }
  }, [boat.name, boatId, loadLogFn, logDate]);

  useFrogoUpdateProtection({
    id: `captains-log:${boatId}:${logDate}`,
    isDirty: () => isDirtyRef.current,
    isBusy: () => saveStatus === 'saving' || completingLog,
    save: () => doSave(logRef.current),
    snapshot: () => ({ boatId, logDate }),
  });

  /* Save Log button — save and stay, with cloud confirmation */
  const handleSaveLog = useCallback(async () => {
    if (libraryMsgTimer.current) clearTimeout(libraryMsgTimer.current);
    setLibraryMessage('Saving to the shared cloud library...');
    const ok = await doSave(logRef.current);
    if (ok) {
      const result = await verifyLogSaved(boat.name, logDate);
      if (result.saved) {
        setLibraryMessage("✓ Captain's Log saved to the shared cloud library.");
      } else {
        setLibraryMessage('⚠ Saved offline — will sync when back online.');
      }
      libraryMsgTimer.current = setTimeout(() => setLibraryMessage(null), 3000);
    } else {
      setLibraryMessage(null);
    }
  }, [doSave, boat.name, logDate]);

  /* Close Log button — save, verify cloud confirmation, then close */
  const handleCloseLog = useCallback(async () => {
    const ok = await doSave(logRef.current);
    if (!ok) return;
    const verified = await verifyLogSaved(boat.name, logDate);
    if (!verified.saved) {
      setSaveStatus('failed');
      setSaveError('Save verification failed — the record could not be read back from cloud. Please try again.');
      return;
    }
    onBack();
  }, [doSave, boat.name, logDate, onBack]);

  /* save on field blur */
  const handleBlur = useCallback(() => {
    if (isDirtyRef.current) {
      doSave(logRef.current);
    }
  }, [doSave]);

  /* Clean up only. Unmount writes can target a stale boat-date closure. */
  useEffect(() => () => {
    if (libraryMsgTimer.current) clearTimeout(libraryMsgTimer.current);
  }, []);

  /* Save only the active validated record when the app backgrounds. */
  useEffect(() => {
    const handler = () => {
      /* A draft autosaves when the app backgrounds. A Dinner Cruise log that still owes its entry is
         not written from here, so leaving the app never finalizes half of it on its own. */
      if (document.visibilityState === 'hidden' && isDirtyRef.current && !dinnerPopupOpenRef.current) {
        void doSave(logRef.current);
      }
      if (document.visibilityState === 'visible') {
        /* Resuming the log re-checks the Hawaii clock, so the 5 PM popup appears at once. */
        setHstNow(new Date());
        /* Reloading would drop whatever the captain has not saved yet, popup entries included. */
        if (!isDirtyRef.current && !dinnerPopupOpenRef.current) {
          void loadLogFn(logDate);
        }
        syncOfflineLogs().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handler);
    return () => document.removeEventListener('visibilitychange', handler);
  }, [doSave, loadLogFn, logDate]);

  /* sync offline logs when coming online */
  useEffect(() => {
    if (online) {
      syncOfflineLogs().catch(() => {});
    }
  }, [online]);

  /* warn on browser tab close if unsaved, and whenever the mandatory entry is still owed */
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (isDirtyRef.current || dinnerPopupOpenRef.current) {
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  /* While the popup is up, the page behind it must not scroll (iPhone Safari scrolls the body,
     not just the element under the finger). The ref keeps this guard above the popup state
     it watches, and the observer re-applies it if the page behind fights for the body. */
  useEffect(() => {
    let previous = '';
    let locked = false;
    const sync = () => {
      if (dinnerPopupOpenRef.current && !locked) {
        previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        locked = true;
      } else if (!dinnerPopupOpenRef.current && locked) {
        document.body.style.overflow = previous;
        locked = false;
      }
    };
    /* The popup opens after mount, so the body is checked as the page changes rather than once. */
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { attributes: true, attributeFilter: ['style', 'class'] });
    sync();
    return () => {
      observer.disconnect();
      if (locked) document.body.style.overflow = previous;
    };
  }, []);

  /* update a single field — mark dirty, no autosave */
  const update = useCallback(<K extends keyof LogData>(key: K, value: LogData[K]) => {
    setLog(prev => ({ ...prev, [key]: value }));
    setIsDirty(true);
    isDirtyRef.current = true;
  }, []);

  /* Dinner cruise: typing a musician name, or tapping No Musician, is the captain's own entry.
     It is stamped on the log so the confirmation survives a save and reload. The in-memory key is
     the boat-date it was made on, so one log's choice never carries over to the next date. */
  const musicianConfirmKey = `${boatId}:${logDate}`;
  const setMusicianByHand = useCallback((value: string) => {
    setMusicianConfirmedKey(`${boatId}:${logDate}`);
    setLog(prev => ({ ...prev, dcMusician: value, dcMusicianConfirmed: 'yes' }));
    setIsDirty(true);
    isDirtyRef.current = true;
  }, [boatId, logDate]);

  /* Clearing the name keeps the confirmation, so an empty musician is what blocks, not an old flag. */
  const musicianConfirmedNow =
    musicianConfirmedKey === musicianConfirmKey || isMusicianConfirmed(log as unknown as Record<string, unknown>);

  /* Recalculate completion on log change */
  useEffect(() => {
    const pct = getCompletionPercentage(log as unknown as Record<string, unknown>, boatId);
    setCompletionPct(pct);
    if (showCompletionErrors) {
      const missing = getMissingRequiredFields(log as unknown as Record<string, unknown>, boatId);
      setMissingFields(missing);
    }
  }, [log, boatId, showCompletionErrors]);

  /* date nav */
  const changeDate = useCallback((delta: number) => {
    /* The Dinner Cruise entry popup holds the log for the day it belongs to. */
    if (dinnerPopupOpenRef.current) {
      openDinnerPopupRef.current();
      return;
    }
    if (isDirtyRef.current) {
      setShowUnsavedWarning(true);
      return;
    }
    const d = new Date(logDate + 'T12:00:00');
    d.setDate(d.getDate() + delta);
    setLogDate(d.toISOString().slice(0, 10));
  }, [logDate]);

  const handleDateChange = useCallback((newDate: string) => {
    if (dinnerPopupOpenRef.current) {
      openDinnerPopupRef.current();
      return;
    }
    if (isDirtyRef.current) {
      setShowUnsavedWarning(true);
      return;
    }
    setLogDate(newDate);
  }, []);

  /* Save to Library uses the same active boat-date identity lock as every other write. */
  const handleSaveToLibrary = useCallback(async () => {
    if (libraryMsgTimer.current) clearTimeout(libraryMsgTimer.current);
    setLibraryMessage('Saving to the shared cloud library...');
    const saved = await doSave(logRef.current);
    if (saved) {
      setLibraryMessage("✓ Captain's Log saved to the shared cloud library.");
      libraryMsgTimer.current = setTimeout(() => setLibraryMessage(null), 3000);
    } else {
      setLibraryMessage(null);
    }
  }, [doSave]);

  /* Scroll to a field and flash it so the captain sees what needs attention. */
  const highlightField = useCallback((elementId: string) => {
    const el = document.getElementById(elementId);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-2', 'ring-red-500', 'ring-offset-2');
    setTimeout(() => el.classList.remove('ring-2', 'ring-red-500', 'ring-offset-2'), 3000);
  }, []);

  /* Dinner cruise: the one requirement list the popup, the slim line and the finalize gate read. */
  const dinnerRequirements = useMemo(
    () =>
      dinnerCruiseRequirements(log as unknown as Record<string, unknown>, {
        scheduleMusician,
        musicianConfirmed: musicianConfirmedNow,
      }),
    [log, scheduleMusician, musicianConfirmedNow],
  );

  /* ── Dinner cruise entry popup ──
     Hawaii clock: re-checked on the minute, plus a timer that lands exactly on 5 PM HST. */
  useEffect(() => {
    let timer = 0;
    const schedule = () => {
      setHstNow(new Date());
      /* A passing minute cannot be skipped, and the timer also survives a phone that slept through 5 PM. */
      timer = window.setTimeout(schedule, Math.min(msUntilNextHstBoundary(), 30000));
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, []);

  /* The entry is complete for the day it was saved on, even when Homebase later loses the roster. */
  const dinnerEntrySavedForDay = Boolean(log.dcEntryStamp && log.dcPax !== '');
  const dinnerRequirementsOpen = dinnerCruiseBlocking(dinnerRequirements).length > 0;
  /* A captain who clears or edits a required value re-owes it, so the popup comes back even for a
     day already stamped. */
  const dinnerPopupRequired = useMemo(() => {
    if (!dinnerCruiseActive) return false;
    if (!isHstDayOrLater(hstNow, logDate)) return false;
    if (dinnerRequirementsOpen) return true;
    return !dinnerEntrySavedForDay;
    /* hstNow changes every minute, so this re-reads the requirement list on its own. */
  }, [dinnerCruiseActive, dinnerEntrySavedForDay, dinnerRequirementsOpen, hstNow, logDate]);

  /* At or after 5 PM Hawaii time on the log's own day, the popup opens by itself. */
  const dinnerPopupAutoOpen = dinnerPopupRequired && isDinnerCruiseWindowOpen(hstNow);
  /* The captain may open it early ("Enter now") but can never dismiss it before it is saved;
     a save that closed the popup holds it shut even if older Homebase data lingers. */
  const [dinnerPopupHold, setDinnerPopupHold] = useState(false);
  /* Past 5 PM it stays open until the captain saves it; before 5 PM the early "Enter now"
     open can be backed out of with nothing saved. */
  const dinnerPopupOpen = dinnerPopupRequired && (dinnerPopupHold || dinnerPopupAutoOpen);
  const dinnerPopupOpenRef = useRef(false);
  dinnerPopupOpenRef.current = dinnerPopupOpen;
  /* Lets the early guards (back, date change) re-open it without depending on a later callback. */
  const openDinnerPopupRef = useRef<() => void>(() => {});

  /* A different log day is a different log: no popup decision carries over. */
  useEffect(() => {
    setDinnerPopupHold(false);
    setPopupError('');
    setPopupSaving(false);
  }, [boatId, logDate]);

  /* Closing is only ever reached after a stored save, or from backing out of an early open. */
  const closeDinnerPopup = useCallback(() => {
    setDinnerPopupHold(false);
    setPopupError('');
  }, []);

  const openDinnerPopup = useCallback(() => {
    setDinnerPopupHold(true);
  }, []);
  openDinnerPopupRef.current = openDinnerPopup;

  /* Whale Watch trips are Quicksilver only; their crew list comes from that day's roster. */
  const whaleWatchRoster = useMemo(
    () => (boatId === 'quicksilver' ? whaleWatchCrewNames(calendarShifts, logDate, boatId) : []),
    [boatId, calendarShifts, logDate],
  );
  /* Digits only, with a leading zero dropped, so an unused trip reads blank. */
  const updateWhaleWatchNumber = useCallback((value: string) => {
    return String(value).replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '');
  }, []);

  /* Nothing pre-fills the count: a leading zero is still the captain's own "0". */
  const setPopupPax = useCallback((value: string) => {
    update('dcPax', String(value).replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, ''));
  }, [update]);

  const handleRetryHomebase = useCallback(async () => {
    setHomebaseRetrying(true);
    setPopupError('');
    try {
      const shifts = await fetchShiftsFromProject();
      useCalendarStore.getState().setShifts(shifts);
      const result = classifyShifts(shifts, logDate, boatId);
      if (result.dcCaptain || result.dcCrew) {
        const filled: LogData = {
          ...logRef.current,
          dcCaptain: logRef.current.dcCaptain || result.dcCaptain,
          dcCrew: logRef.current.dcCrew || result.dcCrew,
        };
        setLog(filled);
        logRef.current = filled;
        setIsDirty(true);
        isDirtyRef.current = true;
      }
      if (!result.dcCaptain || !result.dcCrew) {
        setPopupError('Homebase still has no dinner cruise captain and crew for this date. Use Fix captain / crew to enter them.');
      }
    } catch (retryError) {
      console.warn('Homebase retry failed', retryError);
      setPopupError('Could not reach Homebase. Check the connection, then try again.');
    } finally {
      setHomebaseRetrying(false);
    }
  }, [boatId, logDate]);

  /* Authorized correction: a captain who has this log open may correct the Dinner Cruise captain
     and crew in place. The popup stays up, because it is the only way the entry gets saved. */
  const handleCorrectCrewInPopup = useCallback(() => {
    setPopupError('');
  }, []);

  const handleCrewCorrection = useCallback((field: 'dcCaptain' | 'dcCrew', value: string) => {
    if (!isAdmin) return;
    setLog(prev => ({ ...prev, [field]: value }));
    logRef.current = { ...logRef.current, [field]: value };
    setIsDirty(true);
    isDirtyRef.current = true;
  }, [isAdmin]);

  /* Save & Continue: writes PAX, musician and entry time into the existing record, keeps the
     Homebase captain and crew, and closes only after the write resolves. */
  const handleDinnerPopupSave = useCallback(async () => {
    if (popupSaving) return;
    const current = logRef.current;
    const required = dinnerCruiseRequirements(current as unknown as Record<string, unknown>, {
      scheduleMusician,
      musicianConfirmed: true,
    });
    if (dinnerCruiseBlocking(required).length > 0) {
      setPopupError(`Still needed: ${missingLabels(dinnerCruiseBlocking(required))}.`);
      return;
    }
    setPopupSaving(true);
    setPopupError('');
    const savedStamp = formatHstStamp(new Date());
    const stamped: LogData = {
      ...current,
      dcPax: String(current.dcPax).trim(),
      dcMusicianConfirmed: 'yes',
      dcEntryStamp: savedStamp,
    };
    setLog(stamped);
    logRef.current = stamped;
    setIsDirty(true);
    isDirtyRef.current = true;
    const ok = await doSave(stamped);
    /* The popup only closes on a write the shared record reads back with tonight's values,
       never on a device-only save. A failed or unconfirmed save keeps it open with a retry. */
    if (!ok) {
      setPopupSaving(false);
      setPopupError('Could not save this log. Check the connection and press Save & Continue again.');
      return;
    }
    const entryValues = {
      dcPax: stamped.dcPax,
      dcMusician: stamped.dcMusician,
      dcEntryStamp: stamped.dcEntryStamp,
      dcCaptain: stamped.dcCaptain,
      dcCrew: stamped.dcCrew,
    };
    const stored = await verifyLogEntrySaved(boat.name, logDate, entryValues);
    setPopupSaving(false);
    if (!stored) {
      setPopupError('The log saved on this device but the shared record could not be read back yet. Press Save & Continue again once you are online.');
      return;
    }
    setFinalizeBlocked(null);
    /* A successful save is the one thing that closes it, so no lingering early open keeps it up. */
    setDinnerPopupHold(false);
    closeDinnerPopup();
  }, [boat.name, closeDinnerPopup, doSave, logDate, popupSaving, scheduleMusician]);

  /* Dinner cruise: PAX, musician and the Homebase captain/crew gate final submission. */
  const handleDinnerCruiseFinalizeBlocked = useCallback(() => {
    const blocking = dinnerCruiseBlocking(
      dinnerCruiseRequirements(logRef.current as unknown as Record<string, unknown>, {
        scheduleMusician,
        musicianConfirmed: musicianConfirmedNow,
      }),
    );
    const labels = missingLabels(blocking);
    setFinalizeBlocked(
      'CANNOT FINALIZE YET - still missing: ' + labels + '. Fill these in, then finalize again.',
    );
    setAutoFillStatus(previous => ({
      messages: ['Cannot finalize this Dinner Cruise log yet. Missing: ' + labels + '.'],
      missing: previous?.missing ?? [],
    }));
    setBlockedFieldId(blocking[0]?.elementId ?? 'field-dcPax');
    /* The banner sits above the form, so bring the first missing field into view and flash it. */
    if (blocking.length > 0) highlightField(blocking[0].elementId);
  }, [highlightField, scheduleMusician, musicianConfirmedNow]);

  /* Complete Log handler — validates then completes */
  const handleCompleteLog = useCallback(async () => {
    const currentLog = logRef.current;
    if (dinnerCruiseActive) {
      const requiredNow = dinnerCruiseRequirements(
        currentLog as unknown as Record<string, unknown>,
        { scheduleMusician, musicianConfirmed: musicianConfirmedNow },
      );
      if (dinnerCruiseBlocking(requiredNow).length > 0) {
        handleDinnerCruiseFinalizeBlocked();
        /* Past 5 PM the only way forward is the entry popup, so open it with the fields to fix. */
        if (isDinnerCruiseWindowOpen(hstNow)) openDinnerPopup();
        return;
      }
    }
    setFinalizeBlocked(null);
    const validation = validateLogCompletion(currentLog as unknown as Record<string, unknown>, boatId);

    if (!validation.valid) {
      setMissingFields(validation.missingFields);
      setShowCompletionErrors(true);

      // Scroll to first missing field
      setTimeout(() => {
        const firstMissing = validation.missingFields[0];
        if (firstMissing) {
          const el = document.getElementById(firstMissing.elementId);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.classList.add('ring-2', 'ring-red-500', 'ring-offset-2');
            setTimeout(() => el.classList.remove('ring-2', 'ring-red-500', 'ring-offset-2'), 3000);
          }
        }
      }, 100);
      return;
    }

    // All required fields complete — finalize
    setCompletingLog(true);
    setShowCompletionErrors(false);
    const now = new Date();
    const nowISO = now.toISOString();
    const captainName = String(currentLog.captain || currentLog.pmCaptain || currentLog.ssCaptain || 'Captain').trim();

    const completedLog = {
      ...currentLog,
      status: 'Complete' as const,
      captain: captainName || currentLog.captain,
      lastEdited: nowISO,
      lastEditedBy: captainName || 'Captain',
    };

    setLog(completedLog);
    logRef.current = completedLog;
    setIsDirty(true);
    isDirtyRef.current = true;

    // Completion uses the same active boat-date identity lock as every other write.
    if (libraryMsgTimer.current) clearTimeout(libraryMsgTimer.current);
    setLibraryMessage('Completing log and saving to library...');
    const saved = await doSave(completedLog);
    if (saved) {
      setLibraryMessage(`✓ Captain's Log completed by ${captainName} on ${now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })} at ${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.`);
      libraryMsgTimer.current = setTimeout(() => setLibraryMessage(null), 5000);
    } else {
      setLibraryMessage(null);
    }
    setCompletingLog(false);
  }, [boatId, doSave, autoFillStatus, handleDinnerCruiseFinalizeBlocked, scheduleMusician, musicianConfirmedNow, dinnerCruiseActive, hstNow, openDinnerPopup]);

  /* Helper: get className for a required field wrapper with error state */
  const fieldWrapperClass = useCallback((fieldKey: string, baseClass: string) => {
    if (!showCompletionErrors) return baseClass;
    const isMissing = missingFields.some(f => f.key === fieldKey);
    return cn(baseClass, isMissing && 'border-red-500 bg-red-50/30');
  }, [showCompletionErrors, missingFields]);

  /* formatting helpers */
  const fmtDate = (d: string) => {
    const [y, m, day] = d.split('-');
    return `${m}/${day}/${y}`;
  };

  /* ── Auto-Fill from schedule ── */
  const handleAutoFill = useCallback(() => {
    setAutoFillStatus(null);
    const shifts = calendarShifts.length > 0 ? calendarShifts : [];
    const result = classifyShifts(shifts, logDate, boatId);

    /* Check which fields already have data */
    const existingFields: string[] = [];
    const checkField = (key: keyof LogData, label: string) => {
      const val = log[key];
      if (val && String(val).trim()) existingFields.push(label);
    };

    checkField('captain', 'Captain');
    checkField('firstMate', '1st Mate');
    checkField('secondMate', '2nd Mate');
    checkField('crew', 'Crew');
    checkField('dcCaptain', 'Dinner Cruise Captain');
    checkField('dcCrew', 'Dinner Cruise Crew');
    checkField('pmCaptain', 'PM Snorkel Captain');
    checkField('pmCrew', 'PM Snorkel Crew');
    checkField('ssCaptain', 'Sunset Cruise Captain');
    checkField('ssCrew', 'Sunset Cruise Crew');

    if (existingFields.length > 0) {
      setConfirmOverwrite(result);
      return;
    }

    applyAutoFill(result);
  }, [calendarShifts, logDate, log]);

  const applyAutoFill = useCallback((result: AutoFillResult) => {
    setConfirmOverwrite(null);

    const updates: Partial<LogData> = {};
    if (result.captain) updates.captain = result.captain;
    if (result.firstMate) updates.firstMate = result.firstMate;
    if (result.secondMate) updates.secondMate = result.secondMate;
    if (result.crew) updates.crew = result.crew;
    if (result.dcCaptain) updates.dcCaptain = result.dcCaptain;
    if (result.dcCrew) updates.dcCrew = result.dcCrew;
    if (result.pmCaptain) updates.pmCaptain = result.pmCaptain;
    if (result.pmFirstMate) updates.pmFirstMate = result.pmFirstMate;
    if (result.pmSecondMate) updates.pmSecondMate = result.pmSecondMate;
    if (result.pmCrew) updates.pmCrew = result.pmCrew;
    if (result.ssCaptain) updates.ssCaptain = result.ssCaptain;
    if (result.ssCrew) updates.ssCrew = result.ssCrew;

    setLog(prev => ({ ...prev, ...updates }));
    setIsDirty(true);
    isDirtyRef.current = true;

    const musicianMessage = scheduleMusician
      ? `Dinner Cruise Musician from schedule: ${scheduleMusician}. Confirm it or choose No Musician.`
      : '';
    setAutoFillStatus({ messages: musicianMessage ? [...result.messages, musicianMessage] : result.messages, missing: result.missing });
  }, [scheduleMusician]);

  const handleConfirmOverwrite = useCallback(() => {
    if (confirmOverwrite) applyAutoFill(confirmOverwrite);
  }, [confirmOverwrite, applyAutoFill]);

  const handleCancelOverwrite = useCallback(() => {
    setConfirmOverwrite(null);
  }, []);

  if (!loaded) {
    return (
      <div className="flex flex-col h-full items-center justify-center" style={{ background: '#d8edf4' }}>
        <div className="text-slate-500 font-semibold">Loading today's Captain’s Log...</div>
      </div>
    );
  }

  /* Completion bar colors */
  const completionBarColor = completionPct === 100 ? '#059669' : completionPct >= 70 ? '#d97706' : completionPct >= 40 ? '#f59e0b' : '#ef4444';
  const isComplete = log.status === 'Complete' || log.status === 'Signed';

  return (
    <div className="captain-log-phone flex flex-col h-full" style={{ background: '#d8edf4', colorScheme: 'light' }}>
      <CaptainLogPhoneStyles />
      {/* ── Completion Status Bar ── */}
      <div
        className="flex items-center gap-3 px-4 py-2 shrink-0"
        style={{ background: `${completionBarColor}10`, borderBottom: `2px solid ${completionBarColor}30` }}
      >
        <div className="flex items-center gap-2">
          <span className="text-xs font-black uppercase tracking-wider" style={{ color: completionBarColor }}>
            Captain's Log:
          </span>
          <span className="text-lg font-black tabular-nums" style={{ color: completionBarColor }}>
            {completionPct}%
          </span>
          <span className="text-xs font-semibold" style={{ color: completionBarColor }}>
            Complete
          </span>
        </div>
        <div className="flex-1 h-2 rounded-full bg-slate-200 overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500 ease-out"
            style={{ width: `${completionPct}%`, background: completionBarColor }}
          />
        </div>
        {isComplete && (
          <span className="text-xs font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
            ✓ Complete
          </span>
        )}
        {!isComplete && completionPct < 100 && (
          <span className="text-[11px] font-semibold" style={{ color: completionBarColor }}>
            {missingFields.length > 0 && showCompletionErrors
              ? `${missingFields.length} required field${missingFields.length > 1 ? 's' : ''} missing`
              : 'Required fields pending'}
          </span>
        )}
      </div>

      {/* Dinner cruise: the mandatory popup below carries the warning and the entry.
          This slim line only confirms the saved state, or points back to what is missing. */}
      {dinnerCruiseActive && (
        <section
          aria-live="polite"
          className="dc-req-banner shrink-0 px-2 pt-2 pb-1"
          style={{ background: '#d8edf4' }}
        >
          <DinnerCruiseRequirementBanner
            missing={dinnerCruiseBlocking(dinnerRequirements).map((item) => (item.key === 'pax' ? 'Passenger count' : item.label))}
            summary={`PAX ${log.dcPax} · ${isNoMusician(log.dcMusician) ? 'No musician' : log.dcMusician} · Captain ${log.dcCaptain || '—'} · Crew ${log.dcCrew || '—'}`}
            windowOpen={isDinnerCruiseWindowOpen(hstNow)}
            savedStamp={log.dcEntryStamp}
            onEnterNow={() => openDinnerPopup()}
          />
          {finalizeBlocked && (
            <p className="mt-1 rounded-lg border-2 border-white bg-red-800 px-2 py-1.5 text-[11px] font-black leading-tight text-white">
              {finalizeBlocked}
            </p>
          )}
        </section>
      )}

      {(dinnerPopupOpen || dinnerPopupHold) && (
        <DinnerCruiseEntryPopup
          open
          dateLabel={new Date(logDate + 'T12:00:00').toLocaleDateString('en-US', {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })}
          requirements={dinnerRequirements}
          pax={log.dcPax}
          musician={log.dcMusician}
          scheduleMusician={scheduleMusician}
          captain={log.dcCaptain}
          crew={log.dcCrew}
          saving={popupSaving}
          retryingHomebase={homebaseRetrying}
          error={popupError}
          saveStamp={log.dcEntryStamp}
          onPax={setPopupPax}
          onMusician={setMusicianByHand}
          onConfirmMusician={() => setMusicianByHand(log.dcMusician || scheduleMusician)}
          onNoMusician={() => setMusicianByHand('No Musician')}
          onRetryHomebase={handleRetryHomebase}
          canCorrect={isAdmin}
          onCorrectCrew={handleCorrectCrewInPopup}
          onCrewCorrection={handleCrewCorrection}
          onSave={handleDinnerPopupSave}
        />
      )}

      {remoteUpdate && (
        <div className="mx-4 mt-3 flex flex-col gap-2 rounded-xl border border-amber-400 bg-amber-50 px-3 py-2.5 text-amber-950 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-bold">Another device updated this Captain’s Log.</p>
            <p className="text-[11px] text-amber-800">Saved by {remoteUpdate.lastEditedBy}{remoteUpdate.lastEditedDate ? ` at ${new Date(remoteUpdate.lastEditedDate).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}. Sync before making more changes.</p>
          </div>
          <button
            onClick={handleSyncLatestLog}
            className="min-h-11 shrink-0 rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-amber-700"
          >
            Sync latest log
          </button>
        </div>
      )}

      {/* ── Top toolbar ── */}
      <div className="captain-log-toolbar sticky top-0 z-30 flex items-center justify-between gap-2 px-3 py-2 shrink-0" style={{ background: 'rgba(255,255,255,0.97)', borderBottom: '1px solid rgba(0,0,0,0.08)', paddingTop: 'calc(0.5rem + env(safe-area-inset-top, 0px))' }}>
        <button
          onClick={() => {
            /* The Dinner Cruise entry popup holds the whole log until it is saved. */
            if (dinnerPopupOpen) {
              openDinnerPopup();
              return;
            }
            if (isDirty) { setShowUnsavedWarning(true); } else { onBack(); }
          }}
          aria-label="Exit the Captain's Log and return to the logbook"
          className="frogos-nav-hit flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-sm font-black text-slate-900 transition-colors hover:bg-slate-100 active:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><polyline points="15 18 9 12 15 6" /></svg>
          <span className="whitespace-nowrap">Exit</span>
        </button>
        <div className="flex items-center gap-3">
          {/* Date nav */}
          <button onClick={() => changeDate(-1)} className="text-slate-600 hover:text-black px-1">◀</button>
          <input
            type="date"
            value={logDate}
            onChange={e => handleDateChange(e.target.value)}
            className="text-sm font-bold bg-transparent border border-slate-300 rounded px-2 py-0.5 text-center"
            style={{ color: '#111' }}
          />
          <button onClick={() => changeDate(1)} className="text-slate-600 hover:text-black px-1">▶</button>
          <span className="text-xs text-slate-500">{online ? '🟢 Live' : '🔴 Offline'}</span>
          {libraryMessage ? (
            <span className={`text-xs font-semibold ${libraryMessage.startsWith('✓') ? 'text-emerald-600' : 'text-amber-600'}`}>
              {libraryMessage}
            </span>
          ) : (
            <>
              {saveStatus === 'saving' && <span className="text-xs text-amber-600 font-semibold">Saving log…</span>}
              {saveStatus === 'saved' && <span className="text-xs text-emerald-600 font-semibold">Saved on this device.</span>}
              {saveStatus === 'conflict' && (
                <span className="text-xs text-red-600 font-semibold max-w-[280px] truncate" title={saveError}>
                  Version conflict — another device saved a newer version.
                </span>
              )}
              {saveStatus === 'failed' && (
                <span className="text-xs text-red-600 font-semibold max-w-[240px] truncate" title={saveError}>
                  {saveError || 'Save failed. Please try again.'}
                </span>
              )}
              {isDirty && saveStatus !== 'saving' && <span className="text-xs text-amber-500 font-semibold">Unsaved changes</span>}
            </>
          )}
        </div>
        <div className="hidden md:flex items-center gap-2">
          <button onClick={handleAutoFill} className="px-3 py-1 text-xs font-bold bg-emerald-600 text-white rounded hover:bg-emerald-700 transition-colors flex items-center gap-1">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M20 6L9 17l-5-5"/></svg>
            Auto-Fill From Schedule
          </button>
          <button
            onClick={handleSyncLatestLog}
            className="min-h-11 px-3 py-1 text-xs font-bold text-sky-800 rounded border border-sky-300 bg-sky-100 hover:bg-sky-200 transition-colors"
            title="Reload the newest shared version of this daily log"
          >
            Sync Log
          </button>
          <button onClick={handleSaveLog} className="min-h-11 px-3 py-1 text-xs font-bold bg-sky-600 text-white rounded hover:bg-sky-700 transition-colors">
            Save Log
          </button>
          {!isComplete && (
            <button
              onClick={handleCompleteLog}
              disabled={completingLog}
              className="px-3 py-1 text-xs font-bold bg-emerald-700 text-white rounded hover:bg-emerald-800 transition-colors disabled:opacity-50 flex items-center gap-1"
            >
              {completingLog ? (
                <>
                  <svg className="animate-spin" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10" strokeDasharray="32" strokeDashoffset="8" /></svg>
                  Completing...
                </>
              ) : (
                'Complete Log'
              )}
            </button>
          )}
          <button
            onClick={() => {
              if (!isComplete && completionPct < 100) {
                handleCompleteLog();
                return;
              }
              handleCloseLog();
            }}
            className="px-3 py-1 text-xs font-bold bg-slate-700 text-white rounded hover:bg-slate-800 transition-colors"
          >
            Close Log
          </button>
          <button onClick={handleSaveToLibrary} className="px-3 py-1 text-xs font-bold bg-amber-700 text-white rounded hover:bg-amber-800 transition-colors">
            Save to Library
          </button>
        </div>
      </div>

      {/* ── Overwrite confirmation ── */}
      {confirmOverwrite && (
        <div className="mx-auto max-w-[1320px] w-full px-4 py-2 mt-1">
          <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex flex-col sm:flex-row items-start sm:items-center gap-3">
            <span className="text-amber-800 text-sm font-semibold">
              Some fields already have data (Captain, Crew, etc.). Replace them with schedule names?
            </span>
            <div className="flex gap-2 shrink-0">
              <button onClick={handleConfirmOverwrite} className="px-3 py-1 text-xs font-bold bg-amber-600 text-white rounded hover:bg-amber-700 transition-colors">
                Yes, Replace
              </button>
              <button onClick={handleCancelOverwrite} className="px-3 py-1 text-xs font-bold bg-slate-300 text-slate-700 rounded hover:bg-slate-400 transition-colors">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Auto-fill status ── */}
      {autoFillStatus && (
        <div className="mx-auto max-w-[1320px] w-full px-4 py-2 mt-1">
          <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-3">
            {autoFillStatus.messages.map((m, i) => (
              <p key={i} className="text-emerald-800 text-sm font-semibold">{m}</p>
            ))}
            {autoFillStatus.missing.length > 0 && (
              <div className="mt-2 space-y-1">
                {autoFillStatus.missing.map((field, i) => (
                  <p key={i} className="text-amber-700 text-xs flex items-center gap-1">
                    <span className="text-amber-500">⚠</span> {field}: No schedule match found.
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Validation Error Summary ── */}
      {showCompletionErrors && missingFields.length > 0 && (
        <div className="mx-auto max-w-[1320px] w-full px-4 py-2 mt-1">
          <div className="bg-red-50 border-2 border-red-400 rounded-xl p-4">
            <div className="flex items-center gap-2 mb-3">
              <span className="text-xl">⚠️</span>
              <span className="text-red-800 text-sm font-black uppercase tracking-wide">
                Captain's Log cannot be completed. Please fill out all required sections.
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {Object.entries(
                missingFields.reduce((acc, f) => {
                  if (!acc[f.section]) acc[f.section] = [];
                  acc[f.section].push(f);
                  return acc;
                }, {} as Record<string, MissingField[]>),
              ).map(([section, fields]) => (
                <div key={section} className="bg-white rounded-lg p-2.5 border border-red-200">
                  <div className="text-[11px] font-black uppercase tracking-wider text-red-600 mb-1.5">
                    {section}
                  </div>
                  <ul className="space-y-0.5">
                    {fields.map((f) => (
                      <li key={f.key} className="text-xs text-red-700 flex items-start gap-1">
                        <span className="text-red-400 mt-0.5 shrink-0">•</span>
                        <button
                          onClick={() => {
                            const el = document.getElementById(f.elementId);
                            if (el) {
                              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              el.classList.add('ring-2', 'ring-red-500', 'ring-offset-2');
                              setTimeout(() => el.classList.remove('ring-2', 'ring-red-500', 'ring-offset-2'), 3000);
                            }
                          }}
                          className="text-left hover:text-red-900 hover:underline transition-colors"
                        >
                          {f.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <button
                onClick={() => setShowCompletionErrors(false)}
                className="px-3 py-1 text-[11px] font-semibold text-red-600 hover:text-red-800 transition-colors"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Scrollable log sheet ── */}
      <div
        className="captain-log-scroll flex-1 overflow-y-auto p-2 md:p-4"
        onFocusOut={() => {
          /* While the mandatory entry is up, clearing a required value must not autosave it away:
             the page behind re-validates, and only SAVE & CONTINUE writes it. */
          if (dinnerPopupOpen) return;
          handleBlur();
        }}
      >
        <div className="captain-log-sheet mx-auto bg-white rounded-2xl p-5 md:p-6 shadow-xl" style={{ maxWidth: 1320, color: '#111' }}>
          {/* HEADER */}
          <div className="flex flex-col md:grid md:grid-cols-[240px_1fr_330px] items-center gap-4 mb-3">
            <div className="text-3xl md:text-4xl font-black tracking-wide" style={{ color: '#ff9a00', textShadow: '1px 1px #137da0' }}>
              {boat.name.toUpperCase()} 🌊
            </div>
            <h1 className="text-2xl md:text-4xl font-extrabold text-center m-0">Daily Vessel Operation Log</h1>
            <div className="grid grid-cols-2 gap-5 w-full">
              <div className="flex items-end gap-2 font-semibold text-base min-h-[30px]">
                <span className="whitespace-nowrap">Date:</span>
                <div className="flex-1 border-b-2 border-[#111] min-h-[24px] flex items-center">
                  <span className="text-sm font-bold">{fmtDate(logDate)}</span>
                </div>
              </div>
              <div className="flex items-end gap-2 font-semibold text-base min-h-[30px]">
                <span className="whitespace-nowrap">PAX:</span>
                <div id="field-pax" className={fieldWrapperClass('pax', 'flex-1 border-b-2 border-[#111] min-h-[24px]')}>
                  <InlineInput fieldId="field-pax" value={log.pax} onChange={v => update('pax', v)} placeholder="0" type="number" />
                </div>
              </div>
            </div>
          </div>

          {/* CREW — Malolo: AM / PM / Sunset split */}
          {boatId === 'malolo' ? (
            <>
              <div className="mb-3">
                <div className="text-xs font-black uppercase tracking-wider text-cyan-600 mb-1">AM Snorkel</div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="flex items-end gap-1.5 font-semibold text-sm min-h-[28px]">
                    <span className="whitespace-nowrap text-[13px]">Capt:</span>
                    <div id="field-captain" className={fieldWrapperClass('captain', 'flex-1 border-b-2 border-[#111] min-h-[22px]')}><InlineInput fieldId="field-captain" value={log.captain} onChange={v => update('captain', v)} /></div>
                  </div>
                  <div className="flex items-end gap-1.5 font-semibold text-sm min-h-[28px]">
                    <span className="whitespace-nowrap text-[13px]">1st:</span>
                    <div className="flex-1 border-b-2 border-[#111] min-h-[22px]"><InlineInput value={log.firstMate} onChange={v => update('firstMate', v)} /></div>
                  </div>
                  <div className="flex items-end gap-1.5 font-semibold text-sm min-h-[28px]">
                    <span className="whitespace-nowrap text-[13px]">2nd:</span>
                    <div className="flex-1 border-b-2 border-[#111] min-h-[22px]"><InlineInput value={log.secondMate} onChange={v => update('secondMate', v)} /></div>
                  </div>
                  <div className="flex items-end gap-1.5 font-semibold text-sm min-h-[28px]">
                    <span className="whitespace-nowrap text-[13px]">Crew:</span>
                    <div className="flex-1 border-b-2 border-[#111] min-h-[22px]"><InlineInput value={log.crew} onChange={v => update('crew', v)} /></div>
                  </div>
                </div>
              </div>
              <div className="mb-3">
                <div className="text-xs font-black uppercase tracking-wider text-orange-500 mb-1">PM Snorkel</div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="flex items-end gap-1.5 font-semibold text-sm min-h-[28px]">
                    <span className="whitespace-nowrap text-[13px]">Capt:</span>
                    <div id="field-pmCaptain" className={fieldWrapperClass('pmCaptain', 'flex-1 border-b-2 border-[#111] min-h-[22px]')}><InlineInput fieldId="field-pmCaptain" value={log.pmCaptain} onChange={v => update('pmCaptain', v)} /></div>
                  </div>
                  <div className="flex items-end gap-1.5 font-semibold text-sm min-h-[28px]">
                    <span className="whitespace-nowrap text-[13px]">1st:</span>
                    <div className="flex-1 border-b-2 border-[#111] min-h-[22px]"><InlineInput value={log.pmFirstMate} onChange={v => update('pmFirstMate', v)} /></div>
                  </div>
                  <div className="flex items-end gap-1.5 font-semibold text-sm min-h-[28px]">
                    <span className="whitespace-nowrap text-[13px]">2nd:</span>
                    <div className="flex-1 border-b-2 border-[#111] min-h-[22px]"><InlineInput value={log.pmSecondMate} onChange={v => update('pmSecondMate', v)} /></div>
                  </div>
                  <div className="flex items-end gap-1.5 font-semibold text-sm min-h-[28px]">
                    <span className="whitespace-nowrap text-[13px]">Crew:</span>
                    <div className="flex-1 border-b-2 border-[#111] min-h-[22px]"><InlineInput value={log.pmCrew} onChange={v => update('pmCrew', v)} /></div>
                  </div>
                </div>
              </div>
              <div className="mb-4">
                <div className="text-xs font-black uppercase tracking-wider text-rose-400 mb-1">Sunset Cocktail Cruise</div>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <div className="flex items-end gap-1.5 font-semibold text-sm min-h-[28px]">
                    <span className="whitespace-nowrap text-[13px]">Capt:</span>
                    <div id="field-ssCaptain" className={fieldWrapperClass('ssCaptain', 'flex-1 border-b-2 border-[#111] min-h-[22px]')}><InlineInput fieldId="field-ssCaptain" value={log.ssCaptain} onChange={v => update('ssCaptain', v)} /></div>
                  </div>
                  <div className="flex items-end gap-1.5 font-semibold text-sm min-h-[28px]">
                    <span className="whitespace-nowrap text-[13px]">Crew:</span>
                    <div className="flex-1 border-b-2 border-[#111] min-h-[22px]"><InlineInput value={log.ssCrew} onChange={v => update('ssCrew', v)} /></div>
                  </div>
                  <div className="flex items-end gap-1.5 font-semibold text-sm min-h-[28px]">
                    <span className="whitespace-nowrap text-[13px]">PAX:</span>
                    <div className="flex-1 border-b-2 border-[#111] min-h-[22px]"><InlineInput value={log.ssPax} onChange={v => update('ssPax', v)} type="number" /></div>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-2">
                <div className="flex items-end gap-2 font-semibold text-base min-h-[30px]">
                  <span className="whitespace-nowrap">Captain:</span>
                  <div id="field-captain" className={fieldWrapperClass('captain', 'flex-1 border-b-2 border-[#111] min-h-[24px]')}><InlineInput fieldId="field-captain" value={log.captain} onChange={v => update('captain', v)} /></div>
                </div>
                <div className="flex items-end gap-2 font-semibold text-base min-h-[30px]">
                  <span className="whitespace-nowrap">1st Mate:</span>
                  <div className="flex-1 border-b-2 border-[#111] min-h-[24px]"><InlineInput value={log.firstMate} onChange={v => update('firstMate', v)} /></div>
                </div>
                <div className="flex items-end gap-2 font-semibold text-base min-h-[30px]">
                  <span className="whitespace-nowrap">2nd Mate:</span>
                  <div className="flex-1 border-b-2 border-[#111] min-h-[24px]"><InlineInput value={log.secondMate} onChange={v => update('secondMate', v)} /></div>
                </div>
              </div>
              <div className="flex items-end gap-2 font-semibold text-base min-h-[30px] mb-4">
                <span className="whitespace-nowrap">Crew:</span>
                <div className="flex-1 border-b-2 border-[#111] min-h-[24px]"><InlineInput value={log.crew} onChange={v => update('crew', v)} /></div>
              </div>

              <div className="border-t border-dashed border-[#bbb] pt-2 mb-4">
                <div className="flex items-baseline justify-between gap-2 mb-1">
                  <div className="text-xs font-black uppercase tracking-wider text-amber-600">Dinner Cruise</div>
                  <div className="text-[10px] font-black uppercase tracking-wider text-red-600">
                    {dinnerRequirements.every((item) => item.state === 'complete') ? 'Required info complete' : 'Required info missing'}
                  </div>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="flex items-end gap-2 font-semibold text-sm min-h-[28px]">
                    <span className="whitespace-nowrap">PAX:</span>
                    <div id="field-dcPax" className={fieldWrapperClass('dcPax', 'flex-1 border-b-2 border-[#111] min-h-[22px]')}><InlineInput fieldId="field-dcPax" value={log.dcPax} onChange={v => update('dcPax', v)} type="number" /></div>
                  </div>
                  <div className="flex items-end gap-2 font-semibold text-sm min-h-[28px]">
                    <span className="whitespace-nowrap">Capt:</span>
                    <div id="field-dcCaptain" className={fieldWrapperClass('dcCaptain', 'flex-1 border-b-2 border-[#111] min-h-[22px]')}>
                      {isAdmin ? (
                        <InlineInput fieldId="field-dcCaptain" value={log.dcCaptain} onChange={v => update('dcCaptain', v)} />
                      ) : (
                        <span className="block min-h-[22px] leading-[22px]">{log.dcCaptain || '—'}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-end gap-2 font-semibold text-sm min-h-[28px]">
                    <span className="whitespace-nowrap">Crew:</span>
                    <div id="field-dcCrew" className={fieldWrapperClass('dcCrew', 'flex-1 border-b-2 border-[#111] min-h-[22px]')}>
                      {isAdmin ? (
                        <InlineInput fieldId="field-dcCrew" value={log.dcCrew} onChange={v => update('dcCrew', v)} />
                      ) : (
                        <span className="block min-h-[22px] leading-[22px]">{log.dcCrew || '—'}</span>
                      )}
                    </div>
                  </div>
                  <div className="min-w-0 font-semibold text-sm">
                    <span className="whitespace-nowrap">Musician:</span>
                    <div id="field-dcMusician" className={fieldWrapperClass('dcMusician', 'mt-1 border-b-2 border-[#111] min-h-[22px]')}><InlineInput fieldId="field-dcMusician" value={log.dcMusician} onChange={setMusicianByHand} /></div>
                    <div className="mt-1 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setMusicianByHand(isNoMusician(log.dcMusician) ? '' : 'No Musician')}
                        aria-pressed={isNoMusician(log.dcMusician)}
                        className={`min-h-8 rounded-md border px-2 text-[10px] font-black uppercase ${
                          isNoMusician(log.dcMusician)
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-[#111] bg-white text-[#111]'
                        }`}
                      >
                        No Musician
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* MAIN: 2-column */}
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_430px] gap-5">
            {/* LEFT COLUMN */}
            <div>
              {/* ENGINES */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 border border-[#222] rounded-xl p-3 mb-2.5 bg-white">
                <div>
                  <div className="italic font-black text-lg border-b border-[#333] pb-0.5 mb-1.5">Port Engine</div>
                  <EngineFields
                    side="port"
                    boatId={boatId}
                    fuel={log.fuel} fuelAdded={log.fuelAdded} fuelPercent={log.fuelPercent}
                    oilLevel={log.oilLevel} oilPSI={log.oilPSI} gearOil={log.gearOil}
                    coolant={log.coolant} temp={log.temp} rudder={log.rudder}
                    rpm={log.rpm} vdc={log.vdc} dripless={log.dripless} engMounts={log.engMounts}
                    engHrs={log.portEngHrs}
                    update={update}
                    missingKeys={showCompletionErrors ? new Set(missingFields.map(f => f.key)) : undefined}
                  />
                </div>
                <div>
                  <div className="italic font-black text-lg border-b border-[#333] pb-0.5 mb-1.5">STBD Engine</div>
                  <EngineFields
                    side="stbd"
                    boatId={boatId}
                    fuel={log.stbdFuel} fuelAdded={log.stbdFuelAdded} fuelPercent={log.stbdFuelPercent}
                    oilLevel={log.stbdOilLevel} oilPSI={log.stbdOilPSI} gearOil={log.stbdGearOil}
                    coolant={log.stbdCoolant} temp={log.stbdTemp} rudder={log.stbdRudder}
                    rpm={log.stbdRpm} vdc={log.stbdVdc} dripless={log.stbdDripless} engMounts={log.stbdEngMounts}
                    engHrs={log.stbdEngHrs}
                    update={update}
                    missingKeys={showCompletionErrors ? new Set(missingFields.map(f => f.key)) : undefined}
                  />
                </div>
              </div>

              {/* GENERATORS — Calypso & Quicksilver only */}
              {boatId !== 'malolo' && (
              <div className="border border-[#222] rounded-xl p-3 mb-2.5 bg-white">
                <div className="font-black text-lg mb-2">Generators</div>
                <div className={`grid grid-cols-1 ${boatId !== 'quicksilver' ? 'md:grid-cols-2' : ''} gap-5`}>
                  <div>
                    <div className="italic font-black text-base border-b border-[#555] pb-0.5 mb-1.5">Generator 1</div>
                    <div className="grid grid-cols-[auto_1fr_auto_1fr_auto_1fr_auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                      <span>Oil:</span><div id="field-genOil" className={fieldWrapperClass('genOil', 'border-b-[1.8px] border-[#111] min-h-[22px]')}><InlineSelect fieldId="field-genOil" value={checkToField(log.genOil)} onChange={v => update('genOil', fieldToCheck(v))} options={CHECK_OPTIONS} /></div>
                      <span>PSI:</span><div id="field-genPSI" className={fieldWrapperClass('genPSI', 'border-b-[1.8px] border-[#111] min-h-[22px]')}><InlineInput fieldId="field-genPSI" value={log.genPSI} onChange={v => update('genPSI', v)} /></div>
                      <span>Coolant:</span><div id="field-genCoolant" className={fieldWrapperClass('genCoolant', 'border-b-[1.8px] border-[#111] min-h-[22px]')}><InlineSelect fieldId="field-genCoolant" value={checkToField(log.genCoolant)} onChange={v => update('genCoolant', fieldToCheck(v))} options={CHECK_OPTIONS} /></div>
                      <span>Output:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.genOutput} onChange={v => update('genOutput', v)} /></div>
                    </div>
                  </div>
                  {boatId !== 'quicksilver' && (
                  <div>
                    <div className="italic font-black text-base border-b border-[#555] pb-0.5 mb-1.5">Generator 2</div>
                    <div className="grid grid-cols-[auto_1fr_auto_1fr_auto_1fr_auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                      <span>Oil:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineSelect value={checkToField(log.gen2Oil)} onChange={v => update('gen2Oil', fieldToCheck(v))} options={CHECK_OPTIONS} /></div>
                      <span>PSI:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.gen2PSI} onChange={v => update('gen2PSI', v)} /></div>
                      <span>Coolant:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineSelect value={checkToField(log.gen2Coolant)} onChange={v => update('gen2Coolant', fieldToCheck(v))} options={CHECK_OPTIONS} /></div>
                      <span>Output:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.gen2Output} onChange={v => update('gen2Output', v)} /></div>
                    </div>
                  </div>
                  )}
                </div>
              </div>
              )}

              {/* EQUIPMENT CHECKS */}
              <CheckRow fields={[
                ['Bilge Pumps', log.bilgePumps, v => update('bilgePumps', v)],
                ['High H2O alarms', log.h2oAlarms, v => update('h2oAlarms', v)],
                ['Sea Fire', log.seaFire, v => update('seaFire', v)],
              ]} cols={3} fieldIds={['bilgePumps', undefined, 'seaFire']}
                missingKeys={showCompletionErrors ? new Set(missingFields.map(f => f.key)) : undefined} />
              {boatId === 'malolo' ? (
              <CheckRow fields={[
                ['GPS', log.gps, v => update('gps', v)],
                ['Fire Extinguisher brackets', log.fireBracket, v => update('fireBracket', v)],
              ]} cols={2} fieldIds={['gps', undefined]}
                missingKeys={showCompletionErrors ? new Set(missingFields.map(f => f.key)) : undefined} />
              ) : boatId === 'quicksilver' ? (
              <CheckRow fields={[
                ['Radar', log.radar, v => update('radar', v)],
                ['GPS', log.gps, v => update('gps', v)],
                ['Fire Extinguisher brackets', log.fireBracket, v => update('fireBracket', v)],
              ]} cols={3} fieldIds={['radar', 'gps', undefined]}
                missingKeys={showCompletionErrors ? new Set(missingFields.map(f => f.key)) : undefined} />
              ) : (
              <CheckRow fields={[
                ['Radar', log.radar, v => update('radar', v)],
                ['GPS', log.gps, v => update('gps', v)],
                ['AIS', log.ais, v => update('ais', v)],
                ['Fire Extinguisher brackets', log.fireBracket, v => update('fireBracket', v)],
              ]} cols={4} fieldIds={['radar', 'gps', 'ais', undefined]}
                missingKeys={showCompletionErrors ? new Set(missingFields.map(f => f.key)) : undefined} />
              )}
              {boatId !== 'malolo' ? (
              <CheckRow fields={[
                ['Loud Hailer', log.loudHailer, v => update('loudHailer', v)],
                ['Horn', log.horn, v => update('horn', v)],
                ['Compass Light', log.compassLight, v => update('compassLight', v)],
                ['Nav Lights', log.navLights, v => update('navLights', v)],
                ['N.U.C. Lights', log.nucLights, v => update('nucLights', v)],
              ]} cols={5} fieldIds={[undefined, undefined, undefined, 'navLights', undefined]}
                missingKeys={showCompletionErrors ? new Set(missingFields.map(f => f.key)) : undefined} />
              ) : (
              <CheckRow fields={[
                ['Horn', log.horn, v => update('horn', v)],
                ['Compass Light', log.compassLight, v => update('compassLight', v)],
                ['Nav Lights', log.navLights, v => update('navLights', v)],
                ['N.U.C. Lights', log.nucLights, v => update('nucLights', v)],
              ]} cols={4} fieldIds={[undefined, undefined, 'navLights', undefined]}
                missingKeys={showCompletionErrors ? new Set(missingFields.map(f => f.key)) : undefined} />
              )}
              <CheckRow fields={[
                ['Monitor VHF 16', log.monVhf16, v => update('monVhf16', v)],
                ['Water Tight Hatches', log.waterTight, v => update('waterTight', v)],
                ['Windlass', log.windlass, v => update('windlass', v)],
                ['Fire Pump', log.firePump, v => update('firePump', v)],
                ['AED', log.aed, v => update('aed', v)],
                ['O2', log.o2, v => update('o2', v)],
              ]} cols={6} />
              {boatId !== 'malolo' ? (
              <CheckRow fields={[
                ['Wipers', log.wipers, v => update('wipers', v)],
                ['Boat Hook', log.boatHook, v => update('boatHook', v)],
                ['Dive Flag', log.diveFlag, v => update('diveFlag', v)],
                ['Permit Flag', log.permitFlag, v => update('permitFlag', v)],
                ['Inverter', log.inverter, v => update('inverter', v)],
              ]} cols={5} />
              ) : (
              <CheckRow fields={[
                ['Boat Hook', log.boatHook, v => update('boatHook', v)],
                ['Dive Flag', log.diveFlag, v => update('diveFlag', v)],
                ['Permit Flag', log.permitFlag, v => update('permitFlag', v)],
                ['Inverter', log.inverter, v => update('inverter', v)],
              ]} cols={4} />
              )}
              {(boatId !== 'malolo' && boatId !== 'quicksilver') ? (
              <CheckRow fields={[
                ['Anchor Shackle', log.anchorShackle, v => update('anchorShackle', v)],
                ['Stern Ladder Winch', log.sternLadder, v => update('sternLadder', v)],
                ['Spectra Line', log.spectraLine, v => update('spectraLine', v)],
                ['Glass Bottom Seals', log.glassSeals, v => update('glassSeals', v)],
              ]} cols={4} />
              ) : (
              <CheckRow fields={[
                ['Anchor Shackle', log.anchorShackle, v => update('anchorShackle', v)],
              ]} cols={1} />
              )}
              <CheckRow fields={[
                ['Safety Briefings', log.safetyBriefings, v => update('safetyBriefings', v), true],
                ['Crew', log.crewBriefing, v => update('crewBriefing', v)],
                ['PAX', log.paxBriefing, v => update('paxBriefing', v)],
                ['Escape Hatches', log.escapeHatches, v => update('escapeHatches', v)],
              ]} cols={4} fieldIds={[undefined, 'crewBriefing', 'paxBriefing', undefined]}
                missingKeys={showCompletionErrors ? new Set(missingFields.map(f => f.key)) : undefined} />
              {/* Crew Safety Briefing + Topic Discussed (text fields) */}
              <div className="grid grid-cols-1 gap-2 text-[15px] font-extrabold italic mb-1.5">
                <label className="font-extrabold italic">
                  Crew Safety Briefing:
                  <span className="mt-1 block border-b-[1.8px] border-[#111]" style={{ minHeight: 72 }}><InlineTextArea value={log.crewSafetyBriefing} onChange={v => update('crewSafetyBriefing', v)} /></span>
                </label>
                <label className="font-extrabold italic">
                  Topic Discussed:
                  <span className="mt-1 block border-b-[1.8px] border-[#111]" style={{ minHeight: 72 }}><InlineTextArea value={log.topicDiscussed} onChange={v => update('topicDiscussed', v)} /></span>
                </label>
              </div>
              <CheckRow fields={[
                ['Emergency Lights', log.emergLights, v => update('emergLights', v)],
                ['Clear Path to Under helm Life preservers', log.clearPath, v => update('clearPath', v)],
                ['Pump Out Lazarettes', log.pumpLazarettes, v => update('pumpLazarettes', v)],
              ]} cols={3} />

              {/* SERVICE */}
              <ServiceSection log={log} update={update} missingKeys={showCompletionErrors ? new Set(missingFields.map(f => f.key)) : undefined} />

              {/* TRIPS */}
              <div className="border border-[#222] rounded-xl p-3 mb-2.5 bg-white">
                <div className="grid grid-cols-1 gap-2">
                  <div className="grid grid-cols-[auto_1fr_auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>Trip 1 Depart Harbor</span><div id="field-t1depart" className={fieldWrapperClass('t1depart', 'border-b-[1.8px] border-[#111] min-h-[22px]')}><InlineInput fieldId="field-t1depart" value={log.t1depart} onChange={v => update('t1depart', v)} /></div>
                    <span>Trip 1 Return Harbor</span><div id="field-t1return" className={fieldWrapperClass('t1return', 'border-b-[1.8px] border-[#111] min-h-[22px]')}><InlineInput fieldId="field-t1return" value={log.t1return} onChange={v => update('t1return', v)} /></div>
                  </div>
                  <div className="grid grid-cols-[auto_1fr_auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>Trip 2 Depart Harbor</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.t2depart} onChange={v => update('t2depart', v)} /></div>
                    <span>Trip 2 Return Harbor</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.t2return} onChange={v => update('t2return', v)} /></div>
                  </div>
                  <div className="grid grid-cols-[auto_1fr_auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>Trip 3 Depart Harbor</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.t3depart} onChange={v => update('t3depart', v)} /></div>
                    <span>Trip 3 Return Harbor</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.t3return} onChange={v => update('t3return', v)} /></div>
                  </div>
                  {boatId === 'quicksilver' && (
                    <div className="grid grid-cols-[auto_1fr_auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                      <span>Trip 4 Depart Harbor</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.t4depart} onChange={v => update('t4depart', v)} /></div>
                      <span>Trip 4 Return Harbor</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.t4return} onChange={v => update('t4return', v)} /></div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN */}
            <aside>
              <details open className="captain-log-section">
                <summary className="md:hidden">Trip details and log notes</summary>
                <div className="captain-log-section-body">
                  {/* Snorkel / Trip Destinations */}
                  <div className="bg-[#eee] rounded-[20px] p-3.5 mb-3.5">
                <SnorkelBlock
                  title="Snorkel Destination 1:"
                  dest={log.s1dest} timeIn={log.s1timeIn} timeOut={log.s1timeOut}
                  wind={log.s1wind} vis={log.s1vis} current={log.s1current}
                  mooring={log.s1mooring}
                  update={update}
                  prefix="s1"
                />
                <div className="mt-4">
                  <SnorkelBlock
                    title="Snorkel Destination 2:"
                    dest={log.s2dest} timeIn={log.s2timeIn} timeOut={log.s2timeOut}
                    wind={log.s2wind} vis={log.s2vis} current={log.s2current}
                    mooring={log.s2mooring}
                    update={update}
                    prefix="s2"
                  />
                </div>
                <div className="mt-4">
                  <SnorkelBlock
                    title="PM Snorkel Destination:"
                    dest={log.pmDest} timeIn={log.pmTimeIn} timeOut={log.pmTimeOut}
                    wind={log.pmWind} vis={log.pmVis} current={log.pmCurrent}
                    mooring={log.pmMooring}
                    update={update}
                    prefix="pm"
                  />
                </div>
                {boatId === 'malolo' && (
                <div className="mt-4">
                  <SnorkelBlock
                    title="PM Snorkel Destination 2:"
                    dest={log.pm2Dest} timeIn={log.pm2TimeIn} timeOut={log.pm2TimeOut}
                    wind={log.pm2Wind} vis={log.pm2Vis} current={log.pm2Current}
                    mooring={log.pm2Mooring}
                    update={update}
                    prefix="pm2"
                  />
                </div>
                )}
                {boatId === 'quicksilver' && (
                <div className="mt-4 border-t-2 border-dashed border-[#999] pt-3">
                  <div className="font-black italic m-0 mb-2 text-lg border-b border-[#555] pb-1">Whale Watch Trips:</div>
                  <WhaleWatchTrips
                    log={log}
                    roster={whaleWatchRoster}
                    update={update}
                    numberOnly={updateWhaleWatchNumber}
                  />
                </div>
                )}
                <div className="mt-4">
                  <div className="font-black italic m-0 mb-1 border-b border-[#555] pb-1">Sunset Cocktail Cruise:</div>
                  <div className="grid grid-cols-[auto_1fr_auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>Dest:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.ssDest} onChange={v => update('ssDest', v)} /></div>
                    <span>Time In:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.ssTimeIn} onChange={v => update('ssTimeIn', v)} /></div>
                  </div>
                  <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>Time Out:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.ssTimeOut} onChange={v => update('ssTimeOut', v)} /></div>
                  </div>
                  <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>Sunset Cruise Pax:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.ssPax} onChange={v => update('ssPax', v)} type="number" /></div>
                  </div>
                  <div className="grid grid-cols-[auto_1fr_auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>Capt:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.ssCaptain} onChange={v => update('ssCaptain', v)} /></div>
                    <span>Crew:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.ssCrew} onChange={v => update('ssCrew', v)} /></div>
                  </div>
                  <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>Musician:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.ssMusician} onChange={v => update('ssMusician', v)} /></div>
                  </div>
                </div>
              </div>

              {/* VHF Radio Check out / Aloha Bucks */}
              <div className="border border-[#222] rounded-xl p-3 bg-white">
                <div className="font-black text-lg mb-2">{(boatId === 'malolo' || boatId === 'quicksilver') ? 'Aloha Bucks' : 'VHF Radio Check out'}</div>
                <div className="grid gap-2">
                  {(boatId !== 'malolo' && boatId !== 'quicksilver') && (
                  <>
                  <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>Radio 1:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineSelect value={checkToField(log.radio1)} onChange={v => update('radio1', fieldToCheck(v))} options={CHECK_OPTIONS} /></div>
                  </div>
                  <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>Radio 2:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineSelect value={checkToField(log.radio2)} onChange={v => update('radio2', fieldToCheck(v))} options={CHECK_OPTIONS} /></div>
                  </div>
                  <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>Radio 3:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineSelect value={checkToField(log.radio3)} onChange={v => update('radio3', fieldToCheck(v))} options={CHECK_OPTIONS} /></div>
                  </div>
                  <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>Radio 4:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineSelect value={checkToField(log.radio4)} onChange={v => update('radio4', fieldToCheck(v))} options={CHECK_OPTIONS} /></div>
                  </div>
                  </>
                  )}
                  <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>AM Aloha Bucks:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.amAloha} onChange={v => update('amAloha', v)} /></div>
                  </div>
                  {(boatId !== 'malolo' && boatId !== 'quicksilver') && (
                  <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>DC Aloha Bucks:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={log.dcAloha} onChange={v => update('dcAloha', v)} /></div>
                  </div>
                  )}
                  <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>Notes:</span><div className="border-b-[1.8px] border-[#111]" style={{ minHeight: 72 }}>
                      <InlineTextArea value={log.notes} onChange={v => update('notes', v)} />
                    </div>
                  </div>
                  <div className="grid grid-cols-[auto_1fr_auto_1fr_auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>EPIRB Test:</span><div id="field-epirbTest" className={fieldWrapperClass('epirbTest', 'border-b-[1.8px] border-[#111] min-h-[22px]')}><InlineSelect fieldId="field-epirbTest" value={checkToField(log.epirbTest)} onChange={v => update('epirbTest', fieldToCheck(v))} options={CHECK_OPTIONS} /></div>
                    <span>Date:</span><div id="field-epirbDate" className={fieldWrapperClass('epirbDate', 'border-b-[1.8px] border-[#111] min-h-[22px]')}><InlineInput fieldId="field-epirbDate" value={log.epirbDate} onChange={v => update('epirbDate', v)} type="date" /></div>
                    <span>Init:</span><div id="field-initials" className={fieldWrapperClass('initials', 'border-b-[1.8px] border-[#111] min-h-[22px]')}><InlineInput fieldId="field-initials" value={log.initials} onChange={v => update('initials', v)} /></div>
                  </div>
                  <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
                    <span>Side Projects Completed:</span><div className="border-b-[1.8px] border-[#111]" style={{ minHeight: 72 }}>
                      <InlineTextArea value={log.sideProjects} onChange={v => update('sideProjects', v)} />
                    </div>
                  </div>
                </div>

                {/* Maintenance schedule */}
                <div className="mt-3 text-[13px] leading-[1.35] p-2.5 bg-[#fff9df] border border-[#e0d28f] rounded-xl font-bold">
                  Main engine oil, fuel filters, Racor, and generator oil change every 250 hrs.<br />
                  Impellers and pencil zincs changed every 750 hrs.<br />
                  Transmission oil change every 1000 hrs.<br />
                  EPIRB tested and checked every month.<br />
                  LOG ALL ITEMS IN MAINTENANCE LOG IN SHEETS.
                </div>
              </div>
                </div>
              </details>
            </aside>
          </div>

          {/* FOOTER */}
          <div className="flex justify-between text-[#777] text-xs mt-2.5">
            <span>Clean {boat.name} Captain Daily Log Template - HTML / Apple Pencil ready</span>
            <span>Use one copy per vessel day</span>
          </div>
        </div>
      </div>

      <div className="captain-log-mobile-actions md:hidden">
        <button onClick={handleSaveLog} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-black text-white transition-colors hover:bg-sky-700">
          Save log
        </button>
        <button
          onClick={handleCompleteLog}
          disabled={isComplete || completingLog}
          className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-black text-white transition-colors hover:bg-emerald-800 disabled:opacity-50"
        >
          {isComplete ? 'Finished' : completingLog ? 'Finishing…' : 'Finish log'}
        </button>
      </div>

      {/* ── Dinner Cruise finalize blocked ── */}
      {finalizeBlocked && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4">
          <div role="alertdialog" aria-modal="true" aria-labelledby="finalize-blocked-title" className="w-full max-w-md rounded-2xl border-4 border-red-800 bg-red-700 p-5 text-white shadow-2xl">
            <div className="text-5xl leading-none">⚠</div>
            <h3 id="finalize-blocked-title" className="mt-2 text-xl font-black uppercase leading-tight tracking-wide">
              Cannot finalize this Dinner Cruise log yet
            </h3>
            <p className="mt-2 text-sm font-bold leading-snug text-red-50">{finalizeBlocked}</p>
            <button
              type="button"
              onClick={() => { setFinalizeBlocked(null); setTimeout(() => highlightField(blockedFieldId), 80); }}
              className="mt-4 min-h-12 w-full rounded-xl bg-white px-4 text-base font-black uppercase text-red-800 active:scale-[0.98]"
            >
              Fix it now
            </button>
            <button
              type="button"
              onClick={() => setFinalizeBlocked(null)}
              className="mt-2 min-h-11 w-full rounded-xl border-2 border-white/60 px-4 text-sm font-bold text-white"
            >
              Stay on the draft
            </button>
            {!dinnerPopupOpen && (
              <button
                type="button"
                onClick={() => { setFinalizeBlocked(null); openDinnerPopup(); }}
                className="mt-2 min-h-11 w-full rounded-xl bg-red-950/60 px-4 text-sm font-black uppercase text-white"
              >
                Open entry popup
              </button>
            )}
            <p className="mt-2 text-center text-[11px] font-semibold text-red-100">
              Your draft is still saved. Nothing was submitted.
            </p>
          </div>
        </div>
      )}

      {/* ── Unsaved Changes Warning ── */}
      {showUnsavedWarning && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-2xl shadow-2xl p-6 mx-4 max-w-sm w-full text-center">
            <div className="text-amber-500 text-4xl mb-3">⚠</div>
            <h3 className="text-lg font-bold text-slate-800 mb-2">Unsaved Changes</h3>
            <p className="text-sm text-slate-600 mb-5">
              This log has unsaved changes.
            </p>
            {saveError && (
              <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-left text-sm font-semibold text-red-800">
                {saveError}
              </p>
            )}
            <div className="flex flex-col gap-2">
              <button
                onClick={async () => {
                  setShowUnsavedWarning(false);
                  setSaveError('');
                  const ok = await doSave(logRef.current);
                  if (ok) {
                    onBack();
                  } else {
                    /* The save did not land: keep the log open and say so, rather
                       than pretending the crew left with their work stored. */
                    setSaveError('The log could not be saved just now. Your entries are still on screen - try again, or stay on the log.');
                  }
                }}
                className="min-h-12 w-full rounded-xl bg-sky-600 px-4 text-sm font-bold text-white transition-colors hover:bg-sky-700"
              >
                Save &amp; Exit
              </button>
              <button
                onClick={() => {
                  /* A Dinner Cruise log that still needs its entry cannot be left from here. */
                  if (dinnerPopupRequired && isDinnerCruiseWindowOpen(hstNow)) {
                    setShowUnsavedWarning(false);
                    openDinnerPopup();
                    return;
                  }
                  setShowUnsavedWarning(false);
                  onBack();
                }}
                className="min-h-12 w-full rounded-xl bg-slate-200 px-4 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-300"
              >
                Discard Changes
              </button>
              <button
                onClick={() => setShowUnsavedWarning(false)}
                className="min-h-12 w-full rounded-xl px-4 text-sm font-bold text-slate-500 transition-colors hover:text-slate-700"
              >
                Continue Editing
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

/* ── Sub-components ── */

const CHECK_OPTIONS = [
  { id: '✓ Pass', label: '✓ Pass' },
  { id: '✗ Fail', label: '✗ Fail' },
];

interface EngineFieldsProps {
  side: 'port' | 'stbd';
  boatId: BoatId;
  fuel: string; fuelAdded: string; fuelPercent: string;
  oilLevel: CheckVal; oilPSI: string; gearOil: string;
  coolant: CheckVal; temp: string; rudder: CheckVal;
  rpm: string; vdc: string; dripless: CheckVal; engMounts: CheckVal;
  engHrs: string;
  update: <K extends keyof LogData>(k: K, v: LogData[K]) => void;
  missingKeys?: Set<string>;
}

function EngineFields(props: EngineFieldsProps) {
  const { side, boatId, fuel, fuelAdded, fuelPercent, oilLevel, oilPSI, gearOil, coolant, temp, rudder, rpm, vdc, dripless, engMounts, update: upd, missingKeys } = props;
  const pf = side === 'stbd' ? 'stbd' : '';
  const [gaugeOpen, setGaugeOpen] = useState(false);
  const tankStore = useTankStore();
  const tankCapacity = tankStore.tanks[boatId]?.capacity ?? null;
  const pctFromFuel = fuelPercent ? Number(fuelPercent) : 0;

  const isMissing = (k: string) => missingKeys?.has(k) ?? false;
  const ec = (k: string) => cn('border-b-[1.8px] border-[#111] min-h-[22px]', isMissing(k) && 'border-red-500 bg-red-50/30');
  const R = (k: string, v: any) => {
    const key = pf ? `${pf}${k.charAt(0).toUpperCase()}${k.slice(1)}` : k;
    if (pf && key === 'stbdFuel') upd('stbdFuel' as any, v);
    else if (pf && key === 'stbdFuelAdded') upd('stbdFuelAdded' as any, v);
    else if (pf && key === 'stbdFuelPercent') upd('stbdFuelPercent' as any, v);
    else if (pf && key === 'stbdOilLevel') upd('stbdOilLevel' as any, v);
    else if (pf && key === 'stbdOilPSI') upd('stbdOilPSI' as any, v);
    else if (pf && key === 'stbdGearOil') upd('stbdGearOil' as any, v);
    else if (pf && key === 'stbdCoolant') upd('stbdCoolant' as any, v);
    else if (pf && key === 'stbdTemp') upd('stbdTemp' as any, v);
    else if (pf && key === 'stbdRudder') upd('stbdRudder' as any, v);
    else if (pf && key === 'stbdRpm') upd('stbdRpm' as any, v);
    else if (pf && key === 'stbdVdc') upd('stbdVdc' as any, v);
    else if (pf && key === 'stbdDripless') upd('stbdDripless' as any, v);
    else if (pf && key === 'stbdEngMounts') upd('stbdEngMounts' as any, v);
    else if (pf && key === 'stbdEngHrs') upd('stbdEngHrs' as any, v);
    else if (!pf && key === 'engHrs') upd('portEngHrs' as any, v);
    else upd(key as any, v);
  };

  const handleFuelSave = (pct: number, gal: number) => {
    setGaugeOpen(false);
    const fuelText = tankCapacity != null ? `${pct}% — ${gal} gal` : `${pct}%`;
    R('fuel', fuelText);
    R('fuelPercent', String(pct));
  };

  const fuelDisplay = fuel || (fuelPercent ? `${fuelPercent}%` : '');

  const prefix = pf || 'port';
  return (
    <>
      {gaugeOpen && (
        <AnalogFuelGauge
          boatId={boatId}
          tankCapacity={tankCapacity}
          initialPercent={pctFromFuel}
          onSave={handleFuelSave}
          onCancel={() => setGaugeOpen(false)}
        />
      )}
      <div className="grid grid-cols-[auto_1fr_auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
        <span className="whitespace-nowrap">Fuel:</span>
        <button type="button" onClick={() => setGaugeOpen(true)} className="border-b-[1.8px] border-[#111] min-h-[22px] text-left cursor-pointer hover:bg-amber-50/50 transition-colors px-0.5">
          <span className={fuelDisplay ? '' : 'text-gray-300'}>
            {fuelDisplay || 'Tap to set'}
          </span>
        </button>
        <span className="whitespace-nowrap">Added:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={fuelAdded} onChange={v => R('fuelAdded', v)} /></div>
      </div>
      <div className="grid grid-cols-[auto_1fr_auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
        <span className="whitespace-nowrap">Oil Level:</span>
        <div id={`field-${pf || 'oilLevel'}`} className={ec(pf ? `${pf}OilLevel` : 'oilLevel')}><InlineSelect fieldId={`field-${pf || 'oilLevel'}`} value={checkToField(oilLevel)} onChange={v => R('oilLevel', fieldToCheck(v))} options={CHECK_OPTIONS} /></div>
        <span className="whitespace-nowrap">Oil PSI:</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]"><InlineInput value={oilPSI} onChange={v => R('oilPSI', v)} /></div>
      </div>
      <Row1 a="Gear Oil Temp/PSI:" b={<InlineInput value={gearOil} onChange={v => R('gearOil', v)} />} />
      <div className="grid grid-cols-[auto_1fr_auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
        <span className="whitespace-nowrap">Coolant:</span>
        <div id={`field-${pf || 'coolant'}`} className={ec(pf ? `${pf}Coolant` : 'coolant')}><InlineSelect fieldId={`field-${pf || 'coolant'}`} value={checkToField(coolant)} onChange={v => R('coolant', fieldToCheck(v))} options={CHECK_OPTIONS} /></div>
        <span className="whitespace-nowrap">Temp:</span>
        <div id={`field-${pf || 'temp'}`} className={ec(pf ? `${pf}Temp` : 'temp')}><InlineInput fieldId={`field-${pf || 'temp'}`} value={temp} onChange={v => R('temp', v)} /></div>
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
        <span className="whitespace-nowrap">Rudder:</span>
        <div id={`field-${pf || 'rudder'}`} className={ec(pf ? `${pf}Rudder` : 'rudder')}><InlineSelect fieldId={`field-${pf || 'rudder'}`} value={checkToField(rudder)} onChange={v => R('rudder', fieldToCheck(v))} options={CHECK_OPTIONS} /></div>
      </div>
      <div className="grid grid-cols-[auto_1fr_auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
        <span className="whitespace-nowrap">RPM:</span>
        <div id={`field-${pf || 'rpm'}`} className={ec(pf ? `${pf}Rpm` : 'rpm')}><InlineInput fieldId={`field-${pf || 'rpm'}`} value={rpm} onChange={v => R('rpm', v)} /></div>
        <span className="whitespace-nowrap">VDC:</span>
        <div id={`field-${pf || 'vdc'}`} className={ec(pf ? `${pf}Vdc` : 'vdc')}><InlineInput fieldId={`field-${pf || 'vdc'}`} value={vdc} onChange={v => R('vdc', v)} /></div>
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
        <span className="whitespace-nowrap">Dripless LipSeal:</span>
        <div id={`field-${pf || 'dripless'}`} className={ec(pf ? `${pf}Dripless` : 'dripless')}><InlineSelect fieldId={`field-${pf || 'dripless'}`} value={checkToField(dripless)} onChange={v => R('dripless', fieldToCheck(v))} options={CHECK_OPTIONS} /></div>
      </div>
      <Row1 a="Engine Mounts:" b={<InlineSelect value={checkToField(engMounts)} onChange={v => R('engMounts', fieldToCheck(v))} options={CHECK_OPTIONS} />} />
      <Row1 a="Engine Hours:" b={<InlineInput value={props.engHrs} onChange={v => R('engHrs', v)} inputMode="decimal" />} />
    </>
  );
}

function Row1({ a, b }: { a: string; b: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
      <span className="whitespace-nowrap">{a}</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]">{b}</div>
    </div>
  );
}
function Row2({ a, b, c, d }: { a: string; b: React.ReactNode; c: string; d: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[auto_1fr_auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
      <span className="whitespace-nowrap">{a}</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]">{b}</div>
      <span className="whitespace-nowrap">{c}</span><div className="border-b-[1.8px] border-[#111] min-h-[22px]">{d}</div>
    </div>
  );
}

function CheckRow({ fields, cols, fieldIds, missingKeys }: {
  fields: ([string, CheckVal, (v: CheckVal) => void] | [string, string, (v: string) => void, boolean])[];
  cols: number;
  fieldIds?: string[];
  missingKeys?: Set<string>;
}) {
  const isMissing = (key: string) => missingKeys?.has(key) ?? false;
  return (
    <div className="captain-log-check-row grid gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic mb-1.5"
      style={{ gridTemplateColumns: `repeat(${cols}, auto 1fr)` }}>
      {fields.map((f, i) => {
        const isText = f.length === 4 && f[3] === true;
        const fid = fieldIds?.[i];
        if (isText) {
          return (
            <span key={i} className="contents">
              <span className="whitespace-nowrap">{f[0] as string}:</span>
              <div id={fid ? `field-${fid}` : undefined} className={cn('border-b-[1.8px] border-[#111] min-h-[22px]', fid && isMissing(fid) && 'border-red-500 bg-red-50/30')}>
                <InlineInput fieldId={fid ? `field-${fid}` : undefined} value={f[1] as string} onChange={f[2] as (v: string) => void} />
              </div>
            </span>
          );
        }
        const [label, val, setter] = f as [string, CheckVal, (v: CheckVal) => void];
        return (
          <span key={i} className="contents">
            <span className="whitespace-nowrap">{label}:</span>
            <div id={fid ? `field-${fid}` : undefined} className={cn('border-b-[1.8px] border-[#111] min-h-[22px]', fid && isMissing(fid) && 'border-red-500 bg-red-50/30')}>
              <InlineSelect fieldId={fid ? `field-${fid}` : undefined} value={checkToField(val)} onChange={v => setter(fieldToCheck(v))} options={CHECK_OPTIONS} />
            </div>
          </span>
        );
      })}
    </div>
  );
}

function SnorkelBlock({ title, dest, timeIn, timeOut, wind, vis, current, mooring, update, prefix }: {
  title: string; dest: string; timeIn: string; timeOut: string; wind: string; vis: string; current: string; mooring: string;
  update: <K extends keyof LogData>(k: K, v: LogData[K]) => void;
  prefix: string;
}) {
  const R = (k: any, v: any) => update(k as keyof LogData, v as any);
  const isPM = prefix === 'pm';
  const isPM2 = prefix === 'pm2';
  const destKey = isPM ? 'pmDest' as const : isPM2 ? 'pm2Dest' as const : prefix === 's1' ? 's1dest' as const : 's2dest' as const;
  const tiKey = isPM ? 'pmTimeIn' as const : isPM2 ? 'pm2TimeIn' as const : prefix === 's1' ? 's1timeIn' as const : 's2timeIn' as const;
  const toKey = isPM ? 'pmTimeOut' as const : isPM2 ? 'pm2TimeOut' as const : prefix === 's1' ? 's1timeOut' as const : 's2timeOut' as const;
  const wKey = isPM ? 'pmWind' as const : isPM2 ? 'pm2Wind' as const : prefix === 's1' ? 's1wind' as const : 's2wind' as const;
  const vKey = isPM ? 'pmVis' as const : isPM2 ? 'pm2Vis' as const : prefix === 's1' ? 's1vis' as const : 's2vis' as const;
  const cKey = isPM ? 'pmCurrent' as const : isPM2 ? 'pm2Current' as const : prefix === 's1' ? 's1current' as const : 's2current' as const;
  const mKey = isPM ? 'pmMooring' as const : isPM2 ? 'pm2Mooring' as const : prefix === 's1' ? 's1mooring' as const : 's2mooring' as const;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [timeInOpen, setTimeInOpen] = useState(false);
  const [timeOutOpen, setTimeOutOpen] = useState(false);
  const [windDirOpen, setWindDirOpen] = useState(false);
  const [windSpeedOpen, setWindSpeedOpen] = useState(false);
  const [visOpen, setVisOpen] = useState(false);
  const [currentDirOpen, setCurrentDirOpen] = useState(false);
  const [currentSpeedOpen, setCurrentSpeedOpen] = useState(false);
  const blockLabel = title.replace(/:$/, '');
  const tapClass = (has: boolean) => cn('w-full text-left', !has && 'text-gray-400 font-normal not-italic');
  const windParts = splitDirSpeed(wind, 'Calm');
  const currentParts = splitDirSpeed(current, 'None');
  return (
    <div>
      <div className="font-black italic m-0 mb-1 border-b border-[#555] pb-1">{title}</div>
      <Row1 a="Destination:" b={
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className={tapClass(!!dest)}
        >
          {dest || 'Tap to choose destination'}
        </button>
      } />
      <DestinationPicker
        open={pickerOpen}
        label={blockLabel}
        onClose={() => setPickerOpen(false)}
        onSelect={name => R(destKey, name)}
      />
      <Row2
        a="Time in:"
        b={<button type="button" onClick={() => setTimeInOpen(true)} className={tapClass(!!timeIn)}>{timeIn || 'Tap to set'}</button>}
        c="Time Out:"
        d={<button type="button" onClick={() => setTimeOutOpen(true)} className={tapClass(!!timeOut)}>{timeOut || 'Tap to set'}</button>}
      />
      <TimePicker open={timeInOpen} title={`${blockLabel} — Time In`} value={timeIn} onClose={() => setTimeInOpen(false)} onSelect={v => R(tiKey, v)} />
      <TimePicker open={timeOutOpen} title={`${blockLabel} — Time Out`} value={timeOut} onClose={() => setTimeOutOpen(false)} onSelect={v => R(toKey, v)} />
      <div className="grid grid-cols-[auto_1fr_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic">
        <span className="whitespace-nowrap">Wind:</span>
        <button
          type="button"
          onClick={() => setWindDirOpen(true)}
          aria-label={`${blockLabel} — set Wind Direction`}
          className={cn('flex items-center gap-1 border-b-[1.8px] border-[#111] min-h-[22px]', tapClass(!!windParts.dir))}
        >
          <Compass size={12} className="shrink-0" aria-hidden="true" />{windParts.dir || 'Dir'}
        </button>
        <button
          type="button"
          onClick={() => setWindSpeedOpen(true)}
          aria-label={`${blockLabel} — set Wind Speed`}
          className={cn('border-b-[1.8px] border-[#111] min-h-[22px]', tapClass(!!windParts.speed))}
        >
          {windParts.speed || 'Speed'}
        </button>
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic mt-1.5">
        <span className="whitespace-nowrap">Vis:</span>
        <button type="button" onClick={() => setVisOpen(true)} className={cn('border-b-[1.8px] border-[#111] min-h-[22px]', tapClass(!!vis))}>{vis || 'Tap to set'}</button>
      </div>
      <div className="grid grid-cols-[auto_1fr_1fr] gap-x-2 gap-y-1.5 items-end min-h-[29px] text-[15px] font-extrabold italic mt-1.5">
        <span className="whitespace-nowrap">Current:</span>
        <button
          type="button"
          onClick={() => setCurrentDirOpen(true)}
          aria-label={`${blockLabel} — set Current Direction`}
          className={cn('flex items-center gap-1 border-b-[1.8px] border-[#111] min-h-[22px]', tapClass(!!currentParts.dir))}
        >
          <Compass size={12} className="shrink-0" aria-hidden="true" />{currentParts.dir || 'Dir'}
        </button>
        <button
          type="button"
          onClick={() => setCurrentSpeedOpen(true)}
          aria-label={`${blockLabel} — set Current Speed`}
          className={cn('border-b-[1.8px] border-[#111] min-h-[22px]', tapClass(!!currentParts.speed))}
        >
          {currentParts.speed || 'Speed'}
        </button>
      </div>
      <CompassRosePicker
        open={windDirOpen}
        title={`${blockLabel} — Wind Direction`}
        fieldLabel="Wind"
        value={windParts.dir}
        calmLabel="Calm"
        onClose={() => setWindDirOpen(false)}
        onSelect={d => R(wKey, joinDirSpeed(d, windParts.speed, 'Calm'))}
      />
      <OptionListPicker
        open={windSpeedOpen}
        title={`${blockLabel} — Wind Speed`}
        subtitle="Speed in knots"
        options={WIND_SPEED_OPTIONS}
        onClose={() => setWindSpeedOpen(false)}
        onSelect={s => R(wKey, joinDirSpeed(windParts.dir, s, 'Calm'))}
      />
      <OptionListPicker
        open={visOpen}
        title={`${blockLabel} — Visibility`}
        subtitle="Distance in feet"
        options={VISIBILITY_OPTIONS}
        onClose={() => setVisOpen(false)}
        onSelect={v => R(vKey, v)}
      />
      <CompassRosePicker
        open={currentDirOpen}
        title={`${blockLabel} — Current Direction`}
        fieldLabel="Current"
        value={currentParts.dir}
        calmLabel="None"
        onClose={() => setCurrentDirOpen(false)}
        onSelect={d => R(cKey, joinDirSpeed(d, currentParts.speed, 'None'))}
      />
      <OptionListPicker
        open={currentSpeedOpen}
        title={`${blockLabel} — Current Speed`}
        subtitle="Speed in knots"
        options={CURRENT_SPEED_OPTIONS}
        onClose={() => setCurrentSpeedOpen(false)}
        onSelect={s => R(cKey, joinDirSpeed(currentParts.dir, s, 'None'))}
      />
      <Row1 a="Destination/Mooring Used:" b={<InlineInput value={mooring} onChange={v => R(mKey, v)} />} />
    </div>
  );
}

function ServiceSection({ log, update, missingKeys }: { log: LogData; update: <K extends keyof LogData>(k: K, v: LogData[K]) => void; missingKeys?: Set<string> }) {
  const R = (k: any, v: any) => update(k as keyof LogData, v as any);
  return (
    <div className="border border-[#222] rounded-xl p-3 mb-2.5 bg-white">
      <CheckRow fields={[
        ['Trash', log.trash, v => R('trash', v)],
        ['CBM', log.cbm, v => R('cbm', v)],
        ['Black Water Pump out', log.blackWater, v => R('blackWater', v)],
        ['Overboard', log.overboard, v => R('overboard', v)],
        ['Dock Station', log.dockStation, v => R('dockStation', v)],
      ]} cols={5} fieldIds={['trash', 'cbm', undefined, undefined, undefined]} missingKeys={missingKeys} />
      <CheckRow fields={[
        ['Water Filled', log.waterFilled, v => R('waterFilled', v)],
        ['Amount', log.waterAmount, v => R('waterAmount', v), true],
        ['Onboard Shop Inventory/Re stock', log.shopRestock, v => R('shopRestock', v)],
        ['Bar', log.bar, v => R('bar', v)],
      ]} cols={4} />
      <CheckRow fields={[
        ['Tables/Windows', log.tablesWindows, v => R('tablesWindows', v)],
        ['Deck Sweep/ Hose down', log.deckSweep, v => R('deckSweep', v)],
        ['DBR/Paperwork', log.dbr, v => R('dbr', v)],
      ]} cols={3} />
    </div>
  );
}

/* ── Print HTML generator ── */
export function generatePrintHtml(log: LogData, boat: typeof BOAT_INFO['calypso']): string {
  const cf = checkToField;
  const boatName = boat.name.toUpperCase();
  const dateDisplay = log.logDate;
  const fmtDate = (d: string) => { const [y,m,day]=d.split('-'); return `${m}/${day}/${y}`; };

  const esc = (s: string | undefined | null) => (s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

  const row = (label: string, value: string) =>
    `<div class="row"><span class="lbl">${esc(label)}:</span><span class="val">${esc(value)}</span></div>`;

  const engineBlock = (side: 'port' | 'stbd') => {
    const p = side === 'stbd';
    const label = p ? 'STBD Engine' : 'Port Engine';
    const fuel = p ? log.stbdFuel : log.fuel;
    const added = p ? log.stbdFuelAdded : log.fuelAdded;
    const oil = cf(p ? log.stbdOilLevel : log.oilLevel);
    const psi = p ? log.stbdOilPSI : log.oilPSI;
    const gear = p ? log.stbdGearOil : log.gearOil;
    const cool = cf(p ? log.stbdCoolant : log.coolant);
    const temp = p ? log.stbdTemp : log.temp;
    const rud = cf(p ? log.stbdRudder : log.rudder);
    const rpm = p ? log.stbdRpm : log.rpm;
    const vdc = p ? log.stbdVdc : log.stbdVdc;
    const drip = cf(p ? log.stbdDripless : log.dripless);
    const mnt = cf(p ? log.stbdEngMounts : log.engMounts);
    const hrs = p ? log.stbdEngHrs : log.portEngHrs;
    return `<div class="engine-block">
      <div class="eng-title">${esc(label)}</div>
      <div class="eng-row"><span>Fuel:</span><span>${esc(fuel)}</span><span>Fuel Added:</span><span>${esc(added)}</span></div>
      <div class="eng-row"><span>Oil Level:</span><span>${esc(oil)}</span><span>Oil PSI:</span><span>${esc(psi)}</span></div>
      <div class="eng-row"><span>Gear Oil Temp/PSI:</span><span>${esc(gear)}</span></div>
      <div class="eng-row"><span>Coolant:</span><span>${esc(cool)}</span><span>Temp:</span><span>${esc(temp)}</span></div>
      <div class="eng-row"><span>Rudder:</span><span>${esc(rud)}</span></div>
      <div class="eng-row"><span>RPM:</span><span>${esc(rpm)}</span><span>VDC:</span><span>${esc(vdc)}</span></div>
      <div class="eng-row"><span>Dripless LipSeal:</span><span>${esc(drip)}</span></div>
      <div class="eng-row"><span>Engine Mounts:</span><span>${esc(mnt)}</span></div>
      <div class="eng-row"><span>Engine Hours:</span><span>${esc(hrs)}</span></div>
    </div>`;
  };

  const genBlock = (num: 1|2) => {
    const p = num === 2;
    const oil = cf(p ? log.gen2Oil : log.genOil);
    const psi = p ? log.gen2PSI : log.genPSI;
    const cool = cf(p ? log.gen2Coolant : log.genCoolant);
    const out = p ? log.gen2Output : log.genOutput;
    return `<div class="gen-block">
      <div class="eng-title">Generator ${num}</div>
      <div class="eng-row"><span>Oil:</span><span>${esc(oil)}</span><span>PSI:</span><span>${esc(psi)}</span></div>
      <div class="eng-row"><span>Coolant:</span><span>${esc(cool)}</span><span>Output:</span><span>${esc(out)}</span></div>
    </div>`;
  };

  const checkRows = (items: [string, string][]) => items.map(([label, val]) =>
    `<div class="chk-item"><span class="lbl">${esc(label)}:</span><span class="val">${esc(val)}</span></div>`
  ).join('');

  /* Quicksilver Whale Watch trips: two fields each, blank trips print as empty lines. */
  const whaleWatchBlock = (num: 1 | 2 | 3 | 4) => {
    const pax = log[`ww${num}Pax` as keyof LogData] as string | undefined;
    const crew = log[`ww${num}Crew` as keyof LogData] as string | undefined;
    return `<div class="eng-row"><span>Whale Watch ${num} PAX:</span><span>${esc(pax)}</span><span>Crew:</span><span>${esc(crew)}</span></div>`;
  };

  const isMalolo = log.vessel === 'malolo';
  const isMaloloOrQS = log.vessel === 'malolo' || log.vessel === 'quicksilver';
  const isQS = log.vessel === 'quicksilver';
  const equipChecks: [string, string][] = [
    ['Bilge Pumps', cf(log.bilgePumps)],
    ['High H2O Alarms', cf(log.h2oAlarms)],
    ['Sea Fire', cf(log.seaFire)],
    ...(isMalolo ? [] : [['Radar', cf(log.radar)] as [string, string]]),
    ['GPS', cf(log.gps)],
    ...(isMaloloOrQS ? [] : [['AIS', cf(log.ais)] as [string, string]]),
    ['Fire Extinguisher Brackets', cf(log.fireBracket)],
    ...(isMalolo ? [] : [['Loud Hailer', cf(log.loudHailer)] as [string, string]]),
    ['Horn', cf(log.horn)],
    ['Compass Light', cf(log.compassLight)],
    ['Nav Lights', cf(log.navLights)],
    ['N.U.C. Lights', cf(log.nucLights)],
    ['Monitor VHF 16', cf(log.monVhf16)],
    ['Water Tight Hatches', cf(log.waterTight)],
    ['Windlass', cf(log.windlass)],
    ['Fire Pump', cf(log.firePump)],
    ['AED', cf(log.aed)],
    ['O2', cf(log.o2)],
    ...(isMalolo ? [] : [['Wipers', cf(log.wipers)] as [string, string]]),
    ['Boat Hook', cf(log.boatHook)],
    ['Dive Flag', cf(log.diveFlag)],
    ['Permit Flag', cf(log.permitFlag)],
    ['Inverter', cf(log.inverter)],
    ['Anchor Shackle', cf(log.anchorShackle)],
    ...(isMaloloOrQS ? [] : [['Stern Ladder Winch', cf(log.sternLadder)] as [string, string]]),
    ...(isMaloloOrQS ? [] : [['Spectra Line', cf(log.spectraLine)] as [string, string]]),
    ...(isMaloloOrQS ? [] : [['Glass Bottom Seals', cf(log.glassSeals)] as [string, string]]),
    ['Safety Briefings', esc(log.safetyBriefings)],
    ['Crew Briefing', cf(log.crewBriefing)],
    ['PAX Briefing', cf(log.paxBriefing)],
    ['Escape Hatches', cf(log.escapeHatches)],
    ['Emergency Lights', cf(log.emergLights)],
    ['Clear Path to Life Preservers', cf(log.clearPath)],
    ['Pump Out Lazarettes', cf(log.pumpLazarettes)],
  ];

  const serviceChecks: [string, string][] = [
    ['Trash', cf(log.trash)],
    ['CBM', cf(log.cbm)],
    ['Black Water Pump Out', cf(log.blackWater)],
    ['Overboard', cf(log.overboard)],
    ['Dock Station', cf(log.dockStation)],
    ['Water Filled', cf(log.waterFilled)],
    ['Water Amount', esc(log.waterAmount)],
    ['Shop Inventory/Restock', cf(log.shopRestock)],
    ['Bar', cf(log.bar)],
    ['Tables/Windows', cf(log.tablesWindows)],
    ['Deck Sweep/Hose Down', cf(log.deckSweep)],
    ['DBR/Paperwork', cf(log.dbr)],
  ];

  const snorkelBlock = (num: 1|2) => {
    const p = num === 2;
    const dest = p ? log.s2dest : log.s1dest;
    const ti = p ? log.s2timeIn : log.s1timeIn;
    const to = p ? log.s2timeOut : log.s1timeOut;
    const wind = p ? log.s2wind : log.s1wind;
    const vis = p ? log.s2vis : log.s1vis;
    const cur = p ? log.s2current : log.s1current;
    const moor = p ? log.s2mooring : log.s1mooring;
    return `<div class="snorkel">
      <div class="eng-title">Snorkel Destination ${num}</div>
      <div class="eng-row"><span>Destination:</span><span>${esc(dest)}</span></div>
      <div class="eng-row"><span>Time In:</span><span>${esc(ti)}</span><span>Time Out:</span><span>${esc(to)}</span></div>
      <div class="eng-row"><span>Wind:</span><span>${esc(wind)}</span><span>Visibility:</span><span>${esc(vis)}</span></div>
      <div class="eng-row"><span>Current:</span><span>${esc(cur)}</span></div>
      <div class="eng-row"><span>Destination/Mooring Used:</span><span>${esc(moor)}</span></div>
    </div>`;
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${boatName} Captain's Log - ${dateDisplay}</title>
<style>
  @page { size: letter; margin: 0.4in; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Helvetica Neue', Arial, sans-serif;
    font-size: 12px;
    color: #111;
    margin: 0;
    padding: 0;
    background: #fff;
    line-height: 1.35;
  }
  .header { text-align: center; margin-bottom: 8px; padding-bottom: 4px; border-bottom: 2px solid #111; }
  .boat-name { font-size: 26px; font-weight: 900; color: #ff9a00; margin: 0; }
  .log-title { font-size: 22px; font-weight: 800; margin: 2px 0; }
  .row { display: flex; align-items: center; gap: 6px; margin-bottom: 1px; }
  .lbl { font-weight: 700; white-space: nowrap; font-size: 12px; }
  .val { flex: 1; border-bottom: 1px solid #555; min-height: 16px; font-size: 12px; padding: 0 2px; }
  .crew { display: flex; gap: 10px; margin-bottom: 6px; }
  .crew .row { flex: 1; }
  .main { display: flex; gap: 12px; }
  .left { flex: 1.2; }
  .right { flex: 0.8; }
  .section {
    border: 1.2px solid #222;
    border-radius: 6px;
    padding: 6px 8px;
    margin-bottom: 6px;
    page-break-inside: avoid;
  }
  .engines { display: flex; gap: 8px; }
  .engine-block { flex: 1; }
  .eng-title { font-style: italic; font-weight: 800; font-size: 13px; border-bottom: 1px solid #555; padding-bottom: 1px; margin-bottom: 3px; }
  .eng-row { display: flex; gap: 4px; align-items: center; margin-bottom: 1px; }
  .eng-row span:first-child { font-weight: 700; font-style: italic; white-space: nowrap; }
  .eng-row span:nth-child(2) { flex: 1; border-bottom: 0.8px solid #aaa; min-width: 40px; padding: 0 2px; }
  .eng-row span:nth-child(3) { font-weight: 700; font-style: italic; white-space: nowrap; }
  .eng-row span:nth-child(4) { flex: 1; border-bottom: 0.8px solid #aaa; min-width: 40px; padding: 0 2px; }
  .gens { display: flex; gap: 8px; }
  .gen-block { flex: 1; }
  .checks { display: flex; flex-wrap: wrap; gap: 2px 10px; }
  .chk-item { display: flex; align-items: center; gap: 3px; white-space: nowrap; font-size: 11px; }
  .chk-item .lbl { font-weight: 700; font-style: italic; }
  .chk-item .val { border-bottom: 0.8px solid #aaa; min-width: 45px; padding: 0 3px; text-align: center; }
  .full-row { display: flex; gap: 6px; align-items: center; margin-bottom: 3px; }
  .full-row .lbl { font-weight: 700; font-style: italic; white-space: nowrap; }
  .full-row .val { flex: 1; border-bottom: 1px solid #555; min-height: 16px; padding: 0 3px; }
  .trips { }
  .trip-row { display: flex; gap: 6px; align-items: center; margin-bottom: 1px; }
  .trip-row span:first-child { font-weight: 700; font-style: italic; white-space: nowrap; }
  .trip-row span:nth-child(2) { flex: 1; border-bottom: 0.8px solid #aaa; padding: 0 3px; }
  .snorkel { margin-bottom: 8px; }
  .maint-note { font-size: 10px; background: #fff9df; border: 1px solid #e0d28f; border-radius: 6px; padding: 4px 6px; margin-top: 6px; }
  .footer { text-align: center; font-size: 9px; color: #999; margin-top: 8px; border-top: 1px solid #ddd; padding-top: 4px; }
  .footer span { margin: 0 8px; }
  @media print {
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .maint-note { background: #fff9df !important; }
  }
</style>
</head>
<body>

<div class="header">
  <div class="boat-name">${boatName} 🌊</div>
  <div class="log-title">Daily Vessel Operation Log</div>
  <div class="row"><span class="lbl">Date:</span><span class="val">${esc(fmtDate(dateDisplay))}</span><span class="lbl">PAX:</span><span class="val">${esc(log.pax)}</span></div>
</div>

${boatName === 'MALOLO' ? `
<div style="margin-bottom:6px">
  <div class="eng-title" style="color:#0891b2">AM Snorkel</div>
  <div class="crew">
    <div class="row"><span class="lbl">Capt:</span><span class="val">${esc(log.captain)}</span></div>
    <div class="row"><span class="lbl">1st:</span><span class="val">${esc(log.firstMate)}</span></div>
    <div class="row"><span class="lbl">2nd:</span><span class="val">${esc(log.secondMate)}</span></div>
    <div class="row"><span class="lbl">Crew:</span><span class="val">${esc(log.crew)}</span></div>
  </div>
</div>
<div style="margin-bottom:6px">
  <div class="eng-title" style="color:#f97316">PM Snorkel</div>
  <div class="crew">
    <div class="row"><span class="lbl">Capt:</span><span class="val">${esc(log.pmCaptain)}</span></div>
    <div class="row"><span class="lbl">1st:</span><span class="val">${esc(log.pmFirstMate)}</span></div>
    <div class="row"><span class="lbl">2nd:</span><span class="val">${esc(log.pmSecondMate)}</span></div>
    <div class="row"><span class="lbl">Crew:</span><span class="val">${esc(log.pmCrew)}</span></div>
  </div>
</div>
<div style="margin-bottom:8px">
  <div class="eng-title" style="color:#fb7185">Sunset Cocktail Cruise</div>
  <div class="crew">
    <div class="row"><span class="lbl">Capt:</span><span class="val">${esc(log.ssCaptain)}</span></div>
    <div class="row"><span class="lbl">Crew:</span><span class="val">${esc(log.ssCrew)}</span></div>
    <div class="row"><span class="lbl">PAX:</span><span class="val">${esc(log.ssPax)}</span></div>
  </div>
</div>
` : `
<div class="crew">
  <div class="row"><span class="lbl">Captain:</span><span class="val">${esc(log.captain)}</span></div>
  <div class="row"><span class="lbl">1st Mate:</span><span class="val">${esc(log.firstMate)}</span></div>
  <div class="row"><span class="lbl">2nd Mate:</span><span class="val">${esc(log.secondMate)}</span></div>
</div>
<div class="row" style="margin-bottom:8px"><span class="lbl">Crew:</span><span class="val">${esc(log.crew)}</span></div>
<div class="row" style="margin-bottom:8px"><span class="lbl">DC Capt:</span><span class="val">${esc(log.dcCaptain)}</span><span class="lbl" style="margin-left:12px">DC Crew:</span><span class="val">${esc(log.dcCrew)}</span><span class="lbl" style="margin-left:12px">DC PAX:</span><span class="val">${esc(log.dcPax)}</span><span class="lbl" style="margin-left:12px">Musician:</span><span class="val">${esc(log.dcMusician)}</span>${log.dcEntryStamp ? `<span class="lbl" style="margin-left:12px">Entered:</span><span class="val">${esc(log.dcEntryStamp)}</span>` : ''}</div>
`}

<div class="main">
  <div class="left">

    <div class="section">
      <div class="engines">
        ${engineBlock('port')}
        ${engineBlock('stbd')}
      </div>
    </div>

    ${log.vessel !== 'malolo' ? `
    <div class="section">
      <div class="gens">
        ${genBlock(1)}
        ${isQS ? '' : genBlock(2)}
      </div>
    </div>
    ` : ''}

    <div class="section">
      <div class="checks">${checkRows(equipChecks)}</div>
    </div>

    <div class="section">
      <div class="full-row"><span class="lbl">Crew Safety Briefing:</span><span class="val">${esc(log.crewSafetyBriefing)}</span></div>
      <div class="full-row"><span class="lbl">Topic Discussed:</span><span class="val">${esc(log.topicDiscussed)}</span></div>
    </div>

    <div class="section">
      <div class="checks">${checkRows(serviceChecks)}</div>
    </div>

    <div class="section">
      <div class="trips">
        <div class="trip-row"><span>Trip 1 Depart Harbor:</span><span>${esc(log.t1depart)}</span><span>Trip 1 Return Harbor:</span><span>${esc(log.t1return)}</span></div>
        <div class="trip-row"><span>Trip 2 Depart Harbor:</span><span>${esc(log.t2depart)}</span><span>Trip 2 Return Harbor:</span><span>${esc(log.t2return)}</span></div>
        <div class="trip-row"><span>Trip 3 Depart Harbor:</span><span>${esc(log.t3depart)}</span><span>Trip 3 Return Harbor:</span><span>${esc(log.t3return)}</span></div>
        ${isQS ? `<div class="trip-row"><span>Trip 4 Depart Harbor:</span><span>${esc(log.t4depart)}</span><span>Trip 4 Return Harbor:</span><span>${esc(log.t4return)}</span></div>` : ''}
      </div>
    </div>

  </div>
  <div class="right">

    <div class="section">
      ${boatName === 'MALOLO' ? `
      ${snorkelBlock(1)}
      <div class="snorkel">
        <div class="eng-title" style="color:#f97316">PM Snorkel Destination</div>
        <div class="eng-row"><span>Destination:</span><span>${esc(log.pmDest)}</span></div>
        <div class="eng-row"><span>Time In:</span><span>${esc(log.pmTimeIn)}</span><span>Time Out:</span><span>${esc(log.pmTimeOut)}</span></div>
        <div class="eng-row"><span>Wind:</span><span>${esc(log.pmWind)}</span><span>Visibility:</span><span>${esc(log.pmVis)}</span></div>
        <div class="eng-row"><span>Current:</span><span>${esc(log.pmCurrent)}</span></div>
        <div class="eng-row"><span>Destination/Mooring Used:</span><span>${esc(log.pmMooring)}</span></div>
      </div>
      <div class="snorkel">
        <div class="eng-title" style="color:#f97316">PM Snorkel Destination 2</div>
        <div class="eng-row"><span>Destination:</span><span>${esc(log.pm2Dest)}</span></div>
        <div class="eng-row"><span>Time In:</span><span>${esc(log.pm2TimeIn)}</span><span>Time Out:</span><span>${esc(log.pm2TimeOut)}</span></div>
        <div class="eng-row"><span>Wind:</span><span>${esc(log.pm2Wind)}</span><span>Visibility:</span><span>${esc(log.pm2Vis)}</span></div>
        <div class="eng-row"><span>Current:</span><span>${esc(log.pm2Current)}</span></div>
        <div class="eng-row"><span>Destination/Mooring Used:</span><span>${esc(log.pm2Mooring)}</span></div>
      </div>
      ` : `${snorkelBlock(1)}${snorkelBlock(2)}`}
    </div>

    ${boatName === 'QUICKSILVER' ? `
    <div class="section">
      <div class="eng-title" style="color:#0e7490">Whale Watch Trips</div>
      ${whaleWatchBlock(1)}
      ${whaleWatchBlock(2)}
      ${whaleWatchBlock(3)}
      ${whaleWatchBlock(4)}
    </div>
    ` : ''}

    ${boatName === 'MALOLO' ? `
    <div class="section">
      <div class="eng-title" style="color:#fb7185">Sunset Cocktail Cruise</div>
      <div class="eng-row"><span>Destination:</span><span>${esc(log.ssDest)}</span></div>
      <div class="eng-row"><span>Time In:</span><span>${esc(log.ssTimeIn)}</span><span>Time Out:</span><span>${esc(log.ssTimeOut)}</span></div>
      <div class="eng-row"><span>PAX:</span><span>${esc(log.ssPax)}</span></div>
      <div class="eng-row"><span>Captain:</span><span>${esc(log.ssCaptain)}</span><span>Crew:</span><span>${esc(log.ssCrew)}</span></div>
      <div class="eng-row"><span>Musician:</span><span>${esc(log.ssMusician)}</span></div>
    </div>
    ` : ''}

    <div class="section">
      <div class="eng-title">${isMaloloOrQS ? 'Aloha Bucks' : 'VHF Radio Check Out'}</div>
      ${isMaloloOrQS ? '' : `
      ${row('Radio 1', cf(log.radio1))}
      ${row('Radio 2', cf(log.radio2))}
      ${row('Radio 3', cf(log.radio3))}
      ${row('Radio 4', cf(log.radio4))}
      `}
      ${row('AM Aloha Bucks', log.amAloha)}
      ${isMaloloOrQS ? '' : row('DC Aloha Bucks', log.dcAloha)}
      ${row('Notes', log.notes)}
      <div class="eng-row" style="margin-top:3px"><span>EPIRB Test:</span><span>${esc(cf(log.epirbTest))}</span><span>Date:</span><span>${esc(log.epirbDate)}</span><span>Init:</span><span>${esc(log.initials)}</span></div>
      <div class="full-row" style="margin-top:3px"><span class="lbl">Side Projects:</span><span class="val">${esc(log.sideProjects)}</span></div>
    </div>

    <div class="maint-note">
      Main engine oil, fuel filters, Racor, and generator oil change every 250 hrs.<br/>
      Impellers and pencil zincs changed every 750 hrs. Transmission oil change every 1000 hrs.<br/>
      EPIRB tested and checked every month. LOG ALL ITEMS IN MAINTENANCE LOG IN SHEETS.
    </div>

  </div>
</div>

<div class="footer">
  <span>Clean ${boatName} Captain Daily Log - Printed ${new Date().toLocaleDateString()}</span>
  <span>One copy per vessel day</span>
</div>

</body>
</html>`;
}
{}
