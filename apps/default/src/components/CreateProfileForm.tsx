import { useState, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MatrixRain } from './MatrixRain';

const FROGO_LOGO = 'https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg';
const A = '#00A8C6';

/* ── Homebase Roster (simulated source-of-truth) ── */
interface HBEmployee {
  id: string; name: string; email: string; phone: string; role: string;
  scheduleStatus: string; vessel?: string; startDate?: string;
}

const HOMEBASE_ROSTER: HBEmployee[] = [
  { id:'HB-001', name:'Sebastian Abarzua', email:'sebastianabarzua@gmail.com', phone:'808-634-8656', role:'Crew', scheduleStatus:'Active', vessel:'Calypso' },
  { id:'HB-002', name:'Mary (Dede) Adsit', email:'ddadsit@gmail.com', phone:'808-778-9474', role:'Crew', scheduleStatus:'Active', vessel:'Quicksilver' },
  { id:'HB-003', name:'Darius Baier', email:'dariusbaier@gmail.com', phone:'510-517-3794', role:'Crew', scheduleStatus:'Active', vessel:'Malolo' },
  { id:'HB-004', name:'Irene Ballestero', email:'ireneballesteromartinez@gmail.com', phone:'530-854-0080', role:'Crew', scheduleStatus:'Active' },
  { id:'HB-005', name:'Guido Barboni', email:'guidobarboni@hotmail.com', phone:'808-633-3311', role:'Crew', scheduleStatus:'Active', vessel:'Calypso' },
  { id:'HB-006', name:'John Thomas Beacham', email:'tbeacham01@gmail.com', phone:'973-255-0166', role:'Crew', scheduleStatus:'Active' },
  { id:'HB-007', name:'Jeffrey Brown', email:'jeffreynbrown808@gmail.com', phone:'808-772-6445', role:'Crew', scheduleStatus:'Active', vessel:'Quicksilver' },
  { id:'HB-008', name:'Christian Bursell', email:'christainbursell@aol.com', phone:'775-453-3624', role:'Crew', scheduleStatus:'Active' },
  { id:'HB-009', name:'Edgar Correa', email:'edgarcorrea1@hotmail.com', phone:'808-303-5728', role:'Crew', scheduleStatus:'Active', vessel:'Malolo' },
  { id:'HB-010', name:'Gabriel DiBiase-DeMoreta', email:'gdibidemo@gmail.com', phone:'808-269-8872', role:'Crew', scheduleStatus:'Active' },
  { id:'HB-011', name:'Silvia Gerevini', email:'silvia.gerevini2@gmail.com', phone:'808-385-3417', role:'Crew', scheduleStatus:'Active' },
  { id:'HB-012', name:'Boz Goren', email:'boznyc@gmail.com', phone:'808-205-0299', role:'Crew', scheduleStatus:'Active', vessel:'Calypso' },
  { id:'HB-013', name:'Cliff Johnson', email:'cliff8076@gmail.com', phone:'815-440-6331', role:'Crew', scheduleStatus:'Active' },
  { id:'HB-014', name:'John Lastra', email:'jplastra224@gmail.com', phone:'619-997-8821', role:'Crew', scheduleStatus:'Active', vessel:'Quicksilver' },
  { id:'HB-015', name:'Ashley McQuinn', email:'ashleymcquinn01@icloud.com', phone:'602-206-6151', role:'Crew', scheduleStatus:'Active' },
  { id:'HB-016', name:'Erica Moore', email:'ericabrooke1998@gmail.com', phone:'336-587-3599', role:'Crew', scheduleStatus:'Active' },
  { id:'HB-017', name:'Stacy Pang', email:'healani2@msn.com', phone:'808-264-5132', role:'DC Crew', scheduleStatus:'Active', vessel:'Calypso' },
  { id:'HB-018', name:'Rocio Piccardo Michel', email:'rociopiccardo@gmail.com', phone:'305-776-1732', role:'Crew', scheduleStatus:'Active' },
  { id:'HB-019', name:'Noelani Poepoe', email:'noelanipoepoe@gmail.com', phone:'808-633-6312', role:'Crew', scheduleStatus:'Active', vessel:'Malolo' },
  { id:'HB-020', name:'Myron Purdy', email:'porkgrinds19@gmail.com', phone:'808-870-3976', role:'DC Crew', scheduleStatus:'Active' },
  { id:'HB-021', name:'Meredith Rider', email:'mrider1147@gmail.com', phone:'808-495-5561', role:'DC Crew', scheduleStatus:'Active' },
  { id:'HB-022', name:'David Shepherd', email:'dshepherd78@hotmail.com', phone:'813-789-6855', role:'Crew', scheduleStatus:'Active', vessel:'Quicksilver' },
  { id:'HB-023', name:'Gillian Stracey', email:'druzisky.gillian@gmail.com', phone:'208-830-1819', role:'Crew', scheduleStatus:'Active' },
  { id:'HB-024', name:'Brannon Valdez', email:'brannonnkvaldez@gmail.com', phone:'808-633-3120', role:'Crew', scheduleStatus:'Active', vessel:'Calypso' },
  { id:'HB-025', name:'Violeta Valenzuela', email:'violevalen02@gmail.com', phone:'907-600-9905', role:'Crew', scheduleStatus:'Active' },
  { id:'HB-026', name:'Kyle Varney', email:'kylevarney7@icloud.com', phone:'808-283-5816', role:'Crew', scheduleStatus:'Active' },
  { id:'HB-027', name:'Corinne Von Erbsen', email:'corinnevon@yahoo.com', phone:'808-280-8091', role:'Crew', scheduleStatus:'Active' },
  { id:'HB-028', name:'Adam Bishop', email:'abishophi@gmail.com', phone:'808-927-9403', role:'Captain', scheduleStatus:'Active', vessel:'Calypso' },
  { id:'HB-029', name:'Steve Ellingson', email:'scbastv@gmail.com', phone:'218-280-8423', role:'Captain', scheduleStatus:'Active', vessel:'Quicksilver' },
  { id:'HB-030', name:'Chad Leonillo', email:'chadonlanai@hotmail.com', phone:'808-559-6175', role:'Captain', scheduleStatus:'Active', vessel:'Malolo' },
  { id:'HB-031', name:'Nat Padgett', email:'tutu96793@yahoo.com', phone:'808-264-0541', role:'Head Captain', scheduleStatus:'Active', vessel:'Calypso' },
  { id:'HB-032', name:'Carlos Popata', email:'cpopata@hotmail.com', phone:'808-269-9896', role:'Captain', scheduleStatus:'Active' },
  { id:'HB-033', name:'Joe Silva', email:'j034s17va@yahoo.com', phone:'808-342-2880', role:'Captain', scheduleStatus:'Active' },
  { id:'HB-034', name:'Michael Worrell', email:'bossfrogoperations@gmail.com', phone:'808-269-9606', role:'Marine Ops', scheduleStatus:'Active' },
  { id:'HB-035', name:'Phil Kasper', email:'philkasper1@gmail.com', phone:'808-264-2450', role:'Captain', scheduleStatus:'Active' },
];

