/**
 * Calypso Crew Training Program
 * Based on official Calypso Training Worksheet & Crew Safety and Operations Manual Checklist
 */

import React, { useState, useEffect } from 'react';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ShiftDay {
  week: number; day: number; role: string; type: 'Shadow' | 'Lead';
  initialed: boolean; initialedBy: string; initialedAt: string;
}
export interface SkillItem {
  id: string; week: number; label: string;
  initialed: boolean; initialedBy: string; initialedAt: string;
}
export interface SafetyTopic {
  num: string; label: string; category: string;
  initialed: boolean; initialedBy: string; initialedAt: string;
}
export interface RequiredCert {
  id: string; label: string; obtained: boolean; obtainedDate: string;
}
export interface CrewMember {
  id: string; name: string; dob: string; email: string; phone: string;
  role: string; passcodeHash: string; plainPasscode: string;
  joinedAt: string; notificationsEnabled: boolean;
  trainingComplete: boolean; approvedBy: string; approvedAt: string;
  shifts: ShiftDay[]; skills: SkillItem[];
  safetyTopics: SafetyTopic[]; certifications: RequiredCert[];
}

// ─── Seed builders (from PDF) ─────────────────────────────────────────────────

function makeShifts(): ShiftDay[] {
  return [
    { week:1,day:1,role:'Mid Lifeguard',type:'Shadow' },
    { week:1,day:2,role:'Bow Help',type:'Shadow' },
    { week:1,day:3,role:'Galley',type:'Shadow' },
    { week:1,day:4,role:'Lead Swim',type:'Shadow' },
    { week:2,day:1,role:'Naturalist',type:'Shadow' },
    { week:2,day:2,role:'2nd Mate',type:'Shadow' },
    { week:2,day:3,role:'Mid Lifeguard',type:'Lead' },
    { week:2,day:4,role:'Bow Help',type:'Lead' },
    { week:3,day:1,role:'Galley',type:'Lead' },
    { week:3,day:2,role:'Lead Swim',type:'Lead' },
    { week:3,day:3,role:'Naturalist',type:'Lead' },
    { week:3,day:4,role:'2nd Mate',type:'Lead' },
  ].map(s => ({ ...s, initialed:false, initialedBy:'', initialedAt:'' }));
}

function makeSkills(): SkillItem[] {
  return [
    { id:'w1_bar', week:1, label:'Bar Safety and general serving' },
    { id:'w1_pax', week:1, label:'General Passenger safety' },
    { id:'w1_diving', week:1, label:'Diving Safety' },
    { id:'w1_deck', week:1, label:'Deck Safety' },
    { id:'w1_lifting', week:1, label:'Lifting Safety' },
    { id:'w2_food', week:2, label:'Food Handling safety' },
    { id:'w2_hosp', week:2, label:'Hospitality and wetsuit guidelines' },
    { id:'w2_rental', week:2, label:'Rental Sales and procedures' },
    { id:'w2_guard', week:2, label:'Lifeguarding / Pax assessment, distressed swimmer' },
    { id:'w2_line', week:2, label:'Line Handling / Mooring Procedures' },
    { id:'w3_anchor', week:3, label:'Anchoring Procedures' },
    { id:'w3_dock', week:3, label:'Docking Procedures' },
    { id:'w3_bowline', week:3, label:'Bowline' },
    { id:'w3_hitch', week:3, label:'Clove Hitch / Cleat Hitch' },
    { id:'w3_firstaid', week:3, label:'First Aid, AED, O2' },
    { id:'w4_jobsets', week:4, label:'General understanding and proficiency of all job sets' },
    { id:'w4_water', week:4, label:'In water skills, Free diving, anchor and mooring procedures' },
    { id:'w4_lines', week:4, label:'Line handling, bowline, clove hitch, cleat hitch' },
    { id:'w4_emergency', week:4, label:'Understanding of Emergency Procedures' },
    { id:'w4_fire', week:4, label:'Fire Fighting, MOB, AED / CPR Response' },
  ].map(s => ({ ...s, initialed:false, initialedBy:'', initialedAt:'' }));
}

function makeSafetyTopics(): SafetyTopic[] {
  return [
    { num:'1', label:'Bar Safety and General Serving Guidelines', category:'Food, Hospitality & Sales' },
    { num:'20', label:'Food Handling Safety', category:'Food, Hospitality & Sales' },
    { num:'9', label:'Hospitality Essentials and Wetsuit Guidelines', category:'Food, Hospitality & Sales' },
    { num:'18', label:'Rental and Sales Operational Procedures', category:'Food, Hospitality & Sales' },
    { num:'8', label:'General Passenger Safety Instructions', category:'Passengers' },
    { num:'10', label:'Dive Site Lifeguarding Guidelines', category:'Passengers' },
    { num:'4', label:'Diving Safety', category:'Passengers' },
    { num:'22', label:'Molokini Marine Life Conservation Dist & Marine Animals', category:'Passengers' },
    { num:'30', label:'Snorkeler Incident Prevention Assessments', category:'Passengers' },
    { num:'2', label:'Deck Safety', category:'General Safety' },
    { num:'3', label:'Dive Step and Jump Platform Safety', category:'General Safety' },
    { num:'13/14', label:'Boarding and Unboarding of Passengers - Malolo/Quicksilver', category:'General Safety' },
    { num:'11', label:'Lifting Safety', category:'General Safety' },
    { num:'12', label:'Line Handling Safety', category:'General Safety' },
    { num:'16', label:'Rough Water Safety', category:'General Safety' },
    { num:'21', label:'Dive Site Mooring Procedures', category:'General Safety' },
    { num:'23', label:'Anchoring Safety', category:'General Safety' },
    { num:'26', label:'Docking Safety', category:'General Safety' },
    { num:'25', label:'Dingy Policy (Quicksilver)', category:'General Safety' },
    { num:'17', label:'Setting and Maintaining Lookouts', category:'General Safety' },
    { num:'27', label:'Quicksilver Storm / Tsunami Watch', category:'General Safety' },
    { num:'15', label:'Maintenance Safety', category:'General Safety' },
    { num:'28', label:'Oily Bilge Water Disposal and Spills', category:'General Safety' },
    { num:'32', label:'Harbor Rules', category:'General Safety' },
    { num:'33/34', label:'Vessel Manning; Calypso Reduced Manning - Work Instruction 31', category:'General Safety' },
    { num:'19', label:'AED and CPR Response Plan, Tourniquet App. Procedures, Pulse Oximeter', category:'Emergency Procedures' },
    { num:'6', label:'Fire on Board Crew Procedures', category:'Emergency Procedures' },
    { num:'7', label:'MOB (Man Overboard)', category:'Emergency Procedures' },
    { num:'5', label:'Drug Policy Guidelines', category:'Employee Policy / Other' },
    { num:'24', label:'Harassment Policy', category:'Employee Policy / Other' },
    { num:'29', label:'Compliance with Chain of Command', category:'Employee Policy / Other' },
    { num:'31', label:'Onboard Advisory - COVID-19 Rules, Assumption of Risk, Protocols', category:'Employee Policy / Other' },
  ].map(s => ({ ...s, initialed:false, initialedBy:'', initialedAt:'' }));
}

function makeCerts(): RequiredCert[] {
  return [
    { id:'cpr', label:'CPR', obtained:false, obtainedDate:'' },
    { id:'food_handlers', label:'Food Handlers', obtained:false, obtainedDate:'' },
    { id:'liquor_bar', label:'Liquor / Bar Card', obtained:false, obtainedDate:'' },
  ];
}

// ─── PDF Employee Seed Data ───────────────────────────────────────────────────
// All 37 employees parsed directly from "Boat Employee Certification List.pdf"
// Passcode = last 4 digits of phone number

interface PdfEmployee {
  name: string;
  role: string;
  phone: string;
  email: string;
  hireDate: string;
  cprExp: string;
  liquorExp: string;
  foodHandlersExp: string;
  boatSafetyDate: string;
  captainLicExp: string;
  padiDate: string;
}

