import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MatrixRain } from './MatrixRain';
import { ContainedMatrixBubbles } from './ContainedMatrixBubbles';
import { syncBoatLogLibraryOnLogin } from '@/lib/boatLogLibrarySync';

const FROGO_LOGO =
  'https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg';

/* ── Crew user database ── */
interface CrewUser {
  name: string;
  role: string;
  email: string;
  phone: string;
}

const CREW_USERS: CrewUser[] = [
  { name:'Sebastian Abarzua', role:'Crew', email:'sebastianabarzua@gmail.com', phone:'808-634-8656' },
  { name:'Mary (Dede) Adsit', role:'Crew', email:'ddadsit@gmail.com', phone:'808-778-9474' },
  { name:'Darius Baier', role:'Crew', email:'dariusbaier@gmail.com', phone:'510-517-3794' },
  { name:'Irene Ballestero', role:'Crew', email:'ireneballesteromartinez@gmail.com', phone:'530-854-0080' },
  { name:'Guido Barboni', role:'Crew', email:'guidobarboni@hotmail.com', phone:'808-633-3311' },
  { name:'John Thomas Beacham', role:'Crew', email:'tbeacham01@gmail.com', phone:'973-255-0166' },
  { name:'Jeffrey Brown', role:'Crew', email:'jeffreynbrown808@gmail.com', phone:'808-772-6445' },
  { name:'Christian Bursell', role:'Crew', email:'christainbursell@aol.com', phone:'775-453-3624' },
  { name:'Edgar Correa', role:'Crew', email:'edgarcorrea1@hotmail.com', phone:'808-303-5728' },
  { name:'Gabriel DiBiase-DeMoreta', role:'Crew', email:'gdibidemo@gmail.com', phone:'808-269-8872' },
  { name:'Silvia Gerevini', role:'Crew', email:'silvia.gerevini2@gmail.com', phone:'808-385-3417' },
  { name:'Boz Goren', role:'Crew', email:'boznyc@gmail.com', phone:'808-205-0299' },
  { name:'Cliff Johnson', role:'Crew', email:'cliff8076@gmail.com', phone:'815-440-6331' },
  { name:'John Lastra', role:'Crew', email:'jplastra224@gmail.com', phone:'619-997-8821' },
  { name:'Ashley McQuinn', role:'Crew', email:'ashleymcquinn01@icloud.com', phone:'602-206-6151' },
  { name:'Erica Moore', role:'Crew', email:'ericabrooke1998@gmail.com', phone:'336-587-3599' },
  { name:'Raymond (Alex) Nodal', role:'Crew', email:'alexandernodal@outlook.com', phone:'626-975-9512' },
  { name:'Stacy Pang', role:'DC Crew', email:'healani2@msn.com', phone:'808-264-5132' },
  { name:'Rocio Piccardo Michel', role:'Crew', email:'rociopiccardo@gmail.com', phone:'305-776-1732' },
  { name:'Noelani Poepoe', role:'Crew', email:'noelanipoepoe@gmail.com', phone:'808-633-6312' },
  { name:'Myron Purdy', role:'DC Crew', email:'porkgrinds19@gmail.com', phone:'808-870-3976' },
  { name:'Meredith Rider', role:'DC Crew', email:'mrider1147@gmail.com', phone:'808-495-5561' },
  { name:'Devin Rivera Rodrigues', role:'DC Crew', email:'devinrivera171@gmail.com', phone:'808-446-2773' },
  { name:'David Shepherd', role:'Crew', email:'dshepherd78@hotmail.com', phone:'813-789-6855' },
  { name:'Gillian Stracey', role:'Crew', email:'druzisky.gillian@gmail.com', phone:'208-830-1819' },
  { name:'Brannon Valdez', role:'Crew', email:'brannonnkvaldez@gmail.com', phone:'808-633-3120' },
  { name:'Violeta Valenzuela', role:'Crew', email:'violevalen02@gmail.com', phone:'907-600-9905' },
  { name:'Kyle Varney', role:'Crew', email:'kylevarney7@icloud.com', phone:'808-283-5816' },
  { name:'Corinne Von Erbsen', role:'Crew', email:'corinnevon@yahoo.com', phone:'808-280-8091' },
  { name:'Adam Bishop', role:'Captain', email:'abishophi@gmail.com', phone:'808-927-9403' },
  { name:'Steve Ellingson', role:'Captain', email:'scbastv@gmail.com', phone:'218-280-8423' },
  { name:'Chad Leonillo', role:'Captain', email:'chadonlanai@hotmail.com', phone:'808-559-6175' },
  { name:'Hemore Letoureau', role:'Captain (Malolo)', email:'henore22@yahoo.com', phone:'808-359-1811' },
  { name:'Nat Padgett', role:'Head Captain (Calypso)', email:'tutu96793@yahoo.com', phone:'808-264-0541' },
  { name:'Carlos Popata', role:'Captain', email:'cpopata@hotmail.com', phone:'808-269-9896' },
  { name:'Joe Silva', role:'Captain', email:'j034s17va@yahoo.com', phone:'808-342-2880' },
  { name:'Michael Worrell', role:'Marine Ops / All Vessels', email:'bossfrogoperations@gmail.com', phone:'808-269-9606' },
  { name:'Phil Kasper', role:'Captain', email:'philkasper1@gmail.com', phone:'808-264-2450' },
];

