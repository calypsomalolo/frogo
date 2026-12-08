import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { MatrixRain } from './MatrixRain';
import { ContainedMatrixBubbles } from './ContainedMatrixBubbles';
import { ShareAppModal } from './ShareAppModal';
import { FrogoStartupAnimation } from './FrogoStartupAnimation';

const FROGO_LOGO =
  'https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg';

/* ── Icons ──────────────────────────────────────────── */
function UserIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}

function PlusCircleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="16" />
      <line x1="8" y1="12" x2="16" y2="12" />
    </svg>
  );
}

function ArrowRightIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </svg>
  );
}

/* ── Animation variants ─────────────────────────────── */
const fadeScale = {
  hidden: { opacity: 0, scale: 0.85 },
  visible: { opacity: 1, scale: 1, transition: { duration: 1, ease: [0.22, 1, 0.36, 1] } },
};

const fadeUp = (delay: number) => ({
  hidden: { opacity: 0, y: 18 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] } },
});

const slideUp = (delay: number) => ({
  hidden: { opacity: 0, y: 28 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] } },
});

/* ── Props ──────────────────────────────────────────── */
interface WelcomeScreenProps {
  /** Called when the user taps "Enter Now" (dev mode) */
  onEnterNow?: () => void;
  /** Called when the user taps "Sign In" (production mode) */
  onSignIn?: () => void;
  /** Called when the user taps "Create a Profile" (production mode) */
  onCreateProfile?: () => void;
  /** Legacy prop — shows a "Continue as Guest" link in production mode */
  onContinueAsGuest?: () => void;
  /** Whether the app is in development mode — controls which buttons to show */
  devMode?: boolean;
}