const PDF_SEED_EMPLOYEES: PdfEmployee[] = [
  // ── Calypso / Malolo Crew ──────────────────────────────────────────────
  { name:'Sebastian Abarzua',      role:'Crew',          phone:'808-634-8656', email:'sebastianabarzua@gmail.com',          hireDate:'2024-03-04', cprExp:'2027-11-10', liquorExp:'2026-10-03', foodHandlersExp:'2027-05-30', boatSafetyDate:'2026-02-04', captainLicExp:'', padiDate:'' },
  { name:'Mary (Dede) Adsit',      role:'Crew',          phone:'808-778-9474', email:'ddadsit@gmail.com',                   hireDate:'2024-07-24', cprExp:'2026-07-18', liquorExp:'2027-03-20', foodHandlersExp:'2027-07-18', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'Darius Baier',           role:'Crew',          phone:'510-517-3794', email:'dariusbaier@gmail.com',               hireDate:'2023-06-19', cprExp:'2027-04-27', liquorExp:'2027-07-01', foodHandlersExp:'2026-07-06', boatSafetyDate:'2023-12-29', captainLicExp:'', padiDate:'' },
  { name:'Irene Ballestero',       role:'Crew',          phone:'530-854-0080', email:'ireneballesteromartinez@gmail.com',   hireDate:'2025-10-29', cprExp:'2027-12-20', liquorExp:'2030-01-03', foodHandlersExp:'2028-12-04', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'Guido Barboni',          role:'Crew',          phone:'808-633-3311', email:'guidobarboni@hotmail.com',            hireDate:'2026-02-20', cprExp:'2028-04-08', liquorExp:'2030-04-11', foodHandlersExp:'2029-02-20', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'John Thomas Beacham',    role:'Crew',          phone:'973-255-0166', email:'tbeacham01@gmail.com',                hireDate:'2025-11-18', cprExp:'2028-06-04', liquorExp:'2029-11-20', foodHandlersExp:'2028-11-20', boatSafetyDate:'', captainLicExp:'2023-10-16', padiDate:'' },
  { name:'Jeffrey Brown',          role:'Crew',          phone:'808-772-6445', email:'jeffreynbrown808@gmail.com',          hireDate:'2024-12-11', cprExp:'2027-02-05', liquorExp:'2029-02-20', foodHandlersExp:'2028-02-05', boatSafetyDate:'2019-07-16', captainLicExp:'', padiDate:'' },
  { name:'Christian Bursell',      role:'Crew',          phone:'775-453-3624', email:'christainbursell@aol.com',            hireDate:'2025-07-21', cprExp:'2027-04-07', liquorExp:'2029-08-27', foodHandlersExp:'2028-07-31', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'Edgar Correa',           role:'Crew',          phone:'808-303-5728', email:'edgarcorrea1@hotmail.com',            hireDate:'2025-12-15', cprExp:'2028-01-14', liquorExp:'2030-01-15', foodHandlersExp:'2028-12-17', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'Gabriel DiBiase-DeMoreta',role:'Crew',         phone:'808-269-8872', email:'gdibidemo@gmail.com',                 hireDate:'2025-08-21', cprExp:'2027-10-22', liquorExp:'2029-10-31', foodHandlersExp:'2028-09-03', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'Silvia Gerevini',        role:'Crew',          phone:'808-385-3417', email:'silvia.gerevini2@gmail.com',          hireDate:'2026-04-01', cprExp:'2028-04-21', liquorExp:'2030-06-09', foodHandlersExp:'2029-05-12', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'Boz Goren',              role:'Crew',          phone:'808-205-0299', email:'boznyc@gmail.com',                    hireDate:'2024-04-10', cprExp:'2027-01-31', liquorExp:'2030-03-30', foodHandlersExp:'2026-10-27', boatSafetyDate:'2023-05-21', captainLicExp:'', padiDate:'' },
  { name:'Cliff Johnson',          role:'Crew',          phone:'815-440-6331', email:'cliff8076@gmail.com',                 hireDate:'2026-03-23', cprExp:'2027-11-12', liquorExp:'2030-03-26', foodHandlersExp:'2028-10-27', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'John Lastra',            role:'Crew',          phone:'619-997-8821', email:'jplastra224@gmail.com',               hireDate:'2024-06-10', cprExp:'2028-06-04', liquorExp:'2028-08-02', foodHandlersExp:'2027-06-13', boatSafetyDate:'2026-02-08', captainLicExp:'', padiDate:'' },
  { name:'Ashley McQuinn',         role:'Crew',          phone:'602-206-6151', email:'ashleymcquinn01@icloud.com',          hireDate:'2024-02-21', cprExp:'2027-12-09', liquorExp:'2027-06-30', foodHandlersExp:'2029-06-04', boatSafetyDate:'2022-06-01', captainLicExp:'', padiDate:'' },
  { name:'Erica Moore',            role:'Crew',          phone:'336-587-3599', email:'ericabrooke1998@gmail.com',           hireDate:'2024-12-13', cprExp:'2026-12-29', liquorExp:'2029-01-06', foodHandlersExp:'2028-01-06', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'Raymond (Alex) Nodal',   role:'Crew',          phone:'626-975-9512', email:'alexandernodal@outlook.com',          hireDate:'2024-05-23', cprExp:'2027-11-10', liquorExp:'2028-08-28', foodHandlersExp:'2027-08-19', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'Stacy Pang',             role:'DC Crew',       phone:'808-264-5132', email:'healani2@msn.com',                   hireDate:'2021-10-18', cprExp:'2028-03-20', liquorExp:'2030-05-13', foodHandlersExp:'2028-01-06', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'Rocio Piccardo Michel',  role:'Crew',          phone:'305-776-1732', email:'rociopiccardo@gmail.com',             hireDate:'2023-12-19', cprExp:'2027-11-10', liquorExp:'2026-08-04', foodHandlersExp:'2026-12-29', boatSafetyDate:'2024-05-06', captainLicExp:'', padiDate:'' },
  { name:'Noelani Poepoe',         role:'Crew',          phone:'808-633-6312', email:'noelanipoepoe@gmail.com',             hireDate:'2023-12-14', cprExp:'2027-05-21', liquorExp:'2027-12-28', foodHandlersExp:'2029-01-16', boatSafetyDate:'2024-03-28', captainLicExp:'', padiDate:'' },
  { name:'Myron Purdy',            role:'DC Crew',       phone:'808-870-3976', email:'porkgrinds19@gmail.com',              hireDate:'2022-06-17', cprExp:'2026-10-01', liquorExp:'2026-10-25', foodHandlersExp:'2028-11-13', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'Meredith Rider',         role:'DC Crew',       phone:'808-495-5561', email:'mrider1147@gmail.com',                hireDate:'2025-07-01', cprExp:'2026-10-10', liquorExp:'2029-08-08', foodHandlersExp:'2028-07-02', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'Devin Rivera Rodrigues', role:'DC Crew',       phone:'808-446-2773', email:'devinrivera171@gmail.com',            hireDate:'2025-06-25', cprExp:'2027-08-27', liquorExp:'', foodHandlersExp:'2028-07-15', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'David Shepherd',         role:'Crew',          phone:'813-789-6855', email:'dshepherd78@hotmail.com',             hireDate:'2022-06-17', cprExp:'2026-10-02', liquorExp:'2026-10-17', foodHandlersExp:'2028-09-02', boatSafetyDate:'2024-05-15', captainLicExp:'', padiDate:'' },
  { name:'Gillian Stracey',        role:'Crew',          phone:'208-830-1819', email:'druzisky.gillian@gmail.com',          hireDate:'2023-02-14', cprExp:'2027-11-10', liquorExp:'2027-02-20', foodHandlersExp:'2029-05-02', boatSafetyDate:'2023-12-11', captainLicExp:'', padiDate:'' },
  { name:'Brannon Valdez',         role:'Crew',          phone:'808-633-3120', email:'brannonnkvaldez@gmail.com',           hireDate:'2023-07-27', cprExp:'2027-11-10', liquorExp:'2027-10-02', foodHandlersExp:'2026-10-09', boatSafetyDate:'2025-05-17', captainLicExp:'', padiDate:'' },
  { name:'Violeta Valenzuela',     role:'Crew',          phone:'907-600-9905', email:'violevalen02@gmail.com',              hireDate:'2025-08-04', cprExp:'2027-07-14', liquorExp:'2028-10-31', foodHandlersExp:'2028-09-13', boatSafetyDate:'', captainLicExp:'2025-07-28', padiDate:'2025-07-28' },
  { name:'Kyle Varney',            role:'Crew',          phone:'808-283-5816', email:'kylevarney7@icloud.com',              hireDate:'2025-11-17', cprExp:'2027-11-12', liquorExp:'2029-11-11', foodHandlersExp:'2028-11-16', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  { name:'Corinne Von Erbsen',     role:'Crew',          phone:'808-280-8091', email:'corinnevon@yahoo.com',               hireDate:'2025-05-05', cprExp:'2027-04-29', liquorExp:'2029-05-06', foodHandlersExp:'2028-05-01', boatSafetyDate:'', captainLicExp:'', padiDate:'' },
  // ── Captains ──────────────────────────────────────────────────────────
  { name:'Adam Bishop',            role:'Captain',       phone:'808-927-9403', email:'abishophi@gmail.com',                hireDate:'2021-02-24', cprExp:'2026-11-09', liquorExp:'2028-11-20', foodHandlersExp:'2027-12-01', boatSafetyDate:'', captainLicExp:'2028-08-21', padiDate:'' },
  { name:'Steve Ellingson',        role:'Captain',       phone:'218-280-8423', email:'scbastv@gmail.com',                  hireDate:'2024-12-11', cprExp:'2026-12-09', liquorExp:'2028-01-03', foodHandlersExp:'2026-12-28', boatSafetyDate:'', captainLicExp:'2030-07-30', padiDate:'1997-08-25' },
  { name:'Chad Leonillo',          role:'Captain',       phone:'808-559-6175', email:'chadonlanai@hotmail.com',            hireDate:'2024-06-06', cprExp:'2028-01-01', liquorExp:'2028-01-18', foodHandlersExp:'2027-08-07', boatSafetyDate:'', captainLicExp:'2027-09-28', padiDate:'' },
  { name:'Hemore Letoureau',       role:'Captain (Malolo)',phone:'808-359-1811', email:'henore22@yahoo.com',               hireDate:'2026-01-28', cprExp:'2028-01-31', liquorExp:'2030-03-04', foodHandlersExp:'2029-01-31', boatSafetyDate:'', captainLicExp:'2030-08-26', padiDate:'' },
  { name:'Nat Padgett',            role:'Head Captain (Calypso)',phone:'808-264-0541', email:'tutu96793@yahoo.com',        hireDate:'2020-11-09', cprExp:'2026-12-07', liquorExp:'2028-09-17', foodHandlersExp:'', boatSafetyDate:'', captainLicExp:'2027-12-01', padiDate:'' },
  { name:'Carlos Popata',          role:'Captain',       phone:'808-269-9896', email:'cpopata@hotmail.com',               hireDate:'2024-01-26', cprExp:'2028-05-05', liquorExp:'2028-05-27', foodHandlersExp:'2029-03-20', boatSafetyDate:'', captainLicExp:'2027-05-17', padiDate:'' },
  { name:'Joe Silva',              role:'Captain',       phone:'808-342-2880', email:'j034s17va@yahoo.com',               hireDate:'2024-01-26', cprExp:'2028-03-05', liquorExp:'', foodHandlersExp:'2027-01-27', boatSafetyDate:'', captainLicExp:'2029-08-30', padiDate:'' },
  { name:'Michael Worrell',        role:'Marine Ops / All Vessels', phone:'808-269-9606', email:'bossfrogoperations@gmail.com', hireDate:'2021-05-18', cprExp:'2026-02-15', liquorExp:'', foodHandlersExp:'', boatSafetyDate:'', captainLicExp:'2029-03-06', padiDate:'' },
  { name:'Phil Kasper',            role:'Captain',       phone:'808-264-2450', email:'philkasper1@gmail.com',             hireDate:'2018-05-15', cprExp:'2025-01-11', liquorExp:'', foodHandlersExp:'', boatSafetyDate:'', captainLicExp:'2028-06-01', padiDate:'' },
];

/** Build a CrewMember from a PDF employee row. Passcode = last 4 digits of phone. */
async function pdfEmployeeToMember(emp: PdfEmployee): Promise<CrewMember> {
  const digits = emp.phone.replace(/\D/g, '');
  const passcode = digits.length >= 4 ? digits.slice(-4) : digits.padStart(4, '0');
  let passcodeHash = passcode;
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(passcode));
    passcodeHash = Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  } catch { /* non-secure context fallback */ }

  const certs = makeCerts().map(cert => {
    if (cert.id === 'cpr' && emp.cprExp)           return { ...cert, obtained: true, obtainedDate: emp.cprExp };
    if (cert.id === 'liquor_bar' && emp.liquorExp)  return { ...cert, obtained: true, obtainedDate: emp.liquorExp };
    if (cert.id === 'food_handlers' && emp.foodHandlersExp) return { ...cert, obtained: true, obtainedDate: emp.foodHandlersExp };
    return cert;
  });

  return {
    id: `pdf-${emp.email.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
    name: emp.name,
    dob: '',
    email: emp.email,
    phone: emp.phone,
    role: emp.role,
    passcodeHash,
    plainPasscode: passcode,
    joinedAt: emp.hireDate,
    notificationsEnabled: false,
    trainingComplete: false,
    approvedBy: '',
    approvedAt: '',
    shifts: makeShifts(),
    skills: makeSkills(),
    safetyTopics: makeSafetyTopics(),
    certifications: certs,
  };
}

/**
 * Seed all PDF employees into the crew store.
 * Safe to call multiple times — skips anyone already registered.
 * Returns { created, skipped }.
 */
export async function seedPdfProfiles(): Promise<{ created: number; skipped: number }> {
  const existing = await fetchRemoteCrew();
  const existingEmails = new Set(existing.map(m => m.email.toLowerCase().trim()));
  const existingNames  = new Set(existing.map(m => m.name.toLowerCase().trim()));

  const toCreate: CrewMember[] = [];
  for (const emp of PDF_SEED_EMPLOYEES) {
    if (existingEmails.has(emp.email.toLowerCase()) || existingNames.has(emp.name.toLowerCase())) continue;
    const member = await pdfEmployeeToMember(emp);
    toCreate.push(member);
    existingEmails.add(emp.email.toLowerCase());
    existingNames.add(emp.name.toLowerCase());
  }

  if (toCreate.length > 0) {
    const all = [...existing, ...toCreate];
    _saveLocal(all);
    await Promise.allSettled(toCreate.map(m => upsertRemoteMember(m)));
  }

  return { created: toCreate.length, skipped: existing.length };
}

// ─── Google Sheets sync ───────────────────────────────────────────────────────

const SHEET_URL_KEY = 'calypso_sheet_url';
const SHEET_DATA_KEY = 'calypso_sheet_data';
// Default sheet ID from the manager's spreadsheet
const DEFAULT_SHEET_ID = '1A9P53ImKU_dCueABwIH6OrUx0hyCvUN3dkbaknSXNrE';

function getSheetCsvUrl(urlOrId: string): string {
  // Accept full URL or bare sheet ID
  const idMatch = urlOrId.match(/\/d\/([a-zA-Z0-9_-]+)/);
  const id = idMatch ? idMatch[1] : urlOrId.trim();
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=0`;
}