function lookupHomebase(email: string, phone: string, name: string): HBEmployee | null {
  const norm = (s: string) => s.trim().toLowerCase();
  const normPhone = (s: string) => s.replace(/\D/g, '');
  if (email) { const f = HOMEBASE_ROSTER.find(e => norm(e.email) === norm(email)); if (f) return f; }
  if (phone) { const f = HOMEBASE_ROSTER.find(e => normPhone(e.phone) === normPhone(phone)); if (f) return f; }
  if (name) { const f = HOMEBASE_ROSTER.find(e => norm(e.name) === norm(name)); if (f) return f; }
  return null;
}

const PROFILES_KEY = 'calypso_employee_profiles_v1';
export interface EmployeeProfile {
  id: string; homebaseId: string; fullName: string; preferredName: string;
  email: string; phone: string; role: string; status: string; vessel: string;
  certs: string; ecName: string; ecPhone: string; photoUrl: string;
  availability: string; startDate: string; lastSync: string; completion: number;
}
export function loadProfiles(): EmployeeProfile[] {
  try { return JSON.parse(localStorage.getItem(PROFILES_KEY) || '[]'); } catch { return []; }
}
function saveProfiles(p: EmployeeProfile[]) { localStorage.setItem(PROFILES_KEY, JSON.stringify(p)); }