/* ── Component ──────────────────────────────────────── */
export function WelcomeScreen({
  onEnterNow,
  onSignIn,
  onCreateProfile,
  onContinueAsGuest,
  devMode = false,
}: WelcomeScreenProps) {
  const [ready, setReady] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [animationComplete, setAnimationComplete] = useState(() => {
    try {
      return sessionStorage.getItem('frogo-welcome-anim-played') === 'true';
    } catch {
      return false;
    }
  });
  useEffect(() => { setReady(true); }, []);

  const handleAnimationComplete = () => {
    setAnimationComplete(true);
    try {
      sessionStorage.setItem('frogo-welcome-anim-played', 'true');
    } catch {
      /* noop */
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col overflow-hidden" style={{ background: '#000000', colorScheme: 'dark' }}>
      {/* Matrix rain */}
      <MatrixRain />

      {/* Rounded neon border card */}
      <div
        className="pointer-events-none absolute z-[1]"
        style={{
          top: 12,
          left: 12,
          right: 12,
          bottom: 12,
          borderRadius: 20,
          border: '1px solid rgba(0,168,198,0.25)',
          boxShadow: 'inset 0 0 60px rgba(0,168,198,0.06)',
        }}
      />

      {/* Floating green bubbles */}
      <ContainedMatrixBubbles />

      {/* ── Main content fills viewport ── */}
      <div className="relative z-10 flex flex-1 flex-col items-center px-8">

        {/* ─── LOGO ─── */}
        <motion.div
          variants={fadeScale}
          initial="hidden"
          animate={ready ? 'visible' : 'hidden'}
          className="flex items-center justify-center"
          style={{ flex: '1 1 0%', maxHeight: '50vh', paddingTop: '5vh' }}
        >
          {!animationComplete ? (
            <FrogoStartupAnimation
              logoUrl={FROGO_LOGO}
              color="#00A8C6"
              onComplete={handleAnimationComplete}
            />
          ) : (
            <div className="relative">
              <div
                className="absolute inset-0"
                style={{
                  borderRadius: '50%',
                  background: 'radial-gradient(circle, rgba(0,168,198,0.15) 0%, transparent 55%)',
                  transform: 'scale(1.35)',
                }}
              />
              <img
                src={FROGO_LOGO}
                alt="Frogo AI"
                className="relative z-[1] rounded-full"
                style={{
                  width: 'min(84vw, 360px)',
                  height: 'min(84vw, 360px)',
                  objectFit: 'cover',
                  filter: 'drop-shadow(0 0 50px rgba(0,168,198,0.35))',
                }}
                draggable={false}
              />
            </div>
          )}
        </motion.div>

        {animationComplete && (
          <>
            {/* ─── TEXT BLOCK ─── */}
            <motion.div
              variants={fadeUp(0.2)}
              initial="hidden"
              animate="visible"
              className="flex flex-col items-center"
            >
              {/* Aloha, I'm */}
              <div className="flex items-center gap-2.5">
                <span
                  className="block h-px w-10"
                  style={{ background: 'linear-gradient(90deg, transparent, rgba(0,168,198,0.45))' }}
                />
                <span
                  className="text-[26px] italic"
                  style={{
                    fontFamily: "Georgia, 'Times New Roman', serif",
                    color: '#00A8C6',
                    textShadow: '0 0 18px rgba(0,168,198,0.5)',
                  }}
                >
                  Aloha, I&apos;m
                </span>
                <span
                  className="block h-px w-10"
                  style={{ background: 'linear-gradient(270deg, transparent, rgba(0,168,198,0.45))' }}
                />
              </div>

              {/* FROGO */}
              <h1
                className="font-black uppercase leading-none"
                style={{
                  fontFamily: 'monospace',
                  fontSize: 'clamp(56px, 18vw, 88px)',
                  color: '#00A8C6',
                  letterSpacing: '0.06em',
                  textShadow: '0 0 30px rgba(0,168,198,0.45), 0 0 80px rgba(0,168,198,0.18)',
                  marginTop: -2,
                }}
              >
                FROG<span className="text-[60%] align-top">os</span>
              </h1>

              {/* Subtitle */}
              <div className="mt-1 flex items-center gap-2.5">
                <span style={{ color: '#00A8C6', fontSize: 9, opacity: 0.7 }}>✦</span>
                <p
                  className="text-[11px] font-bold uppercase tracking-[0.3em]"
                  style={{ color: '#00A8C6', opacity: 0.85 }}
                >
                  Your FROGos Virtual Assistant
                </p>
                <span style={{ color: '#00A8C6', fontSize: 9, opacity: 0.7 }}>✦</span>
              </div>
            </motion.div>

            {/* ─── BUTTONS ─── */}
            <motion.div
              variants={slideUp(0.35)}
              initial="hidden"
              animate="visible"
              className="w-full max-w-sm space-y-3"
              style={{ marginTop: 'clamp(24px, 5vh, 40px)', paddingBottom: 'max(env(safe-area-inset-bottom, 24px), 24px)' }}
            >
              {devMode ? (
                /* ─── DEVELOPMENT MODE: Enter + Share buttons ─── */
                <>
                  <button
                    onClick={onEnterNow}
                    className="flex h-[60px] w-full items-center justify-center gap-3 rounded-2xl text-[15px] font-bold uppercase tracking-[0.22em] transition-transform duration-150 active:scale-[0.97]"
                    style={{
                      background: 'linear-gradient(180deg, #00A8C6 0%, #0098B8 100%)',
                      color: '#ffffff',
                      boxShadow: '0 6px 32px rgba(0,168,198,0.35), inset 0 1px 0 rgba(255,255,255,0.15)',
                      border: '1px solid rgba(0,168,198,0.5)',
                    }}
                  >
                    <ArrowRightIcon />
                    <span>Enter Now</span>
                  </button>
                  <button
                    onClick={() => setShareOpen(true)}
                    className="flex h-[48px] w-full items-center justify-center gap-2.5 rounded-2xl text-[13px] font-bold uppercase tracking-[0.18em] transition-transform duration-150 active:scale-[0.97]"
                    style={{
                      background: 'rgba(0,168,198,0.06)',
                      color: '#00A8C6',
                      border: '1.5px solid rgba(0,168,198,0.25)',
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                    </svg>
                    <span>Share App</span>
                  </button>
                </>
              ) : (
                /* ─── PRODUCTION MODE: Sign In / Create Profile (preserved) ─── */
                <>
                  <button
                    onClick={onSignIn}
                    className="flex h-[56px] w-full items-center justify-center gap-3 rounded-xl text-[13px] font-bold uppercase tracking-[0.22em] transition-transform duration-150 active:scale-[0.97]"
                    style={{
                      background: 'linear-gradient(180deg, #00A8C6 0%, #0098B8 100%)',
                      color: '#ffffff',
                      boxShadow: '0 4px 24px rgba(0,168,198,0.3), inset 0 1px 0 rgba(255,255,255,0.12)',
                      border: '1px solid rgba(0,168,198,0.5)',
                    }}
                  >
                    <UserIcon />
                    <span>Sign In</span>
                  </button>

                  <button
                    onClick={onCreateProfile}
                    className="flex h-[56px] w-full items-center justify-center gap-3 rounded-xl text-[13px] font-bold uppercase tracking-[0.22em] transition-transform duration-150 active:scale-[0.97]"
                    style={{
                      background: 'rgba(0,168,198,0.08)',
                      color: '#00A8C6',
                      border: '1.5px solid rgba(0,168,198,0.35)',
                      boxShadow: '0 0 12px rgba(0,168,198,0.1)',
                    }}
                  >
                    <PlusCircleIcon />
                    <span>Create a Profile</span>
                  </button>

                  {onContinueAsGuest && (
                    <button
                      onClick={onContinueAsGuest}
                      className="flex h-[44px] w-full items-center justify-center gap-2 rounded-xl text-[12px] font-semibold uppercase tracking-[0.18em] transition-all duration-150 active:scale-[0.97]"
                      style={{ background: 'transparent', color: 'rgba(0,168,198,0.5)' }}
                    >
                      <ArrowRightIcon />
                      <span>Continue as Guest</span>
                    </button>
                  )}

                  <button
                    onClick={() => setShareOpen(true)}
                    className="flex h-[48px] w-full items-center justify-center gap-2.5 rounded-2xl text-[13px] font-bold uppercase tracking-[0.18em] transition-transform duration-150 active:scale-[0.97]"
                    style={{
                      background: 'rgba(0,168,198,0.06)',
                      color: '#00A8C6',
                      border: '1.5px solid rgba(0,168,198,0.25)',
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                    </svg>
                    <span>Share App</span>
                  </button>
                </>
              )}
            </motion.div>
          </>
        )}
      </div>

      {shareOpen && <ShareAppModal onClose={() => setShareOpen(false)} />}
    </div>
  );
}