export interface SheetRow {
  [key: string]: string;
}

function parseCSV(text: string): SheetRow[] {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map(h => h.replace(/^"|"$/g, '').trim());
  return lines.slice(1).map(line => {
    // Simple CSV parse (handles quoted fields)
    const cols: string[] = [];
    let inQ = false, cur = '';
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') { inQ = !inQ; }
      else if (c === ',' && !inQ) { cols.push(cur.trim()); cur = ''; }
      else { cur += c; }
    }
    cols.push(cur.trim());
    const row: SheetRow = {};
    headers.forEach((h, i) => { row[h] = cols[i] ?? ''; });
    return row;
  });
}

async function fetchSheetData(urlOrId: string): Promise<SheetRow[]> {
  const csvUrl = getSheetCsvUrl(urlOrId);
  const res = await fetch(csvUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status} — make sure the sheet is shared publicly (Anyone with link → Viewer)`);
  const text = await res.text();
  if (text.includes('<!DOCTYPE html>')) throw new Error('Sheet is not publicly accessible. Share it: File → Share → Anyone with link');
  return parseCSV(text);
}

function loadSheetData(): SheetRow[] {
  try { return JSON.parse(localStorage.getItem(SHEET_DATA_KEY) || '[]'); } catch { return []; }
}
function saveSheetData(rows: SheetRow[]) {
  localStorage.setItem(SHEET_DATA_KEY, JSON.stringify(rows));
}

// ─── Auto-import helpers ──────────────────────────────────────────────────────

/** Extract last 4 digits from any phone string. Falls back to "0000". */
function last4(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : digits.padStart(4, '0');
}

/** Parse "Last, First" or "Last, First (Nickname)" → "First Last" */
function normalizeName(raw: string): string {
  const clean = raw.replace(/\(.*?\)/g, '').trim();
  const parts = clean.split(',').map(s => s.trim()).filter(Boolean);
  if (parts.length >= 2) return `${parts[1]} ${parts[0]}`;
  return clean;
}

/**
 * Find a value in a SheetRow by trying several possible column name variants.
 * Google Sheets column names may vary in casing/spacing.
 */
function colFind(row: SheetRow, ...candidates: string[]): string {
  for (const key of Object.keys(row)) {
    const k = key.toLowerCase().trim();
    for (const c of candidates) {
      if (k === c.toLowerCase() || k.includes(c.toLowerCase())) {
        return row[key]?.trim() ?? '';
      }
    }
  }
  return '';
}

/**
 * Fetch the Google Sheet CSV and auto-create profiles for any crew member not
 * already registered. Passcode = last 4 digits of phone number.
 * Returns { created, skipped, errors, headers }.
 */
async function autoImportFromCerts(sheetId: string = DEFAULT_SHEET_ID): Promise<{
  created: number; skipped: number; errors: string[]; headers: string[];
}> {
  const result = { created: 0, skipped: 0, errors: [] as string[], headers: [] as string[] };

  // 1. Fetch CSV from Google Sheet (client-side — works when sheet is public)
  let rows: SheetRow[] = [];
  try {
    rows = await fetchSheetData(sheetId);
    if (rows.length === 0) {
      result.errors.push('Sheet appears empty or could not be parsed. Make sure it is shared publicly (Anyone with link → Viewer).');
      return result;
    }
    result.headers = Object.keys(rows[0]);
  } catch (e: any) {
    result.errors.push(e.message ?? 'Failed to fetch sheet data.');
    return result;
  }

  // 2. Load existing profiles so we can skip duplicates
  const existingCrew = await fetchRemoteCrew();
  const existingEmails = new Set(existingCrew.map(m => m.email.toLowerCase().trim()).filter(Boolean));
  const existingNames  = new Set(existingCrew.map(m => m.name.toLowerCase().trim()).filter(Boolean));

  // 3. Build profiles from each row
  const newProfiles: CrewMember[] = [];

  for (const row of rows) {
    // Find name — try common column names
    const rawName = colFind(row, 'name', 'full name', 'employee name', 'crew member', 'last, first');
    if (!rawName) continue; // skip rows with no name

    // Find phone
    const phone = colFind(row, 'phone', 'cell', 'mobile', 'telephone', 'contact number', 'phone number');
    if (!phone) continue; // no phone = can't generate passcode

    const email    = colFind(row, 'email', 'e-mail', 'email address');
    const position = colFind(row, 'position', 'role', 'title', 'job title') || 'Crew';
    const hireRaw  = colFind(row, 'hire date', 'start date', 'hired', 're/hire date', 'rehire date');

    const fullName = normalizeName(rawName);
    const passcode = last4(phone);

    // Skip if already registered
    if ((email && existingEmails.has(email.toLowerCase())) ||
        existingNames.has(fullName.toLowerCase())) {
      result.skipped++;
      continue;
    }

    // Hash the passcode
    let passcodeHash = '';
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(passcode));
      passcodeHash = Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    } catch {
      passcodeHash = passcode;
    }

    // Pre-fill certifications from sheet columns
    const certs = makeCerts().map(cert => {
      if (cert.id === 'cpr') {
        const val = colFind(row, 'cpr', 'cpr aed', 'cpr exp', 'first aid');
        if (val) return { ...cert, obtained: true, obtainedDate: val };
      }
      if (cert.id === 'food_handlers') {
        const val = colFind(row, 'food handler', 'food card', 'food cert');
        if (val) return { ...cert, obtained: true, obtainedDate: val };
      }
      if (cert.id === 'liquor_bar') {
        const val = colFind(row, 'liquor', 'bar card', 'liq', 'alcohol');
        if (val) return { ...cert, obtained: true, obtainedDate: val };
      }
      if (cert.id === 'boat_safety') {
        const val = colFind(row, 'boat safety', 'boat cert', 'vessel');
        if (val) return { ...cert, obtained: true, obtainedDate: val };
      }
      return cert;
    });

    const member: CrewMember = {
      id: `sheet-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: fullName,
      dob: '',
      email,
      phone,
      role: position,
      passcodeHash,
      plainPasscode: passcode,
      joinedAt: hireRaw || new Date().toISOString().split('T')[0],
      notificationsEnabled: false,
      trainingComplete: false,
      approvedBy: '',
      approvedAt: '',
      shifts: makeShifts(),
      skills: makeSkills(),
      safetyTopics: makeSafetyTopics(),
      certifications: certs,
    };

    newProfiles.push(member);
    existingEmails.add(email.toLowerCase());
    existingNames.add(fullName.toLowerCase());
    result.created++;
  }

  if (newProfiles.length > 0) {
    const allCrew = [...existingCrew, ...newProfiles];
    _saveLocal(allCrew);
    await Promise.allSettled(newProfiles.map(m => upsertRemoteMember(m)));
  }

  return result;
}

// ─── Storage — localStorage cache + Taskade project backend ──────────────────

const STORAGE_KEY = 'calypso_crew_v2';
const CREW_PROJECT_ID = 'tQaMWHWXQsyeWhN7';
const CREW_API = `/api/taskade/projects/${CREW_PROJECT_ID}/nodes`;

// ── local cache helpers ──
function loadCrew(): CrewMember[] {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; }
}
function _saveLocal(crew: CrewMember[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(crew));
}

// ── Map a Taskade node → CrewMember (the full JSON is stored in @blob1) ──
interface CrewNode { id: string; parentId: string | null; fieldValues: Record<string, string | undefined> }

function nodeToMember(node: CrewNode): CrewMember | null {
  const blob = node.fieldValues['/attributes/@blob1'];
  if (!blob) return null;
  try { return JSON.parse(blob) as CrewMember; } catch { return null; }
}

// ── Fetch all crew from Taskade and merge into local cache ──
async function fetchRemoteCrew(): Promise<CrewMember[]> {
  try {
    const res = await fetch(CREW_API);
    if (!res.ok) return loadCrew();
    const data = await res.json();
    const nodes: CrewNode[] = data?.payload?.nodes ?? [];
    const members = nodes
      .filter(n => n.parentId !== null) // skip root placeholder
      .map(nodeToMember)
      .filter(Boolean) as CrewMember[];
    if (members.length > 0) {
      _saveLocal(members);
    }
    return members.length > 0 ? members : loadCrew();
  } catch {
    return loadCrew();
  }
}