function calcCompletion(p: Partial<EmployeeProfile>): number {
  const fields = ['fullName','email','phone','role','vessel','ecName','ecPhone','certs','startDate'];
  const filled = fields.filter(k => !!(p as any)[k]).length;
  return Math.round((filled / fields.length) * 100);
}

function Field({ label, value, onChange, placeholder, type = 'text', required, multiline }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string;
  type?: string; required?: boolean; multiline?: boolean;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.18em]" style={{ color: `${A}88` }}>
        {label} {required && <span style={{ color: '#f87171' }}>*</span>}
      </label>
      {multiline ? (
        <textarea value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} rows={3}
          className="w-full rounded-xl border bg-black/60 px-3.5 py-3 text-sm text-white/90 placeholder-white/20 outline-none backdrop-blur-sm transition-colors resize-none"
          style={{ borderColor: `${A}20` }} onFocus={e => (e.target.style.borderColor = `${A}50`)} onBlur={e => (e.target.style.borderColor = `${A}20`)} />
      ) : (
        <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
          className="w-full rounded-xl border bg-black/60 px-3.5 py-3 text-sm text-white/90 placeholder-white/20 outline-none backdrop-blur-sm transition-colors"
          style={{ borderColor: `${A}20` }} onFocus={e => (e.target.style.borderColor = `${A}50`)} onBlur={e => (e.target.style.borderColor = `${A}20`)} />
      )}
    </div>
  );
}

function SelectField({ label, value, onChange, options, required }: {
  label: string; value: string; onChange: (v: string) => void; options: { v: string; l: string }[]; required?: boolean;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.18em]" style={{ color: `${A}88` }}>
        {label} {required && <span style={{ color: '#f87171' }}>*</span>}
      </label>
      <select value={value} onChange={e => onChange(e.target.value)}
        className="w-full rounded-xl border bg-black/60 px-3.5 py-3 text-sm text-white/90 outline-none backdrop-blur-sm transition-colors appearance-none"
        style={{ borderColor: `${A}20` }} onFocus={e => (e.target.style.borderColor = `${A}50`)} onBlur={e => (e.target.style.borderColor = `${A}20`)}>
        <option value="" className="bg-white dark:bg-black">Select...</option>
        {options.map(o => <option key={o.v} value={o.v} className="bg-white dark:bg-black">{o.l}</option>)}
      </select>
    </div>
  );
}

function CompletionBar({ pct }: { pct: number }) {
  const color = pct >= 80 ? '#22c55e' : pct >= 50 ? '#f59e0b' : '#ef4444';
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
        <motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }}
          animate={{ width: `${pct}%` }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }} />
      </div>
      <span className="text-xs font-bold" style={{ color }}>{pct}%</span>
    </div>
  );
}

