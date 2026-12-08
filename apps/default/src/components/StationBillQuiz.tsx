import { useState, useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { NavigationBar } from '@/components/NavigationBar';

const ROLES = ['2nd Mate', 'Naturalist', 'Lead Swim', 'Galley', 'Bow Help', 'Mid Lifeguard'] as const;
type Role = typeof ROLES[number];

interface StationBill { role: Role; mob: string; fire: string; abandon: string; }

const STATION_BILLS: StationBill[] = [
  { role: '2nd Mate',      mob: 'Life ring, clear swim step, crowd control',  fire: 'Primary fire hose and extinguisher handler',  abandon: "Don PFD's and assist passengers into water" },
  { role: 'Naturalist',    mob: 'Prep O2, AED, and first aid kit',             fire: 'Crowd control for passengers',                abandon: 'Launch life rafts' },
  { role: 'Lead Swim',     mob: 'Don rescue vest, act as rescue swimmer',      fire: 'Secondary hose handler',                      abandon: 'Assist with life rafts' },
  { role: 'Galley',        mob: 'Crowd control',                               fire: 'Direct passengers upwind of fire',             abandon: 'Crowd control and assist' },
  { role: 'Bow Help',      mob: 'Keep lookout on person in water',             fire: 'Standby to drop dampeners',                   abandon: 'Gather communication devices' },
  { role: 'Mid Lifeguard', mob: 'Crowd control',                               fire: "Don PFD's and launch life rafts",              abandon: 'Gather first aid and medical kit' },
];

interface Question {
  id: string; text: string; correctAnswer: string;
  options: string[]; type: 'mob' | 'fire' | 'abandon'; role: Role;
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function buildQuestions(targetRoles: Role[]): Question[] {
  const types: Array<{ key: 'mob' | 'fire' | 'abandon'; label: string }> = [
    { key: 'mob', label: 'Man Overboard (M.O.B.)' },
    { key: 'fire', label: 'Fire' },
    { key: 'abandon', label: 'Abandon Ship' },
  ];
  const questions: Question[] = [];
  for (const role of targetRoles) {
    const bill = STATION_BILLS.find(b => b.role === role)!;
    for (const { key, label } of types) {
      const correct = bill[key];
      const distractors = shuffle(STATION_BILLS.filter(b => b.role !== role).map(b => b[key])).slice(0, 3);
      questions.push({
        id: `${role}-${key}`,
        text: `During a ${label} emergency, what is the ${role}'s duty?`,
        correctAnswer: correct,
        options: shuffle([correct, ...distractors]),
        type: key,
        role,
      });
    }
  }
  return shuffle(questions);
}

const EC = {
  mob:     { bg: 'bg-sky-500/15 border-sky-400/30',     badge: 'bg-sky-500/20 text-sky-300',     icon: '🌊', label: 'M.O.B.' },
  fire:    { bg: 'bg-red-500/15 border-red-400/30',     badge: 'bg-red-500/20 text-red-300',     icon: '🔥', label: 'Fire' },
  abandon: { bg: 'bg-amber-500/15 border-amber-400/30', badge: 'bg-amber-500/20 text-amber-300', icon: '⚓', label: 'Abandon Ship' },
};

interface Answer { questionId: string; selected: string; correct: boolean; }
type Screen = 'role-select' | 'quiz' | 'results';
interface Props { onClose: () => void; }

function ProgressBar({ current, total }: { current: number; total: number }) {
  const pct = total > 0 ? (current / total) * 100 : 0;
  return (
    <div className="w-full rounded-full bg-white/10 h-1.5 overflow-hidden">
      <div className="h-full rounded-full bg-gradient-to-r from-sky-400 to-cyan-300 transition-all duration-500" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function StationBillQuiz({ onClose }: Props) {
  const [screen, setScreen] = useState<Screen>('role-select');
  const [selectedRoles, setSelectedRoles] = useState<Role[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [screen, qIndex]);

  const toggleRole = (role: Role) =>
    setSelectedRoles(prev => prev.includes(role) ? prev.filter(r => r !== role) : [...prev, role]);

  const startQuiz = (roles?: Role[]) => {
    const qs = buildQuestions(roles ?? (selectedRoles.length > 0 ? selectedRoles : [...ROLES]));
    setQuestions(qs); setAnswers([]); setQIndex(0); setChosen(null); setRevealed(false); setScreen('quiz');
  };

  const q = questions[qIndex];
  const colors = q ? EC[q.type] : null;

  const handleChoose = (opt: string) => {
    if (revealed) return;
    setChosen(opt);
    setRevealed(true);
    setAnswers(prev => [...prev, { questionId: q.id, selected: opt, correct: opt === q.correctAnswer }]);
  };

  const handleNext = () => {
    if (qIndex + 1 >= questions.length) { setScreen('results'); }
    else { setQIndex(i => i + 1); setChosen(null); setRevealed(false); }
  };

  const score = answers.filter(a => a.correct).length;
  const total = questions.length;
  const pct = total > 0 ? Math.round((score / total) * 100) : 0;
  const scoreColor = pct >= 90 ? 'text-emerald-400' : pct >= 70 ? 'text-yellow-400' : 'text-red-400';
  const scoreBg = pct >= 90
    ? 'from-emerald-500/20 to-teal-500/10 border-emerald-500/30'
    : pct >= 70
    ? 'from-yellow-500/20 to-amber-500/10 border-yellow-500/30'
    : 'from-red-500/20 to-orange-500/10 border-red-500/30';
  const scoreEmoji = pct >= 90 ? '🏆' : pct >= 70 ? '👍' : '📚';
  const scoreMsg = pct >= 90
    ? 'Outstanding! You know your station bill cold.'
    : pct >= 70
    ? 'Good job — review a few spots to be fully ready.'
    : 'Keep studying — your crew is counting on you.';

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col bg-[#07111f] overflow-hidden">
      <NavigationBar
        backLabel={screen === 'role-select' ? 'Close the Station Bill quiz' : 'Back to role selection'}
        onBack={screen === 'role-select' ? onClose : () => setScreen('role-select')}
        backText={screen === 'role-select' ? 'Back' : 'Restart'}
        variant={screen === 'role-select' ? 'close' : 'back'}
        title="Station Bill Quiz"
        subtitle={screen === 'quiz' ? `${qIndex + 1} of ${questions.length}` : undefined}
        tone="dark"
        className="border-b border-sky-800/50 bg-[#07111f]/95"
        right={
          screen === 'role-select' ? null : (
            <button
              onClick={onClose}
              aria-label="Close the Station Bill quiz"
              className="flex min-h-12 min-w-12 items-center justify-center rounded-xl text-sky-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <X size={20} aria-hidden="true" />
            </button>
          )
        }
      />

      <div ref={topRef} className="flex-1 overflow-y-auto">

        {screen === 'role-select' && (
          <div className="mx-auto max-w-lg px-5 py-8 space-y-6">
            <div className="text-center space-y-1">
              <div className="text-4xl mb-2">⚓</div>
              <h2 className="text-xl font-bold text-white">Station Bill Quiz</h2>
              <p className="text-sm text-sky-300/70">Choose your role(s) to test your emergency duties.</p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setSelectedRoles([...ROLES])} className="flex-1 rounded-xl border border-sky-600/40 bg-sky-900/30 py-2 text-sm font-semibold text-sky-300 transition-all hover:bg-sky-800/40 hover:text-white">Select All</button>
              <button onClick={() => setSelectedRoles([])} className="flex-1 rounded-xl border border-sky-800/30 bg-transparent py-2 text-sm font-medium text-sky-500 transition-all hover:text-sky-300">Clear</button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {ROLES.map(role => {
                const bill = STATION_BILLS.find(b => b.role === role)!;
                const active = selectedRoles.includes(role);
                const cardCls = ['flex flex-col items-start rounded-2xl border p-4 text-left transition-all duration-200', active ? 'border-sky-400/60 bg-sky-900/50 shadow-[0_0_16px_rgba(14,165,233,0.15)]' : 'border-sky-800/30 bg-sky-950/30 hover:border-sky-700/40 hover:bg-sky-900/20'].join(' ');
                const nameCls = `text-sm font-bold ${active ? 'text-sky-200' : 'text-sky-300/70'}`;
                const checkCls = `flex h-5 w-5 items-center justify-center rounded-full border text-xs transition-all ${active ? 'border-sky-400 bg-sky-400 text-[#07111f]' : 'border-sky-700 text-transparent'}`;
                return (
                  <button key={role} onClick={() => toggleRole(role)} className={cardCls}>
                    <div className="flex w-full items-center justify-between mb-2">
                      <span className={nameCls}>{role}</span>
                      <span className={checkCls}>✓</span>
                    </div>
                    <div className="space-y-1 text-xs text-sky-400/60">
                      <div className="flex items-center gap-1"><span>🌊</span><span className="line-clamp-1">{bill.mob}</span></div>
                      <div className="flex items-center gap-1"><span>🔥</span><span className="line-clamp-1">{bill.fire}</span></div>
                      <div className="flex items-center gap-1"><span>⚓</span><span className="line-clamp-1">{bill.abandon}</span></div>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="rounded-xl border border-yellow-500/20 bg-yellow-500/5 p-3 text-xs text-yellow-300/70 text-center">
              ⚠ Yellow rows on the station bill = emergency duties. This quiz tests exactly those.
            </div>
            <button
              onClick={() => startQuiz()}
              disabled={selectedRoles.length === 0}
              className="w-full rounded-2xl bg-gradient-to-r from-sky-500 to-cyan-400 py-4 text-sm font-bold text-white shadow-lg shadow-sky-500/20 transition-all hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {selectedRoles.length === 0 ? 'Select a role to begin' : `Start Quiz — ${selectedRoles.length * 3} Questions`}
            </button>
          </div>
        )}

        {screen === 'quiz' && q && colors && (
          <div className="mx-auto max-w-lg px-5 py-6 space-y-5">
            <ProgressBar current={qIndex} total={questions.length} />
            <div className="flex items-center justify-between text-xs text-sky-400/70">
              <span>{qIndex + 1} / {questions.length}</span>
              <span className="flex items-center gap-2">
                <span className="text-emerald-400 font-semibold">{answers.filter(a => a.correct).length} ✓</span>
                {answers.filter(a => !a.correct).length > 0 && (
                  <span className="text-red-400 font-semibold">{answers.filter(a => !a.correct).length} ✗</span>
                )}
              </span>
            </div>
            <div className={`rounded-2xl border p-5 ${colors.bg}`}>
              <div className="flex items-center gap-2 mb-3">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${colors.badge}`}>{colors.icon} {colors.label}</span>
                <span className="rounded-full bg-white/5 px-2.5 py-0.5 text-xs font-medium text-sky-300/70 border border-sky-700/30">{q.role}</span>
              </div>
              <p className="text-base font-semibold text-white leading-snug">{q.text}</p>
            </div>
            <div className="space-y-3">
              {q.options.map((opt, i) => {
                const isCorrect = opt === q.correctAnswer;
                const isChosen = opt === chosen;
                let cls = 'border-sky-800/30 bg-sky-950/30 text-sky-100/80 hover:border-sky-600/40 hover:bg-sky-900/30';
                if (revealed) {
                  if (isCorrect) cls = 'border-emerald-400/60 bg-emerald-500/10 text-emerald-200';
                  else if (isChosen) cls = 'border-red-400/60 bg-red-500/10 text-red-200';
                  else cls = 'border-sky-800/20 bg-sky-950/20 text-sky-100/30';
                }
                const circleCls = ['mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs font-bold',
                  revealed && isCorrect ? 'border-emerald-400 bg-emerald-400 text-[#07111f]' :
                  revealed && isChosen  ? 'border-red-400 bg-red-400 text-[#07111f]' :
                  'border-sky-700 text-sky-500'].join(' ');
                return (
                  <button key={i} onClick={() => handleChoose(opt)} disabled={revealed}
                    className={`w-full flex items-start gap-3 rounded-xl border p-4 text-left text-sm transition-all duration-200 ${cls}`}>
                    <span className={circleCls}>
                      {revealed && isCorrect ? '✓' : revealed && isChosen ? '✗' : String.fromCharCode(65 + i)}
                    </span>
                    <span className="leading-snug">{opt}</span>
                  </button>
                );
              })}
            </div>
            {revealed && (
              <>
                <div className={`rounded-xl border p-4 text-sm ${chosen === q.correctAnswer ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-red-500/30 bg-red-500/10 text-red-200'}`}>
                  <p className="font-semibold mb-1">{chosen === q.correctAnswer ? '✓ Correct!' : '✗ Incorrect'}</p>
                  {chosen !== q.correctAnswer && <p className="text-xs opacity-80">Correct: <span className="font-semibold">{q.correctAnswer}</span></p>}
                </div>
                <button onClick={handleNext} className="w-full rounded-2xl bg-gradient-to-r from-sky-500 to-cyan-400 py-3.5 text-sm font-bold text-white shadow-lg shadow-sky-500/20 transition-all hover:brightness-110">
                  {qIndex + 1 >= questions.length ? 'See Results →' : 'Next Question →'}
                </button>
              </>
            )}
          </div>
        )}

        {screen === 'results' && (
          <div className="mx-auto max-w-lg px-5 py-8 space-y-6">
            <div className={`rounded-2xl border bg-gradient-to-br p-6 text-center ${scoreBg}`}>
              <div className="text-5xl mb-3">{scoreEmoji}</div>
              <div className={`text-6xl font-black mb-1 ${scoreColor}`}>{pct}%</div>
              <p className="text-sm text-sky-100/70 font-medium">{score} / {total} correct</p>
              <p className="mt-3 text-sm text-sky-200/80">{scoreMsg}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-sky-500 mb-3">Breakdown by Emergency</p>
              <div className="space-y-2">
                {(['mob', 'fire', 'abandon'] as const).map(type => {
                  const ta = answers.filter(a => questions.find(qq => qq.id === a.questionId)?.type === type);
                  const tc = ta.filter(a => a.correct).length;
                  const tt = ta.length;
                  const tp = tt > 0 ? Math.round((tc / tt) * 100) : 0;
                  const c = EC[type];
                  const barColor = tp >= 80 ? '#34d399' : tp >= 50 ? '#fbbf24' : '#f87171';
                  const tpCls = tp >= 80 ? 'text-emerald-400' : tp >= 50 ? 'text-yellow-400' : 'text-red-400';
                  return (
                    <div key={type} className={`flex items-center gap-3 rounded-xl border p-3 ${c.bg}`}>
                      <span className="text-xl">{c.icon}</span>
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-1">
                          <span className={`text-xs font-semibold ${c.badge.split(' ')[1]}`}>{c.label}</span>
                          <span className="text-xs text-sky-100/60">{tc}/{tt}</span>
                        </div>
                        <div className="w-full h-1 rounded-full bg-white/10 overflow-hidden">
                          <div className="h-full rounded-full transition-all duration-700" style={{ width: `${tp}%`, backgroundColor: barColor }} />
                        </div>
                      </div>
                      <span className={`text-sm font-bold ${tpCls}`}>{tp}%</span>
                    </div>
                  );
                })}
              </div>
            </div>
            {answers.some(a => !a.correct) && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-sky-500 mb-3">Review — Missed Questions</p>
                <div className="space-y-3">
                  {answers.filter(a => !a.correct).map(a => {
                    const qq = questions.find(x => x.id === a.questionId)!;
                    const c = EC[qq.type];
                    return (
                      <div key={a.questionId} className={`rounded-xl border p-4 ${c.bg}`}>
                        <div className="flex items-center gap-2 mb-2">
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${c.badge}`}>{c.icon} {c.label}</span>
                          <span className="text-xs text-sky-400/60">{qq.role}</span>
                        </div>
                        <p className="text-xs text-sky-100/70 mb-2">{qq.text}</p>
                        <p className="flex items-start gap-1.5 text-xs text-red-300/80"><span className="shrink-0 font-semibold">✗ You:</span><span>{a.selected}</span></p>
                        <p className="flex items-start gap-1.5 text-xs text-emerald-300/90 mt-1"><span className="shrink-0 font-semibold">✓ Correct:</span><span>{qq.correctAnswer}</span></p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="flex flex-col gap-3">
              <button onClick={() => startQuiz()} className="w-full rounded-2xl bg-gradient-to-r from-sky-500 to-cyan-400 py-4 text-sm font-bold text-white shadow-lg shadow-sky-500/20 transition-all hover:brightness-110">Retake Quiz</button>
              <button onClick={() => { setSelectedRoles([]); setScreen('role-select'); }} className="w-full rounded-2xl border border-sky-700/40 bg-sky-950/30 py-3 text-sm font-semibold text-sky-300 transition-all hover:bg-sky-900/30 hover:text-white">Choose Different Roles</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