// ── Write one member to Taskade (create or update) ──
// We store the entire CrewMember as JSON in the @blob1 field so nothing is lost.
// Summary fields (role, email, etc.) are also stored individually for readability in the project table.
async function upsertRemoteMember(member: CrewMember): Promise<void> {
  // Check if a node with this member's id already exists
  // We track this by storing member.id as the node title
  try {
    const res = await fetch(CREW_API);
    if (!res.ok) return;
    const data = await res.json();
    const nodes: CrewNode[] = data?.payload?.nodes ?? [];
    const existing = nodes.find(n => {
      const blob = n.fieldValues['/attributes/@blob1'];
      if (!blob) return false;
      try { return (JSON.parse(blob) as CrewMember).id === member.id; } catch { return false; }
    });

    const prog = (() => {
      const d = member.shifts.filter(s => s.initialed).length + member.skills.filter(s => s.initialed).length + member.safetyTopics.filter(t => t.initialed).length + member.certifications.filter(c => c.obtained).length;
      const t = member.shifts.length + member.skills.length + member.safetyTopics.length + member.certifications.length;
      return t > 0 ? Math.round((d / t) * 100) : 0;
    })();

    const payload = {
      '/text': member.name,
      '/attributes/@role1': member.role,
      '/attributes/@eml01': member.email,
      '/attributes/@phn01': member.phone,
      '/attributes/@hash1': member.passcodeHash,
      '/attributes/@plain': member.plainPasscode,
      '/attributes/@pct01': prog,
      '/attributes/@stat1': { type: 'Select', optionId: 'training' },
      '/attributes/@blob1': JSON.stringify(member),
    };

    if (existing) {
      await fetch(`${CREW_API}/${existing.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } else {
      await fetch(CREW_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    }
  } catch {
    // Fail silently — local cache is still the source of truth for the session
  }
}

// ── Delete one member from Taskade by member.id ──
async function deleteRemoteMember(memberId: string): Promise<void> {
  try {
    const res = await fetch(CREW_API);
    if (!res.ok) return;
    const data = await res.json();
    const nodes: CrewNode[] = data?.payload?.nodes ?? [];
    const node = nodes.find(n => {
      const blob = n.fieldValues['/attributes/@blob1'];
      if (!blob) return false;
      try { return (JSON.parse(blob) as CrewMember).id === memberId; } catch { return false; }
    });
    if (node) {
      await fetch(`${CREW_API}/${node.id}`, { method: 'DELETE' });
    }
  } catch {}
}

// ── saveCrew: write to local cache + upsert changed members to Taskade ──
function saveCrew(crew: CrewMember[], changedMember?: CrewMember) {
  _saveLocal(crew);
  if (changedMember) {
    // Fire-and-forget to avoid blocking UI
    upsertRemoteMember(changedMember).catch(() => {});
  }
}
async function hashPin(pin: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pin));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
function formatDate(d: string) {
  if (!d) return '—';
  try { return new Date(d).toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' }); }
  catch { return d; }
}
async function requestNotificationPermission(): Promise<boolean> {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}
function sendNotification(title: string, body: string) {
  if (Notification.permission !== 'granted') return;
  try { new Notification(title, { body, icon: '/favicon.ico' }); } catch {}
}

const accent = '#38bdf8';

// ─── Shared calculation helpers ────────────────────────────────────────────────

function calcProgress(member: CrewMember) {
  const totalShifts = member.shifts.length;
  const doneShifts = member.shifts.filter(s => s.initialed).length;
  const totalSkills = member.skills.length;
  const doneSkills = member.skills.filter(s => s.initialed).length;
  const totalTopics = member.safetyTopics.length;
  const doneTopics = member.safetyTopics.filter(t => t.initialed).length;
  const totalCerts = member.certifications.length;
  const doneCerts = member.certifications.filter(c => c.obtained).length;
  const total = totalShifts + totalSkills + totalTopics + totalCerts;
  const done = doneShifts + doneSkills + doneTopics + doneCerts;
  return { pct: total > 0 ? Math.round((done / total) * 100) : 0, done, total, doneShifts, totalShifts, doneSkills, totalSkills, doneTopics, totalTopics, doneCerts, totalCerts };
}

// ─── (old helpers removed — see new versions above) ──────────────────────────

// ─── Sub-components ───────────────────────────────────────────────────────────

function PinInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const digits = ['1','2','3','4','5','6','7','8','9','','0','⌫'];
  const handleDigit = (d: string) => { if (value.length >= 4) return; onChange(value + d); };
  const handleBack = () => onChange(value.slice(0, -1));

  return (
    <div className="w-full">
      <p className="text-xs font-bold uppercase tracking-widest text-sky-400 mb-3 text-center" style={{ fontFamily: 'Fredoka One, sans-serif' }}>{label}</p>
      <div className="flex justify-center gap-4 mb-4">
        {[0,1,2,3].map(i => (
          <div key={i} className={`h-3 w-3 rounded-full border-2 transition-all duration-150 ${i < value.length ? 'border-sky-400 bg-sky-400' : 'border-white/20 bg-transparent'}`} />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-px rounded-xl overflow-hidden border border-sky-800/40">
        {digits.map((d, i) => {
          const isEmpty = d === '';
          const isBack = d === '⌫';
          return (
            <button
              key={i}
              type="button"
              onClick={() => isBack ? handleBack() : (!isEmpty ? handleDigit(d) : undefined)}
              disabled={isEmpty}
              className={`flex items-center justify-center py-4 text-base font-semibold bg-[#07111f]/80 transition-all duration-100 ${isEmpty ? 'cursor-default opacity-0' : 'active:scale-95 hover:bg-sky-900/40'} ${isBack ? 'text-sky-400' : 'text-white'}`}
            >
              {isBack ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/>
                  <line x1="18" y1="9" x2="12" y2="15"/><line x1="12" y1="9" x2="18" y2="15"/>
                </svg>
              ) : d}
            </button>
          );
        })}
      </div>
    </div>
  );
}


// ─── Registration Flow ────────────────────────────────────────────────────────