function getPassword(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : digits.padStart(4, '0');
}

const BIO_KEY = 'calypso-bio-email';
const REMEMBER_KEY = 'calypso-remember-email';

function canUseBiometric(): boolean {
  return !!(window as any).PublicKeyCredential;
}

function SuccessSplash({ name, onDone }: { name: string; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 2200);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center" style={{ background: '#F4FBFF' }}>
      <MatrixRain />
      <div className="relative z-10 flex flex-col items-center">
        <motion.img src={FROGO_LOGO} alt="Frogo" className="rounded-full"
          style={{ width: 120, height: 120, objectFit: 'cover', filter: 'drop-shadow(0 0 40px rgba(0,168,198,0.25))' }}
          initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }} />
        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4, duration: 0.6 }} className="mt-6 text-center">
          <p className="text-xl italic" style={{ fontFamily: "Georgia, serif", color: '#00A8C6', textShadow: '0 0 20px rgba(0,168,198,0.3)' }}>
            Aloha, welcome back.
          </p>
          <p className="mt-2 text-sm text-white/50">{name}</p>
        </motion.div>
      </div>
    </motion.div>
  );
}

/* ── Main component ── */
export function SecureLogin({ onSuccess, onCreateProfile, onBack }: {
  onSuccess: (name: string, role: string) => void;
  onCreateProfile: () => void;
  onBack: () => void;
}) {
  const [email, setEmail] = useState(() => localStorage.getItem(REMEMBER_KEY) || '');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [rememberMe, setRememberMe] = useState(() => !!localStorage.getItem(REMEMBER_KEY));
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [successName, setSuccessName] = useState('');
  const [successRole, setSuccessRole] = useState('');
  const [showForgot, setShowForgot] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMsg, setForgotMsg] = useState('');
  const [bioPossible, setBioPossible] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const pwRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const storedEmail = localStorage.getItem(BIO_KEY);
    if (storedEmail && canUseBiometric()) setBioPossible(true);
  }, []);

  const attempt = useCallback((em: string, pw: string) => {
    const normalized = em.trim().toLowerCase();
    const user = CREW_USERS.find(u => u.email.toLowerCase() === normalized);
    if (!user) return null;
    const correctPw = getPassword(user.phone);
    if (pw !== correctPw) return null;
    return user;
  }, []);

  const handleSubmit = useCallback(async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError('');
    if (!email.trim()) { setError('Please enter your email address.'); emailRef.current?.focus(); return; }
    if (!password) { setError('Please enter your password.'); pwRef.current?.focus(); return; }

    setLoading(true);
    await new Promise(r => setTimeout(r, 600));

    const user = attempt(email, password);
    if (!user) { setError('Invalid email or password. Please try again.'); setLoading(false); return; }

    if (rememberMe) localStorage.setItem(REMEMBER_KEY, email.trim().toLowerCase());
    else localStorage.removeItem(REMEMBER_KEY);
    localStorage.setItem(BIO_KEY, email.trim().toLowerCase());
    sessionStorage.setItem('calypso-crew', JSON.stringify({ name: user.name, role: user.role }));

    setSuccessName(user.name);
    setSuccessRole(user.role);
    setShowSuccess(true);
    setLoading(false);
  }, [email, password, rememberMe, attempt]);

  const handleBiometric = useCallback(async () => {
    const storedEmail = localStorage.getItem(BIO_KEY);
    if (!storedEmail) return;
    try {
      if ((window as any).PublicKeyCredential) {
        const user = CREW_USERS.find(u => u.email.toLowerCase() === storedEmail.toLowerCase());
        if (user) {
          sessionStorage.setItem('calypso-crew', JSON.stringify({ name: user.name, role: user.role }));
          setSuccessName(user.name);
          setSuccessRole(user.role);
          setShowSuccess(true);
        }
      }
    } catch { setError('Biometric login failed. Please use email and password.'); }
  }, []);

  const handleForgot = useCallback(() => {
    if (!forgotEmail.trim()) { setForgotMsg('Please enter your email.'); return; }
    const user = CREW_USERS.find(u => u.email.toLowerCase() === forgotEmail.trim().toLowerCase());
    if (!user) { setForgotMsg('Email not found. Contact management.'); return; }
    const hint = getPassword(user.phone);
    setForgotMsg(`Hint: Your password is the last 4 digits of your phone number (${hint.slice(0, 2)}**).`);
  }, [forgotEmail]);

  const handleSuccessDone = useCallback(() => {
    void syncBoatLogLibraryOnLogin();
    onSuccess(successName, successRole);
  }, [onSuccess, successName, successRole]);

  return (
    <>
      <AnimatePresence>
        {showSuccess && <SuccessSplash name={successName} onDone={handleSuccessDone} />}
      </AnimatePresence>

      <div className="fixed inset-0 flex flex-col overflow-auto" style={{ background: '#F4FBFF' }}>
        <MatrixRain />
        <div className="pointer-events-none absolute z-[1]"
          style={{ top: 12, left: 12, right: 12, bottom: 12, borderRadius: 20,
            border: '1px solid rgba(0,168,198,0.18)', boxShadow: 'inset 0 0 60px rgba(0,168,198,0.03)' }} />
        <ContainedMatrixBubbles />

        <div className="relative z-10 flex flex-1 flex-col items-center px-6">
          {/* Back button */}
          <button onClick={onBack}
            className="absolute top-5 left-5 z-20 flex items-center gap-1.5 text-xs text-[#00A8C6]/60 hover:text-[#00A8C6] transition-colors">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6"/>
            </svg>
            Back
          </button>

          {/* Spacer top */}
          <div style={{ height: 'max(env(safe-area-inset-top, 0px), 14px)' }} />

          {/* Logo */}
          <motion.div initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
            className="relative mt-10 mb-4 flex items-center justify-center">
            <div className="absolute inset-0"
              style={{ borderRadius: '50%', background: 'radial-gradient(circle,rgba(0,168,198,0.12) 0%,transparent 60%)', transform: 'scale(1.4)' }} />
            <img src={FROGO_LOGO} alt="Frogo AI" className="relative z-[1] rounded-full"
              style={{ width: 100, height: 100, objectFit: 'cover', filter: 'drop-shadow(0 0 36px rgba(0,168,198,0.15))' }} draggable={false} />
          </motion.div>

          {/* Title */}
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2, duration: 0.6 }} className="text-center mb-6">
            <h1 className="text-xl font-black uppercase tracking-[0.15em]"
              style={{ fontFamily: 'monospace', color: '#00A8C6', textShadow: '0 0 24px rgba(0,168,198,0.2)' }}>
              Secure Login
            </h1>
            <p className="mt-1.5 text-xs text-white/40">Welcome back. Please sign in to continue.</p>
          </motion.div>

          {/* Form card */}
          <motion.form initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.35, duration: 0.6 }} onSubmit={handleSubmit}
            className="w-full max-w-sm space-y-4">
            {/* Email */}
            <div>
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.2em] text-[#00A8C6]/60">
                Email Address
              </label>
              <div className="flex items-center gap-2.5 rounded-xl border border-[#00A8C6]/20 bg-white/80 px-3.5 py-3 backdrop-blur-sm focus-within:border-[#00A8C6]/50 transition-colors">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#00A8C6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="opacity-40 shrink-0">
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>
                </svg>
                <input ref={emailRef} type="email" value={email} onChange={e => { setEmail(e.target.value); setError(''); }}
                  placeholder="crew@example.com" autoComplete="email"
                  className="flex-1 bg-transparent text-sm text-white/90 placeholder-white/20 outline-none" />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.2em] text-[#00A8C6]/60">
                Password
              </label>
              <div className="flex items-center gap-2.5 rounded-xl border border-[#00A8C6]/20 bg-white/80 px-3.5 py-3 backdrop-blur-sm focus-within:border-[#00A8C6]/50 transition-colors">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#00A8C6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="opacity-40 shrink-0">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                </svg>
                <input ref={pwRef} type={showPw ? 'text' : 'password'} value={password}
                  onChange={e => { setPassword(e.target.value); setError(''); }}
                  placeholder="Enter password" autoComplete="current-password"
                  className="flex-1 bg-transparent text-sm text-white/90 placeholder-white/20 outline-none" />
                <button type="button" onClick={() => setShowPw(!showPw)}
                  className="text-[#00A8C6]/40 hover:text-[#00A8C6]/80 transition-colors shrink-0" tabIndex={-1}>
                  {showPw ? (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
                      <line x1="1" y1="1" x2="23" y2="23"/>
                    </svg>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
                    </svg>
                  )}
                </button>
              </div>
            </div>

            {/* Remember me + Forgot password */}
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 cursor-pointer group">
                <div className={`flex h-4.5 w-4.5 items-center justify-center rounded border transition-all duration-150
                  ${rememberMe
                    ? 'border-[#00A8C6]/60 bg-[#00A8C6]/15'
                    : 'border-white/20 bg-transparent group-hover:border-white/35'}`}
                  style={{ width: 18, height: 18 }}>
                  {rememberMe && (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#00A8C6" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  )}
                </div>
                <input type="checkbox" checked={rememberMe} onChange={e => setRememberMe(e.target.checked)} className="sr-only" />
                <span className="text-xs text-white/40 group-hover:text-white/60 transition-colors select-none">Remember Me</span>
              </label>
              <button type="button" onClick={() => { setShowForgot(true); setForgotEmail(email); setForgotMsg(''); }}
                className="text-xs text-[#00A8C6]/50 hover:text-[#00A8C6] transition-colors">
                Forgot Password?
              </button>
            </div>

            {/* Error */}
            <AnimatePresence>
              {error && (
                <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
                  className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-950/40 px-3.5 py-2.5 backdrop-blur-sm">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                    <circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>
                  </svg>
                  <p className="text-xs text-red-300">{error}</p>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Sign In button */}
            <button type="submit" disabled={loading}
              className="flex h-[54px] w-full items-center justify-center gap-3 rounded-xl text-[13px] font-bold uppercase tracking-[0.22em] transition-all duration-150 active:scale-[0.97] disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ background: 'linear-gradient(180deg, #00A8C6 0%, #0098B8 100%)', color: '#ffffff',
                boxShadow: '0 4px 24px rgba(0,168,198,0.3), inset 0 1px 0 rgba(255,255,255,0.12)',
                border: '1px solid rgba(0,168,198,0.5)' }}>
              {loading ? (
                <svg className="animate-spin" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                  <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
                </svg>
              ) : (
                <>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/>
                  </svg>
                  <span>Sign In</span>
                </>
              )}
            </button>

            {/* Biometric login */}
            {bioPossible && (
              <button type="button" onClick={handleBiometric}
                className="flex h-[48px] w-full items-center justify-center gap-2.5 rounded-xl text-[12px] font-semibold uppercase tracking-[0.18em] transition-all duration-150 active:scale-[0.97]"
                style={{ background: 'rgba(0,168,198,0.04)', color: '#00A8C6', border: '1.5px solid rgba(0,168,198,0.2)',
                  boxShadow: '0 0 12px rgba(0,168,198,0.04)' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 10a2 2 0 1 0 0 4"/><path d="M7.5 7.5A7.5 7.5 0 0 1 19.5 12"/><path d="M4.5 12A7.5 7.5 0 0 1 7.5 7.5"/>
                  <path d="M16.5 16.5A7.5 7.5 0 0 1 4.5 12"/><path d="M19.5 12a7.5 7.5 0 0 1-3 4.5"/>
                  <path d="M2 12a10 10 0 0 1 4-6"/><path d="M22 12a10 10 0 0 1-4 6"/><path d="M12 2a10 10 0 0 1 8 6"/>
                  <path d="M12 22a10 10 0 0 1-8-6"/>
                </svg>
                Sign in with Face ID
              </button>
            )}

            {/* Create new profile link */}
            <div className="pt-2 text-center">
              <button type="button" onClick={onCreateProfile}
                className="text-xs text-[#00A8C6]/45 hover:text-[#00A8C6]/80 transition-colors underline underline-offset-4 decoration-[#00A8C6]/20 hover:decoration-[#00A8C6]/50">
                Create a New Profile
              </button>
            </div>
          </motion.form>

          {/* Bottom spacer */}
          <div style={{ height: 'max(env(safe-area-inset-bottom, 28px), 28px)' }} />
        </div>
      </div>

      {/* Forgot Password modal */}
      <AnimatePresence>
        {showForgot && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" style={{ background: 'rgba(0,0,0,0.7)' }}
            onClick={() => setShowForgot(false)}>
            <motion.div initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }}
              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
              className="w-full max-w-sm rounded-t-2xl sm:rounded-2xl border border-[#00A8C6]/20 bg-[#0a0a0a]/95 p-6 shadow-2xl backdrop-blur-xl"
              onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-[#00A8C6]">Forgot Password</h3>
                <button onClick={() => setShowForgot(false)} className="text-white/30 hover:text-white/60 transition-colors p-1">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                  </svg>
                </button>
              </div>
              <p className="text-xs text-white/40 mb-4">Enter your crew email to recover your password.</p>
              <div className="flex items-center gap-2.5 rounded-xl border border-[#00A8C6]/20 bg-white/80 px-3.5 py-3 mb-3 focus-within:border-[#00A8C6]/50 transition-colors">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#00A8C6" strokeWidth="1.8" strokeLinecap="round" className="opacity-40 shrink-0">
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>
                </svg>
                <input type="email" value={forgotEmail} onChange={e => { setForgotEmail(e.target.value); setForgotMsg(''); }}
                  placeholder="your@email.com" className="flex-1 bg-transparent text-sm text-white/90 placeholder-white/20 outline-none" />
              </div>
              <AnimatePresence>
                {forgotMsg && (
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                    className={`text-xs mb-3 px-1 ${forgotMsg.startsWith('Hint') ? 'text-[#00A8C6]/80' : 'text-red-400'}`}>
                    {forgotMsg}
                  </motion.p>
                )}
              </AnimatePresence>
              <button onClick={handleForgot}
                className="w-full h-[44px] rounded-xl text-xs font-bold uppercase tracking-[0.18em] transition-all active:scale-[0.97]"
                style={{ background: 'linear-gradient(180deg, #00A8C6 0%, #0098B8 100%)', color: '#ffffff',
                  border: '1px solid rgba(0,168,198,0.5)' }}>
                Recover Password
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