/* ── Main Component ── */
export function CreateProfileForm({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const [step, setStep] = useState<'lookup' | 'form' | 'success'>('lookup');
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupName, setLookupName] = useState('');
  const [checking, setChecking] = useState(false);
  const [hbMatch, setHbMatch] = useState<HBEmployee | null>(null);
  const [noMatch, setNoMatch] = useState(false);

  /* form fields */
  const [fullName, setFullName] = useState('');
  const [preferredName, setPreferredName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState('');
  const [vessel, setVessel] = useState('');
  const [ecName, setEcName] = useState('');
  const [ecPhone, setEcPhone] = useState('');
  const [certs, setCerts] = useState('');
  const [availability, setAvailability] = useState('');
  const [startDate, setStartDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const completion = useMemo(() => calcCompletion({ fullName, email, phone, role, vessel, ecName, ecPhone, certs, startDate }), [fullName, email, phone, role, vessel, ecName, ecPhone, certs, startDate]);

  const handleLookup = useCallback(async () => {
    setChecking(true);
    setNoMatch(false);
    await new Promise(r => setTimeout(r, 800));

    /* Check for existing profile first */
    const existing = loadProfiles();
    const normE = lookupEmail.trim().toLowerCase();
    const dup = existing.find(p => p.email.toLowerCase() === normE);
    if (dup) {
      setFormError(`A profile for ${dup.fullName} already exists. Duplicate profiles are not allowed.`);
      setChecking(false);
      return;
    }

    const match = lookupHomebase(lookupEmail, lookupPhone, lookupName);
    if (match) {
      setHbMatch(match);
      setFullName(match.name);
      setEmail(match.email);
      setPhone(match.phone);
      setRole(match.role);
      setVessel(match.vessel || '');
      setStep('form');
    } else {
      setNoMatch(true);
      setEmail(lookupEmail);
      setPhone(lookupPhone);
      setFullName(lookupName);
      setStep('form');
    }
    setChecking(false);
  }, [lookupEmail, lookupPhone, lookupName]);

  const handleSave = useCallback(async () => {
    if (!fullName.trim()) { setFormError('Full name is required.'); return; }
    if (!email.trim()) { setFormError('Email is required.'); return; }
    setFormError('');
    setSaving(true);
    await new Promise(r => setTimeout(r, 600));

    const profile: EmployeeProfile = {
      id: `FRG-${Date.now()}`,
      homebaseId: hbMatch?.id || '',
      fullName: fullName.trim(),
      preferredName: preferredName.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim(),
      role: role || (hbMatch?.role ?? ''),
      status: hbMatch ? 'Active' : 'Needs Homebase Review',
      vessel: vessel || (hbMatch?.vessel ?? ''),
      certs: certs.trim(),
      ecName: ecName.trim(),
      ecPhone: ecPhone.trim(),
      photoUrl: '',
      availability: availability.trim(),
      startDate: startDate || (hbMatch?.startDate ?? ''),
      lastSync: hbMatch ? new Date().toISOString() : '',
      completion,
    };

    const existing = loadProfiles();
    existing.push(profile);
    saveProfiles(existing);
    setSaving(false);
    setStep('success');
  }, [fullName, preferredName, email, phone, role, vessel, ecName, ecPhone, certs, availability, startDate, hbMatch, completion]);

  /* ── SUCCESS ── */
  if (step === 'success') {
    return (
      <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center" style={{ background: '#F4FBFF' }}>
        <MatrixRain />
        <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
          className="relative z-10 flex flex-col items-center px-8 text-center">
          <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
            className="flex h-20 w-20 items-center justify-center rounded-full mb-5" style={{ background: `${A}15`, border: `2px solid ${A}40` }}>
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke={A} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12"/>
            </svg>
          </motion.div>
          <h2 className="text-lg font-black uppercase tracking-widest mb-2" style={{ color: A }}>Profile Created</h2>
          <p className="text-sm text-white/50 mb-1">{fullName}</p>
          {hbMatch ? (
            <p className="text-xs text-white/30">Linked to Homebase ID: {hbMatch.id}</p>
          ) : (
            <div className="mt-2 rounded-lg px-3 py-1.5" style={{ background: '#f59e0b18', border: '1px solid #f59e0b30' }}>
              <p className="text-[11px] text-amber-400 font-semibold">Status: Needs Homebase Review</p>
              <p className="text-[10px] text-amber-400/60 mt-0.5">Manager will be notified to approve this profile.</p>
            </div>
          )}
          <button onClick={onDone} className="mt-8 px-8 py-3 rounded-xl text-xs font-bold uppercase tracking-[0.2em] transition-all active:scale-95"
            style={{ background: `linear-gradient(180deg, #00A8C6 0%, #0098B8 100%)`, color: '#ffffff', border: `1px solid ${A}60` }}>
            Continue
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[90] flex flex-col overflow-auto" style={{ background: '#F4FBFF' }}>
      <MatrixRain />
      <div className="pointer-events-none absolute z-[1]"
        style={{ top: 12, left: 12, right: 12, bottom: 12, borderRadius: 20, border: `1px solid ${A}18`, boxShadow: `inset 0 0 60px ${A}03` }} />

      <div className="relative z-10 flex flex-1 flex-col items-center px-5">
        {/* Header */}
        <div className="w-full flex items-center justify-between pt-5 mb-4" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
          <button onClick={step === 'form' && !hbMatch && !noMatch ? () => setStep('lookup') : onBack}
            className="flex items-center gap-1.5 text-xs transition-colors" style={{ color: `${A}70` }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="15 18 9 12 15 6"/></svg>
            Back
          </button>
          <div className="flex items-center gap-2">
            <img src={FROGO_LOGO} alt="Frogo" className="h-7 w-7 rounded-full" style={{ filter: `drop-shadow(0 0 8px ${A}20)` }} />
            <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: `${A}60` }}>Frogo<span className="text-[8px] align-super text-white/20">OS</span></span>
          </div>
        </div>

        {/* Title */}
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="text-center mb-5">
          <h1 className="text-lg font-black uppercase tracking-[0.12em]" style={{ fontFamily: 'monospace', color: A }}>
            {step === 'lookup' ? 'Create Employee Profile' : 'Complete Your Profile'}
          </h1>
          <p className="mt-1 text-xs text-white/35">
            {step === 'lookup' ? 'We\'ll check Homebase first to avoid duplicates.' : hbMatch ? `Linked to Homebase: ${hbMatch.id}` : 'New employee \u2014 Needs Homebase Review'}
          </p>
        </motion.div>

        <div className="w-full max-w-md pb-12">
          <AnimatePresence mode="wait">
            {/* ── STEP 1: Homebase Lookup ── */}
            {step === 'lookup' && (
              <motion.div key="lookup" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} className="space-y-4">
                <div className="rounded-2xl p-4" style={{ background: `${A}06`, border: `1px solid ${A}15` }}>
                  <div className="flex items-center gap-2 mb-3">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={A} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                    <span className="text-xs font-bold uppercase tracking-wider" style={{ color: `${A}80` }}>Homebase Roster Check</span>
                  </div>
                  <p className="text-[11px] text-white/35 mb-4">Enter your details. We'll match against the Homebase employee roster before creating a profile.</p>
                  <div className="space-y-3">
                    <Field label="Email Address" value={lookupEmail} onChange={v => { setLookupEmail(v); setFormError(''); }} placeholder="your@email.com" type="email" required />
                    <Field label="Phone Number" value={lookupPhone} onChange={setLookupPhone} placeholder="808-555-1234" type="tel" />
                    <Field label="Full Name" value={lookupName} onChange={setLookupName} placeholder="First Last" />
                  </div>
                </div>

                <AnimatePresence>
                  {formError && (
                    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                      className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-950/40 px-3.5 py-2.5">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
                      <p className="text-xs text-red-300">{formError}</p>
                    </motion.div>
                  )}
                </AnimatePresence>

                <button onClick={handleLookup} disabled={checking || (!lookupEmail.trim() && !lookupPhone.trim() && !lookupName.trim())}
                  className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl text-[13px] font-bold uppercase tracking-[0.2em] transition-all active:scale-[0.97] disabled:opacity-40"
                  style={{ background: `linear-gradient(180deg, #00A8C6, #0098B8)`, color: '#ffffff', border: `1px solid ${A}50`, boxShadow: `0 4px 24px ${A}30` }}>
                  {checking ? (
                    <svg className="animate-spin" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                  ) : (
                    <><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg><span>Check Homebase</span></>
                  )}
                </button>
              </motion.div>
            )}

            {/* ── STEP 2: Profile Form ── */}
            {step === 'form' && (
              <motion.div key="form" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
                {/* Status badge */}
                {hbMatch ? (
                  <div className="flex items-center gap-2 rounded-xl px-3.5 py-2.5" style={{ background: '#22c55e12', border: '1px solid #22c55e30' }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
                    <p className="text-xs text-emerald-400 font-semibold">Found in Homebase — {hbMatch.name} ({hbMatch.role})</p>
                  </div>
                ) : noMatch ? (
                  <div className="flex items-center gap-2 rounded-xl px-3.5 py-2.5" style={{ background: '#f59e0b12', border: '1px solid #f59e0b30' }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2.5" strokeLinecap="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    <p className="text-xs text-amber-400 font-semibold">Not found in Homebase — Will need manager review</p>
                  </div>
                ) : null}

                {/* Completion bar */}
                <div className="rounded-xl p-3" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-2">Profile Completion</p>
                  <CompletionBar pct={completion} />
                </div>

                {/* Personal Info */}
                <div className="rounded-2xl p-4 space-y-3" style={{ background: `${A}04`, border: `1px solid ${A}12` }}>
                  <p className="text-[11px] font-bold uppercase tracking-widest mb-1" style={{ color: `${A}60` }}>Personal Information</p>
                  <Field label="Full Name" value={fullName} onChange={setFullName} placeholder="First Last" required />
                  <Field label="Preferred Name" value={preferredName} onChange={setPreferredName} placeholder="Nickname or preferred name" />
                  <Field label="Email" value={email} onChange={setEmail} placeholder="your@email.com" type="email" required />
                  <Field label="Phone" value={phone} onChange={setPhone} placeholder="808-555-1234" type="tel" required />
                </div>

                {/* Role & Assignment */}
                <div className="rounded-2xl p-4 space-y-3" style={{ background: `${A}04`, border: `1px solid ${A}12` }}>
                  <p className="text-[11px] font-bold uppercase tracking-widest mb-1" style={{ color: `${A}60` }}>Role & Assignment</p>
                  <SelectField label="Role / Position" value={role} onChange={setRole} required options={[
                    { v: 'Crew', l: 'Crew' }, { v: 'DC Crew', l: 'DC Crew' }, { v: 'Captain', l: 'Captain' },
                    { v: 'Head Captain', l: 'Head Captain' }, { v: 'Marine Ops', l: 'Marine Ops' }, { v: 'Manager', l: 'Manager' },
                  ]} />
                  <SelectField label="Vessel Assignment" value={vessel} onChange={setVessel} options={[
                    { v: 'Calypso', l: 'Calypso' }, { v: 'Quicksilver', l: 'Quicksilver' }, { v: 'Malolo', l: 'Malolo' },
                    { v: 'All Vessels', l: 'All Vessels' }, { v: 'Unassigned', l: 'Unassigned' },
                  ]} />
                  <Field label="Start Date" value={startDate} onChange={setStartDate} type="date" />
                </div>

                {/* Emergency & Certs */}
                <div className="rounded-2xl p-4 space-y-3" style={{ background: `${A}04`, border: `1px solid ${A}12` }}>
                  <p className="text-[11px] font-bold uppercase tracking-widest mb-1" style={{ color: `${A}60` }}>Emergency & Certifications</p>
                  <Field label="Emergency Contact Name" value={ecName} onChange={setEcName} placeholder="Contact name" />
                  <Field label="Emergency Contact Phone" value={ecPhone} onChange={setEcPhone} placeholder="808-555-0000" type="tel" />
                  <Field label="Certifications" value={certs} onChange={setCerts} placeholder="CPR, First Aid, USCG, PADI..." multiline />
                </div>

                {/* Availability */}
                <div className="rounded-2xl p-4 space-y-3" style={{ background: `${A}04`, border: `1px solid ${A}12` }}>
                  <p className="text-[11px] font-bold uppercase tracking-widest mb-1" style={{ color: `${A}60` }}>Availability</p>
                  <Field label="Availability Notes" value={availability} onChange={setAvailability} placeholder="Available Mon-Fri, weekends flexible..." multiline />
                </div>

                {/* Error */}
                <AnimatePresence>
                  {formError && (
                    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                      className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-950/40 px-3.5 py-2.5">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
                      <p className="text-xs text-red-300">{formError}</p>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Save button */}
                <button onClick={handleSave} disabled={saving}
                  className="flex h-[54px] w-full items-center justify-center gap-2.5 rounded-xl text-[13px] font-bold uppercase tracking-[0.2em] transition-all active:scale-[0.97] disabled:opacity-50"
                  style={{ background: `linear-gradient(180deg, #00A8C6, #0098B8)`, color: '#ffffff', border: `1px solid ${A}50`, boxShadow: `0 4px 24px ${A}30` }}>
                  {saving ? (
                    <svg className="animate-spin" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                  ) : (
                    <><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg><span>Save Profile</span></>
                  )}
                </button>

                <div className="h-8" />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