function RegistrationScreen({ onComplete, onBack }: { onComplete: (member: CrewMember) => void; onBack?: () => void }) {
  const [step, setStep] = useState<'info' | 'passcode' | 'confirm'>('info');
  const [name, setName] = useState('');
  const [dob, setDob] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState('Crew');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const validateInfo = () => {
    if (!name.trim()) return 'Name is required';
    if (!dob) return 'Date of birth is required';
    if (!email.includes('@')) return 'Valid email is required';
    if (phone.replace(/\D/g,'').length < 10) return 'Valid phone number is required';
    return '';
  };

  const handleInfoNext = () => {
    const err = validateInfo();
    if (err) { setError(err); return; }
    setError('');
    setStep('passcode');
  };

  const handlePasscodeNext = () => {
    if (pin.length < 4) { setError('Enter a 4-digit passcode'); return; }
    setError('');
    setStep('confirm');
  };

  const handleConfirm = async () => {
    if (confirmPin !== pin) { setError('Passcodes do not match'); setConfirmPin(''); return; }
    setSaving(true);
    const passcodeHash = await hashPin(pin);
    const member: CrewMember = {
      id: `crew_${Date.now()}`,
      name: name.trim(),
      dob,
      email: email.trim().toLowerCase(),
      phone: phone.trim(),
      role,
      passcodeHash,
      plainPasscode: pin,
      joinedAt: new Date().toISOString(),
      notificationsEnabled: false,
      trainingComplete: false,
      approvedBy: '',
      approvedAt: '',
      shifts: makeShifts(),
      skills: makeSkills(),
      safetyTopics: makeSafetyTopics(),
      certifications: makeCerts(),
    };
    const crew = loadCrew();
    crew.push(member);
    saveCrew(crew, member);
    setSaving(false);
    onComplete(member);
  };

  return (
    <div className="flex flex-col items-center w-full px-4 pt-4 pb-8 gap-5">
      {/* Back button */}
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to crew sign-in"
          className="self-start flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-xl border border-sky-800/50 bg-sky-950/40 px-3 text-sm font-bold text-sky-300 transition-colors hover:bg-sky-900/50 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
          Back
        </button>
      )}
      {/* Header */}
      <div className="text-center mb-1">
        <div className="flex items-center justify-center w-14 h-14 rounded-full bg-sky-900/50 border border-sky-500/40 mx-auto mb-3">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/>
          </svg>
        </div>
        <h2 className="text-lg font-bold text-white" style={{ fontFamily: 'Fredoka One, sans-serif' }}>Create Crew Profile</h2>
        <p className="text-xs text-sky-400/70 mt-0.5">Step {step === 'info' ? '1' : step === 'passcode' ? '2' : '3'} of 3</p>
      </div>

      {/* Step indicator */}
      <div className="flex gap-2">
        {['info','passcode','confirm'].map((s, i) => (
          <div key={s} className={`h-1.5 rounded-full transition-all duration-300 ${step === s ? 'w-8 bg-sky-400' : i < ['info','passcode','confirm'].indexOf(step) ? 'w-4 bg-sky-600' : 'w-4 bg-white/10'}`} />
        ))}
      </div>

      {error && (
        <div className="w-full rounded-xl bg-red-900/30 border border-red-500/30 px-4 py-2.5 text-sm text-red-300 text-center">
          {error}
        </div>
      )}

      {/* Step 1: Info */}
      {step === 'info' && (
        <div className="w-full flex flex-col gap-3">
          <div>
            <label className="text-[10px] font-bold uppercase tracking-widest text-sky-500 mb-1 block">Full Name</label>
            <input
              className="w-full rounded-xl bg-[#07111f] border border-sky-800/50 px-4 py-3 text-sm text-white placeholder-white/20 focus:outline-none focus:border-sky-500"
              placeholder="e.g. Kaimana Akana"
              value={name}
              onChange={e => setName(e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase tracking-widest text-sky-500 mb-1 block">Date of Birth</label>
            <input
              type="date"
              className="w-full rounded-xl bg-[#07111f] border border-sky-800/50 px-4 py-3 text-sm text-white focus:outline-none focus:border-sky-500"
              value={dob}
              onChange={e => setDob(e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase tracking-widest text-sky-500 mb-1 block">Email Address</label>
            <input
              type="email"
              className="w-full rounded-xl bg-[#07111f] border border-sky-800/50 px-4 py-3 text-sm text-white placeholder-white/20 focus:outline-none focus:border-sky-500"
              placeholder="crew@example.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase tracking-widest text-sky-500 mb-1 block">Phone Number</label>
            <input
              type="tel"
              className="w-full rounded-xl bg-[#07111f] border border-sky-800/50 px-4 py-3 text-sm text-white placeholder-white/20 focus:outline-none focus:border-sky-500"
              placeholder="(808) 555-0100"
              value={phone}
              onChange={e => setPhone(e.target.value)}
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase tracking-widest text-sky-500 mb-1 block">Role</label>
            <select
              className="w-full rounded-xl bg-[#07111f] border border-sky-800/50 px-4 py-3 text-sm text-white focus:outline-none focus:border-sky-500"
              value={role}
              onChange={e => setRole(e.target.value)}
            >
              {['Captain','First Mate','Crew','Deckhand','Engineer','Naturalist','Hospitality'].map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
          <button
            onClick={handleInfoNext}
            className="w-full mt-1 rounded-xl py-3.5 text-sm font-bold text-white active:scale-95 transition-all duration-200"
            style={{ background: 'linear-gradient(135deg,rgba(30,100,220,0.9) 0%,rgba(20,70,180,0.95) 100%)', border: '1px solid rgba(96,165,250,0.4)' }}
          >
            Continue →
          </button>
        </div>
      )}

      {/* Step 2: Passcode */}
      {step === 'passcode' && (
        <div className="w-full flex flex-col items-center gap-5">
          <p className="text-xs text-sky-300/70 text-center">Choose a 4-digit passcode to log in to your profile.</p>
          <PinInput label="Create Passcode" value={pin} onChange={setPin} />
          <button
            onClick={handlePasscodeNext}
            className="w-full rounded-xl py-3.5 text-sm font-bold text-white active:scale-95 transition-all duration-200"
            style={{ background: 'linear-gradient(135deg,rgba(30,100,220,0.9) 0%,rgba(20,70,180,0.95) 100%)', border: '1px solid rgba(96,165,250,0.4)' }}
          >
            Continue →
          </button>
        </div>
      )}

      {/* Step 3: Confirm passcode */}
      {step === 'confirm' && (
        <div className="w-full flex flex-col items-center gap-5">
          <p className="text-xs text-sky-300/70 text-center">Confirm your passcode.</p>
          <PinInput label="Confirm Passcode" value={confirmPin} onChange={setConfirmPin} />
          <button
            onClick={handleConfirm}
            disabled={saving}
            className="w-full rounded-xl py-3.5 text-sm font-bold text-white active:scale-95 transition-all duration-200 disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg,rgba(30,100,220,0.9) 0%,rgba(20,70,180,0.95) 100%)', border: '1px solid rgba(96,165,250,0.4)' }}
          >
            {saving ? 'Saving...' : 'Create Profile'}
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Entry screen — always shows Sign In + Create Profile ────────────────────

function LoginScreen({ crew, onLogin, onRegister }: { crew: CrewMember[]; onLogin: (m: CrewMember) => void; onRegister: () => void }) {
  const [mode, setMode] = useState<'entry' | 'signin'>('entry');
  const [selected, setSelected] = useState<CrewMember | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);
  const [shake, setShake] = useState(false);

  // Auto-advance to signin mode if user selected
  useEffect(() => {
    if (pin.length === 4 && selected) {
      hashPin(pin).then(hash => {
        if (hash === selected.passcodeHash) {
          onLogin(selected);
        } else {
          setShake(true);
          setError(true);
          setTimeout(() => { setPin(''); setShake(false); setError(false); }, 700);
        }
      });
    }
  }, [pin, selected, onLogin]);

  // Entry screen — Sign In or Create Profile
  if (mode === 'entry') {
    return (
      <div className="flex flex-col items-center w-full px-6 pt-6 pb-8 gap-5">
        {/* Logo / welcome */}
        <div className="flex flex-col items-center gap-3 mb-2">
          <div className="w-16 h-16 rounded-full bg-sky-900/50 border border-sky-500/40 flex items-center justify-center">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/>
            </svg>
          </div>
          <div className="text-center">
            <h2 className="text-lg font-bold text-white" style={{ fontFamily: 'Fredoka One, sans-serif' }}>Crew Training</h2>
            <p className="text-xs text-sky-400/60 mt-0.5">Calypso Safety Portal</p>
          </div>
        </div>

        {/* Sign In button */}
        <button
          onClick={() => setMode('signin')}
          disabled={crew.length === 0}
          className="w-full flex items-center gap-3 px-5 py-4 rounded-2xl text-left transition-all active:scale-[0.98] disabled:opacity-30"
          style={{ background: 'linear-gradient(135deg,rgba(30,100,220,0.55) 0%,rgba(20,70,180,0.65) 100%)', border: '1.5px solid rgba(96,165,250,0.40)' }}
        >
          <div className="w-9 h-9 rounded-full bg-sky-800/60 flex items-center justify-center shrink-0">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
            </svg>
          </div>
          <div className="flex-1">
            <p className="text-sm font-bold text-white" style={{ fontFamily: 'Fredoka One, sans-serif' }}>Sign In</p>
            <p className="text-[11px] text-sky-400/60">{crew.length > 0 ? `${crew.length} profile${crew.length !== 1 ? 's' : ''} available` : 'No profiles yet'}</p>
          </div>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="opacity-60 shrink-0"><polyline points="9 18 15 12 9 6"/></svg>
        </button>

        {/* Divider */}
        <div className="flex items-center gap-3 w-full">
          <div className="flex-1 h-px bg-sky-900/50" />
          <span className="text-[11px] text-sky-600/60 font-semibold">or</span>
          <div className="flex-1 h-px bg-sky-900/50" />
        </div>

        {/* Create Profile button */}
        <button
          onClick={onRegister}
          className="w-full flex items-center gap-3 px-5 py-4 rounded-2xl text-left transition-all active:scale-[0.98]"
          style={{ background: 'rgba(10,28,68,0.40)', border: '1.5px solid rgba(56,189,248,0.25)' }}
        >
          <div className="w-9 h-9 rounded-full bg-sky-900/50 flex items-center justify-center shrink-0">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/>
            </svg>
          </div>
          <div className="flex-1">
            <p className="text-sm font-bold text-white" style={{ fontFamily: 'Fredoka One, sans-serif' }}>Create Profile</p>
            <p className="text-[11px] text-sky-400/60">New to the Calypso crew? Start here</p>
          </div>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="opacity-60 shrink-0"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
      </div>
    );
  }

  if (selected) {
    return (
      <div className="flex flex-col items-center px-4 pt-8 gap-6 w-full">
        <button onClick={() => { setSelected(null); setPin(''); }} className="self-start flex items-center gap-1 text-sky-400 text-sm font-semibold">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          Back
        </button>
        <div className="flex flex-col items-center gap-2">
          <div className="w-14 h-14 rounded-full bg-sky-900/50 border border-sky-500/40 flex items-center justify-center text-xl font-bold text-sky-300" style={{ fontFamily: 'Fredoka One, sans-serif' }}>
            {selected.name.charAt(0).toUpperCase()}
          </div>
          <p className="text-base font-bold text-white" style={{ fontFamily: 'Fredoka One, sans-serif' }}>{selected.name}</p>
          <p className="text-xs text-sky-400/60">{selected.role}</p>
        </div>
        <div className={`w-full max-w-xs ${shake ? 'animate-bounce' : ''}`}>
          <PinInput label="Enter Passcode" value={pin} onChange={p => { setPin(p); setError(false); }} />
        </div>
        {error && <p className="text-xs text-red-400 font-semibold">Incorrect passcode</p>}
      </div>
    );
  }

  // Crew list (signin mode)
  return (
    <div className="flex flex-col w-full px-4 pt-4 gap-4">
      {/* Back to entry */}
      <button onClick={() => setMode('entry')} className="self-start flex items-center gap-1.5 text-sky-400 text-sm font-semibold">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        Back
      </button>
      <h2 className="text-sm font-bold text-white/70 px-1" style={{ fontFamily: 'Fredoka One, sans-serif' }}>Select your profile</h2>
      <div className="flex flex-col gap-2">
        {crew.map(m => (
          <button
            key={m.id}
            onClick={() => setSelected(m)}
            className="flex items-center gap-3 w-full px-4 py-3.5 rounded-2xl text-left transition-all active:scale-95"
            style={{ background: 'rgba(10,28,68,0.4)', border: '1.5px solid rgba(56,189,248,0.25)' }}
          >
            <div className="w-9 h-9 rounded-full bg-sky-900/60 border border-sky-500/30 flex items-center justify-center text-sm font-bold text-sky-300 shrink-0" style={{ fontFamily: 'Fredoka One, sans-serif' }}>
              {m.name.charAt(0).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-white">{m.name}</p>
              <p className="text-[11px] text-sky-400/60">{m.role}</p>
            </div>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="opacity-50 shrink-0">
              <polyline points="9 18 15 12 9 6"/>
            </svg>
          </button>
        ))}
      </div>
      {/* Also allow creating new from here */}
      <button onClick={onRegister} className="flex items-center justify-center gap-2 text-xs font-semibold text-sky-500/70 hover:text-sky-300 transition-colors py-2">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
        Create a new profile
      </button>
    </div>
  );
}


// ─── Welcome splash shown immediately after registration ─────────────────────

const FROGO_URL = 'https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg';

function WelcomeScreen({ member, onContinue }: { member: CrewMember; onContinue: () => void }) {
  const prog = calcProgress(member);
  const [visible, setVisible] = useState(false);
  const [bubbleVisible, setBubbleVisible] = useState(false);

  useEffect(() => {
    // Stagger: frog first, bubble second
    const t1 = setTimeout(() => setVisible(true), 100);
    const t2 = setTimeout(() => setBubbleVisible(true), 600);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  return (
    <div className="flex flex-col items-center w-full px-5 pt-6 pb-8 gap-6">
      {/* Frog + speech bubble */}
      <div className="relative flex flex-col items-center w-full">

        {/* Speech bubble */}
        <div
          className="relative mx-4 mb-3 rounded-2xl px-5 py-4 text-left transition-all duration-500"
          style={{
            background: 'rgba(10,28,68,0.55)',
            border: '1.5px solid rgba(56,189,248,0.35)',
            opacity: bubbleVisible ? 1 : 0,
            transform: bubbleVisible ? 'translateY(0)' : 'translateY(-10px)',
          }}
        >
          {/* Tail pointing down toward frog */}
          <div
            className="absolute left-1/2 -bottom-3 -translate-x-1/2 w-0 h-0"
            style={{
              borderLeft: '10px solid transparent',
              borderRight: '10px solid transparent',
              borderTop: '12px solid rgba(56,189,248,0.35)',
            }}
          />
          <div
            className="absolute left-1/2 -bottom-[10px] -translate-x-1/2 w-0 h-0"
            style={{
              borderLeft: '8px solid transparent',
              borderRight: '8px solid transparent',
              borderTop: '10px solid rgba(10,28,68,0.55)',
            }}
          />
          <p className="text-sm font-bold text-sky-200 mb-1" style={{ fontFamily: 'Fredoka One, sans-serif' }}>
            Aloha, {member.name.split(' ')[0]}! Welcome aboard! 🤙
          </p>
          <p className="text-xs text-sky-300/70 leading-relaxed">
            Let me see where you're at with your training and certifications.
          </p>
        </div>

        {/* Frog image */}
        <img
          src={FROGO_URL}
          alt="Frogo the mascot"
          className="transition-all duration-500 drop-shadow-2xl"
          style={{
            width: 160,
            height: 'auto',
            opacity: visible ? 1 : 0,
            transform: visible ? 'scale(1) translateY(0)' : 'scale(0.85) translateY(20px)',
          }}
        />
      </div>

      {/* Progress snapshot */}
      <div
        className="w-full rounded-2xl px-4 py-4 flex flex-col gap-3 transition-all duration-500"
        style={{
          background: 'rgba(10,28,68,0.45)',
          border: '1.5px solid rgba(56,189,248,0.22)',
          opacity: bubbleVisible ? 1 : 0,
          transform: bubbleVisible ? 'translateY(0)' : 'translateY(12px)',
        }}
      >
        <div className="flex justify-between items-center">
          <p className="text-xs font-bold text-white/70" style={{ fontFamily: 'Fredoka One, sans-serif' }}>Overall Progress</p>
          <span className="text-xs font-bold text-sky-400">{prog.pct}%</span>
        </div>
        {/* Progress bar */}
        <div className="h-2 w-full rounded-full bg-white/5 overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-1000"
            style={{
              width: bubbleVisible ? `${prog.pct}%` : '0%',
              background: 'linear-gradient(90deg,#3b82f6,#38bdf8)',
            }}
          />
        </div>
        {/* Stat grid */}
        <div className="grid grid-cols-2 gap-2 mt-1">
          {[
            { label: 'Shifts', done: prog.doneShifts, total: prog.totalShifts, icon: '⚓' },
            { label: 'Skills', done: prog.doneSkills, total: prog.totalSkills, icon: '🤿' },
            { label: 'Safety Topics', done: prog.doneTopics, total: prog.totalTopics, icon: '🛟' },
            { label: 'Certifications', done: prog.doneCerts, total: prog.totalCerts, icon: '📋' },
          ].map(({ label, done, total, icon }) => {
            const allDone = done === total;
            return (
              <div
                key={label}
                className="rounded-xl px-3 py-2.5 flex items-center gap-2"
                style={{
                  background: allDone ? 'rgba(5,40,20,0.35)' : 'rgba(5,15,40,0.50)',
                  border: `1px solid ${allDone ? 'rgba(52,211,153,0.28)' : 'rgba(56,189,248,0.14)'}`,
                }}
              >
                <span className="text-base">{icon}</span>
                <div className="min-w-0">
                  <p className="text-[10px] text-sky-500/60 font-semibold uppercase tracking-wide leading-none mb-0.5">{label}</p>
                  <p className={`text-sm font-bold leading-none ${allDone ? 'text-emerald-400' : 'text-white'}`} style={{ fontFamily: 'Fredoka One, sans-serif' }}>{done}<span className="text-white/30 text-xs font-normal">/{total}</span></p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* CTA button */}
      <button
        onClick={onContinue}
        className="w-full rounded-2xl py-4 text-sm font-bold text-white transition-all duration-200 active:scale-[0.98]"
        style={{
          background: 'linear-gradient(135deg,rgba(30,100,220,0.85) 0%,rgba(20,70,180,0.9) 100%)',
          border: '1.5px solid rgba(96,165,250,0.40)',
          opacity: bubbleVisible ? 1 : 0,
        }}
      >
        Let's get started →
      </button>
    </div>
  );
}

// ─── CALYPSO TRAINING SCREENS (based on PDF) ─────────────────────────────────

// Shared InitialRow used in week schedule and safety checklist
function InitialRow({ label, extra, initialed, initialedBy, initialedAt, onInitial }: {
  label: string; extra?: string; initialed: boolean; initialedBy: string; initialedAt: string;
  onInitial: (initials: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState('');
  return (
    <div
      className={`flex items-center justify-between px-4 py-3 rounded-xl transition-all ${initialed ? 'opacity-90' : ''}`}
      style={{ background: initialed ? 'rgba(5,40,20,0.30)' : 'rgba(10,28,68,0.28)', border: `1px solid ${initialed ? 'rgba(52,211,153,0.28)' : 'rgba(56,189,248,0.16)'}` }}
    >
      <div className="flex-1 min-w-0 pr-3">
        <p className={`text-xs font-semibold leading-snug ${initialed ? 'text-emerald-300' : 'text-white/80'}`}>{label}</p>
        {extra && <p className="text-[10px] text-sky-500/50 mt-0.5">{extra}</p>}
        {initialed && initialedBy && (
          <p className="text-[10px] text-emerald-500/60 mt-0.5">Initialed: {initialedBy} · {new Date(initialedAt).toLocaleDateString('en-US',{month:'short',day:'numeric'})}</p>
        )}
      </div>
      {initialed ? (
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 shrink-0">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          </div>
          <span className="text-xs font-bold text-emerald-400 font-mono">{initialedBy}</span>
        </div>
      ) : editing ? (
        <div className="flex items-center gap-1 shrink-0">
          <input
            autoFocus
            className="w-14 rounded-lg bg-[#07111f] border border-sky-600 px-2 py-1 text-xs text-white text-center uppercase font-bold focus:outline-none"
            maxLength={4}
            placeholder="Intl"
            value={val}
            onChange={e => setVal(e.target.value.toUpperCase())}
            onKeyDown={e => { if (e.key === 'Enter' && val.trim()) { onInitial(val.trim()); setEditing(false); setVal(''); } if (e.key === 'Escape') { setEditing(false); setVal(''); } }}
          />
          <button onClick={() => { if (val.trim()) { onInitial(val.trim()); setEditing(false); setVal(''); } }} className="text-emerald-400 text-xs font-bold px-1">✓</button>
          <button onClick={() => { setEditing(false); setVal(''); }} className="text-red-400 text-xs px-1">✕</button>
        </div>
      ) : (
        <button
          onClick={() => setEditing(true)}
          className="shrink-0 text-[10px] font-bold uppercase tracking-widest text-sky-500/60 hover:text-sky-300 border border-sky-800/50 rounded-lg px-2.5 py-1 transition-all hover:border-sky-500/50"
        >
          Initial
        </button>
      )}
    </div>
  );
}

// Week schedule tab
function WeekTab({ member, weekNum, onUpdate }: { member: CrewMember; weekNum: number; onUpdate: (m: CrewMember) => void }) {
  const shifts = member.shifts.filter(s => s.week === weekNum);
  const skills = member.skills.filter(s => s.week === weekNum);

  const initialShift = (idx: number, initials: string) => {
    const updated = member.shifts.map((s, i) => member.shifts.filter(x => x.week === weekNum)[idx] === s
      ? { ...s, initialed: true, initialedBy: initials, initialedAt: new Date().toISOString() } : s);
    onUpdate({ ...member, shifts: updated });
  };

  const initialSkill = (skillId: string, initials: string) => {
    const updated = member.skills.map(s => s.id === skillId
      ? { ...s, initialed: true, initialedBy: initials, initialedAt: new Date().toISOString() } : s);
    onUpdate({ ...member, skills: updated });
  };

  return (
    <div className="flex flex-col gap-3 pb-4">
      {/* Day shifts */}
      <p className="text-[10px] font-bold uppercase tracking-widest text-sky-500 px-1 mt-1">Daily Shifts — Week {weekNum}</p>
      {shifts.map((s, i) => (
        <InitialRow
          key={`${s.week}-${s.day}`}
          label={`Day ${s.day} — ${s.role} ${s.type}`}
          extra={`${s.type === 'Shadow' ? 'Observing / Shadowing' : 'Leading position'}`}
          initialed={s.initialed}
          initialedBy={s.initialedBy}
          initialedAt={s.initialedAt}
          onInitial={initials => initialShift(i, initials)}
        />
      ))}

      {/* Skills */}
      {skills.length > 0 && (
        <>
          <p className="text-[10px] font-bold uppercase tracking-widest text-sky-500 px-1 mt-2">Skills — Week {weekNum}</p>
          {skills.map(skill => (
            <InitialRow
              key={skill.id}
              label={skill.label}
              initialed={skill.initialed}
              initialedBy={skill.initialedBy}
              initialedAt={skill.initialedAt}
              onInitial={initials => initialSkill(skill.id, initials)}
            />
          ))}
        </>
      )}

      {/* Week 4 note */}
      {weekNum === 4 && (
        <div className="mx-1 mt-1 rounded-xl px-4 py-3" style={{ background: 'rgba(30,60,120,0.25)', border: '1px solid rgba(56,189,248,0.18)' }}>
          <p className="text-[11px] text-sky-300/70 leading-relaxed italic">
            Week 4: General proficiency of all job sets. Skills are evaluated by captain/first mate before final sign-off.
          </p>
        </div>
      )}
    </div>
  );
}

// Safety Manual Checklist tab
function SafetyManualTab({ member, onUpdate }: { member: CrewMember; onUpdate: (m: CrewMember) => void }) {
  const [activeCategory, setActiveCategory] = useState('All');
  const categories = ['All', ...Array.from(new Set(member.safetyTopics.map(t => t.category)))];
  const filtered = activeCategory === 'All' ? member.safetyTopics : member.safetyTopics.filter(t => t.category === activeCategory);

  const initialTopic = (num: string, initials: string) => {
    const updated = member.safetyTopics.map(t => t.num === num
      ? { ...t, initialed: true, initialedBy: initials, initialedAt: new Date().toISOString() } : t);
    onUpdate({ ...member, safetyTopics: updated });
  };

  return (
    <div className="flex flex-col gap-3 pb-4">
      <p className="text-[10px] font-bold uppercase tracking-widest text-sky-500 px-1 mt-1">Calypso, Quicksilver & Malolo</p>
      <p className="text-[11px] text-white/40 px-1 -mt-1 leading-relaxed">
        Crew Safety and Operations Manual Checklist · 4/30/2022. Initial each topic after reading and understanding with a 1st mate or captain.
      </p>

      {/* Category filter */}
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
        {categories.map(cat => (
          <button
            key={cat}
            onClick={() => setActiveCategory(cat)}
            className="shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold transition-all active:scale-95"
            style={{
              background: activeCategory === cat ? 'rgba(30,80,200,0.7)' : 'rgba(10,28,68,0.40)',
              border: `1px solid ${activeCategory === cat ? 'rgba(96,165,250,0.5)' : 'rgba(56,189,248,0.18)'}`,
              color: activeCategory === cat ? '#7dd3fc' : 'rgba(148,163,184,0.7)',
            }}
          >
            {cat}
          </button>
        ))}
      </div>

      {filtered.map(topic => (
        <InitialRow
          key={topic.num}
          label={topic.label}
          extra={`Topic #${topic.num} · ${topic.category}`}
          initialed={topic.initialed}
          initialedBy={topic.initialedBy}
          initialedAt={topic.initialedAt}
          onInitial={initials => initialTopic(topic.num, initials)}
        />
      ))}
    </div>
  );
}

// Certifications tab
function CertificationsTab({ member, onUpdate }: { member: CrewMember; onUpdate: (m: CrewMember) => void }) {
  const toggleCert = (id: string) => {
    const updated = member.certifications.map(c => {
      if (c.id !== id) return c;
      return c.obtained
        ? { ...c, obtained: false, obtainedDate: '' }
        : { ...c, obtained: true, obtainedDate: new Date().toISOString().slice(0, 10) };
    });
    onUpdate({ ...member, certifications: updated });
    const cert = member.certifications.find(c => c.id === id);
    if (cert && !cert.obtained) sendNotification('Certification Obtained 🎉', `${member.name} obtained: ${cert.label}`);
  };

  return (
    <div className="flex flex-col gap-3 pb-4">
      <p className="text-[10px] font-bold uppercase tracking-widest text-sky-500 px-1 mt-1">Required Certifications</p>
      <p className="text-[11px] text-white/40 px-1 -mt-1">Must be obtained before training is complete.</p>
      {member.certifications.map(cert => (
        <button
          key={cert.id}
          onClick={() => toggleCert(cert.id)}
          className="flex items-center gap-3 px-4 py-4 rounded-2xl text-left transition-all active:scale-[0.98]"
          style={{
            background: cert.obtained ? 'rgba(5,40,20,0.35)' : 'rgba(10,28,68,0.30)',
            border: `1.5px solid ${cert.obtained ? 'rgba(52,211,153,0.35)' : 'rgba(56,189,248,0.20)'}`,
          }}
        >
          <div className={`shrink-0 flex items-center justify-center w-6 h-6 rounded-full border-2 transition-all ${cert.obtained ? 'bg-emerald-500 border-emerald-400' : 'bg-transparent border-white/25'}`}>
            {cert.obtained && <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
          </div>
          <div className="flex-1 min-w-0">
            <p className={`text-sm font-bold ${cert.obtained ? 'text-emerald-300' : 'text-white/80'}`}>{cert.label}</p>
            {cert.obtained && cert.obtainedDate && (
              <p className="text-[11px] text-emerald-500/60 mt-0.5">Obtained {formatDate(cert.obtainedDate)}</p>
            )}
            {!cert.obtained && <p className="text-[11px] text-orange-400/70 mt-0.5 font-semibold">Required — not yet obtained</p>}
          </div>
        </button>
      ))}
    </div>
  );
}

// Main training dashboard for a logged-in crew member
function TrainingDashboard({ member, onUpdate, onLogout }: {
  member: CrewMember; onUpdate: (m: CrewMember) => void; onLogout: () => void;
}) {
  const [tab, setTab] = useState<'w1'|'w2'|'w3'|'w4'|'safety'|'certs'>('w1');
  const [notifGranted, setNotifGranted] = useState(Notification.permission === 'granted');
  const prog = calcProgress(member);

  const handleEnableNotifications = async () => {
    const granted = await requestNotificationPermission();
    setNotifGranted(granted);
    if (granted) {
      onUpdate({ ...member, notificationsEnabled: true });
      sendNotification('Notifications Enabled ✓', 'You will receive training updates and reminders.');
    }
  };

  const tabs = [
    { id: 'w1', label: 'Wk 1' }, { id: 'w2', label: 'Wk 2' },
    { id: 'w3', label: 'Wk 3' }, { id: 'w4', label: 'Wk 4' },
    { id: 'safety', label: 'Safety Manual' }, { id: 'certs', label: 'Certifications' },
  ] as const;

  return (
    <div className="flex flex-col w-full gap-0">
      {/* Profile header card */}
      <div className="mx-4 mb-4 rounded-2xl px-4 py-4 flex items-center gap-3" style={{ background: 'rgba(10,28,68,0.45)', border: '1.5px solid rgba(56,189,248,0.22)' }}>
        <div className="w-12 h-12 rounded-full bg-sky-900/50 border border-sky-500/40 flex items-center justify-center text-lg font-bold text-sky-300 shrink-0" style={{ fontFamily: 'Fredoka One, sans-serif' }}>
          {member.name.charAt(0).toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-base font-bold text-white truncate" style={{ fontFamily: 'Fredoka One, sans-serif' }}>{member.name}</p>
          <p className="text-[11px] text-sky-400/60">{member.role} · Joined {formatDate(member.joinedAt)}</p>
        </div>
        <button onClick={onLogout} className="text-[11px] text-sky-500/50 font-semibold hover:text-sky-300 transition-colors">Sign out</button>
      </div>

      {/* Progress bar */}
      <div className="mx-4 mb-4">
        <div className="flex justify-between items-center mb-1.5">
          <span className="text-[11px] font-bold text-sky-400" style={{ fontFamily: 'Fredoka One, sans-serif' }}>Overall Progress</span>
          <span className="text-[11px] font-bold" style={{ color: prog.pct === 100 ? '#34d399' : accent }}>{prog.pct}%</span>
        </div>
        <div className="h-2 w-full rounded-full bg-white/5 overflow-hidden">
          <div className="h-full rounded-full transition-all duration-700" style={{ width: `${prog.pct}%`, background: prog.pct === 100 ? '#34d399' : 'linear-gradient(90deg,#3b82f6,#38bdf8)' }} />
        </div>
        <div className="flex gap-3 mt-2 flex-wrap">
          {[
            { label: 'Shifts', done: prog.doneShifts, total: prog.totalShifts },
            { label: 'Skills', done: prog.doneSkills, total: prog.totalSkills },
            { label: 'Safety Topics', done: prog.doneTopics, total: prog.totalTopics },
            { label: 'Certs', done: prog.doneCerts, total: prog.totalCerts },
          ].map(({ label, done, total }) => (
            <span key={label} className="text-[10px] text-sky-500/60 font-semibold">{label}: {done}/{total}</span>
          ))}
        </div>
      </div>

      {/* Notifications prompt */}
      {!notifGranted && (
        <button onClick={handleEnableNotifications} className="mx-4 mb-3 flex items-center gap-2.5 px-4 py-3 rounded-2xl text-left active:scale-[0.98]" style={{ background: 'rgba(30,60,120,0.30)', border: '1px solid rgba(56,189,248,0.25)' }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
          <div>
            <p className="text-xs font-bold text-sky-300">Enable Push Notifications</p>
            <p className="text-[10px] text-sky-500/50">Get training reminders and updates</p>
          </div>
        </button>
      )}

      {/* Tab bar */}
      <div className="flex overflow-x-auto gap-0.5 px-4 pb-2 scrollbar-none">
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`shrink-0 px-3 py-2 rounded-xl text-[11px] font-bold transition-all duration-150`}
            style={{
              background: tab === t.id ? 'rgba(30,80,200,0.7)' : 'rgba(10,28,68,0.35)',
              border: `1px solid ${tab === t.id ? 'rgba(96,165,250,0.5)' : 'rgba(56,189,248,0.15)'}`,
              color: tab === t.id ? '#7dd3fc' : 'rgba(148,163,184,0.6)',
              fontFamily: 'Fredoka One, sans-serif',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="px-4">
        {tab === 'w1' && <WeekTab member={member} weekNum={1} onUpdate={onUpdate} />}
        {tab === 'w2' && <WeekTab member={member} weekNum={2} onUpdate={onUpdate} />}
        {tab === 'w3' && <WeekTab member={member} weekNum={3} onUpdate={onUpdate} />}
        {tab === 'w4' && <WeekTab member={member} weekNum={4} onUpdate={onUpdate} />}
        {tab === 'safety' && <SafetyManualTab member={member} onUpdate={onUpdate} />}
        {tab === 'certs' && <CertificationsTab member={member} onUpdate={onUpdate} />}
      </div>
    </div>
  );
}

// ─── (old duplicate components removed) ──────────────────────────────────────

/** True when the crew is signed in to a training profile (tabs, progress, edits). */
export function crewTrainingHasSignedInMember() {
  return signedInMember !== null;
}

/* Which crew member is signed in, readable by the app shell so its Back control
   never silently signs someone out of their own training record. A sign-out is
   only ever a deliberate tap inside the training screen. */
let signedInMember: { id: string } | null = null;

export function CrewTrainingScreen({ onBack = () => {} }: { onBack?: () => void } = {}) {
  const [crew, setCrew] = useState<CrewMember[]>(loadCrew);
  const [view, setView] = useState<'login' | 'register' | 'welcome' | 'dashboard'>('login');
  const [activeMember, setActiveMember] = useState<CrewMember | null>(null);
  const [syncing, setSyncing] = useState(false);

  // On mount: pull latest profiles from Taskade so data survives browser clears
  React.useEffect(() => {
    setSyncing(true);
    fetchRemoteCrew().then(members => {
      setCrew(members);
      setSyncing(false);
    }).catch(() => setSyncing(false));
  }, []);

  const handleRegisterComplete = (member: CrewMember) => {
    setCrew(loadCrew());
    setActiveMember(member);
    setView('welcome');
  };

  const handleLogin = (member: CrewMember) => {
    setActiveMember(member);
    signedInMember = { id: member.id };
    setView('dashboard');
  };

  const handleUpdate = (updated: CrewMember) => {
    const all = loadCrew().map(m => m.id === updated.id ? updated : m);
    saveCrew(all, updated);
    setCrew(all);
    setActiveMember(updated);
  };

  const handleLogout = () => {
    setActiveMember(null);
    signedInMember = null;
    setCrew(loadCrew());
    setView('login');
  };

  /* A crew member part-way through a profile or an edit steps back one level
     first, so the screen Back never jumps straight out of their work. From the
     plain sign-in screen there is nothing left inside to step back to, so the
     screen's Back leaves the training module instead of signing out. */
  const stepBack = () => {
    if (view === 'welcome') { setActiveMember(null); signedInMember = null; setView('login'); return; }
    if (view === 'register') { setView('login'); return; }
    // Leaving the training dashboard goes back to Frog OS; signing out stays
    // the explicit Logout control's job, so Back can never end the session.
    onBack();
  };

  return (
    <div className="w-full flex flex-col items-center">
      {/* Syncing indicator */}
      {syncing && view === 'login' && (
        <div className="flex items-center gap-2 mb-3 px-3 py-1.5 rounded-full border border-sky-700/30 bg-sky-950/40 self-center">
          <svg className="animate-spin" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round">
            <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
          </svg>
          <span className="text-[10px] text-sky-400/70 font-semibold">Loading profiles…</span>
        </div>
      )}
      {/* Only the sign-in screen shows an inline Back. Deeper steps render
          their own Back at the top of their card, so the crew never sees two
          Back buttons stacked one above the other - and the top of the module
          keeps the shell header's Back to Frog OS. */}
      {view === 'login' && (
        <div className="w-full max-w-lg px-4 pt-1">
          <button
            type="button"
            onClick={stepBack}
            aria-label="Back to the Frog OS dashboard"
            className="flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-sky-800/50 bg-sky-950/40 px-3 text-[15px] font-bold text-sky-300 transition-colors hover:bg-sky-900/50 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
            Back
          </button>
        </div>
      )}
      {view === 'login' && <LoginScreen crew={crew} onLogin={handleLogin} onRegister={() => setView('register')} />}
      {view === 'register' && <RegistrationScreen onComplete={handleRegisterComplete} onBack={stepBack} />}
      {view === 'welcome' && activeMember && (
        <WelcomeScreen member={activeMember} onContinue={() => setView('dashboard')} />
      )}
      {view === 'dashboard' && activeMember && <TrainingDashboard member={activeMember} onUpdate={handleUpdate} onLogout={handleLogout} />}
    </div>
  );
}

// ─── Manager View Panel: Crew Profiles ───────────────────────────────────────

export function ManagerCrewPanel() {
  const [crew, setCrew] = useState<CrewMember[]>(loadCrew);
  const [selected, setSelected] = useState<CrewMember | null>(null);
  const [sheetUrl, setSheetUrl] = useState(() => {
    const stored = localStorage.getItem(SHEET_URL_KEY);
    // Migrate: if the stored value is the old sheet ID, replace with the new one
    const OLD_SHEET_ID = '1rjc_yDOuU20QoiAzIDqE7kbHDBz9XXlD8XM_10nuADE';
    if (!stored || stored === OLD_SHEET_ID) return DEFAULT_SHEET_ID;
    return stored;
  });
  const [sheetRows, setSheetRows] = useState<SheetRow[]>(loadSheetData);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [showSheet, setShowSheet] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState('');

  // Pull latest from Taskade on mount
  React.useEffect(() => {
    setRefreshing(true);
    fetchRemoteCrew().then(members => {
      setCrew(members);
      setRefreshing(false);
    }).catch(() => setRefreshing(false));
  }, []);

  const refresh = () => {
    setRefreshing(true);
    fetchRemoteCrew().then(members => {
      setCrew(members);
      setRefreshing(false);
    }).catch(() => { setCrew(loadCrew()); setRefreshing(false); });
  };

  const handleSync = async () => {
    setSyncing(true);
    setSyncMsg('');
    try {
      const rows = await fetchSheetData(sheetUrl);
      saveSheetData(rows);
      setSheetRows(rows);
      localStorage.setItem(SHEET_URL_KEY, sheetUrl);
      setSyncMsg(`✓ Synced ${rows.length} rows`);
      setShowSheet(true);
    } catch (e: any) {
      setSyncMsg(`✗ ${e.message}`);
    } finally {
      setSyncing(false);
    }
  };

  const handleDelete = (id: string) => {
    if (!confirm('Remove this crew member? This cannot be undone.')) return;
    const updated = loadCrew().filter(m => m.id !== id);
    saveCrew(updated);
    setCrew(updated);
    if (selected?.id === id) setSelected(null);
    // Also delete from Taskade backend
    deleteRemoteMember(id).catch(() => {});
  };

  const handleAutoImport = async () => {
    setImporting(true);
    setImportMsg('');
    try {
      const { created, skipped } = await seedPdfProfiles();
      if (created === 0) {
        setImportMsg(`✓ All ${skipped} employees already have profiles.`);
      } else {
        setImportMsg(`✓ Created ${created} profile${created !== 1 ? 's' : ''}${skipped > 0 ? `, skipped ${skipped} existing` : ''}.`);
      }
      const updated = await fetchRemoteCrew();
      setCrew(updated);
    } catch (e: any) {
      setImportMsg(`✗ Import failed: ${e.message}`);
    } finally {
      setImporting(false);
    }
  };

  if (selected) {
    const prog = calcProgress(selected);
    return (
      <div className="flex flex-col gap-4">
        <button onClick={() => setSelected(null)} className="flex items-center gap-1 text-sky-400 text-sm font-semibold self-start">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          All Crew
        </button>

        {/* Profile card */}
        <div className="rounded-2xl overflow-hidden" style={{ background: 'rgba(10,28,68,0.40)', border: '1.5px solid rgba(56,189,248,0.22)' }}>
          <div className="px-4 py-4 border-b border-sky-800/30 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-sky-900/60 flex items-center justify-center text-base font-bold text-sky-300" style={{ fontFamily: 'Fredoka One, sans-serif' }}>{selected.name.charAt(0)}</div>
            <div className="flex-1">
              <p className="text-sm font-bold text-white" style={{ fontFamily: 'Fredoka One, sans-serif' }}>{selected.name}</p>
              <p className="text-xs text-sky-400/60">{selected.role}</p>
            </div>
            <div className="text-right">
              <p className="text-xs font-bold" style={{ color: prog.pct === 100 ? '#34d399' : accent }}>{prog.pct}%</p>
              <p className="text-[10px] text-sky-500/50">complete</p>
            </div>
          </div>
          {[
            ['DOB', formatDate(selected.dob)],
            ['Email', selected.email],
            ['Phone', selected.phone],
            ['Joined', formatDate(selected.joinedAt)],
            ['Passcode', selected.plainPasscode || '••••'],
            ['Shifts', `${prog.doneShifts} / ${prog.totalShifts}`],
            ['Skills', `${prog.doneSkills} / ${prog.totalSkills}`],
            ['Safety Topics', `${prog.doneTopics} / ${prog.totalTopics}`],
            ['Certifications', `${prog.doneCerts} / ${prog.totalCerts}`],
            ['Notifications', selected.notificationsEnabled ? 'Enabled' : 'Disabled'],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between items-center px-4 py-2.5 border-b border-sky-900/20 last:border-b-0">
              <span className="text-[11px] font-bold uppercase tracking-widest text-sky-500/60">{label}</span>
              <span className="text-xs text-white/80 font-semibold">{value}</span>
            </div>
          ))}
        </div>

        {/* Certifications */}
        <p className="text-[10px] font-bold uppercase tracking-widest text-sky-500">Required Certifications</p>
        <div className="flex flex-col gap-2">
          {selected.certifications.map(cert => (
            <div key={cert.id} className="flex items-center gap-3 px-4 py-2.5 rounded-xl" style={{ background: cert.obtained ? 'rgba(5,40,20,0.28)' : 'rgba(10,28,68,0.28)', border: `1px solid ${cert.obtained ? 'rgba(52,211,153,0.25)' : 'rgba(56,189,248,0.13)'}` }}>
              <div className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${cert.obtained ? 'bg-emerald-500' : 'bg-white/10'}`}>
                {cert.obtained && <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
              </div>
              <span className={`text-xs font-semibold flex-1 ${cert.obtained ? 'text-emerald-300' : 'text-white/50'}`}>{cert.label}</span>
              {cert.obtainedDate && <span className="text-[10px] text-sky-500/50">{formatDate(cert.obtainedDate)}</span>}
            </div>
          ))}
        </div>

        <button onClick={() => handleDelete(selected.id)} className="mt-1 px-4 py-2.5 rounded-xl text-xs font-bold text-red-400 transition-all active:scale-95" style={{ background: 'rgba(60,10,10,0.28)', border: '1px solid rgba(248,113,113,0.22)' }}>
          Remove Crew Member
        </button>
      </div>
    );
  }

  const sheetHeaders = sheetRows.length > 0 ? Object.keys(sheetRows[0]) : [];

  return (
    <div className="flex flex-col gap-4 pb-4">

      {/* ── Auto-Import Card ── */}
      <div className="rounded-2xl border border-emerald-700/30 bg-emerald-950/20 p-4 flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
              <circle cx="9" cy="7" r="4"/>
              <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
              <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[12px] font-bold text-emerald-300">Auto-Create from Employee Certification List</p>
            <p className="text-[11px] text-emerald-400/60 mt-0.5 leading-snug">
              Creates profiles for all 37 crew &amp; captains from the PDF. Passcode = last 4 digits of each person's phone number.
            </p>
          </div>
        </div>

        <button
          onClick={handleAutoImport}
          disabled={importing}
          className="flex items-center justify-center gap-2 w-full rounded-xl py-2.5 text-[12px] font-bold text-emerald-900 transition-all active:scale-[0.98] disabled:opacity-50"
          style={{ background: importing ? 'rgba(52,211,153,0.4)' : 'linear-gradient(135deg,#34d399,#059669)', boxShadow: '0 2px 12px rgba(52,211,153,0.25)' }}
        >
          {importing ? (
            <>
              <svg className="animate-spin" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
              </svg>
              Importing profiles…
            </>
          ) : (
            <>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="8 17 12 21 16 17"/><line x1="12" y1="12" x2="12" y2="21"/>
                <path d="M20.88 18.09A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.29"/>
              </svg>
              Create All 37 Employee Profiles
            </>
          )}
        </button>

        {importMsg && (
          <p className={`text-[11px] font-semibold text-center ${importMsg.startsWith('✓') ? 'text-emerald-400' : 'text-red-400'}`}>
            {importMsg}
          </p>
        )}
      </div>

      {/* Crew list */}
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-bold uppercase tracking-widest text-sky-500">
          Crew Members ({crew.length})
        </p>
        <button
          onClick={refresh}
          disabled={refreshing}
          className="flex items-center gap-1 rounded-lg border border-sky-700/30 bg-sky-950/40 px-2.5 py-1 text-[10px] font-semibold text-sky-400/70 transition-all hover:border-sky-600/50 hover:text-sky-300 disabled:opacity-40"
        >
          <svg className={refreshing ? 'animate-spin' : ''} width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
          </svg>
          {refreshing ? 'Syncing…' : 'Refresh'}
        </button>
      </div>
      {crew.length === 0 && !refreshing && <p className="text-xs text-white/30 text-center py-4">No crew members registered yet.</p>}
      {refreshing && crew.length === 0 && <p className="text-xs text-sky-400/40 text-center py-4 animate-pulse">Loading profiles from server…</p>}
      <div className="flex flex-col gap-2">
        {crew.map(m => {
          const prog = calcProgress(m);
          return (
            <button key={m.id} onClick={() => setSelected(m)} className="flex items-center gap-3 px-4 py-3 rounded-2xl text-left transition-all active:scale-[0.98]" style={{ background: 'rgba(10,28,68,0.35)', border: '1.5px solid rgba(56,189,248,0.20)' }}>
              <div className="w-9 h-9 rounded-full bg-sky-900/60 border border-sky-500/30 flex items-center justify-center text-sm font-bold text-sky-300 shrink-0" style={{ fontFamily: 'Fredoka One, sans-serif' }}>{m.name.charAt(0).toUpperCase()}</div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-white truncate">{m.name}</p>
                <p className="text-[11px] text-sky-400/60">{m.role} · {prog.pct}% complete</p>
              </div>
              <span className="text-[10px] font-bold text-sky-600/80 font-mono shrink-0">{m.plainPasscode || '••••'}</span>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="opacity-40 shrink-0"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          );
        })}
      </div>

      {/* ── Google Sheets Sync ── */}
      <div className="border-t border-sky-900/30 pt-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <p className="text-[10px] font-bold uppercase tracking-widest text-sky-500">Training Spreadsheet</p>
          {sheetRows.length > 0 && (
            <button onClick={() => setShowSheet(v => !v)} className="text-[10px] font-bold text-sky-400/60 hover:text-sky-300 transition-colors">
              {showSheet ? 'Hide' : `Show ${sheetRows.length} rows`}
            </button>
          )}
        </div>

        {/* Sheet URL input */}
        <div className="flex flex-col gap-2">
          <input
            className="w-full rounded-xl bg-[#07111f] border border-sky-800/50 px-3 py-2.5 text-xs text-white placeholder-white/25 focus:outline-none focus:border-sky-500 font-mono"
            placeholder="Google Sheet URL or Sheet ID"
            value={sheetUrl}
            onChange={e => setSheetUrl(e.target.value)}
          />
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={handleSync}
              disabled={syncing || !sheetUrl.trim()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-sky-200 transition-all active:scale-95 disabled:opacity-40"
              style={{ background: 'rgba(20,60,180,0.55)', border: '1px solid rgba(96,165,250,0.35)' }}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={syncing ? 'animate-spin' : ''}>
                <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
              </svg>
              {syncing ? 'Syncing…' : 'Sync Now'}
            </button>
            <a
              href={`https://docs.google.com/spreadsheets/d/${sheetUrl.match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1] ?? sheetUrl}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-[11px] text-sky-500/60 hover:text-sky-300 transition-colors font-semibold"
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
              Open Sheet
            </a>
          </div>
          {syncMsg && (
            <p className={`text-[11px] font-semibold ${syncMsg.startsWith('✓') ? 'text-emerald-400' : 'text-red-400'}`}>{syncMsg}</p>
          )}
          {!syncMsg && (
            <p className="text-[10px] text-white/20 leading-relaxed">
              Make the sheet public: <span className="text-sky-600">Share → Anyone with link → Viewer</span>
            </p>
          )}
        </div>

        {/* Sheet data preview */}
        {showSheet && sheetRows.length > 0 && (
          <div className="rounded-2xl overflow-hidden" style={{ border: '1px solid rgba(56,189,248,0.18)' }}>
            {/* Column headers */}
            <div className="flex overflow-x-auto bg-sky-900/30 border-b border-sky-800/30">
              {sheetHeaders.map(h => (
                <div key={h} className="shrink-0 px-3 py-2 text-[10px] font-bold uppercase tracking-widest text-sky-400 min-w-[100px]">{h}</div>
              ))}
            </div>
            {/* Rows */}
            <div className="max-h-64 overflow-y-auto">
              {sheetRows.map((row, i) => (
                <div key={i} className={`flex overflow-x-auto border-b border-sky-900/20 last:border-b-0 ${i % 2 === 0 ? 'bg-[#07111f]/50' : 'bg-[#060e1c]/50'}`}>
                  {sheetHeaders.map(h => (
                    <div key={h} className="shrink-0 px-3 py-2 text-[11px] text-white/70 min-w-[100px] truncate">{row[h] || '—'}</div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
