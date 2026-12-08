// Inject fonts  Inter (body) + Fredoka One (branding)  runtime DOM, not @import
(function injectFonts() {
  if (!document.getElementById('inter-font-link')) {
    const link = document.createElement('link');
    link.id = 'inter-font-link';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap';
    document.head.appendChild(link);
  }
  if (!document.getElementById('fredoka-font-link')) {
    const link = document.createElement('link');
    link.id = 'fredoka-font-link';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Fredoka+One&display=swap';
    document.head.appendChild(link);
  }
})();

import * as React from 'react';
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { rememberTrail, consumeReturnTrail, clearTrail } from '@/lib/navigationHistory';
import {
  registerNavigationHub,
  isNavigationBlocked,
  setParentMap,
  takePendingTarget,
  requestBack,
  requestExit,
  requestDismissOverlay,
} from '@/lib/navigationHub';
import { useNavigationGuard } from '@/hooks/useNavigationGuard';
import { isPermitQuestion, answerPermitQuestion } from '@/lib/permitService';
import { SafetyGuestPage } from '@/components/SafetyGuestPage';
import { SharedAnswerPage } from '@/components/SharedAnswerPage';
import { StationBillQuiz } from '@/components/StationBillQuiz';
import { QRShareModal } from '@/components/QRShareModal';
import { IconPreview } from '@/components/IconPreview';
import { LANGUAGES, type Language } from '@/hooks/useTranslation';
import { DocumentManager, fetchDocs, daysUntil, type PermitDoc } from '@/components/DocumentManager';
import { CoiChecklist, type CoiVessel as CoiChecklistVessel } from '@/components/CoiChecklist';
import { TBoatInspectionModal } from '@/components/TBoatInspectionModal';
import { CommissionReportNative } from '@/components/CommissionReportNative';
import { CfrWizardModal } from '@/components/CfrWizardModal';
import { CrewMooringMaps, MooringMapsTile } from '@/components/CrewMooringMaps';
import { CrewResourcesHome } from '@/components/crew/CrewResourcesHome';
import { CrewResourcePage, type CrewTab } from '@/components/crew/CrewResourcePage';
import { CrewImageViewer } from '@/components/crew/CrewImageViewer';
import type { CrewResourceId } from '@/config/crewResourcesHome';
import { CREW_MANUAL_LINKS, CREW_MENU_LINKS } from '@/crew-links';
import { SmsAlertPanel } from '@/components/SmsAlertPanel';
import { CrewTrainingScreen, ManagerCrewPanel } from '@/components/CrewTraining';
import { EngineerScreen } from '@/components/EngineerScreen';
import { SquareDeviceCodesModal } from '@/components/SquareDeviceCodesModal';
import { SquareConnectionPanel } from '@/components/SquareConnectionPanel';
import { MobileDashboard, type DashboardTab } from '@/components/MobileDashboard';
import { ManifestCheckInFlow } from '@/components/manifest/ManifestCheckInFlow';
import { ManifestLibrary } from '@/components/manifest/ManifestLibrary';
import { WelcomeScreen } from '@/components/WelcomeScreen';
import { SecureLogin } from '@/components/SecureLogin';
import { CreateProfileForm } from '@/components/CreateProfileForm';
import { RosterSync } from '@/components/RosterSync';
import { CrewCalendar } from '@/components/CrewCalendar';
import { MaintenanceCalendar } from '@/components/MaintenanceCalendar';
import { FleetMaintenanceProgram } from '@/components/FleetMaintenanceProgram';
import { CaptainLogbook } from '@/components/CaptainLogbook';
import { BoatLogLibrary } from '@/components/BoatLogLibrary';
import { todayStr, useLogbookStore } from '@/stores/logbookStore';
import { CrewChat } from '@/components/CrewChat';
import { NavigationBar } from '@/components/NavigationBar';
import { UnsavedChangesDialog } from '@/components/UnsavedChangesGuard';

import { FuelTankSettings } from '@/components/FuelTankSettings';
import { EndOfDayBlockingAlert } from '@/components/EndOfDayBlockingAlert';
import { useCaptainLogReminders } from '@/hooks/useCaptainLogReminders';
import { useAuthModeStore } from '@/stores/authModeStore';
import { FrogoUpdateController } from '@/components/FrogoUpdateController';
import { FrogoPixelLoader } from '@/components/FrogoPixelLoader';
import { getCurrentFrogoRelease } from '@/lib/frogo-updates';
import { getLiveOperationalContext } from '@/lib/frogoLiveOperations';
import { MaintenanceAssistantCard } from '@/components/MaintenanceAssistantCard';
import { isMaintenanceCreationRequest } from '@/lib/maintenanceRequestParser';
import { isMaintenanceQuestion, answerMaintenanceQuestion } from '@/lib/frogoMaintenanceQuestions';

import { useChat } from '@ai-sdk/react';
import { createConversation, createAgentChat } from '@/lib/agent-chat/v2';
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from '@/components/ai-elements/conversation';
import { Message, MessageContent, MessageResponse } from '@/components/ai-elements/message';
import {
  PromptInput,
  PromptInputTextarea,
  PromptInputFooter,
  PromptInputSubmit,
} from '@/components/ai-elements/prompt-input';
import { Suggestions, Suggestion } from '@/components/ai-elements/suggestion';
import {
  // Tool components hidden  replaced with sailing boat UI
  // Tool, ToolHeader, ToolContent, ToolInput, ToolOutput,
} from '@/components/ai-elements/tool';
// Confirmation components hidden  tool approval auto-approved via sailing boat UI
// import { Confirmation, ConfirmationTitle, ConfirmationRequest, ConfirmationAccepted, ConfirmationRejected, ConfirmationActions, ConfirmationAction } from '@/components/ai-elements/confirmation';
import { isToolUIPart } from 'ai';
import type { UIMessage } from 'ai';
import { ulid } from 'ulidx';
import { DragDropContext, Droppable, Draggable, type DropResult } from '@hello-pangea/dnd';

const AGENT_ID = '01KQB0VTATAJN86KFVTGGCYSEP';

//  Silent question logger 
// Fires-and-forgets to the learning automation webhook so every user question
// is categorized by AI and stored in the Question Log project.
const LEARN_WEBHOOK = 'https://www.taskade.com/api/automations/trigger/01KTHH6NHA71TBK0TFY0JPK66S';

function logQuestion(question: string, language: string = 'English') {
  // Best-effort: never let logging errors affect the chat UX
  fetch(LEARN_WEBHOOK, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, language }),
  }).catch(() => {});
}

const HAWAII_CONTEXT_PREFIX = '[FROGO HAWAII OPERATIONAL CONTEXT]';

function withLiveHawaiiContext(userRequest: string) {
  const hawaiiNow = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Pacific/Honolulu',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date());

  return `${HAWAII_CONTEXT_PREFIX}\nHawaii operational time: ${hawaiiNow}. Use only for time-sensitive guidance.\n[/FROGO HAWAII OPERATIONAL CONTEXT]\n${userRequest}`;
}

function displayChatText(text: string) {
  const contextEnd = text.indexOf('[/FROGO HAWAII OPERATIONAL CONTEXT]');
  if (!text.startsWith(HAWAII_CONTEXT_PREFIX) || contextEnd < 0) return text;
  return text.slice(contextEnd + '[/FROGO HAWAII OPERATIONAL CONTEXT]'.length).replace(/^\s*User request:\s*/, '');
}

// 
// Document Expiration Alert System (live from API)

type AlertLevel = 'expired' | 'critical' | 'warning' | 'upcoming';

function getAlertLevel(days: number): AlertLevel {
  if (days < 0) return 'expired';
  if (days <= 30) return 'critical';
  if (days <= 90) return 'warning';
  return 'upcoming';
}

// Seed docs used as fallback until API loads (these are the static known expiries)
// Shown while API loads  replaced by live data once fetchDocs resolves
const SEED_DOCS: PermitDoc[] = [];

// Shared live-doc state (populated once manager loads, used by banner)
let _liveDocs: PermitDoc[] | null = null;
let _docsListeners: Array<(docs: PermitDoc[]) => void> = [];
function subscribeToLiveDocs(fn: (docs: PermitDoc[]) => void) { _docsListeners.push(fn); return () => { _docsListeners = _docsListeners.filter(l => l !== fn); }; }
function notifyLiveDocs(docs: PermitDoc[]) { _liveDocs = docs; _docsListeners.forEach(l => l(docs)); }

//  Manager passcode (hashed, never stored in plain text) 
// SHA-256 of "4145"  change this hash to change the passcode
const MANAGER_PASSCODE_HASH = 'cb2cf4bf26a836aa5a877b7b1be46f9cdbb16fd95db2b306699acb743846d7ee';

async function hashPin(pin: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pin));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// Session-level unlock (resets on page close)
let managerUnlocked = false;

function ManagerPasscodeGate({ onUnlock }: { onUnlock: () => void }) {
  const [pin, setPin] = useState('');
  const [shake, setShake] = useState(false);
  const [error, setError] = useState(false);

  const handleDigit = async (d: string) => {
    if (pin.length >= 4) return;
    const next = pin + d;
    setPin(next);
    setError(false);

    if (next.length === 4) {
      const hash = await hashPin(next);
      if (hash === MANAGER_PASSCODE_HASH) {
        managerUnlocked = true;
        onUnlock();
      } else {
        setShake(true);
        setError(true);
        setTimeout(() => { setPin(''); setShake(false); }, 600);
      }
    }
  };

  const handleBackspace = () => { setPin(p => p.slice(0, -1)); setError(false); };

  const digits = ['1','2','3','4','5','6','7','8','9','','0',''];

  return (
    <div className="mb-5 w-full max-w-xs">
      <div className="overflow-hidden rounded-2xl border border-emerald-700/40 bg-[#07111f]/90 backdrop-blur-sm">
        {/* Header */}
        <div className="flex items-center gap-2.5 border-b border-emerald-800/40 px-4 py-3">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-900/60" style={{ color: '#00ac47' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
              <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
            </svg>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest" style={{ color: '#00ac47' }}>Manager View</p>
            <p className="text-xs font-semibold text-white/70">Enter 4-digit passcode</p>
          </div>
        </div>

        {/* PIN dots */}
        <div className="flex justify-center gap-4 py-5">
          {[0,1,2,3].map(i => {
            const filled = i < pin.length;
            return (
              <div
                key={i}
                className={`h-3 w-3 rounded-full border-2 transition-all duration-150 ${
                  error
                    ? 'border-red-400 bg-red-400'
                    : filled
                    ? 'border-[#00ac47] bg-[#00ac47] shadow-[0_0_10px_rgba(0,172,71,0.5)]'
                    : 'border-white/20 bg-transparent'
                } ${shake ? 'animate-bounce' : ''}`}
              />
            );
          })}
        </div>

        {/* Error message */}
        <div className={`text-center text-[11px] font-semibold text-red-400 transition-opacity duration-200 ${error ? 'opacity-100' : 'opacity-0'} -mt-2 mb-2`}>
          Incorrect passcode
        </div>

        {/* Numpad */}
        <div className="grid grid-cols-3 gap-px bg-emerald-900/20 border-t border-emerald-800/30">
          {digits.map((d, i) => {
            const isEmpty = d === '';
            const isBack = d === '';
            return (
              <button
                key={i}
                onClick={() => isBack ? handleBackspace() : (!isEmpty ? handleDigit(d) : undefined)}
                disabled={isEmpty}
                style={(!isEmpty && !isBack) ? { color: '#00ac47', textShadow: '0 0 14px rgba(0,172,71,0.7)' } : isBack ? { color: '#00ac47', opacity: 0.55 } : undefined}
                className={`flex items-center justify-center py-4 text-base font-semibold transition-all duration-100
                  ${isEmpty ? 'cursor-default' : 'active:scale-95'}
                  ${isBack
                    ? 'hover:bg-emerald-900/40'
                    : isEmpty
                    ? ''
                    : 'hover:bg-emerald-900/40'
                  }`}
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
    </div>
  );
}

function AlertBannerContent({ onLock, onOpenManager }: { onLock: () => void; onOpenManager: () => void }) {
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('dismissedAlerts') || '[]'); } catch { return []; }
  });
  const [expanded, setExpanded] = useState(false);
  const [liveDocs, setLiveDocs] = useState<PermitDoc[]>(_liveDocs ?? SEED_DOCS);

  useEffect(() => {
    const unsub = subscribeToLiveDocs(setLiveDocs);
    // Eagerly load if not already loaded
    if (!_liveDocs) { fetchDocs().then(d => { if (d.length > 0) notifyLiveDocs(d); }).catch(() => {}); }
    return unsub;
  }, []);

  const alerts = liveDocs
    .map(doc => ({ ...doc, days: daysUntil(doc.expiryDate), level: getAlertLevel(daysUntil(doc.expiryDate)) }))
    .filter(doc => doc.level !== 'upcoming')
    .sort((a, b) => a.days - b.days);

  const activeAlerts = alerts.filter(a => !dismissed.includes(`${a.vessel}__${a.docName}`));

  const levelStyles: Record<AlertLevel, { bar: string; badge: string; dot: string; text: string; border: string }> = {
    expired:  { bar: 'bg-red-950/80 border-red-600/60',     badge: 'bg-red-600 text-white',       dot: 'bg-red-500',   text: 'text-red-200',   border: 'border-red-700/40' },
    critical: { bar: 'bg-red-950/70 border-red-500/50',     badge: 'bg-red-500/90 text-white',    dot: 'bg-red-400',   text: 'text-red-200',   border: 'border-red-600/40' },
    warning:  { bar: 'bg-amber-950/70 border-amber-500/50', badge: 'bg-amber-500/90 text-white',  dot: 'bg-amber-400', text: 'text-amber-200', border: 'border-amber-600/40' },
    upcoming: { bar: 'bg-sky-950/70 border-sky-500/50',     badge: 'bg-sky-500/90 text-white',    dot: 'bg-sky-400',   text: 'text-sky-200',   border: 'border-sky-600/40' },
  };

  const dismiss = (vessel: string, docName: string) => {
    const key = `${vessel}__${docName}`;
    const next = [...dismissed, key];
    setDismissed(next);
    localStorage.setItem('dismissedAlerts', JSON.stringify(next));
  };

  const formatExpiry = (doc: (typeof alerts)[0]) => {
    if (doc.days < 0) return `Expired ${Math.abs(doc.days)} day${Math.abs(doc.days) !== 1 ? 's' : ''} ago`;
    if (doc.days === 0) return 'Expires TODAY';
    return `Expires in ${doc.days} day${doc.days !== 1 ? 's' : ''}`;
  };

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  //  Alert view 
  const allClear = activeAlerts.length === 0;

  return (
    <div className="mb-5 w-full max-w-xs flex flex-col gap-2">
      {/* Status card */}
      {allClear ? (
        <div className="flex items-center justify-between rounded-2xl border border-emerald-700/40 bg-emerald-950/50 px-4 py-3 backdrop-blur-sm">
          <div className="flex items-center gap-2.5">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-emerald-400">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>
            </svg>
            <p className="text-xs font-semibold text-emerald-300">All documents up to date</p>
          </div>
          <button onClick={onLock} className="rounded-lg p-1 text-emerald-600/60 hover:text-emerald-400 transition-colors" title="Lock">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
            </svg>
          </button>
        </div>
      ) : (() => {
        const topAlert = activeAlerts[0];
        const hasMultiple = activeAlerts.length > 1;
        const topStyle = levelStyles[topAlert.level];
        return (
          <div className={`overflow-hidden rounded-2xl border backdrop-blur-sm ${topStyle.bar}`}>
            <div className="flex items-center gap-2.5 px-4 py-3">
              <div className="relative flex shrink-0 items-center justify-center">
                <span className={`absolute inline-flex h-4 w-4 animate-ping rounded-full opacity-50 ${topStyle.dot}`} />
                <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${topStyle.dot}`} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${topStyle.badge}`}>
                    {topAlert.level === 'expired' ? 'EXPIRED' : topAlert.level === 'critical' ? 'URGENT' : 'EXPIRING SOON'}
                  </span>
                  {hasMultiple && <span className="text-[10px] text-white/50">+{activeAlerts.length - 1} more</span>}
                </div>
                <p className={`mt-0.5 truncate text-xs font-semibold ${topStyle.text}`}>{topAlert.vessel}  {topAlert.docName}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {hasMultiple && (
                  <button onClick={() => setExpanded(!expanded)} className="rounded-lg p-1.5 text-white/40 transition-colors hover:bg-white/10 hover:text-white/80" title={expanded ? 'Collapse' : 'Show all'}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}>
                      <polyline points="6 9 12 15 18 9"/>
                    </svg>
                  </button>
                )}
                <button onClick={onLock} className="rounded-lg p-1.5 text-white/30 transition-colors hover:bg-white/10 hover:text-white/60" title="Lock">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                </button>
                <button onClick={() => dismiss(topAlert.vessel, topAlert.docName)} className="rounded-lg p-1.5 text-white/30 transition-colors hover:bg-white/10 hover:text-white/70" title="Dismiss">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
              </div>
            </div>
            <div className={`flex items-center justify-between border-t px-4 py-2 ${topStyle.border}`}>
              <div>
                <p className="text-xs font-bold text-white">{formatExpiry(topAlert)}</p>
                <p className="text-[10px] text-white/40">{formatDate(topAlert.expiryDate)}</p>
              </div>
              {topAlert.driveUrl && (
                <a href={topAlert.driveUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white/80 transition-colors hover:bg-white/20 hover:text-white">
                  View
                  <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                </a>
              )}
            </div>
            {expanded && activeAlerts.slice(1).map((doc, i) => {
              const s = levelStyles[doc.level];
              return (
                <div key={i} className={`flex items-center justify-between border-t px-4 py-2.5 ${s.border}`}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${s.dot}`} />
                      <p className={`truncate text-[11px] font-semibold ${s.text}`}>{doc.vessel}  {doc.docName}</p>
                    </div>
                    <p className="mt-0.5 text-[10px] text-white/40">{formatExpiry(doc)}  {formatDate(doc.expiryDate)}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 pl-2">
                    {doc.driveUrl && (
                      <a href={doc.driveUrl} target="_blank" rel="noopener noreferrer" className="rounded p-1 text-white/30 hover:text-white/70">
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                      </a>
                    )}
                    <button onClick={() => dismiss(doc.vessel, doc.docName)} className="rounded p-1 text-white/30 hover:text-white/70">
                      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* Manage Documents button */}
      <button
        onClick={() => onOpenManager()}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-700/30 bg-sky-950/40 py-2 text-[11px] font-semibold text-sky-400/70 transition-all hover:border-sky-600/50 hover:bg-sky-900/40 hover:text-sky-300"
      >
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
        </svg>
        Manage Permit Documents
      </button>

      {/* SMS Alert Panel */}
      <SmsAlertPanel />
    </div>
  );
}

type ManagerState = 'hidden' | 'entering' | 'unlocked';

function ExpirationAlertBanner({ onOpenManager }: { onOpenManager: () => void }) {
  const [state, setState] = useState<ManagerState>(managerUnlocked ? 'unlocked' : 'hidden');

  if (state === 'hidden') {
    return (
      <div className="mb-5 w-full max-w-xs">
        <button
          onClick={() => setState('entering')}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.03] py-2.5 text-[11px] font-medium text-white/20 backdrop-blur-sm transition-all duration-200 hover:border-white/[0.13] hover:text-white/35"
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
          </svg>
          Manager View
        </button>
      </div>
    );
  }

  if (state === 'entering') {
    return (
      <ManagerPasscodeGate
        onUnlock={() => { managerUnlocked = true; setState('unlocked'); }}
      />
    );
  }

  return (
    <AlertBannerContent
      onLock={() => { managerUnlocked = false; setState('hidden'); }}
      onOpenManager={onOpenManager}
    />
  );
}

// 
// Homebase Launch Modal (Android / Desktop only)
// 
function HomebaseModal({ onClose }: { onClose: () => void }) {
  const handleBackdrop = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) onClose();
  };

  const openWeb = () => {
    window.open('https://app.joinhomebase.com/accounts/sign-in', '_blank', 'noopener,noreferrer');
    onClose();
  };

  const openAndroid = () => {
    window.location.href =
      'intent://app.joinhomebase.com/accounts/sign-in#Intent;scheme=https;package=com.joinhomebase.homebase.homebase;S.browser_fallback_url=https%3A%2F%2Fplay.google.com%2Fstore%2Fapps%2Fdetails%3Fid%3Dcom.joinhomebase.homebase.homebase;end';
    onClose();
  };

  const isAndroid = /android/i.test(navigator.userAgent);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center"
      onClick={handleBackdrop}
    >
      <div className="w-full max-w-sm rounded-t-2xl border border-emerald-700/40 bg-gray-900/95 p-6 shadow-2xl backdrop-blur-md sm:rounded-2xl">
        {/* Header */}
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-900/60 border border-emerald-600/40">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
              <polyline points="9 22 9 12 15 12 15 22"/>
            </svg>
          </div>
          <div>
            <p className="text-sm font-semibold text-white">Open Homebase</p>
            <p className="text-xs text-gray-400">Choose how you'd like to open it</p>
          </div>
          <button onClick={onClose} aria-label="Close Homebase" className="ml-auto flex min-h-12 min-w-12 items-center justify-center rounded-full text-gray-300 transition-colors hover:bg-gray-700 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <div className="flex flex-col gap-3">
          {isAndroid && (
            <button
              onClick={openAndroid}
              className="group flex items-center gap-4 rounded-xl border border-emerald-600/40 bg-emerald-950/50 px-4 py-3.5 text-left transition-all duration-200 hover:border-emerald-400/60 hover:bg-emerald-900/50"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-800/50 border border-emerald-600/30">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="5" y="2" width="14" height="20" rx="2" ry="2"/>
                  <line x1="12" y1="18" x2="12.01" y2="18"/>
                </svg>
              </div>
              <div className="flex-1">
                <p className="text-sm font-semibold text-white">Open App</p>
                <p className="text-xs text-gray-400">Opens Homebase app or Play Store</p>
              </div>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 opacity-60 group-hover:opacity-100">
                <polyline points="9 18 15 12 9 6"/>
              </svg>
            </button>
          )}
          <button
            onClick={openWeb}
            className="group flex items-center gap-4 rounded-xl border border-sky-600/40 bg-sky-950/50 px-4 py-3.5 text-left transition-all duration-200 hover:border-sky-400/60 hover:bg-sky-900/50"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-800/50 border border-sky-600/30">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <line x1="2" y1="12" x2="22" y2="12"/>
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
              </svg>
            </div>
            <div className="flex-1">
              <p className="text-sm font-semibold text-white">Web Browser</p>
              <p className="text-xs text-gray-400">Open at app.joinhomebase.com</p>
            </div>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 opacity-60 group-hover:opacity-100">
              <polyline points="9 18 15 12 9 6"/>
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}

// Opens Homebase app directly via universal link.
// iOS intercepts app.joinhomebase.com and opens the installed app automatically.
// Must navigate in the same tab (not _blank) for iOS universal links to work.
function openHomebaseIOS() {
  window.location.href = 'https://app.joinhomebase.com/accounts/sign-in';
}

// 
// Offline Banner
// 
function OfflineBanner() {
  const [offline, setOffline] = useState(!navigator.onLine);
  const [updateAvailable, setUpdateAvailable] = useState(false);

  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    const onUpdate = () => setUpdateAvailable(true);

    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    window.addEventListener('pwa:update-available', onUpdate);

    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pwa:update-available', onUpdate);
    };
  }, []);

  if (!offline && !updateAvailable) return null;

  if (updateAvailable && !offline) {
    return (
      <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2">
        <div className="flex items-center gap-3 rounded-xl border border-sky-500/30 bg-sky-900/90 px-4 py-3 shadow-xl backdrop-blur-md">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" />
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
          </svg>
          <span className="text-sm text-sky-100">New version available</span>
          <button
            onClick={() => window.location.reload()}
            className="rounded-lg bg-sky-500 px-3 py-1 text-xs font-semibold text-white hover:bg-sky-400"
          >
            Reload
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50">
      <div className="flex items-center justify-center gap-2 bg-amber-500/95 px-4 py-2 text-sm font-medium text-amber-950 shadow-lg backdrop-blur-sm">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="1" y1="1" x2="23" y2="23" />
          <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55M5 12.55a10.94 10.94 0 0 1 5.17-2.39M10.71 5.05A16 16 0 0 1 22.56 9M1.42 9a15.91 15.91 0 0 1 4.7-2.88M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01" />
        </svg>
        You're offline  the app is running from cache. Chat requires a connection.
      </div>
    </div>
  );
}

const GOOGLE_DRIVE_URL = 'https://drive.google.com/drive/folders/16f7UGZCzWhHlBBDQajRmafiSMRY0IkTA';

// 
// 
// iOS Add-to-Home-Screen Modal
// 
function IosInstallModal({ onClose }: { onClose: () => void }) {
  // Lock body scroll while open
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center"
      onClick={onClose}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />

      {/* Sheet */}
      <div
        className="relative z-10 w-full max-w-sm rounded-t-3xl border border-sky-500/30 bg-gradient-to-b from-slate-900 to-slate-950 px-6 pb-10 pt-5 shadow-2xl"
        onClick={e => e.stopPropagation()}
        style={{ animation: 'slideUp 0.3s cubic-bezier(0.32,0.72,0,1) both' }}
      >
        {/* Drag handle */}
        <div className="mx-auto mb-5 h-1 w-10 rounded-full bg-slate-600" />

        {/* Title */}
        <h2 className="mb-1 text-center text-base font-bold text-white">Install on Your iPhone</h2>
        <p className="mb-6 text-center text-xs text-sky-400">Follow these 3 quick steps in Safari</p>

        {/* Steps */}
        <ol className="flex flex-col gap-4">
          {/* Step 1 */}
          <li className="flex items-start gap-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-600/20 border border-sky-500/40 text-sm font-bold text-sky-300">1</div>
            <div className="flex-1 pt-1">
              <p className="text-sm text-slate-200">
                Tap the <span className="font-semibold text-white">Share</span> button at the bottom of Safari
              </p>
              {/* Share icon replica */}
              <div className="mt-2 flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-700/30 border border-sky-500/30">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                    <polyline points="16 6 12 2 8 6" />
                    <line x1="12" y1="2" x2="12" y2="15" />
                  </svg>
                </div>
                <span className="text-[11px] text-slate-400">Looks like this  center of the bottom bar</span>
              </div>
            </div>
          </li>

          {/* Divider */}
          <div className="ml-4 h-px bg-slate-800" />

          {/* Step 2 */}
          <li className="flex items-start gap-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-600/20 border border-sky-500/40 text-sm font-bold text-sky-300">2</div>
            <div className="flex-1 pt-1">
              <p className="text-sm text-slate-200">
                Scroll down and tap <span className="font-semibold text-white">"Add to Home Screen"</span>
              </p>
              {/* Add icon replica */}
              <div className="mt-2 flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-700/30 border border-sky-500/30">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="3" />
                    <line x1="12" y1="8" x2="12" y2="16" />
                    <line x1="8" y1="12" x2="16" y2="12" />
                  </svg>
                </div>
                <span className="text-[11px] text-slate-400">It may say "Add to Home Screen" with a + icon</span>
              </div>
            </div>
          </li>

          {/* Divider */}
          <div className="ml-4 h-px bg-slate-800" />

          {/* Step 3 */}
          <li className="flex items-start gap-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-600/20 border border-sky-500/40 text-sm font-bold text-sky-300">3</div>
            <div className="flex-1 pt-1">
              <p className="text-sm text-slate-200">
                Tap <span className="font-semibold text-white">"Add"</span> in the top-right corner
              </p>
              <p className="mt-1 text-[11px] text-slate-400">The app will appear on your home screen!</p>
            </div>
          </li>
        </ol>

        {/* Arrow pointing down to Safari bar */}
        <div className="mt-6 flex flex-col items-center gap-1">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="animate-bounce">
            <line x1="12" y1="5" x2="12" y2="19" />
            <polyline points="19 12 12 19 5 12" />
          </svg>
          <span className="text-[10px] text-sky-500 uppercase tracking-widest">Share button is below</span>
        </div>

        {/* Close button */}
        <button
          onClick={onClose}
          className="mt-5 w-full rounded-xl border border-slate-700 bg-slate-800 py-3 text-sm font-semibold text-slate-300 transition hover:bg-slate-700"
        >
          Got it
        </button>
      </div>

      <style>{`
        @keyframes slideUp {
          from { transform: translateY(100%); opacity: 0; }
          to   { transform: translateY(0);    opacity: 1; }
        }
      `}</style>
    </div>
  );
}

// 
// PWA helpers
// 
const IOS_NUDGE_KEY = 'calypso-ios-nudge-dismissed';

function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  const isIos = /iphone|ipad|ipod/i.test(ua) && !(window as any).MSStream;
  // Exclude Chrome/Firefox on iOS (they can't install PWAs anyway)
  const isSafariEngine = !/CriOS|FxiOS|OPiOS|mercury/i.test(ua);
  return isIos && isSafariEngine;
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as any).standalone === true
  );
}

// 
// iOS Install Nudge Banner (bottom of screen, auto-shows)
// 
function IosInstallNudge({ onLearnMore, onDismiss }: { onLearnMore: () => void; onDismiss: () => void }) {
  return (
    <div
      className="fixed bottom-0 left-0 right-0 z-[9990] safe-area-bottom"
      style={{ animation: 'slideUp 0.4s cubic-bezier(0.32,0.72,0,1) both' }}
    >
      <div className="mx-3 mb-3 flex items-center gap-3 rounded-2xl border border-sky-500/30 bg-slate-900/95 px-4 py-3 shadow-2xl backdrop-blur-xl">
        {/* App icon */}
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-cyan-400 shadow-lg shadow-sky-500/30">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          </svg>
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-xs font-semibold text-white leading-tight">Add to Home Screen</p>
          <p className="text-[11px] text-slate-400 leading-tight mt-0.5 truncate">Install Calypso for offline access</p>
        </div>

        <button
          onClick={onLearnMore}
          className="shrink-0 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-400 active:scale-95"
        >
          Install
        </button>

        <button
          onClick={onDismiss}
          className="shrink-0 -mr-1 flex h-6 w-6 items-center justify-center rounded-full text-slate-500 transition hover:text-slate-300"
          aria-label="Dismiss"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>

      <style>{`
        @keyframes slideUp {
          from { transform: translateY(120%); opacity: 0; }
          to   { transform: translateY(0);    opacity: 1; }
        }
        .safe-area-bottom {
          padding-bottom: env(safe-area-inset-bottom, 0px);
        }
      `}</style>
    </div>
  );
}

// PWA Install Button
// 
function InstallButton() {
  const [prompt, setPrompt] = useState<any>(null);
  const [installed, setInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [showIosModal, setShowIosModal] = useState(false);
  const [showIosNudge, setShowIosNudge] = useState(false);
  const [showIconPreview, setShowIconPreview] = useState(false);

  useEffect(() => {
    const ios = isIosSafari();
    setIsIos(ios);

    // Already installed  nothing to show
    if (isStandalone()) {
      setInstalled(true);
      return;
    }

    // For iOS: auto-show nudge banner after 2s if not dismissed before
    if (ios) {
      const dismissed = localStorage.getItem(IOS_NUDGE_KEY);
      if (!dismissed) {
        const timer = setTimeout(() => setShowIosNudge(true), 2000);
        return () => clearTimeout(timer);
      }
      return;
    }

    // For Android/Desktop: listen for browser install prompt
    const handler = (e: Event) => {
      e.preventDefault();
      setPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    window.addEventListener('appinstalled', () => {
      setInstalled(true);
      setPrompt(null);
    });
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstall = useCallback(async () => {
    if (isIos) {
      setShowIosNudge(false);
      setShowIosModal(true);
      return;
    }
    if (!prompt) return;
    setInstalling(true);
    prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === 'accepted') setInstalled(true);
    setInstalling(false);
    setPrompt(null);
  }, [prompt, isIos]);

  const dismissNudge = useCallback(() => {
    setShowIosNudge(false);
    localStorage.setItem(IOS_NUDGE_KEY, '1');
  }, []);

  // Already installed
  if (installed) {
    return (
      <>
        {showIconPreview && <IconPreview onClose={() => setShowIconPreview(false)} />}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowIconPreview(true)}
            className="flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-900/20 px-4 py-2 text-xs font-medium text-sky-400 backdrop-blur-sm transition-all duration-200 hover:border-sky-400/60 hover:bg-sky-800/40 hover:text-white"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" />
            </svg>
            Preview Icon
          </button>
          <div className="flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-900/20 px-4 py-2 text-xs font-medium text-emerald-400">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
            App Installed 
          </div>
        </div>
      </>
    );
  }

  const showButton = prompt || isIos;

  return (
    <>
      {/* Icon Preview modal */}
      {showIconPreview && <IconPreview onClose={() => setShowIconPreview(false)} />}

      {/* Auto-nudge banner for iOS users */}
      {showIosNudge && (
        <IosInstallNudge
          onLearnMore={handleInstall}
          onDismiss={dismissNudge}
        />
      )}
      {/* Full instructions modal */}
      {showIosModal && <IosInstallModal onClose={() => setShowIosModal(false)} />}

      {/* Icon preview button  always visible */}
      <button
        onClick={() => setShowIconPreview(true)}
        className="flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-900/20 px-4 py-2 text-xs font-medium text-sky-400 backdrop-blur-sm transition-all duration-200 hover:border-sky-400/60 hover:bg-sky-800/40 hover:text-white"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" />
        </svg>
        Preview Icon
      </button>

      {showButton && (
        <button
          onClick={handleInstall}
          disabled={installing}
          className="flex items-center gap-2 rounded-full border border-sky-500/40 bg-sky-900/30 px-4 py-2 text-xs font-medium text-sky-300 backdrop-blur-sm transition-all duration-200 hover:border-sky-400/60 hover:bg-sky-800/40 hover:text-white disabled:opacity-60"
        >
          {installing ? (
            <svg className="animate-spin" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M21 12a9 9 0 1 1-6.219-8.56" />
            </svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
          )}
          {installing ? 'Installing' : 'Install App'}
        </button>
      )}
    </>
  );
}

// 
// Topic Tabs
// 
const TABS = [
  {
    id: 'emergency',
    label: 'Emergency',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    ),
    color: 'from-red-500/20 to-orange-500/20 border-red-500/30',
    activeColor: 'bg-red-500/20 border-red-400 text-red-300',
    iconColor: 'text-red-400',
    items: [
      'Man overboard: slow vessel, keep eyes on person, turn starboard, approach upwind, rescue crew with life jacket',
      'Fire (engine room): activate extinguisher, shut engine, close ventilation, turn vessel downwind, issue Mayday',
      'Fire (galley): direct passengers away, aim extinguisher at base of flames, notify Coast Guard',
      'Marine casualty steps: address safety, call for medical pros on board, CPR/AED/O assessment, muster crew',
    ],
    prompt: 'What are the emergency procedures I need to know?',
  },
  {
    id: 'contacts',
    label: 'Contacts',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.9 12a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 3.8 1.2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.96a16 16 0 0 0 6.13 6.13l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
      </svg>
    ),
    color: 'from-sky-500/20 to-blue-500/20 border-sky-500/30',
    activeColor: 'bg-sky-500/20 border-sky-400 text-sky-300',
    iconColor: 'text-sky-400',
    items: [
      'Coast Guard Investigating Officer: 808-281-3974',
      'Maalaea Coast Guard Station: 808-304-0068 / 808-986-0023',
      'USCG Maui Office: 808-873-3105',
      'Michael Worrell (Management): 808-269-9606',
      'Zachary LaPrade (Management): 808-352-5421',
      'NOAA Whale Collision Hotline: 1-888-256-9840',
      'National Response Center (spills): 800-424-8802',
      'DOCARE (marine animals): 808-873-3990',
    ],
    prompt: 'What are the key emergency contact numbers I need?',
  },
  {
    id: 'molokini',
    label: 'Molokini',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <line x1="2" y1="12" x2="22" y2="12" />
        <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      </svg>
    ),
    color: 'from-teal-500/20 to-cyan-500/20 border-teal-500/30',
    activeColor: 'bg-teal-500/20 border-teal-400 text-teal-300',
    iconColor: 'text-teal-400',
    items: [
      'GPS unit and depth recorder must be on',
      'Display permit flag: min 1218 in, 5" lettering, double-sided',
      'Turn off engine room bilge pumps while at Molokini',
      'Operate at slow-no-wake speed only  no anchoring',
      'No fishing, fish feeding, touching coral, collecting sea life, or climbing the island',
      '$10,000 fine for touching sea turtles (federally protected)',
      'Stay 15 feet from the crater wall while snorkeling',
    ],
    prompt: 'What are all the mandatory rules at Molokini?',
  },
  {
    id: 'snorkel',
    label: 'Snorkel Safety',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 18a9 9 0 0 1 18 0" />
        <path d="M3 18h18" />
        <path d="M12 9v4" />
        <circle cx="12" cy="7" r="2" />
      </svg>
    ),
    color: 'from-emerald-500/20 to-green-500/20 border-emerald-500/30',
    activeColor: 'bg-emerald-500/20 border-emerald-400 text-emerald-300',
    iconColor: 'text-emerald-400',
    items: [
      'Identify at-risk snorkelers: older, overweight, smokers, poor health, visibly stressed',
      'OK signal = one fist on top of head | Distress = wave both hands above head',
      'Snorkel on left side of mask; fins use scissor motion, not bike-pedal',
      'No fins on deck  rule #1',
      'No diving below surface (permanent ear injury risk)',
      'Always snorkel with a buddy; stay within shouting distance of boat',
      'Snorkel in at least 5 feet of water; no touching coral or marine life',
    ],
    prompt: 'What should I cover in the pre-snorkel safety briefing?',
  },
  {
    id: 'coi',
    label: 'COI',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
        <polyline points="10 9 9 9 8 9" />
      </svg>
    ),
    color: 'from-amber-500/20 to-yellow-500/20 border-amber-500/30',
    activeColor: 'bg-amber-500/20 border-amber-400 text-amber-300',
    iconColor: 'text-amber-400',
    items: [], // per-vessel data lives in COI_DATA
    prompt: '', // per-vessel prompt lives in COI_DATA
  },
  {
    id: 'vessels',
    label: 'Vessels',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
        <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
        <line x1="6" y1="1" x2="6" y2="4" />
        <line x1="10" y1="1" x2="10" y2="4" />
        <line x1="14" y1="1" x2="14" y2="4" />
      </svg>
    ),
    color: 'from-violet-500/20 to-purple-500/20 border-violet-500/30',
    activeColor: 'bg-violet-500/20 border-violet-400 text-violet-300',
    iconColor: 'text-violet-400',
    items: [
      'Calypso: 1 Master + 5 Deckhands (Dinner/Whale Watch minimum: 3 Deckhands)',
      'Quicksilver: 1 Master + 2 Deckhands',
      'Malolo: 1 Master + 1 Deckhand',
      'Calypso reduced manning (snorkel, moored): 1 Master + 3 Deckhands (2 in water)',
      'Captains must inspect engines before AND after every charter',
      'Scuba crew must be PADI, NAUI, or YMCA certified',
    ],
    prompt: 'Tell me about the vessel manning requirements and operations.',
  },
  {
    id: 'jobset',
    label: 'Job Set',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
        <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
      </svg>
    ),
    color: 'from-orange-500/20 to-amber-500/20 border-orange-500/30',
    activeColor: 'bg-orange-500/20 border-orange-400 text-orange-300',
    iconColor: 'text-orange-400',
    items: [
      '2nd Mate: 2nd Deck setup  Float  Lookout  Dive Step/Slide Life Guard  Lunch  Ice Cream/Comment Cards',
      'Naturalist: 2nd deck setup  Hot Breakfast  Swim Shadow  Bar Float/Glass Bottom  Lunch Bar  Pursing',
      'Lead Swim: Hot Breakfast station/Cook  Waiver table/Greet  Wetsuit/RG sales  Tie up/Far Life Guard  Cocktails/Table service',
      'Galley: Setup/Supply check  Cold Breakfast  Wetsuits/RG Sales  Squeegee/Heads/Trash  Lunch Set up & Serve  Galley Clean up',
      'Bow Help: 3rd Deck setup  Greet/Hot breakfast  Bow Help/Dive Flag  Close Lifeguard  Water/Drink service  Gear clean/Booze sweep',
      'Mid Lifeguard: 1st deck setup  Gangplank/Breakwall  Mid Lifeguard  Underway Heads/Trash  Table service/Gear sweep  Fin stock/Booze sweep',
    ],
    emergency: [
      { role: '2nd Mate', mob: 'Life Ring/ Clear swim step/ Crowd Control', fire: 'Primary fire hose/ extinguisher handler', abandon: "PFD's/ Assist Pax water entry" },
      { role: 'Naturalist', mob: 'Prep O2/ AED/ First aid', fire: 'Crowd Control', abandon: 'Launch Life Rafts' },
      { role: 'Lead Swim', mob: 'Don Rescue vest, Rescue swimmer', fire: 'Secondary Hose Handler', abandon: 'Assist with Life Rafts' },
      { role: 'Galley', mob: 'Crowd Control', fire: 'Direct Passengers upwind of Fire', abandon: 'Crowd control/ assist' },
      { role: 'Bow Help', mob: 'Keep lookout', fire: 'Standby to drop dampeners', abandon: 'Gather communication devices' },
      { role: 'Mid Lifeguard', mob: 'Crowd Control', fire: "Don PFD's/ Launch life rafts", abandon: 'Gather first aid/ medical kit' },
    ],
    prompt: 'What are the daily job set responsibilities for each crew role on Calypso?',
    stationBillPrompt: 'What are the station bill emergency duties for each crew role during Man Overboard, Fire, and Abandon Ship?',
  },
  {
    id: 'crewmanuals',
    label: 'Crew Manuals',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>
      </svg>
    ),
    color: 'from-indigo-500/20 to-blue-500/20 border-indigo-500/30',
    activeColor: 'bg-indigo-500/20 border-indigo-400 text-indigo-300',
    iconColor: 'text-indigo-400',
    items: [],
    prompt: '',
  },
  // Weather tab removed  functionality moved to weather icon on the home dashboard
  {
    id: 'menus',
    label: 'Menus',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/>
        <path d="M7 2v20"/>
        <path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7"/>
      </svg>
    ),
    color: 'from-rose-500/20 to-pink-500/20 border-rose-500/30',
    activeColor: 'bg-rose-500/20 border-rose-400 text-rose-300',
    iconColor: 'text-rose-400',
    items: [],
    prompt: '',
  },
] as const;

const COI_VESSELS = ['Calypso', 'Malolo', 'Quicksilver'] as const;

type CoiVessel = typeof COI_VESSELS[number];

// Returns days remaining until a date string like "12 Apr 2027". Negative = already expired.
function coiDaysRemaining(dateStr: string): number {
  const expiry = new Date(dateStr);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  expiry.setHours(0, 0, 0, 0);
  return Math.round((expiry.getTime() - now.getTime()) / 86_400_000);
}

const COI_DATA: Record<CoiVessel, { items: string[]; prompt: string; docUrl: string; expiryDate: string }> = {
  Calypso: {
    expiryDate: '12 Apr 2027',
    items: [
      'Vessel: CALYPSO  Official No. 1254243  Call Sign WDJ3970  Passenger (Inspected)',
      'Hailing Port: Maalaea, HI  Hull: Aluminum  1320 HP  Diesel Reduction  Built: Honolulu, HI (2017)',
      'Owner/Operator: Kahikolu Ltd, PO Box 3059, Wailuku, HI 96793',
      'COI Certified: 12 Apr 2022  Expires: 12 Apr 2027',
      'Manning: 1 Master + 5 Deckhands  Max persons: 163 (149 passengers + 8 crew + others)',
      'Route: Lakes, Bays & Sounds + Limited Coastwise  Pacific Ocean, HI, not more than 20 miles from a harbor of safe refuge',
      'Deck limits: max 80 passengers on 2nd deck  max 30 on 3rd deck  Underwater viewing compartment closed while underway or after dark',
      'Whale Watch / Dinner Cruise: deckhands may reduce to 3  NO in-water passenger activities while manning is reduced',
      'Speed limits by wave height: <1.5 ft  29 kts  34.5 ft  20 kts  67.5 ft  16 kts  >13 ft  seek shelter',
      'Lifesaving: 163 adult life preservers  17 child PFDs  3 ring buoys  4 life floats (88-person capacity)  EPIRB: YES',
      'Fire: 1 fire pump  Halocarbon fixed systems (port & stbd machinery spaces, 1,250 cu ft each)  Extinguishers: 110-B:C, 22-A, 240-B:C',
      'Hull exam: Last 04 Jun 2025  Next 30 Jun 2027  Stability Letter issued 09 Jul 2025 by Marine Safety Center',
      'If vessel/passengers exceed 12 hrs in any 24-hr period, an alternate Master and crew must be provided',
      'One child-size life preserver required for every person weighing less than 90 lbs',
    ],
    prompt: 'Tell me about the Calypso Certificate of Inspection  manning, routes, safety equipment, and operating limits.',
    docUrl: 'https://drive.google.com/drive/folders/1sV6X3BOxspviPSpqFgHaoz1F5tJOWG1M',
  },
  Malolo: {
    expiryDate: '31 Aug 2026',
    items: [
      'Vessel: MALOLO  Official No. 592928  Call Sign WCP9808  Passenger (Inspected)',
      'Hailing Port: Maalaea, HI  Hull: FRP (Fiberglass)  230 HP  Diesel  Built: Honolulu, HI (1978)',
      'Owner: Kahikolu Ltd, 150 Lahainaluna Rd, Lahaina, HI 96761  Operator: Idle Wild Charters, Inc.',
      'COI Certified: 31 Aug 2021  Expires: 31 Aug 2026',
      'Manning: 1 Master + 1 Deckhand  Max persons: 72 (66 passengers + 4 other persons in crew)',
      'Route: Lakes, Bays & Sounds + Limited Coastwise  Pacific Ocean, HI coasts of Maui, Lanai & Molokai, not more than 20 miles from a harbor of safe refuge',
      'Lifesaving: 72 adult life preservers  8 child PFDs  1 ring buoy (with light & line)  2 life floats (36-person capacity)  EPIRB: YES',
      'Fire: 1 fire pump  Halocarbon fixed systems (port & stbd engine rooms, 275 cu ft each)  Extinguishers: 110-B:C, 140-B:C',
      'Hull exam (Drydock): Last 22 Oct 2024  Next 31 Oct 2026  Stability Letter issued 06 Mar 2023 by Marine Safety Center',
      'If vessel/passengers exceed 12 hrs in any 24-hr period, an alternate Master and crew must be provided',
      'One child-size life preserver required for every person weighing less than 90 lbs',
    ],
    prompt: 'Tell me about the Malolo Certificate of Inspection  manning, routes, safety equipment, and operating limits.',
    docUrl: 'https://drive.google.com/drive/folders/1qAXh3dP922aOWKqKSnrVaEYAwxUte9er',
  },
  Quicksilver: {
    expiryDate: '13 Dec 2028',
    items: [
      'Vessel: QUICKSILVER  Official No. 1144887  Call Sign WDH2369  Passenger (Inspected)',
      'Hailing Port: Maalaea, HI  Hull: Aluminum  1200 HP  Diesel Reduction  Built: Jeanerette, LA (2003)',
      'Owner: Kahikolu Ltd, PO Box 3059, Wailuku, HI 96793  Operator: Sumner H Bates, Incorporated',
      'COI Certified: 13 Dec 2023  Expires: 13 Dec 2028',
      'Manning: 1 Master + 2 Deckhands  Max persons: 152 (149 passengers + 0 other persons in crew)',
      'Route: Lakes, Bays & Sounds + Limited Coastwise  Pacific Ocean, Hawaiian Islands, not more than 20 nautical miles from a harbor of safe refuge',
      'Dinner Cruise: max 86 people total (80 passengers) on vessel with tables  Max 72 passengers on upper deck',
      'In-water activities: 1 required deckhand may enter water while moored or at anchor (per COI conditions)',
      'Annual internal structural exams required per 46 CFR 176.600 and MSM Vol. II, Section B., Chap. 4-A-8',
      'Lifesaving: 152 adult life preservers  16 child PFDs  1 ring buoy (with light & line)  4 life floats (76-person capacity)  EPIRB: YES',
      'Fire: 1 fire pump  Halocarbon fixed systems (port & stbd engine rooms, 500 cu ft each)  Extinguishers: 440-B:C  Hose: Main Deck, 11.5" dia, 50 ft',
      'Hull exam (Drydock): Last 05 Dec 2023  Next 31 Dec 2025  Stability Letter issued 27 May 2011 by Marine Safety Center',
      'If vessel/passengers exceed 12 hrs in any 24-hr period, an alternate Master and crew must be provided',
      'One child-size life preserver required for every person weighing less than 90 lbs',
    ],
    prompt: 'Tell me about the Quicksilver Certificate of Inspection  manning, routes, safety equipment, and operating limits.',
    docUrl: 'https://drive.google.com/drive/folders/1RxUnl20h-nr1-Z2K9O7WUJVGXEqoFGK5',
  },
};

export interface TopicTabsHandle {
  openTab: (id: string) => void;
}

/* What the Crew Resources screen is showing: the list of doors, or one open section. */
type CrewResourcesView =
  | { door: 'home' }
  | { door: 'section'; id: Exclude<CrewResourceId, 'mooring' | 'devicecodes'> };

const CREW_MANUAL_LINKS_LEGACY = [
  {
    id: 'safety-ops',
    title: 'Crew Safety Operations',
    detail: 'Updated 7-9-2025  36 topics',
    href: 'https://files.taskade.com/space-files/8596488a-c2df-4a7d-bb0c-5bcfe359f287/original/Crew safety operations manual.pdf',
  },
  {
    id: 'employee',
    title: 'Employee Manual',
    detail: 'Updated 12-6-2019  60 sections',
    href: 'https://files.taskade.com/space-files/bf0a137a-509d-4102-99b0-cbed62f35338/original/Boat Crew Manual.pdf',
  },
];

const CREW_MENU_LINKS_LEGACY = [
  {
    id: 'breakfast',
    title: 'Breakfast Menu',
    detail: 'Morning snorkel charter',
    viewHref: 'https://www.pacificwhale.org/tours/breakfast-tour/',
    qrLabel: 'Breakfast Menu',
    qrUrl: 'https://www.pacificwhale.org/tours/breakfast-tour/',
  },
  {
    id: 'lunch',
    title: 'Lunch Menu',
    detail: 'Midday charter service',
    viewHref: 'https://www.pacificwhale.org/tours/lunch-tour/',
    qrLabel: 'Lunch Menu',
    qrUrl: 'https://www.pacificwhale.org/tours/lunch-tour/',
  },
  {
    id: 'dinner',
    title: 'Dinner Menu',
    detail: 'Evening & sunset cruise',
    viewHref: 'https://www.pacificwhale.org/tours/dinner-tour/',
    qrLabel: 'Dinner Menu',
    qrUrl: 'https://www.pacificwhale.org/tours/dinner-tour/',
  },
  {
    id: 'cocktail',
    title: 'Cocktail Menu',
    detail: 'Malolo Sunset  8 signature drinks',
    viewImage: 'cocktail' as const,
    qrLabel: 'Cocktail Menu',
    qrUrl: 'https://files.taskade.com/space-files/f859a2c3-b5cb-47b7-bf41-0d3d80bb4859/original/37E9C565-FD34-43EF-AC76-F1DB0539F378.png',
  },
  {
    id: 'recipe',
    title: 'Crew Recipe Card',
    detail: 'Exact measures  build instructions',
    viewImage: 'recipe' as const,
    qrLabel: 'Crew Recipe Card',
    qrUrl: 'https://files.taskade.com/space-files/91c32efa-a22f-43c0-9934-4aeadca6d533/original/F883F52D-A950-4926-B5F2-29672369547B.png',
  },
];

const TopicTabs = React.forwardRef<
  TopicTabsHandle,
  { onEnter: (prompt?: string) => void; onOpenQuiz?: () => void; onBack?: () => void }
>(
function TopicTabs({ onEnter, onOpenQuiz, onBack }, ref) {
  const [resourceView, setResourceView] = useState<CrewResourcesView>({ door: 'home' });
  const [checklistVessel, setChecklistVessel] = useState<CoiChecklistVessel | null>(null);
  const [showTBoatModal, setShowTBoatModal] = useState(false);
  const [showCfrWizard, setShowCfrWizard] = useState(false);
  const [mooringMapsOpen, setMooringMapsOpen] = useState(false);
  const [squareCodesOpen, setSquareCodesOpen] = useState(false);
  const [cocktailMenuOpen, setCocktailMenuOpen] = useState(false);
  const [recipeCardOpen, setRecipeCardOpen] = useState(false);
  const [menuQr, setMenuQr] = useState<{ label: string; url: string } | null>(null);

  const goHome = useCallback(() => setResourceView({ door: 'home' }), []);

  React.useImperativeHandle(ref, () => ({
    openTab: (id: string) => {
      if (id === 'mooring') { setMooringMapsOpen(true); return; }
      if (id === 'devicecodes') { setSquareCodesOpen(true); return; }
      setResourceView({ door: 'section', id: id as Exclude<CrewResourceId, 'mooring' | 'devicecodes'> });
    },
  }), []);

  /* A phone Back gesture, or the browser Back button, steps out of a section to the door
     list before it leaves the screen altogether. */
  useEffect(() => {
    if (resourceView.door === 'home') return;
    window.history.pushState({ ...(window.history.state ?? {}), crewResource: resourceView.id }, '');
    const onPop = () => setResourceView({ door: 'home' });
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [resourceView]);

  const openResource = (id: CrewResourceId) => {
    if (id === 'mooring') { setMooringMapsOpen(true); return; }
    if (id === 'devicecodes') { setSquareCodesOpen(true); return; }
    setResourceView({ door: 'section', id });
  };

  const crewTabs = TABS as unknown as ReadonlyArray<CrewTab>;

  const openMenuImage = (kind: 'cocktail' | 'recipe') => {
    if (kind === 'cocktail') setCocktailMenuOpen(true);
    else setRecipeCardOpen(true);
  };

  return (
    <div className="w-full">
      {resourceView.door === 'home' ? (
        <CrewResourcesHome onBack={() => onBack?.()} onOpen={openResource} />
      ) : (
        <CrewResourcePage
          id={resourceView.id}
          tabs={crewTabs}
          coiVessels={COI_VESSELS}
          coiData={COI_DATA}
          coiDaysRemaining={coiDaysRemaining}
          crewManuals={CREW_MANUAL_LINKS}
          menus={CREW_MENU_LINKS}
          onBack={goHome}
          onAsk={(prompt) => onEnter(prompt)}
          onOpenQuiz={onOpenQuiz}
          onOpenCocktail={() => openMenuImage('cocktail')}
          onOpenRecipe={() => openMenuImage('recipe')}
          onOpenQr={(label, url) => setMenuQr({ label, url })}
          onOpenCoiChecklist={(vessel) => setChecklistVessel(vessel as CoiChecklistVessel)}
          onOpenTBoat={() => setShowTBoatModal(true)}
          onOpenCfr={() => setShowCfrWizard(true)}
        />
      )}

      {/* Mooring Maps and the Square Device Code Library keep their own screens and data. */}
      {mooringMapsOpen && <CrewMooringMaps onClose={() => setMooringMapsOpen(false)} />}
      {squareCodesOpen && <SquareDeviceCodesModal onClose={() => setSquareCodesOpen(false)} />}
      {checklistVessel && <CoiChecklist vessel={checklistVessel} onClose={() => setChecklistVessel(null)} />}
      {showTBoatModal && <TBoatInspectionModal onClose={() => setShowTBoatModal(false)} />}

      {/* CFR Subchapter T Wizard */}
      {showCfrWizard && (
        <CfrWizardModal onClose={() => setShowCfrWizard(false)} />
      )}

      {/* Recipe Card opens in the shared crew frame, so it carries one Back control. */}
      {recipeCardOpen && (
        <CrewImageViewer
          title="Crew Recipe Card"
          subtitle="Malolo Sunset Cruise kitchen card"
          imageUrl="https://files.taskade.com/space-files/91c32efa-a22f-43c0-9934-4aeadca6d533/original/F883F52D-A950-4926-B5F2-29672369547B.png"
          imageAlt="Malolo Sunset Crew Recipe Card"
          onClose={() => setRecipeCardOpen(false)}
        />
      )}

      {/* Cocktail Menu image viewer */}
      {cocktailMenuOpen && (
        <CrewImageViewer
          title="Cocktail Menu"
          subtitle="Malolo Sunset drinks list"
          imageUrl="https://files.taskade.com/space-files/f859a2c3-b5cb-47b7-bf41-0d3d80bb4859/original/37E9C565-FD34-43EF-AC76-F1DB0539F378.png"
          imageAlt="Malolo Sunset Cocktail Menu"
          onClose={() => setCocktailMenuOpen(false)}
        />
      )}

      {/* Menu QR modal */}
      {menuQr && (
        <MenuQrModal
          label={menuQr.label}
          url={menuQr.url}
          onClose={() => setMenuQr(null)}
        />
      )}
    </div>
  );
});

// 
// Boat Documents Button
// 
const BOAT_DOCUMENT_VESSELS = [
  { label: 'Calypso', url: 'https://drive.google.com/drive/folders/1sV6X3BOxspviPSpqFgHaoz1F5tJOWG1M' },
  { label: 'Malolo', url: 'https://drive.google.com/drive/folders/1qAXh3dP922aOWKqKSnrVaEYAwxUte9er' },
  { label: 'Quicksilver', url: 'https://drive.google.com/drive/folders/1RxUnl20h-nr1-Z2K9O7WUJVGXEqoFGK5' },
] as const;

// 
// 
// Menu QR Modal  guests scan to view menu on their own device
// 
interface MenuQrModalProps {
  label: string;
  url: string;
  onClose: () => void;
}
function MenuQrModal({ label, url, onClose }: MenuQrModalProps) {
  const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(url)}&color=2d0a14&bgcolor=ffffff&qzone=2&format=png`;
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* ignore */ }
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div
        className="relative z-10 w-full max-w-xs rounded-2xl border border-rose-700/50 shadow-2xl shadow-black/70 overflow-hidden"
        style={{ background: 'linear-gradient(145deg, #2d0a14 0%, #1a0509 100%)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top accent */}
        <div className="h-1 w-full bg-gradient-to-r from-rose-600 via-pink-500 to-orange-400" />

        {/* Close */}
        <button
          onClick={onClose}
          className="absolute right-3 top-4 flex h-7 w-7 items-center justify-center rounded-full text-white/40 transition-colors hover:bg-white/10 hover:text-white"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>

        <div className="px-6 pb-6 pt-5 flex flex-col items-center gap-4">
          {/* Header */}
          <div className="text-center">
            <div className="flex items-center justify-center gap-2 mb-1">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fb7185" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>
                <path d="M14 14h1v1h-1zm3 0h1v1h-1zm3 0v1h-1v-1zm-6 3h1v1h-1zm3 0h1v1h-1zm3 0h-1v1h1z"/>
              </svg>
              <p className="text-[11px] font-bold uppercase tracking-widest text-rose-400/80">Scan to View</p>
            </div>
            <p className="text-base font-bold text-white">{label}</p>
            <p className="text-[11px] text-rose-400/60 mt-0.5">Guest scans with their camera</p>
          </div>

          {/* QR Code */}
          <div className="flex justify-center">
            <div className="rounded-2xl border-2 border-rose-700/40 bg-white p-3 shadow-lg shadow-black/40">
              <img
                src={qrSrc}
                alt={`QR code for ${label}`}
                className="h-[220px] w-[220px] block rounded-lg"
              />
            </div>
          </div>

          {/* Instruction */}
          <p className="text-center text-[11px] text-rose-300/50 leading-relaxed">
            Point any phone camera at this code  opens instantly, no app needed
          </p>

          {/* Copy link */}
          <div className="flex w-full gap-2 items-stretch">
            <div className="flex-1 min-w-0 rounded-xl border border-rose-800/40 bg-rose-950/50 px-3 py-2 flex items-center overflow-hidden">
              <p className="truncate text-[10px] text-rose-400/60 font-mono w-full">{url}</p>
            </div>
            <button
              onClick={handleCopy}
              className={`shrink-0 flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-semibold border transition-all duration-200 ${
                copied
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                  : 'bg-rose-500/15 text-rose-300 border-rose-600/30 hover:bg-rose-500/25'
              }`}
            >
              {copied ? (
                <>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12"/>
                  </svg>
                  Copied!
                </>
              ) : (
                <>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
                  </svg>
                  Copy
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// 
// Social QR Modal
// 
interface SocialQrModalProps {
  vessel: string;
  url: string;
  platformName: string;
  onClose: () => void;
}
function SocialQrModal({ vessel, url, platformName, onClose }: SocialQrModalProps) {
  const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(url)}&color=0a1628&bgcolor=ffffff&qzone=2&format=png`;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4" onClick={onClose}>
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      {/* Card */}
      <div
        className="relative z-10 w-full max-w-xs rounded-2xl border border-sky-700/50 bg-sky-950 p-6 shadow-2xl shadow-black/70"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close */}
        <button
          onClick={onClose}
          className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full text-white/40 transition-colors hover:bg-white/10 hover:text-white"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>

        {/* Header */}
        <div className="mb-4 text-center">
          <p className="text-[11px] font-bold uppercase tracking-widest text-sky-500/70">Share via QR</p>
          <p className="mt-0.5 text-base font-bold text-white">{vessel}</p>
          <p className="text-xs text-sky-400/70">{platformName}</p>
        </div>

        {/* QR Code */}
        <div className="flex justify-center">
          <div className="rounded-xl border border-sky-700/40 bg-white p-3 shadow-lg">
            <img
              src={qrSrc}
              alt={`QR code for ${vessel} ${platformName}`}
              className="h-[220px] w-[220px] block"
            />
          </div>
        </div>

        {/* Instructions */}
        <p className="mt-4 text-center text-[11px] text-sky-400/60 leading-relaxed">
          Guest scans with phone camera to open the {platformName} review page directly
        </p>

        {/* Open link */}
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-sky-700/40 bg-sky-900/40 py-2 text-xs font-semibold text-sky-300 transition-colors hover:bg-sky-800/50 hover:text-white"
        >
          Open page
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
            <polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
          </svg>
        </a>
      </div>
    </div>
  );
}

// Social Vessel Dropdown  Facebook / Instagram vessel picker
// 
interface SocialVesselDropdownProps {
  btnClass: string;        // Tailwind hover/active classes for the trigger button
  vessels: { label: string; url: string }[];
  icon: React.ReactNode;
  platformName: string;
}
function SocialVesselDropdown({ btnClass, vessels, icon, platformName }: SocialVesselDropdownProps) {
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState<{ vessel: string; url: string } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <>
      <div ref={ref} className="relative w-full">
        <button
          onClick={() => setOpen((o) => !o)}
          aria-label="Choose vessel"
          className={`flex w-full aspect-square items-center justify-center rounded-xl border border-sky-800/50 bg-sky-950/40 text-sky-400 backdrop-blur-sm transition-all duration-200 active:scale-90 ${btnClass}`}
        >
          {icon}
        </button>
        {open && (
          <>
            {/* backdrop to close on outside tap */}
            <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
            <div className="absolute bottom-full left-1/2 z-50 mb-2 w-48 -translate-x-1/2 overflow-hidden rounded-xl border border-sky-700/50 bg-sky-950 py-1 shadow-xl shadow-black/60 backdrop-blur-md">
              <p className="px-3 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-widest text-sky-500/70">Choose vessel</p>
              {vessels.map(({ label, url }) => (
                <div key={label} className="flex items-center gap-1 px-2 py-1 hover:bg-sky-800/40 transition-colors">
                  {/* Vessel link */}
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setOpen(false)}
                    className="flex flex-1 items-center gap-2 py-1 text-sm font-medium text-sky-300 hover:text-white"
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500/60" />
                    {label}
                  </a>
                  {/* Share / QR button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpen(false);
                      setQr({ vessel: label, url });
                    }}
                    title={`Share ${label} QR`}
                    className="flex items-center gap-1 rounded-md border border-sky-600/40 bg-sky-800/40 px-2 py-1 text-[10px] font-bold text-sky-300 transition-colors hover:bg-sky-600/50 hover:text-white active:scale-95"
                  >
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/>
                      <rect x="3" y="14" width="7" height="7" rx="1"/>
                      <path d="M14 14h3v3m0 4v-4h4M14 21h4"/>
                    </svg>
                    Share
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* QR Modal */}
      {qr && (
        <SocialQrModal
          vessel={qr.vessel}
          url={qr.url}
          platformName={platformName}
          onClose={() => setQr(null)}
        />
      )}
    </>
  );
}

const GoogleDriveIcon = () => (
  <svg width="16" height="16" viewBox="0 0 87.3 78" fill="none" xmlns="http://www.w3.org/2000/svg" className="shrink-0">
    <path d="M6.6 66.85l3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H0c0 1.55.4 3.1 1.2 4.5z" fill="#0066da"/>
    <path d="M43.65 25L29.9 1.2C28.55 2 27.4 3.1 26.6 4.5L1.2 48.5C.4 49.9 0 51.45 0 53h27.5z" fill="#00ac47"/>
    <path d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H60l5.85 11.75z" fill="#ea4335"/>
    <path d="M43.65 25L57.4 1.2C56.05.4 54.5 0 52.95 0H34.35c-1.55 0-3.1.4-4.45 1.2z" fill="#00832d"/>
    <path d="M60.1 53H27.5L13.75 76.8c1.35.8 2.9 1.2 4.45 1.2h50.9c1.55 0 3.1-.4 4.45-1.2z" fill="#2684fc"/>
    <path d="M73.4 26.5l-12.8-22.2C59.8 2.9 58.65 1.8 57.3 1L43.55 25 60.05 53h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00"/>
  </svg>
);

function BoatDocumentsButton() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div ref={ref} className="relative mt-3 flex justify-center">
      <button
        onClick={() => setOpen((o) => !o)}
        className="group flex items-center justify-center gap-2.5 rounded-full border border-sky-600/50 bg-sky-950/40 px-7 py-3 text-sm font-semibold text-sky-300 backdrop-blur-sm transition-all duration-200 hover:border-sky-400/70 hover:bg-sky-900/50 hover:text-white hover:shadow-[0_0_20px_rgba(14,165,233,0.2)] font-fredoka"
      >
        <GoogleDriveIcon />
        Boat Documents
        <svg
          width="12" height="12" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
          className={`shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <>
          {/* Mobile: centered modal */}
          <div className="fixed inset-x-4 z-[9999] sm:hidden flex flex-col rounded-2xl border border-sky-700/50 bg-sky-950 shadow-2xl shadow-black/80 backdrop-blur-md" style={{ top: '50%', transform: 'translateY(-50%)', maxHeight: '80dvh' }}>
            <div className="flex shrink-0 items-center justify-between border-b border-sky-800/60 px-4 py-3">
              <span className="text-xs font-semibold uppercase tracking-widest text-sky-500">Boat Documents</span>
              <button onClick={() => setOpen(false)} className="text-sky-500 hover:text-white transition-colors">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div className="overflow-y-auto overscroll-contain">
            {BOAT_DOCUMENT_VESSELS.map(({ label, url }) =>
              url ? (
                <a
                  key={label}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpen(false)}
                  className="flex w-full items-center gap-3 px-4 py-4 text-base font-medium text-sky-300 transition-colors active:bg-sky-800/60 hover:bg-sky-800/50 hover:text-white border-b border-sky-900/60 last:border-b-0"
                >
                  <GoogleDriveIcon />
                  {label}
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="ml-auto shrink-0 opacity-40">
                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
                  </svg>
                </a>
              ) : (
                <div key={label} className="flex w-full items-center gap-3 px-4 py-4 text-base font-medium text-sky-500/50 border-b border-sky-900/60 last:border-b-0 cursor-not-allowed">
                  <GoogleDriveIcon />
                  {label}
                  <span className="ml-auto text-[10px] text-sky-600">Coming soon</span>
                </div>
              )
            )}
            </div>
          </div>

          {/* Desktop: standard dropdown */}
          <div className="absolute top-full left-1/2 z-50 mt-2 w-48 -translate-x-1/2 overflow-hidden rounded-xl border border-sky-700/50 bg-sky-950 shadow-xl shadow-black/60 backdrop-blur-md hidden sm:block">
            {BOAT_DOCUMENT_VESSELS.map(({ label, url }) =>
              url ? (
                <a
                  key={label}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpen(false)}
                  className="flex w-full items-center gap-2.5 px-4 py-3 text-sm font-medium text-sky-300 transition-colors hover:bg-sky-800/50 hover:text-white"
                >
                  <GoogleDriveIcon />
                  {label}
                </a>
              ) : (
                <div key={label} className="flex w-full items-center gap-2.5 px-4 py-3 text-sm font-medium text-sky-500/60 cursor-not-allowed">
                  <GoogleDriveIcon />
                  {label}
                  <span className="ml-auto text-[10px] text-sky-600">Soon</span>
                </div>
              )
            )}
          </div>
        </>
      )}
    </div>
  );
}

// 
// Maintenance Logs Button
// 
const FLEET_MAINTENANCE_URL = 'https://www.taskade.com/d/474wkz2BmbpiHfbW';

const MAINTENANCE_VESSELS = [
  { label: 'Fleet Maintenance', url: FLEET_MAINTENANCE_URL },
  { label: 'Calypso', url: 'https://docs.google.com/spreadsheets/d/1cvvupUNyQYfXNojNeH_EpUXqdxkGU3UVHvPLPAqDBQA/edit?usp=drivesdk' },
  { label: 'Malolo', url: 'https://docs.google.com/spreadsheets/d/14i4JGidl-joUETz2zr9H1OVBqJGF8V-4Wv6ab0hCU_8/edit?usp=drivesdk' },
  { label: 'Quicksilver', url: 'https://docs.google.com/spreadsheets/d/1XabhiGYC3ZdFQTsMn66Pb39GspVwSgskgA5RcV_OQRU/edit?usp=drivesdk' },
] as const;

function MaintenanceLogsButton() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div ref={ref} className="relative mt-3 flex justify-center">
      <button
        onClick={() => setOpen((o) => !o)}
        className="group flex items-center justify-center gap-2.5 rounded-full border border-sky-600/50 bg-sky-950/40 px-7 py-3 text-sm font-semibold text-sky-300 backdrop-blur-sm transition-all duration-200 hover:border-sky-400/70 hover:bg-sky-900/50 hover:text-white hover:shadow-[0_0_20px_rgba(14,165,233,0.2)] font-fredoka"
      >
        {/* Wrench icon */}
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
        </svg>
        Maintenance Logs
        <svg
          width="12" height="12" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
          className={`shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <>
          {/* Mobile: centered modal */}
          <div className="fixed inset-x-4 z-[9999] sm:hidden flex flex-col rounded-2xl border border-sky-700/50 bg-sky-950 shadow-2xl shadow-black/80 backdrop-blur-md" style={{ top: '50%', transform: 'translateY(-50%)', maxHeight: '80dvh' }}>
            <div className="flex shrink-0 items-center justify-between border-b border-sky-800/60 px-4 py-3">
              <span className="text-xs font-semibold uppercase tracking-widest text-sky-500">Maintenance Logs</span>
              <button onClick={() => setOpen(false)} className="text-sky-500 hover:text-white transition-colors">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div className="overflow-y-auto overscroll-contain">
            {MAINTENANCE_VESSELS.map(({ label, url }) => (
              <a
                key={label}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
                className="flex w-full items-center gap-3 px-4 py-4 text-base font-medium text-sky-300 transition-colors active:bg-sky-800/60 hover:bg-sky-800/50 hover:text-white border-b border-sky-900/60 last:border-b-0"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 opacity-60">
                  <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                </svg>
                {label}
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="ml-auto shrink-0 opacity-40">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
                </svg>
              </a>
            ))}
            </div>
          </div>

          {/* Desktop: standard dropdown */}
          <div className="absolute top-full left-1/2 z-50 mt-2 w-44 -translate-x-1/2 overflow-hidden rounded-xl border border-sky-700/50 bg-sky-950 shadow-xl shadow-black/60 backdrop-blur-md hidden sm:block">
            {MAINTENANCE_VESSELS.map(({ label, url }) =>
              url ? (
                <a
                  key={label}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpen(false)}
                  className="flex w-full items-center gap-2.5 px-4 py-3 text-sm font-medium text-sky-300 transition-colors hover:bg-sky-800/50 hover:text-white"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 opacity-60">
                    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                  </svg>
                  {label}
                </a>
              ) : (
                <div
                  key={label}
                  className="flex w-full items-center gap-2.5 px-4 py-3 text-sm font-medium text-sky-500/60 cursor-not-allowed"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 opacity-40">
                    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                  </svg>
                  {label}
                  <span className="ml-auto text-[10px] text-sky-600">Soon</span>
                </div>
              )
            )}
          </div>
        </>
      )}
    </div>
  );
}

// 
// Commission Reports Button
// 
const COMMISSION_VESSELS = [
  { label: 'Calypso',      url: 'https://docs.google.com/spreadsheets/d/19-kYdTDKjJAXpJuTOlBIPBncoIK57FQ0AlSqCsBzZ8Q/edit?usp=drivesdk' },
  { label: 'Malolo',       url: 'https://docs.google.com/spreadsheets/d/1tsy5evkWMAqmpKMHC-r-5ub5iN51T_mITCk6TVYLQUc/edit?usp=drivesdk' },
  { label: 'Quicksilver',  url: 'https://docs.google.com/spreadsheets/d/15vJ82KPsVDyv4EklTdDjU6jFgYlJw-wekxs8EIsPqsk/edit?usp=drivesdk' },
] as const;

const CommissionSheetsIcon = () => (
  <svg width="16" height="16" viewBox="0 0 87.3 78" fill="none" xmlns="http://www.w3.org/2000/svg" className="shrink-0">
    <path d="M6.6 66.85l3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H0c0 1.55.4 3.1 1.2 4.5z" fill="#0066da"/>
    <path d="M43.65 25L29.9 1.2C28.55 2 27.4 3.1 26.6 4.5L1.2 48.5C.4 49.9 0 51.45 0 53h27.5z" fill="#00ac47"/>
    <path d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H60l5.85 11.75z" fill="#ea4335"/>
    <path d="M43.65 25L57.4 1.2C56.05.4 54.5 0 52.95 0H34.35c-1.55 0-3.1.4-4.45 1.2z" fill="#00832d"/>
    <path d="M60.1 53H27.5L13.75 76.8c1.35.8 2.9 1.2 4.45 1.2h50.9c1.55 0 3.1-.4 4.45-1.2z" fill="#2684fc"/>
    <path d="M73.4 26.5l-12.8-22.2C59.8 2.9 58.65 1.8 57.3 1L43.55 25 60.05 53h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00"/>
  </svg>
);

function CommissionReportsButton({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="relative mt-3 flex justify-center">
      <button
        onClick={onOpen}
        className="group flex items-center justify-center gap-2.5 rounded-full border border-emerald-600/50 bg-emerald-950/40 px-7 py-3 text-sm font-semibold text-emerald-300 backdrop-blur-sm transition-all duration-200 hover:border-emerald-400/70 hover:bg-emerald-900/50 hover:text-white hover:shadow-[0_0_20px_rgba(34,197,94,0.2)] font-fredoka"
      >
        <CommissionSheetsIcon />
        Commission Reports
      </button>
    </div>
  );
}

// 
// Safety Card  Language Picker Sheet
// 

const SAFETY_APP_BASE = 'https://calypso-safety-portal-4145.taskade.app';

function safetyCardUrl(langCode: string) {
  return `${SAFETY_APP_BASE}/#safety-card?lang=${langCode}`;
}

function safetyCardQrUrl(langCode: string) {
  const target = safetyCardUrl(langCode);
  return `https://api.qrserver.com/v1/create-qr-code/?size=260x260&data=${encodeURIComponent(target)}&color=f97316&bgcolor=0d1f3c&qzone=2&format=png`;
}

function SafetyCardLanguagePicker({ onSelect, onClose }: {
  onSelect: (lang: Language) => void;
  onClose: () => void;
}) {
  const [highlighted, setHighlighted] = useState<Language>(LANGUAGES[0]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  const handleCopy = () => {
    navigator.clipboard.writeText(safetyCardUrl(highlighted.code)).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col justify-end">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={onClose} />
      <div
        className="relative z-10 rounded-t-3xl bg-[#0d1f35] border-t border-orange-700/40 shadow-2xl"
        style={{ animation: 'slideUp 0.28s cubic-bezier(0.32,0.72,0,1) both' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500/20 border border-orange-500/30">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#f97316" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
              </svg>
            </div>
            <div>
              <h3 className="text-base font-extrabold text-white">Safety Card</h3>
              <p className="text-xs text-orange-400/70 mt-0.5">Select language  Scan QR  Open on device</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close safety card"
            className="flex min-h-12 min-w-12 items-center justify-center rounded-full bg-slate-700/60 text-slate-200 transition-colors hover:bg-slate-600/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <div className="h-px bg-slate-700/50 mx-5 mb-3" />

        {/* Body: language list + QR side by side */}
        <div className="flex gap-0 px-3 pb-6" style={{ maxHeight: '68vh' }}>

          {/* Language list */}
          <div className="flex-1 overflow-y-auto pr-2 min-w-0">
            {LANGUAGES.map(lang => {
              const isActive = lang.code === highlighted.code;
              return (
                <button
                  key={lang.code}
                  onClick={() => setHighlighted(lang)}
                  className={`w-full flex items-center gap-2.5 px-3 py-3 rounded-2xl mb-1 text-left transition-all ${
                    isActive
                      ? 'bg-orange-500/20 border border-orange-500/40'
                      : 'bg-slate-800/40 border border-transparent hover:bg-slate-700/40'
                  }`}
                >
                  <span className="text-xl leading-none">{lang.flag}</span>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-semibold truncate ${isActive ? 'text-orange-300' : 'text-white'}`}>{lang.nativeLabel}</p>
                    <p className="text-[10px] text-slate-500 truncate">{lang.label}</p>
                  </div>
                  {isActive && (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#f97316" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  )}
                </button>
              );
            })}
          </div>

          {/* QR panel */}
          <div className="flex flex-col items-center gap-3 pl-3 w-[168px] shrink-0">
            <div className="flex flex-col items-center gap-1 text-center">
              <p className="text-[10px] font-bold uppercase tracking-widest text-orange-400">Scan to Open</p>
              <p className="text-xs text-slate-400 leading-snug">
                Guest scans with phone camera  opens in <span className="text-orange-300 font-semibold">{highlighted.nativeLabel}</span>
              </p>
            </div>

            {/* QR code */}
            <div className="flex h-40 w-40 items-center justify-center rounded-2xl border border-orange-700/40 bg-[#0d1f3c] p-2.5">
              <img
                key={highlighted.code}
                src={safetyCardQrUrl(highlighted.code)}
                alt={`Safety Card QR - ${highlighted.label}`}
                className="h-full w-full rounded-lg"
                onError={(e) => {
                  (e.target as HTMLImageElement).src =
                    `https://chart.googleapis.com/chart?cht=qr&chs=200x200&chl=${encodeURIComponent(safetyCardUrl(highlighted.code))}&choe=UTF-8`;
                }}
              />
            </div>

            {/* Open on this device */}
            <button
              onClick={() => { onSelect(highlighted); onClose(); }}
              className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 py-2.5 text-xs font-bold text-white shadow-[0_0_16px_rgba(249,115,22,0.35)] active:scale-95 transition-transform"
            >
              Open on This Device
            </button>

            {/* Copy link */}
            <button
              onClick={handleCopy}
              className="w-full rounded-xl border border-orange-600/40 bg-orange-950/40 py-2 text-[11px] font-semibold text-orange-300 transition-all hover:border-orange-400/60 active:scale-95"
            >
              {copied ? ' Copied!' : 'Copy Link'}
            </button>
          </div>
        </div>
      </div>
      <style>{`
        @keyframes slideUp {
          from { transform: translateY(100%); opacity: 0; }
          to   { transform: translateY(0);    opacity: 1; }
        }
      `}</style>
    </div>
  );
}

// 
// Title Page
// 
// QR Code Modal
// 
// 
// CalypsoLogo  Pirate Frogo logo
// 
const LOGO_SRC =
  'https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg';

function CalypsoLogo({ className = '', isBig = false }: { className?: string; isBig?: boolean }) {
  const heroStyle: React.CSSProperties = {
    ...(isBig ? { width: '100%', height: 'auto', maxHeight: 'clamp(140px, 28vw, 230px)' } : {}),
    filter: 'drop-shadow(0 2px 12px rgba(0,0,0,0.7))',
    objectFit: 'contain',
    objectPosition: 'center',
  };

  return (
    <img
      src={LOGO_SRC}
      alt="Calypso Virtual Assistant"
      className={`${isBig ? 'w-full object-contain' : 'w-auto object-contain'} ${className}`}
      style={heroStyle}
    />
  );
}

// 
// Quick Actions Grid
// 
const QA_PREFS_KEY = 'calypso_qa_prefs_v4';

interface QuickActionsGridProps {
  onEnter: (prompt?: string) => void;
  onOpenSafetyCard: () => void;
  onShowHomebase: () => void;
  onShowQR: () => void;
  onShowParking: () => void;
  onOpenEmergencyTab: () => void;
}

interface QATile {
  id: string;
  label: string;
  sub: string;
  accent: string;
  bg: string;
  icon: React.ReactNode;
  action: () => void;
  bgImage?: string;
}

interface QAPrefs { order: string[]; hidden: string[]; }

function loadQAPrefs(): QAPrefs | null {
  try { return JSON.parse(localStorage.getItem(QA_PREFS_KEY) || 'null'); } catch { return null; }
}
function saveQAPrefs(p: QAPrefs) { localStorage.setItem(QA_PREFS_KEY, JSON.stringify(p)); }

function QuickActionsGrid({ onEnter, onOpenSafetyCard, onShowHomebase, onShowQR, onShowParking, onOpenEmergencyTab }: QuickActionsGridProps) {
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);

  const allTiles: QATile[] = [
    {
      id: 'fareharbor',
      label: 'FareHarbor',
      sub: 'Bookings & Customers',
      accent: '#38bdf8',
      bg: 'linear-gradient(145deg,rgba(14,42,90,0.22) 0%,rgba(7,28,70,0.25) 100%)',
      bgImage: 'https://files.taskade.com/space-files/d5f2111a-c063-495a-a2df-ff8f49973f59/original/IMG_4961.jpeg',
      icon: (
        <img src="https://files.taskade.com/space-files/d5f2111a-c063-495a-a2df-ff8f49973f59/original/IMG_4961.jpeg" alt="FareHarbor" className="w-[26px] h-[26px] object-contain rounded" />
      ),
      action: () => window.open('https://fareharbor.com/login/', '_blank'),
    },
    {
      id: 'homebase',
      label: 'Homebase',
      sub: 'Team & Daily Operations',
      accent: '#34d399',
      bg: 'linear-gradient(145deg,rgba(6,40,28,0.22) 0%,rgba(3,28,18,0.25) 100%)',
      icon: (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
          <polyline points="9 22 9 12 15 12 15 22"/>
        </svg>
      ),
      action: () => {
        if (isIOS) window.open('https://app.joinhomebase.com/accounts/sign-in', '_blank');
        else onShowHomebase();
      },
    },
    {
      id: 'emergency',
      label: 'Emergency',
      sub: 'Procedures & Contacts',
      accent: '#f87171',
      bg: 'linear-gradient(145deg,rgba(70,10,10,0.22) 0%,rgba(50,5,5,0.25) 100%)',
      icon: (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
          <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
        </svg>
      ),
      action: onOpenEmergencyTab,
    },
    {
      id: 'safetycard',
      label: 'Safety Card',
      sub: 'Key Info & Procedures',
      accent: '#fb923c',
      bg: 'linear-gradient(145deg,rgba(60,22,5,0.22) 0%,rgba(40,14,2,0.25) 100%)',
      bgImage: 'https://files.taskade.com/space-files/cecdfbb3-5abb-4538-9df8-c8eed45fb623/original/IMG_4968.jpeg',
      icon: (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fb923c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
        </svg>
      ),
      action: onOpenSafetyCard,
    },
    {
      id: 'contacts',
      label: 'Contacts',
      sub: 'Important Numbers',
      accent: '#38bdf8',
      bg: 'linear-gradient(145deg,rgba(5,30,65,0.22) 0%,rgba(3,18,50,0.25) 100%)',
      icon: (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.9 12a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 3.8 1.2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.96a16 16 0 0 0 6.13 6.13l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/>
        </svg>
      ),
      action: () => onEnter('What are the important contact numbers I need to know?'),
    },
    {
      id: 'share',
      label: 'Share App',
      sub: 'QR Code & Link',
      accent: '#38bdf8',
      bg: 'linear-gradient(145deg,rgba(5,30,65,0.22) 0%,rgba(3,18,50,0.25) 100%)',
      icon: (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/>
          <rect x="3" y="14" width="7" height="7" rx="1"/>
          <path d="M14 14h2v2h-2z"/><path d="M18 14h3"/><path d="M14 18h2"/><path d="M18 18h3"/>
          <path d="M20 14v2"/><path d="M20 20v1"/>
        </svg>
      ),
      action: onShowQR,
    },
    {
      id: 'parking',
      label: 'Parking',
      sub: 'Pay & QR Code',
      accent: '#fbbf24',
      bg: 'linear-gradient(145deg,rgba(55,35,5,0.22) 0%,rgba(40,25,2,0.25) 100%)',
      bgImage: 'https://files.taskade.com/space-files/abead755-7236-4d41-aa84-d55fb108aad0/original/IMG_4965.jpeg',
      icon: (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="18" height="18" rx="2"/>
          <path d="M9 17V7h4a3 3 0 0 1 0 6H9"/>
        </svg>
      ),
      action: onShowParking,
    },
  ];

  const defaultOrder = allTiles.map(t => t.id);

  const tileMap = React.useMemo(() => {
    const m: Record<string, QATile> = {};
    allTiles.forEach(t => { m[t.id] = t; });
    return m;
  }, []);

  // Persistent prefs: order + hidden set
  const [prefs, setPrefs] = useState<QAPrefs>(() => {
    const saved = loadQAPrefs();
    return saved ?? { order: defaultOrder, hidden: [] };
  });
  const [expanded, setExpanded] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editOrder, setEditOrder] = useState<string[]>([]);
  const [editHidden, setEditHidden] = useState<string[]>([]);

  // Tiles that are not hidden, in order
  const shownTiles = prefs.order.map(id => tileMap[id]).filter(t => t && !prefs.hidden.includes(t.id)) as QATile[];
  // Home always shows first 3 of shown tiles; "View all" shows the rest
  const homeTiles = shownTiles.slice(0, 3);
  const extraTiles = shownTiles.slice(3);

  function openEdit() {
    setEditOrder([...prefs.order]);
    setEditHidden([...prefs.hidden]);
    setEditMode(true);
  }
  function saveEdit() {
    const next: QAPrefs = { order: editOrder, hidden: editHidden };
    setPrefs(next);
    saveQAPrefs(next);
    setEditMode(false);
  }
  function cancelEdit() { setEditMode(false); }
  function resetEdit()  { setEditOrder(defaultOrder); setEditHidden([]); }
  function toggleEditHidden(id: string) {
    setEditHidden(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }
  function onDragEnd(result: DropResult) {
    if (!result.destination) return;
    const next = [...editOrder];
    const [moved] = next.splice(result.source.index, 1);
    next.splice(result.destination.index, 0, moved);
    setEditOrder(next);
  }

  // Compute home slot labels in edit mode (first 3 non-hidden in edit order)
  function editHomeSlot(id: string): number {
    let slot = 0;
    for (const eid of editOrder) {
      if (editHidden.includes(eid)) continue;
      slot++;
      if (eid === id) return slot;
      if (slot === 3) break;
    }
    return -1;
  }

  const TileCard = ({ tile }: { tile: QATile }) => {
    const hasBgImage = !!tile.bgImage;
    return (
    <button
      key={tile.id}
      onClick={tile.action}
      className={`group relative flex flex-col items-start p-2 rounded-2xl text-left active:scale-95 transition-all duration-200 ${hasBgImage ? 'overflow-hidden aspect-square' : ''}`}
      style={{
        background: hasBgImage ? undefined : tile.bg,
        border: `1.5px solid ${tile.accent}30`,
        boxShadow: `0 2px 16px rgba(0,0,20,0.5), inset 0 1px 0 rgba(255,255,255,0.05)`,
        backdropFilter: hasBgImage ? undefined : 'blur(10px)',
        WebkitBackdropFilter: hasBgImage ? undefined : 'blur(10px)',
      }}
      onMouseEnter={e => {
        (e.currentTarget as HTMLButtonElement).style.borderColor = tile.accent + '70';
        (e.currentTarget as HTMLButtonElement).style.boxShadow = `0 4px 24px rgba(0,0,20,0.6), 0 0 20px ${tile.accent}20, inset 0 1px 0 rgba(255,255,255,0.07)`;
      }}
      onMouseLeave={e => {
        (e.currentTarget as HTMLButtonElement).style.borderColor = tile.accent + '30';
        (e.currentTarget as HTMLButtonElement).style.boxShadow = `0 2px 16px rgba(0,0,20,0.5), inset 0 1px 0 rgba(255,255,255,0.05)`;
      }}
    >
      {hasBgImage && (
        <img src={tile.bgImage} alt={tile.label} className="absolute inset-0 w-full h-full object-cover" />
      )}
      {!hasBgImage && (
        <>
          <div className="flex w-full items-start justify-between mb-1.5">
            <div className="p-0.5">{tile.icon}</div>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={tile.accent} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="opacity-50 mt-1 shrink-0">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
              <polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
            </svg>
          </div>
          <span className="text-xs font-bold leading-tight mb-0.5" style={{ color: tile.accent, fontFamily: 'Fredoka One, sans-serif' }}>
            {tile.label}
          </span>
          <span className="text-[10px] text-white/50 leading-snug">{tile.sub}</span>
        </>
      )}
    </button>
  );
  };

  return (
    <>
      {/*  Customize Sheet  */}
      {editMode && (
        <div className="fixed inset-0 z-[9998] flex flex-col" style={{ background: 'rgba(0,6,18,0.93)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' }}>
          {/* Header */}
          <div className="flex items-center justify-between px-5 pt-10 pb-4 border-b border-sky-800/30">
            <div>
              <p className="text-base font-bold text-white" style={{ fontFamily: 'Fredoka One, sans-serif' }}>Customize Quick Actions</p>
              <p className="text-[11px] text-sky-400/60 mt-0.5">Drag to reorder  eye to show/hide  top 3 shown on home</p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={resetEdit} className="text-[11px] text-sky-400/50 hover:text-sky-300 transition-colors px-2 py-1">Reset</button>
              <button onClick={cancelEdit} className="text-[11px] text-slate-400 hover:text-white transition-colors px-2 py-1">Cancel</button>
              <button
                onClick={saveEdit}
                className="px-4 py-1.5 rounded-full text-[12px] font-bold text-white"
                style={{ background: 'linear-gradient(135deg,#0ea5e9,#6366f1)', boxShadow: '0 2px 12px rgba(14,165,233,0.35)' }}
              >
                Done
              </button>
            </div>
          </div>

          {/* Drag list */}
          <div className="flex-1 overflow-y-auto px-4 pt-3 pb-12">
            <DragDropContext onDragEnd={onDragEnd}>
              <Droppable droppableId="qa-customize-list">
                {(provided) => (
                  <div ref={provided.innerRef} {...provided.droppableProps} className="flex flex-col gap-2">
                    {editOrder.map((id, index) => {
                      const tile = tileMap[id];
                      if (!tile) return null;
                      const isHidden = editHidden.includes(id);
                      const slot = isHidden ? -1 : editHomeSlot(id);
                      const isOnHome = slot >= 1 && slot <= 3;
                      return (
                        <Draggable key={id} draggableId={id} index={index}>
                          {(drag, snapshot) => (
                            <div
                              ref={drag.innerRef}
                              {...drag.draggableProps}
                              className="flex items-center gap-3 px-3 py-3 rounded-2xl"
                              style={{
                                background: snapshot.isDragging
                                  ? 'linear-gradient(145deg,rgba(14,42,90,0.55),rgba(7,28,70,0.6))'
                                  : isHidden
                                    ? 'rgba(255,255,255,0.02)'
                                    : isOnHome
                                      ? tile.bg
                                      : 'rgba(255,255,255,0.04)',
                                border: `1.5px solid ${
                                  snapshot.isDragging ? tile.accent + '55'
                                  : isHidden ? 'rgba(255,255,255,0.05)'
                                  : isOnHome ? tile.accent + '30'
                                  : 'rgba(255,255,255,0.07)'
                                }`,
                                boxShadow: snapshot.isDragging ? `0 8px 32px rgba(0,0,20,0.6), 0 0 20px ${tile.accent}15` : 'none',
                                opacity: isHidden ? 0.38 : 1,
                                ...drag.draggableProps.style,
                              }}
                            >
                              {/* Home slot badge */}
                              <div className="shrink-0 w-6 flex items-center justify-center">
                                {isOnHome ? (
                                  <span className="text-[9px] font-black rounded px-1 py-0.5" style={{ color: tile.accent, background: `${tile.accent}20` }}>
                                    #{slot}
                                  </span>
                                ) : (
                                  <div className="w-1.5 h-1.5 rounded-full bg-white/10" />
                                )}
                              </div>
                              {/* Drag handle */}
                              <div {...drag.dragHandleProps} className="text-white/20 hover:text-white/50 cursor-grab active:cursor-grabbing touch-none">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                                  <line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/>
                                  <line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>
                                </svg>
                              </div>
                              {/* Icon */}
                              <div className="shrink-0">{tile.icon}</div>
                              {/* Label */}
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-bold" style={{ color: isHidden ? '#475569' : tile.accent, fontFamily: 'Fredoka One, sans-serif' }}>{tile.label}</p>
                                <p className="text-[11px] text-white/30">{tile.sub}</p>
                              </div>
                              {/* Eye toggle */}
                              <button
                                onClick={() => toggleEditHidden(id)}
                                className="shrink-0 p-2 rounded-full transition-all duration-150"
                                style={{ background: isHidden ? 'rgba(255,255,255,0.05)' : `${tile.accent}15` }}
                              >
                                {isHidden ? (
                                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
                                    <line x1="1" y1="1" x2="23" y2="23"/>
                                  </svg>
                                ) : (
                                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke={tile.accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                                    <circle cx="12" cy="12" r="3"/>
                                  </svg>
                                )}
                              </button>
                            </div>
                          )}
                        </Draggable>
                      );
                    })}
                    {provided.placeholder}
                  </div>
                )}
              </Droppable>
            </DragDropContext>
          </div>
        </div>
      )}

      {/*  Home Grid  */}
      <div>
        {/* Header */}
        <div className="flex items-center justify-between mb-3">
          <span className="text-sm font-bold uppercase tracking-widest text-white" style={{ fontFamily: 'Fredoka One, sans-serif', letterSpacing: '0.15em' }}>
            Quick Actions
          </span>
          <div className="flex items-center gap-2">
            {extraTiles.length > 0 && (
              <button
                onClick={() => setExpanded(v => !v)}
                className="flex items-center gap-1 text-sm font-semibold text-sky-400 hover:text-sky-300 transition-colors duration-150"
                style={{ fontFamily: 'Fredoka One, sans-serif' }}
              >
                {expanded ? 'View less' : 'View all'}
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                  className={`transition-transform duration-300 ${expanded ? 'rotate-90' : ''}`}>
                  <polyline points="9 18 15 12 9 6"/>
                </svg>
              </button>
            )}
            <button
              onClick={openEdit}
              className="flex items-center gap-1 text-sky-400/55 hover:text-sky-300 transition-colors duration-150 p-1"
              title="Customize"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
              </svg>
            </button>
          </div>
        </div>

        {/* Always-visible 3-tile row */}
        <div className="grid grid-cols-3 gap-2">
          {homeTiles.map(tile => <TileCard key={tile.id} tile={tile} />)}
        </div>

        {/* Expanded extras */}
        {expanded && extraTiles.length > 0 && (
          <div className="grid grid-cols-3 gap-2 mt-2">
            {extraTiles.map(tile => <TileCard key={tile.id} tile={tile} />)}
          </div>
        )}
      </div>
    </>
  );
}

// 
// Operations Grid
// 
interface OperationsGridProps {
  onEnter: (prompt?: string) => void;
  onSelectTab?: (tab: BottomTab) => void;
  onOpenMaintenance?: () => void;
}

// Reusable vessel-picker sheet (shared across Operations tiles)
function VesselSheet({
  title,
  vessels,
  icon,
  onClose,
}: {
  title: string;
  vessels: readonly { label: string; url: string | null }[];
  icon: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-[9990] bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      />
      {/* Sheet  centered modal */}
      <div
        className="fixed inset-x-4 z-[9999] rounded-2xl shadow-2xl shadow-black/80 flex flex-col"
        style={{
          top: '50%',
          transform: 'translateY(-50%)',
          maxHeight: '80dvh',
          background: 'linear-gradient(145deg, rgba(10,30,70,0.98) 0%, rgba(5,20,55,0.99) 100%)',
          border: '1.5px solid rgba(80,160,255,0.35)',
        }}
      >
        {/* Header  fixed, never scrolls */}
        <div className="flex shrink-0 items-center justify-between border-b border-sky-800/40 px-4 py-3.5">
          <div className="flex items-center gap-2">
            {icon}
            <span className="text-sm font-bold uppercase tracking-widest text-sky-300" style={{ fontFamily: 'Fredoka One, sans-serif' }}>
              {title}
            </span>
          </div>
          <button onClick={onClose} className="text-sky-500 hover:text-white transition-colors p-1">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
        {/* Scrollable vessel list */}
        <div className="overflow-y-auto overscroll-contain">
          {vessels.map(({ label, url }) =>
            url ? (
              <a
                key={label}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="flex w-full items-center gap-3 px-5 py-4 text-base font-semibold text-sky-200 transition-colors hover:bg-sky-800/40 hover:text-white border-b border-sky-900/40 last:border-b-0 font-fredoka"
              >
                <span className="flex-1">{label}</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="opacity-40">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                  <polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
                </svg>
              </a>
            ) : (
              <div key={label} className="flex w-full items-center gap-3 px-5 py-4 text-base font-semibold text-sky-500/40 border-b border-sky-900/40 last:border-b-0 cursor-not-allowed font-fredoka">
                <span className="flex-1">{label}</span>
                <span className="text-[10px] text-sky-600">Coming soon</span>
              </div>
            )
          )}
        </div>
      </div>
    </>
  );
}

function OperationsGrid({ onEnter, onSelectTab, onOpenMaintenance }: OperationsGridProps) {
  const [activeSheet, setActiveSheet] = useState<'boatlogs' | 'maintenance' | 'documents' | 'reports' | 'coi' | 'boatcalendar' | null>(null);
  const [showNativeCommission, setShowNativeCommission] = useState(false);
  const [coiVessel, setCoiVessel] = useState<CoiVessel | null>(null);
  const [expanded, setExpanded] = useState(false);

  const accent = '#38bdf8';

  interface OpTile {
    id: 'boatlogs' | 'maintenance' | 'documents' | 'reports' | 'coi' | 'engineer' | 'boatcalendar';
    label: string;
    sub: string;
    icon: React.ReactNode;
    warning?: boolean;
    href?: string;
  }

  // Pre-compute COI expiry warnings
  const coiVesselExpiry = useMemo(() =>
    Object.fromEntries(
      COI_VESSELS.map((v) => [v, coiDaysRemaining(COI_DATA[v].expiryDate)])
    ) as Record<string, number>,
    []
  );
  const anyCoiWarning = COI_VESSELS.some((v) => coiVesselExpiry[v] <= 30);

  const allTiles: OpTile[] = [
    {
      id: 'boatlogs',
      label: 'Boat Logs',
      sub: 'View logs',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
          <polyline points="14 2 14 8 20 8"/>
          <line x1="16" y1="13" x2="8" y2="13"/>
          <line x1="16" y1="17" x2="8" y2="17"/>
          <polyline points="10 9 9 9 8 9"/>
        </svg>
      ),
    },
    {
      id: 'maintenance',
      label: 'Maintenance',
      sub: 'Work & Tasks',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
        </svg>
      ),
    },
    {
      id: 'documents',
      label: 'Documents',
      sub: 'Files & Forms',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
        </svg>
      ),
    },
    {
      id: 'reports',
      label: 'Reports',
      sub: 'Commission Reports',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="18" y1="20" x2="18" y2="10"/>
          <line x1="12" y1="20" x2="12" y2="4"/>
          <line x1="6" y1="20" x2="6" y2="14"/>
        </svg>
      ),
    },
    {
      id: 'engineer',
      label: 'Engineer',
      sub: 'Engine & Systems',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3"/>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
        </svg>
      ),
    },
    {
      id: 'boatcalendar',
      label: 'Boat Calendar',
      sub: 'Schedule & Events',
      href: 'https://calendar.google.com/calendar/u/0/r',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
          <line x1="16" y1="2" x2="16" y2="6"/>
          <line x1="8" y1="2" x2="8" y2="6"/>
          <line x1="3" y1="10" x2="21" y2="10"/>
        </svg>
      ),
    },
    // COI  only visible when expanded
    {
      id: 'coi',
      label: 'COI',
      sub: 'Certificate of Inspection',
      warning: anyCoiWarning,
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="8" r="6"/>
          <path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11"/>
        </svg>
      ),
    },
  ];

  const visibleTiles = expanded ? allTiles : allTiles.slice(0, 4);

  const boatLogVessels = [
    { label: 'Calypso', url: GOOGLE_DRIVE_URL },
    { label: 'Malolo', url: GOOGLE_DRIVE_URL },
    { label: 'Quicksilver', url: 'https://docs.google.com/spreadsheets/d/1XabhiGYC3ZdFQTsMn66Pb39GspVwSgskgA5RcV_OQRU/edit?usp=drivesdk' },
  ] as const;

  // COI vessel picker sheet
  const CoiSheet = () => (
    <>
      <div className="fixed inset-0 z-[9990] bg-black/60 backdrop-blur-sm" onClick={() => setActiveSheet(null)} />
      <div
        className="fixed inset-x-4 z-[9999] rounded-2xl shadow-2xl shadow-black/80 flex flex-col"
        style={{
          top: '50%',
          transform: 'translateY(-50%)',
          maxHeight: '80dvh',
          background: 'linear-gradient(145deg, rgba(10,30,70,0.98) 0%, rgba(5,20,55,0.99) 100%)',
          border: '1.5px solid rgba(80,160,255,0.35)',
        }}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-sky-800/40 px-4 py-3.5">
          <div className="flex items-center gap-2">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="8" r="6"/><path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11"/>
            </svg>
            <span className="text-sm font-bold uppercase tracking-widest text-sky-300" style={{ fontFamily: 'Fredoka One, sans-serif' }}>
              COI  Select Vessel
            </span>
          </div>
          <button onClick={() => setActiveSheet(null)} className="text-sky-500 hover:text-white transition-colors p-1">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>
        {/* Scrollable list */}
        <div className="overflow-y-auto overscroll-contain">
          {COI_VESSELS.map((vessel) => {
            const days = coiVesselExpiry[vessel];
            const isExpired = days < 0;
            const isWarning = days <= 30 && days >= 0;
            return (
              <a
                key={vessel}
                href={COI_DATA[vessel].docUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => { setCoiVessel(vessel); setActiveSheet(null); }}
                className="flex w-full items-center gap-3 px-5 py-4 text-base font-semibold text-sky-200 transition-colors hover:bg-sky-800/40 hover:text-white border-b border-sky-900/40 last:border-b-0 font-fredoka"
              >
                <span className="flex-1">{vessel}</span>
                {(isExpired || isWarning) && (
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${isExpired ? 'bg-red-400' : 'bg-orange-400'}`} />
                    <span className={`relative inline-flex h-2 w-2 rounded-full ${isExpired ? 'bg-red-500' : 'bg-orange-500'}`} />
                  </span>
                )}
                <span className={`text-xs font-bold ${isExpired ? 'text-red-400' : isWarning ? 'text-orange-400' : 'text-sky-500/60'}`}>
                  {isExpired ? `Exp ${Math.abs(days)}d ago` : `${days}d left`}
                </span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="opacity-40">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                  <polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
                </svg>
              </a>
            );
          })}
        </div>
      </div>
    </>
  );

  return (
    <>
      {/* Sheet overlays */}
      {activeSheet === 'boatlogs' && (
        <VesselSheet title="Boat Logs" vessels={boatLogVessels} icon={allTiles[0].icon} onClose={() => setActiveSheet(null)} />
      )}
      {activeSheet === 'documents' && (
        <VesselSheet title="Boat Documents" vessels={BOAT_DOCUMENT_VESSELS} icon={allTiles[2].icon} onClose={() => setActiveSheet(null)} />
      )}
      {activeSheet === 'reports' && (
        <CommissionReportNative onClose={() => setActiveSheet(null)} />
      )}
      {activeSheet === 'coi' && <CoiSheet />}
      {showNativeCommission && <CommissionReportNative onClose={() => setShowNativeCommission(false)} />}

      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <span
          className="text-sm font-bold uppercase tracking-widest text-white"
          style={{ fontFamily: 'Fredoka One, sans-serif', letterSpacing: '0.15em' }}
        >
          Operations
        </span>
        <button
          onClick={() => setExpanded(v => !v)}
          className="flex items-center gap-1 text-sm font-semibold text-sky-400 hover:text-sky-300 transition-colors duration-150 font-fredoka"
        >
          {expanded ? 'View less' : 'View more'}
          {anyCoiWarning && !expanded && (
            <span className="relative flex h-2 w-2 ml-1">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-orange-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-orange-500" />
            </span>
          )}
          <svg
            width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
            className={`transition-transform duration-300 ${expanded ? 'rotate-90' : ''}`}
          >
            <polyline points="9 18 15 12 9 6"/>
          </svg>
        </button>
      </div>

      {/* Grid */}
      <div className="grid grid-cols-4 gap-1.5">
        {visibleTiles.map((tile) => (
          <button
            key={tile.id}
            onClick={() => tile.href ? window.open(tile.href, '_blank') : tile.id === 'maintenance' ? onOpenMaintenance?.() : tile.id === 'engineer' ? onSelectTab?.('engineer') : setActiveSheet(tile.id as any)}
            className="group relative flex flex-col items-start p-1.5 rounded-xl text-left active:scale-95 transition-all duration-200"
            style={{
              background: 'linear-gradient(145deg,rgba(14,42,90,0.22) 0%,rgba(7,28,70,0.25) 100%)',
              border: '1.5px solid rgba(56,189,248,0.30)',
              boxShadow: '0 2px 16px rgba(0,0,20,0.5), inset 0 1px 0 rgba(255,255,255,0.05)',
              backdropFilter: 'blur(10px)',
              WebkitBackdropFilter: 'blur(10px)',
            }}
            onMouseEnter={e => {
              (e.currentTarget as HTMLButtonElement).style.borderColor = 'rgba(56,189,248,0.70)';
              (e.currentTarget as HTMLButtonElement).style.boxShadow = '0 4px 24px rgba(0,0,20,0.6), 0 0 20px rgba(56,189,248,0.20), inset 0 1px 0 rgba(255,255,255,0.07)';
            }}
            onMouseLeave={e => {
              (e.currentTarget as HTMLButtonElement).style.borderColor = 'rgba(56,189,248,0.30)';
              (e.currentTarget as HTMLButtonElement).style.boxShadow = '0 2px 16px rgba(0,0,20,0.5), inset 0 1px 0 rgba(255,255,255,0.05)';
            }}
          >
            {/* Warning dot for COI */}
            {tile.warning && (
              <span className="absolute top-1.5 right-1.5 flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-orange-400 opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-orange-500" />
              </span>
            )}
            <div className="mb-1">{tile.icon}</div>
            <p className="text-[10px] font-bold text-white/80 leading-tight">{tile.label}</p>
            <p className="text-[8px] text-white/40 mt-0.5 leading-snug">{tile.sub}</p>
          </button>
        ))}
      </div>

      {/* More Resources row */}
      <button
        onClick={() => onEnter('What resources and tools are available to me?')}
        className="mt-2.5 w-full flex items-center gap-3 px-4 py-3 rounded-2xl transition-all duration-200 active:scale-[0.98] group"
        style={{
          background: 'linear-gradient(145deg,rgba(10,28,68,0.95) 0%,rgba(5,18,50,0.98) 100%)',
          border: '1.5px solid rgba(56,189,248,0.18)',
          boxShadow: '0 2px 12px rgba(0,0,20,0.4)',
        }}
        onMouseEnter={e => {
          (e.currentTarget as HTMLButtonElement).style.borderColor = 'rgba(56,189,248,0.40)';
        }}
        onMouseLeave={e => {
          (e.currentTarget as HTMLButtonElement).style.borderColor = 'rgba(56,189,248,0.18)';
        }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
          <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/>
          <rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>
        </svg>
        <span className="font-bold text-sm text-sky-300 font-fredoka">More Resources</span>
        <span className="ml-1 text-sm text-white/40 font-fredoka">View all tools &amp; resources</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="ml-auto shrink-0 opacity-60">
          <polyline points="9 18 15 12 9 6"/>
        </svg>
      </button>
    </>
  );
}

// 
// Floating Ask Calypso FAB
// 
function AskCalypsoFAB({ onEnter }: { onEnter: (prompt?: string) => void }) {
  return (
    <button
      onClick={() => onEnter()}
      className="absolute active:scale-95 transition-all duration-200"
      style={{
        width: 90,
        height: 110,
        borderRadius: 0,
        bottom: -36,
        right: -8,
        zIndex: 20,
        background: 'none',
        border: 'none',
        padding: 0,
        filter: 'drop-shadow(0 0 14px rgba(56,120,255,0.7)) drop-shadow(0 0 5px rgba(95,216,232,0.5))',
      }}
      aria-label="FROGO"
    >
      <img
        src="https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg"
        alt="FROGO"
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'contain',
          objectPosition: 'center bottom',
          display: 'block',
        }}
      />
    </button>
  );
}

// 
const APP_URL = 'https://calypso-safety-portal-4145.taskade.app';
const QR_URL = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(APP_URL)}&color=0ea5e9&bgcolor=0a1628&qzone=2&format=png`;

function QRModal({ onClose }: { onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(APP_URL).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 backdrop-blur-sm px-4"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-xs rounded-3xl border border-sky-700/50 bg-gradient-to-b from-[#0d2141] to-[#091527] p-6 shadow-2xl shadow-black/80 text-center"
        onClick={e => e.stopPropagation()}
      >
        {/* Close */}
        <button
          onClick={onClose}
          aria-label="Close QR code"
          className="absolute right-2 top-2 flex min-h-12 min-w-12 items-center justify-center rounded-full bg-sky-900/60 text-sky-300 hover:bg-sky-800/80 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>

        {/* Title */}
        <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-sky-400">Scan to Open</p>
        <CalypsoLogo className="mb-5 h-14" />

        {/* QR Code */}
        <div className="mx-auto mb-5 flex h-56 w-56 items-center justify-center rounded-2xl border border-sky-700/40 bg-[#0a1628] p-3">
          <img
            src={QR_URL}
            alt="QR Code for Calypso Boat Safety Card"
            className="h-full w-full rounded-lg"
            onError={(e) => {
              (e.target as HTMLImageElement).src = `https://chart.googleapis.com/chart?cht=qr&chs=240x240&chl=${encodeURIComponent(APP_URL)}&choe=UTF-8`;
            }}
          />
        </div>

        {/* URL */}
        <p className="mb-4 break-all text-xs text-sky-400/80">{APP_URL}</p>

        {/* Copy Button */}
        <button
          onClick={handleCopy}
          className="w-full rounded-full bg-gradient-to-r from-sky-600 to-cyan-500 py-2.5 text-sm font-semibold text-white shadow-[0_0_20px_rgba(14,165,233,0.3)] transition-all duration-200 hover:shadow-[0_0_28px_rgba(14,165,233,0.5)] active:scale-95"
        >
          {copied ? ' Copied!' : 'Copy Link'}
        </button>
      </div>
    </div>
  );
}

// 
function ParkingModal({ onClose }: { onClose: () => void }) {
  const PARKING_QR_URL = 'https://files.taskade.com/space-files/927906b7-50db-47b0-b959-d6cdae46e549/original/Parking QR code.png';
  const PARKING_LINK = 'https://www.parkwhiz.com/instant-park/checkout/?beacon=STPXJ2X6H';

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 backdrop-blur-sm px-4"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-xs rounded-3xl border border-amber-700/50 bg-gradient-to-b from-[#1a1100] to-[#0d0900] p-6 shadow-2xl shadow-black/80 text-center"
        onClick={e => e.stopPropagation()}
      >
        {/* Close */}
        <button
          onClick={onClose}
          aria-label="Close parking"
          className="absolute right-2 top-2 flex min-h-12 min-w-12 items-center justify-center rounded-full bg-amber-900/60 text-amber-200 hover:bg-amber-800/80 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>

        {/* Title */}
        <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-amber-400">Scan QR Code</p>
        <h2 className="mb-5 text-lg font-bold text-white">Parking Payment</h2>

        {/* QR Code */}
        <div className="mx-auto mb-5 flex h-56 w-56 items-center justify-center rounded-2xl border border-amber-700/40 bg-white p-3">
          <img
            src={PARKING_QR_URL}
            alt="Parking payment QR code"
            className="h-full w-full rounded-lg object-contain"
          />
        </div>

        {/* Pay for Parking link */}
        <a
          href={PARKING_LINK}
          target="_blank"
          rel="noopener noreferrer"
          className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-amber-600 to-yellow-500 py-2.5 text-sm font-semibold text-white shadow-[0_0_20px_rgba(245,158,11,0.3)] transition-all duration-200 hover:shadow-[0_0_28px_rgba(245,158,11,0.5)] active:scale-95"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/>
          </svg>
          Pay for Parking
        </a>
      </div>
    </div>
  );
}

// 
// Bottom Navigation Bar
// 
type BottomTab = 'home' | 'assistant' | 'resources' | 'engineer' | 'profile';

function BottomNav({
  active,
  onSelect,
}: {
  active: BottomTab;
  onSelect: (tab: BottomTab) => void;
}) {
  const tabs: { id: BottomTab; label: string; icon: React.ReactNode }[] = [
    {
      id: 'home',
      label: 'Home',
      icon: (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
          <path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z" />
        </svg>
      ),
    },
    {
      id: 'assistant',
      label: 'AI Assistant',
      icon: (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
          <circle cx="9" cy="10" r="1" fill="currentColor" stroke="none"/>
          <circle cx="12" cy="10" r="1" fill="currentColor" stroke="none"/>
          <circle cx="15" cy="10" r="1" fill="currentColor" stroke="none"/>
        </svg>
      ),
    },
    {
      id: 'resources',
      label: 'Resources',
      icon: (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="3" width="5" height="18" rx="1"/>
          <rect x="9.5" y="3" width="5" height="18" rx="1"/>
          <rect x="17" y="3" width="5" height="18" rx="1"/>
        </svg>
      ),
    },
    {
      id: 'engineer',
      label: 'Engineer',
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3"/>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
        </svg>
      ),
    },
    {
      id: 'profile',
      label: 'Profile',
      icon: (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="8" r="4"/>
          <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/>
        </svg>
      ),
    },
  ];

  return (
    <div
      className="fixed bottom-0 left-0 right-0 z-[9900] flex justify-center px-4 pb-3 pt-0"
      style={{ pointerEvents: 'none' }}
    >
      <div
        className="flex w-full max-w-lg items-center justify-around px-2 py-2 rounded-[22px]"
        style={{
          pointerEvents: 'all',
          background: 'linear-gradient(145deg, rgba(8,22,55,0.97) 0%, rgba(5,15,42,0.99) 100%)',
          border: '1.5px solid rgba(56,189,248,0.18)',
          boxShadow: '0 -2px 24px rgba(0,0,30,0.5), 0 8px 32px rgba(0,0,30,0.6)',
        }}
      >
        {tabs.map((tab) => {
          const isActive = active === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onSelect(tab.id)}
              className="flex flex-col items-center gap-0.5 flex-1 py-1 transition-all duration-200 active:scale-95"
              style={{ minWidth: 0 }}
            >
              {isActive ? (
                /* Active pill */
                <div
                  className="flex items-center justify-center rounded-[14px] px-5 py-1.5 mb-0.5"
                  style={{
                    background: 'linear-gradient(135deg, rgba(30,80,180,0.85) 0%, rgba(20,60,160,0.9) 100%)',
                    boxShadow: '0 0 16px rgba(56,189,248,0.3), inset 0 1px 0 rgba(255,255,255,0.1)',
                    border: '1px solid rgba(96,165,250,0.4)',
                    color: '#7dd3fc',
                  }}
                >
                  {tab.icon}
                </div>
              ) : (
                <div className="flex items-center justify-center py-1.5 mb-0.5" style={{ color: 'rgba(148,163,184,0.7)' }}>
                  {tab.icon}
                </div>
              )}
              <span
                className="text-[10px] font-semibold leading-none"
                style={{
                  color: isActive ? '#7dd3fc' : 'rgba(148,163,184,0.6)',
                  fontFamily: 'Fredoka One, sans-serif',
                }}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 
// Manager View Panel  tabbed: Permit Docs + Crew Profiles
// 
function ManagerViewPanel({ onClose, onDocsChange }: { onClose: () => void; onDocsChange: (docs: any[]) => void }) {
  const [tab, setTab] = useState<'permits' | 'crew' | 'square' | 'settings'>('permits');
  const { authMode, setAuthMode } = useAuthModeStore();
  const [release, setRelease] = useState(() => getCurrentFrogoRelease());

  useEffect(() => {
    if (tab === 'settings') setRelease(getCurrentFrogoRelease());
  }, [tab]);

  const tabLabels: Record<typeof tab, string> = {
    permits: 'Permit Docs',
    crew: 'Crew Profiles',
    square: 'Square',
    settings: 'Settings',
  };

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col bg-[#07111f]">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-sky-800/50 px-4 py-3">
        <button
          onClick={onClose}
          aria-label="Back to the Frog OS dashboard"
          className="flex min-h-12 min-w-12 items-center gap-2 rounded-lg px-3 text-sm font-bold text-sky-300 transition-colors hover:bg-sky-900/40 active:bg-sky-900/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          Back
        </button>
        <p className="text-xs font-bold uppercase tracking-widest text-sky-400">Manager View</p>
        <div className="w-16" />
      </div>
      {/* Tab bar */}
      <div className="flex shrink-0 overflow-x-auto border-b border-sky-800/30 px-4 gap-1">
        {(['permits', 'crew', 'square', 'settings'] as const).map(t => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`shrink-0 whitespace-nowrap px-4 py-3 text-xs font-bold uppercase tracking-widest transition-all duration-150 border-b-2 ${tab === t ? 'border-sky-400 text-sky-300' : 'border-transparent text-sky-600/60 hover:text-sky-400'}`}
            style={{ fontFamily: 'Fredoka One, sans-serif' }}
          >
            {tabLabels[t]}
          </button>
        ))}
      </div>
      {/* Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {tab === 'permits' && <DocumentManager onDocsChange={onDocsChange} />}
        {tab === 'crew' && <ManagerCrewPanel />}
        {tab === 'square' && <SquareConnectionPanel />}
        {tab === 'settings' && (
          <div className="mx-auto max-w-sm space-y-6">
            {/* Authentication Mode Setting */}
            <div className="rounded-2xl border border-sky-700/40 bg-[#07111f]/90 backdrop-blur-sm overflow-hidden">
              <div className="flex items-center gap-2.5 border-b border-sky-800/40 px-4 py-3">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-900/60 text-sky-400">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                  </svg>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-sky-500">Authentication Mode</p>
                  <p className="text-xs text-white/50">Controls sign-in requirements</p>
                </div>
              </div>

              <div className="p-4 space-y-3">
                {/* Development Mode option */}
                <button
                  onClick={() => setAuthMode('development')}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-all duration-200 ${
                    authMode === 'development'
                      ? 'border-amber-500/50 bg-amber-500/10'
                      : 'border-white/[0.07] bg-white/[0.02] hover:border-white/[0.15]'
                  }`}
                >
                  <div className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                    authMode === 'development' ? 'border-amber-400 bg-amber-400' : 'border-white/20'
                  }`}>
                    {authMode === 'development' && (
                      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#0a0a0a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12"/>
                      </svg>
                    )}
                  </div>
                  <div>
                    <p className={`text-sm font-semibold ${authMode === 'development' ? 'text-amber-200' : 'text-white/60'}`}>
                      Development Mode
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-white/40">
                      Authentication disabled. All users enter immediately. For internal testing only.
                    </p>
                  </div>
                </button>

                {/* Production Mode option */}
                <button
                  onClick={() => setAuthMode('production')}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-all duration-200 ${
                    authMode === 'production'
                      ? 'border-emerald-500/50 bg-emerald-500/10'
                      : 'border-white/[0.07] bg-white/[0.02] hover:border-white/[0.15]'
                  }`}
                >
                  <div className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                    authMode === 'production' ? 'border-emerald-400 bg-emerald-400' : 'border-white/20'
                  }`}>
                    {authMode === 'production' && (
                      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#0a0a0a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12"/>
                      </svg>
                    )}
                  </div>
                  <div>
                    <p className={`text-sm font-semibold ${authMode === 'production' ? 'text-emerald-200' : 'text-white/60'}`}>
                      Production Mode
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-white/40">
                      Requires sign-in, employee profile, Homebase verification, role-based permissions. Guest access hidden.
                    </p>
                  </div>
                </button>
              </div>

              {/* Current status */}
              <div className={`flex items-center gap-2 border-t px-4 py-2.5 ${
                authMode === 'development' ? 'border-amber-800/30 bg-amber-950/30' : 'border-emerald-800/30 bg-emerald-950/30'
              }`}>
                <span className={`relative flex h-2 w-2 shrink-0`}>
                  <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${authMode === 'development' ? 'bg-amber-400' : 'bg-emerald-400'}`} />
                  <span className={`relative inline-flex h-2 w-2 rounded-full ${authMode === 'development' ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                </span>
                <p className={`text-[10px] font-bold uppercase tracking-widest ${authMode === 'development' ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {authMode === 'development' ? 'Development' : 'Production'}  Active
                </p>
              </div>
            </div>

            {/* Fuel Tank Capacity */}\n            <FuelTankSettings />\n\n            <section className="overflow-hidden rounded-2xl border border-sky-700/40 bg-[#07111f]/90" aria-label="About Frogo">
              <div className="border-b border-sky-800/40 px-4 py-3"><p className="text-[10px] font-bold uppercase tracking-widest text-sky-500">About Frogo</p><p className="mt-1 text-xs text-white/50">Published release on this device</p></div>
              <div className="space-y-2 px-4 py-3 text-xs"><div className="flex items-center justify-between gap-3"><span className="text-white/45">Version</span><span className="font-mono font-bold text-sky-200">{release ? release.fingerprint.slice(0, 12) : 'Checking deployment'}</span></div><div className="flex items-center justify-between gap-3"><span className="text-white/45">Build date</span><span className="text-right font-semibold text-white/75">{release ? new Date(release.buildDate).toLocaleString() : 'Checking deployment'}</span></div><p className="pt-1 text-[10px] leading-relaxed text-white/35">This identifier is calculated from the currently published Frogo deployment.</p></div>
            </section>

            {/* Info note */}
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
              <p className="text-[11px] leading-relaxed text-white/30">
                <strong className="text-white/50">Note:</strong> Changing to Production Mode will require all users to sign in, create an employee profile, and pass Homebase verification before accessing the app. All authentication logic is preserved and ready to enforce.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// 
function TitlePage({ onEnter, onOpenSafetyCard, onOpenQuiz, onOpenRosterSync, logbookTarget, onClearLogbookTarget }: { onEnter: (prompt?: string) => void; onOpenSafetyCard: (lang: Language) => void; onOpenQuiz: () => void; onOpenRosterSync?: () => void; logbookTarget?: { boatId: string; date: string } | null; onClearLogbookTarget?: () => void }) {
  const [showQR, setShowQR] = useState(false);
  const [showSafetyCardPicker, setShowSafetyCardPicker] = useState(false);
  const [showHomebase, setShowHomebase] = useState(false);
  const [showParking, setShowParking] = useState(false);
  const [showManager, setShowManager] = useState(false);
  const [askInput, setAskInput] = useState('');
  const [activeTab, setActiveTab] = useState<BottomTab>('home');
  const [dashboardTab, setDashboardTab] = useState<DashboardTab>('home');
  const [showCalendar, setShowCalendar] = useState(false);
  const [showMaintenanceCal, setShowMaintenanceCal] = useState(false);
  const [showFleetMaintenance, setShowFleetMaintenance] = useState(false);
  const [showLogbook, setShowLogbook] = useState(false);
  const [showBoatLogLibrary, setShowBoatLogLibrary] = useState(false);
  const [showCrewChat, setShowCrewChat] = useState(false);
  const [showManifestCheckIn, setShowManifestCheckIn] = useState(false);
  const [showManifestLibrary, setShowManifestLibrary] = useState(false);
  const [editLogTarget, setEditLogTarget] = useState<{ boatId: string; date: string; captainName?: string } | null>(null);
  const resetLogbookNavigation = useLogbookStore(state => state.resetNavigation);
  const [captainConfirmationRequest, setCaptainConfirmationRequest] = useState(0);
  const [captainConfirmationMessage, setCaptainConfirmationMessage] = useState('');
  /* The captain question is open while the picker request that raised it has
     not been closed by the crew. Tracked by request number, so "pick a captain
     again" reopens the gate every time without any manual reset. */
  /* The captain question blocks the shell while it is up, so a Back answers the
     question instead of navigating the dashboard out from under it. The picker
     reports its own open/closed state, which keeps the guard in step with what
     the crew actually sees (including a picker closed by tapping outside). */
  const [captainPickerOpen, setCaptainPickerOpen] = useState(false);
  const isDashboardPrimaryScreen = activeTab === 'home' && !(
    showManager || showQR || showSafetyCardPicker || showHomebase || showParking ||
    showCalendar || showMaintenanceCal || showFleetMaintenance || showLogbook ||
    showBoatLogLibrary || showCrewChat || showManifestCheckIn || showManifestLibrary
  );

  const requireCaptainConfirmation = useCallback((message = '') => {
    setShowLogbook(false);
    setEditLogTarget(null);
    /* A Back at that moment belongs to the captain question, not to whichever
       screen it was opened over, so the shell must not navigate under it. */
    setCaptainPickerOpen(true);
    resetLogbookNavigation();
    setCaptainConfirmationMessage(message);
    setCaptainConfirmationRequest(value => value + 1);
  }, [resetLogbookNavigation]);

  // Reminder links also begin with a fresh captain confirmation.
  useEffect(() => {
    if (logbookTarget) {
      requireCaptainConfirmation('Please confirm the Captain before opening this log.');
      onClearLogbookTarget?.();
    }
  }, [logbookTarget, onClearLogbookTarget, requireCaptainConfirmation]);
  const topicTabsHandle = useRef<TopicTabsHandle>(null);

  const handleOpenEmergencyTab = () => {
    switchTab('resources');
    // Give the resources screen a tick to mount, then open the emergency tab
    setTimeout(() => {
      topicTabsHandle.current?.openTab('emergency');
    }, 80);
  };

  const handleTabSelect = (tab: BottomTab) => {
    if (tab === 'assistant') { onEnter(); return; }
    switchTab(tab);
  };

  // A Captains Log is never reopened from prior navigation or cloud history.
  const handleOpenLogbook = useCallback(() => {
    requireCaptainConfirmation();
  }, [requireCaptainConfirmation]);

  /* The dashboard is the one screen nothing can leave, so every module's last
     step out lands there. The active tab and the dashboard tab speak to
     different nav bars, and returning while only one had changed is what used
     to open a second view on top of the dashboard (a blank-looking screen). */
  const returnToDashboard = useCallback(() => {
    setActiveTab('home');
    setDashboardTab('home');
    setShowManifestLibrary(false);
    setShowManifestCheckIn(false);
    setShowCrewChat(false);
    setShowBoatLogLibrary(false);
    setShowLogbook(false);
    setShowFleetMaintenance(false);
    setShowMaintenanceCal(false);
    setShowCalendar(false);
    setShowParking(false);
    setShowHomebase(false);
    setShowSafetyCardPicker(false);
    setShowQR(false);
    setShowManager(false);
  }, []);

  /* The phone's own Back gesture and the browser Back button must walk the app
     the same way the on-screen Back does. Without this, hardware Back leaves
     Frog OS entirely from a detail screen, which reads as a crash to a crew
     member.

     A ref holds the current tree so the listener is registered once and never
     stacks duplicate history entries: pressing Back closes the innermost open
     overlay, then falls back to the dashboard. */
  const overlayCloserRef = useRef<() => boolean>(() => false);
  overlayCloserRef.current = () => {
    if (showManifestLibrary) { setShowManifestLibrary(false); return true; }
    if (showManifestCheckIn) { setShowManifestCheckIn(false); return true; }
    if (showCrewChat) { setShowCrewChat(false); return true; }
    if (showBoatLogLibrary) { setShowBoatLogLibrary(false); return true; }
    if (showLogbook) { setShowLogbook(false); return true; }
    if (showFleetMaintenance) { setShowFleetMaintenance(false); return true; }
    if (showMaintenanceCal) { setShowMaintenanceCal(false); return true; }
    if (showCalendar) { setShowCalendar(false); return true; }
    if (showParking) { setShowParking(false); return true; }
    if (showHomebase) { setShowHomebase(false); return true; }
    if (showSafetyCardPicker) { setShowSafetyCardPicker(false); return true; }
    if (showQR) { setShowQR(false); return true; }
    if (showManager) { setShowManager(false); return true; }
    return false;
  };

  /* A screen remembers the view it was opened from, so leaving it can return
     to that exact view instead of always the root dashboard. One entry is
     pushed per transition and popped by Back, so a chain of screens unwinds
     one level at a time. */
  const trailScreenKeyRef = useRef<() => string>(() => 'dashboard');
  const hubGoRef = useRef<(key: string) => boolean>(() => false);
  const hubDashboardRef = useRef<() => void>(() => {});
  const hubCurrentRef = useRef<() => string>(() => 'dashboard');
  const hubLeaveRef = useRef<(key: string) => void>(() => {});
  const hubDismissRef = useRef<(key: string) => void>(() => {});
  /* Screens that have put a question on screen (a confirmation, a form that is
     still being typed into). A close request for the screen UNDER one of these
     belongs to the dialog, so it must not also navigate the shell. */
  const blockedKeyRef = useRef<string | null>(null);
  /* Work a screen wants done only AFTER the crew really left it (clearing a
     half-filled edit target, for example). A refused Back keeps the screen, so
     it must keep its data too. */
  const leftoverCleanupRef = useRef<(() => void) | null>(null);
  /* rememberTrail(key, returnTo): the screen records which screen it goes back
     to. Every entry point calls this before it flips the screen on, so Back
     unwinds one level at a time instead of always landing on the dashboard. */
  /* Records "this screen was opened from the view showing right now", called by
     every entry point just before it turns the screen on. Back for that screen
     then returns one level instead of guessing the dashboard. */
  const markOpenFrom = useCallback(
    (destination: string, from: string = trailScreenKeyRef.current()) => {
      // A revisit replaces the screen's way out with this one, so Back never
      // follows a trail from an earlier visit to a view the crew is not on.
      if (destination) clearTrail(destination);
      if (!destination || destination === from) return;
      rememberTrail(destination, from, { scrollY: typeof window !== 'undefined' ? window.scrollY : 0 });
    },
    [],
  );
  const goToScreenRef = useRef<(key: string) => boolean>(() => false);
  /* One Back, Close and Exit path for the whole shell. Leaving the current
     screen always means the same three steps, in order:
     1. Close the screen that is open right now (never an unrelated overlay).
     2. Go to the view it was opened from (dashboard -> module -> module).
     3. Fall back to the module that owns it, then the dashboard last, so no
        screen can ever trap the crew on a blank page. */
  const lastCloserRef = useRef<(screenKey?: string) => void>(() => returnToDashboard());
  lastCloserRef.current = (screenKey?: string) => {
    const currentKey = screenKey ?? trailScreenKeyRef.current();
    if (!currentKey || currentKey === 'dashboard') return;
    /* Every on-screen Back in the app runs through here, so it goes through the
       same unsaved-work question the hub asks: a screen's own Back button can
       never discard work that another way out protects. With no hub yet (the
       first paint, before the registration effect runs) it still leaves, using
       the trail/parent chain, rather than leaving the button dead. */
    void requestBack(currentKey, PARENT_OF_SCREEN).then(outcome => {
      if (outcome === 'no-hub') hubLeaveRef.current(currentKey);
    });
  };
  /* The hub calls this once the unsaved-work question is answered, so a screen
     asked about unsaved work exactly once per way out. The target the hub
     resolved is honoured here (a module Exit goes to the module dashboard,
     never back through the trail), then the parent map, then the dashboard. */
  hubLeaveRef.current = (key: string) => {
    /* A screen showing its own dialog answers Back itself. Leaving the the
       whole screen here would jump out from under a form the crew is still
       filling in, which is exactly the trap this work exists to remove. */
    if (blockedKeyRef.current === key || isNavigationBlocked(key)) return;
    const planned = takePendingTarget(key);
    consumeReturnTrail(key);
    closeCurrentScreenRef.current(key);
    const onLeft = leftoverCleanupRef.current;
    leftoverCleanupRef.current = null;
    if (onLeft) {
      try {
        onLeft();
      } catch {
        // Screen cleanup must never block the way out itself.
      }
    }
    if (planned && planned !== key) {
      if (planned === 'dashboard' || planned === 'home') {
        returnToDashboard();
        return;
      }
      if (goToScreenRef.current(planned)) return;
    }
    const next = PARENT_OF_SCREEN[key];
    if (next && next !== key && goToScreenRef.current(next)) return;
    returnToDashboard();
  };
  /* A guarded exit can be refused ("Continue Editing"), and a close at the
     dashboard has nothing to leave; the refs below keep those decisions in the
     shell and answer false so the consumer knows nothing moved. */
  const guardedLeaveRef = useRef<(key: string) => Promise<boolean>>(async () => false);
  guardedLeaveRef.current = async (key: string) => {
    const outcome = await requestBack(key, PARENT_OF_SCREEN);
    /* Without a registered hub (the first paint) requestBack answers "no-hub"
       rather than moving, so carry out the same leave here instead of leaving
       an on-screen Back that does nothing. */
    if (outcome === 'no-hub') {
      hubLeaveRef.current(key);
      return true;
    }
    return outcome === 'moved';
  };
  const guardedExitRef = useRef<(key: string, moduleTarget?: string) => Promise<boolean>>(async () => false);
  guardedExitRef.current = async (key: string, moduleTarget: string = 'dashboard') => {
    const outcome = await requestExit(key, moduleTarget);
    if (outcome === 'no-hub') {
      hubLeaveRef.current(key);
      return true;
    }
    return outcome === 'moved';
  };
  const guardedCloseRef = useRef<(key: string) => Promise<boolean>>(async () => false);
  guardedCloseRef.current = async (key: string) => {
    const outcome = await requestDismissOverlay(key);
    if (outcome === 'no-hub') {
      hubDismissRef.current(key);
      return true;
    }
    return outcome === 'moved';
  };
  /* Close exactly the screen that is showing, leaving everything else alone. */
  const closeCurrentScreenRef = useRef<(screenKey?: string) => void>(() => {});
  closeCurrentScreenRef.current = (screenKey?: string) => {
    const currentKey = screenKey ?? trailScreenKeyRef.current();
    if (currentKey === 'manifest-library') { setShowManifestLibrary(false); return; }
    if (currentKey === 'manifest-checkin') { setShowManifestCheckIn(false); return; }
    if (currentKey === 'crew-chat') { setShowCrewChat(false); return; }
    if (currentKey === 'boat-log-library') { setShowBoatLogLibrary(false); return; }
    if (currentKey === 'logbook') { setShowLogbook(false); return; }
    if (currentKey === 'fleet-maintenance') { setShowFleetMaintenance(false); return; }
    if (currentKey === 'maintenance-calendar') { setShowMaintenanceCal(false); return; }
    if (currentKey === 'calendar') { setShowCalendar(false); return; }
    if (currentKey === 'parking') { setShowParking(false); return; }
    if (currentKey === 'homebase') { setShowHomebase(false); return; }
    if (currentKey === 'safety-cards') { setShowSafetyCardPicker(false); return; }
    if (currentKey === 'qr') { setShowQR(false); return; }
    if (currentKey === 'manager') { setShowManager(false); return; }
    if (currentKey === 'resources' || currentKey === 'engineer' || currentKey === 'profile') {
      returnToDashboard();
    }
  };
  /* Close means "put this away, stay here": an overlay goes, the view it was
     opened over stays. A bottom tab has nothing underneath, so its Close falls
     back to the dashboard rather than leaving a blank shell. */
  hubDismissRef.current = (key: string) => {
    const currentKey = key || trailScreenKeyRef.current();
    if (blockedKeyRef.current === currentKey || isNavigationBlocked(currentKey)) return;
    if (currentKey === 'resources' || currentKey === 'engineer' || currentKey === 'profile' || currentKey === 'dashboard') {
      returnToDashboard();
      return;
    }
    closeCurrentScreenRef.current(currentKey);
  };

  /* Where a screen belongs when nothing recorded how it was opened. */
  const trailScreenKey = (): string => {
    if (showManifestLibrary) return 'manifest-library';
    if (showManifestCheckIn) return 'manifest-checkin';
    if (showCrewChat) return 'crew-chat';
    if (showBoatLogLibrary) return 'boat-log-library';
    if (showLogbook) return 'logbook';
    if (showFleetMaintenance) return 'fleet-maintenance';
    if (showMaintenanceCal) return 'maintenance-calendar';
    if (showCalendar) return 'calendar';
    if (showParking) return 'parking';
    if (showHomebase) return 'homebase';
    if (showSafetyCardPicker) return 'safety-cards';
    if (showQR) return 'qr';
    if (showManager) return 'manager';
    if (activeTab === 'profile') return 'profile';
    if (activeTab === 'engineer') return 'engineer';
    if (activeTab === 'resources') return 'resources';
    return 'dashboard';
  };
  trailScreenKeyRef.current = trailScreenKey;
  hubCurrentRef.current = trailScreenKey;

  useEffect(() => {
    const onPop = () => {
      // The phone's Back gesture and the browser Back button walk the app the
      // same way the on-screen Back does: innermost overlay first, then the
      // remembered parent view, then the dashboard as the last resort.
      const key = trailScreenKeyRef.current();
      if (key === 'dashboard') return;
      // The same guarded Back the on-screen control uses, so browser and
      // hardware Back can never discard work the button protects. Closers run
      // inside the history move, so a dismissed dialog is not mistaken for the
      // Back press itself.
      setTimeout(() => {
        void requestBack(key, PARENT_OF_SCREEN);
      }, 0);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  /* The navigation hub lets any screen - including ones built later - ask for
     one of the three ways out without knowing how the shell is wired. It points
     at the very same functions the on-screen controls use, so a new screen
     inherits the trail, the parent fallback and the unsaved-work guard. */
  useEffect(() => {
    registerNavigationHub({
      go: (key) => hubGoRef.current(key),
      current: () => hubCurrentRef.current(),
      leave: (key) => hubLeaveRef.current(key),
      dismiss: (key) => hubDismissRef.current(key),
      dashboard: () => hubDashboardRef.current(),
      atDashboard: () => hubCurrentRef.current() === 'dashboard',
      request: async (intent, key, moduleTarget) => {
        if (intent === 'exit') return guardedExitRef.current(key, moduleTarget);
        if (intent === 'close') return guardedCloseRef.current(key);
        return guardedLeaveRef.current(key);
      },
    });
    setParentMap(PARENT_OF_SCREEN);
    return () => registerNavigationHub(null);
  }, []);

  /* Opening a module records the trip so its Back control (and the phone's
     Back gesture) returns to the screen the crew actually came from. */
  const openScreen = useCallback((key: string) => {
    markOpenFrom(key);
  }, [markOpenFrom]);

  /* Single place that answers "show the screen with this key". A key that is
     not a known dashboard view falls through to the root, so a stale trail can
     never leave the crew on a blank screen. */
  const goToScreen = useCallback((key: string): boolean => {
    if (key === 'dashboard' || key === 'home') {
      // Landing on the root means every overlay is finished with.
      overlayCloserRef.current();
      returnToDashboard();
      return true;
    }
    if (key === 'manifest-library') { setShowManifestLibrary(true); return true; }
    if (key === 'manifest-checkin') { setShowManifestCheckIn(true); return true; }
    if (key === 'crew-chat') { setShowCrewChat(true); return true; }
    if (key === 'boat-log-library') { setShowBoatLogLibrary(true); return true; }
    if (key === 'logbook') { setShowLogbook(true); return true; }
    if (key === 'fleet-maintenance') { setShowFleetMaintenance(true); return true; }
    if (key === 'maintenance-calendar') { setShowMaintenanceCal(true); return true; }
    if (key === 'calendar') { setShowCalendar(true); return true; }
    if (key === 'parking') { setShowParking(true); return true; }
    if (key === 'homebase') { setShowHomebase(true); return true; }
    if (key === 'safety-cards') { setShowSafetyCardPicker(true); return true; }
    if (key === 'qr') { setShowQR(true); return true; }
    if (key === 'manager') { setShowManager(true); return true; }
    if (key === 'resources' || key === 'engineer' || key === 'profile') {
      setActiveTab(key as BottomTab);
      return true;
    }
    return false;
  }, [returnToDashboard]);
  goToScreenRef.current = goToScreen;
  hubGoRef.current = goToScreen;
  hubDashboardRef.current = returnToDashboard;

  /* The captain confirmation sits over the whole shell: while it is up, a Back
     or Close belongs to that question, not to the screen behind it. */
  useNavigationGuard('dashboard', { blocked: captainPickerOpen });


  /* One alert replaces whatever was open (the end-of-day log reminder), so the
     crew has no way back to that screen. Leaving it lands on the dashboard. */
  const openScreenFromDashboard = useCallback(
    (key: string) => {
      markOpenFrom(key, 'dashboard');
    },
    [markOpenFrom],
  );
  openScreenFromDashboardRef.current = openScreenFromDashboard;
  /* One handler every screen's Back uses: the shell decides where "back" is,
     so individual screens never hard-code the dashboard (or invent a target
     that traps the crew). The screen's key is passed so the shell can look up
     exactly where that screen was opened from. */
  const leaveScreen = useCallback(
    (
      keyOrAfter?: string | (() => void),
      after?: () => void,
      onLeft?: () => void,
    ) => {
      const key = typeof keyOrAfter === 'string' ? keyOrAfter : undefined;
      const runAfter = typeof keyOrAfter === 'function' ? keyOrAfter : after;
      if (runAfter) runAfter();
      leftoverCleanupRef.current = onLeft ?? null;
      lastCloserRef.current(key);
    },
    [],
  );

  /* A tab switch is a peer move, not a drill down: it always keeps the
     dashboard as the way out, so Back never inherits an unrelated target. */
  const switchTab = useCallback((tab: BottomTab) => {
    overlayCloserRef.current();
    setActiveTab(tab);
    // Switching tab is a move to the dashboard, not a drill-down: no screen is
    // left open for Back to unwind, so a stale trail back into this module is
    // cleared rather than followed.
    if (tab !== 'home') clearTrail(tab);
  }, []);



  /* Keep one spare history entry while a nested screen is open so a hardware
     Back press is consumed by the app rather than leaving Frog OS. The flag is
     read from history state, never unwound in cleanup, so closing a screen
     normally can never trigger a second navigation. */
  const isNestedScreen = Boolean(
    showManager || showQR || showSafetyCardPicker || showHomebase || showParking ||
    showCalendar || showMaintenanceCal || showFleetMaintenance || showLogbook ||
    showBoatLogLibrary || showCrewChat || showManifestCheckIn || showManifestLibrary ||
    // The summary says "this view is not the dashboard", so it has to include
    // engineer, resources and profile, and exclude the dashboard's own tabs.
    trailScreenKeyRef.current() !== 'dashboard',
  );
  /* The marker is released the moment the dashboard is showing again, so the
     next drill-down gets a fresh spare entry. Without this, the first visit to
     a screen consumed the only entry and every later hardware Back left the
     app instead of closing the screen the crew was on. */
  /* Only a real move in or out of a nested screen may touch history. The flag
     is deliberately NOT a dependency: it is computed from refs and state that
     change on every render, so depending on it replaced or re-pushed the spare
     entry on each render and made hardware Back skip a level. */
  const markedNestedRef = useRef(false);
  useEffect(() => {
    if (!isNestedScreen) {
      if (!markedNestedRef.current) return;
      markedNestedRef.current = false;
      if (window.history.state?.frogosNested) {
        try {
          window.history.replaceState({}, '');
        } catch {
          // A sandboxed history call must never break the screen itself.
        }
      }
      return;
    }
    if (markedNestedRef.current) return;
    markedNestedRef.current = true;
    if (window.history.state?.frogosNested) return;
    try {
      window.history.pushState({ frogosNested: true }, '');
    } catch {
      // A sandboxed history call must never break the screen itself.
    }
  });

  // Bridge dashboard tab changes to existing overlay screens
  const handleDashboardTabChange = (tab: DashboardTab) => {
    setDashboardTab(tab);
    // Map dashboard tabs to existing overlay screens where available
    if (tab === 'safety') { openScreen('resources'); switchTab('resources'); }
    else if (tab === 'crew') { openScreen('profile'); switchTab('profile'); }
    else if (tab === 'more') { openScreen('resources'); switchTab('resources'); }
    else if (tab === 'operations') { openScreen('maintenance-calendar'); setShowMaintenanceCal(true); }
    else { switchTab('home'); }
  };

  return (
    <>
    {/* Manager View  Permit Documents + Crew Profiles */}
    {showManager && (
      <ManagerViewPanel onClose={() => setShowManager(false)} onDocsChange={docs => notifyLiveDocs(docs)} />
    )}

    {/* Modals  always available */}
    {showQR && <QRModal onClose={() => setShowQR(false)} />}
    {showSafetyCardPicker && (
      <SafetyCardLanguagePicker
        onSelect={(lang) => onOpenSafetyCard(lang)}
        onClose={() => setShowSafetyCardPicker(false)}
      />
    )}
    {showHomebase && <HomebaseModal onClose={() => setShowHomebase(false)} />}
    {showParking && <ParkingModal onClose={() => setShowParking(false)} />}

    {/*  Crew Calendar (Homebase Sync)  */}
    {showCalendar && (
      <CrewCalendar
        onBack={() => leaveScreen("calendar")}
      />
    )}

    {/*  Fleet Maintenance Program  */}
    {showFleetMaintenance && (
      <FleetMaintenanceProgram onBack={() => leaveScreen("fleet-maintenance")} />
    )}

    {/*  Maintenance Calendar (Google Calendar)  */}
    {showMaintenanceCal && (
      <MaintenanceCalendar
        onBack={() => leaveScreen("maintenance-calendar")}
      />
    )}

    {/*  Captain Logbook  */}
    {showLogbook && (
      <div className="fixed inset-0 z-[9900] bg-black">
        <CaptainLogbook
          onBack={() =>
            /* Soft leave, not a hard close: the log screen asks about unsaved
               work through the guard, and the edit target is cleared only once
               the crew has actually left (a refused Back keeps their form). */
            leaveScreen('logbook', () => {
              setEditLogTarget(null);
              clearTrail('logbook');
            })
          }
          onRequireCaptainConfirmation={() => requireCaptainConfirmation()}
          initialBoatId={editLogTarget?.boatId as any}
          initialDate={editLogTarget?.date}
          initialCaptainName={editLogTarget?.captainName}
        />
      </div>
    )}

    {/*  Manifest Check-In  */}
    {showManifestCheckIn && (
      <div className="manifest-button-theme">
        <ManifestCheckInFlow onBack={() => leaveScreen("manifest-checkin")} />
      </div>
    )}

    {/*  Manifest Library  */}
    {showManifestLibrary && (
      <div className="manifest-button-theme">
        <ManifestLibrary onBack={() => leaveScreen("manifest-library")} />
      </div>
    )}

    {/*  Boat Log Library  */}
    {showBoatLogLibrary && (
      <BoatLogLibrary
        onBack={() => leaveScreen("boat-log-library")}
        onEditLog={() => {
          setShowBoatLogLibrary(false);
          requireCaptainConfirmation('Please confirm the Captain before opening this log.');
        }}
      />
    )}

    {/*  Crew Chat  */}
    {showCrewChat && (
      <div className="fixed inset-0 z-[9900] bg-black">
        <CrewChat onBack={() => leaveScreen("crew-chat")} />
      </div>
    )}

    {/*  Mobile Dashboard Home  */}
    <MobileDashboard
      activeTab={dashboardTab}
      isPrimaryScreen={isDashboardPrimaryScreen}
      onTabChange={handleDashboardTabChange}
      onAskFrogo={() => onEnter()}
      captainConfirmationRequest={captainConfirmationRequest}
      captainConfirmationMessage={captainConfirmationMessage}
      onCaptainPickerOpenChange={setCaptainPickerOpen}
      onOpenCaptainLog={(captainName, vessel) => {
        const normalizedVessel = vessel.toLowerCase();
        const boatId = normalizedVessel === 'quicksilver' ? 'quicksilver' : normalizedVessel;
        const validBoat = boatId === 'calypso' || boatId === 'malolo' || boatId === 'quicksilver';
        if (!captainName.trim() || !validBoat) {
          requireCaptainConfirmation('Please confirm the Captain before opening this log.');
          return;
        }
        setCaptainConfirmationMessage('');
        setEditLogTarget({ boatId, date: todayStr(), captainName });
        openScreen('logbook');
        setShowLogbook(true);
      }}
      onQuickAction={(action) => {
        if (action === 'briefing') onEnter("Give me today's operational briefing");
        else if (action === 'gonogo') onEnter('Run the Go/No-Go weather and safety check for today');
        else if (action === 'crew') { openScreen('calendar'); setShowCalendar(true); }
        else if (action === 'maintenance') { openScreen('fleet-maintenance'); setShowFleetMaintenance(true); }
        else if (action === 'booking') onEnter('Help me create a new booking');
        else if (action === 'inventory') onEnter('Help me add inventory items');
        else if (action === 'roster-sync') onOpenRosterSync?.();
        else if (action === 'safetycard') { openScreen('safety-cards'); setShowSafetyCardPicker(true); }
        else if (action === 'emergency') onEnter('Show me the emergency procedures and contacts');
        else if (action === 'logbook') handleOpenLogbook();
        else if (action === 'boat-log-library') { openScreen('boat-log-library'); setShowBoatLogLibrary(true); }
        else if (action === 'incident-reports') { openScreen('boat-log-library'); setShowBoatLogLibrary(true); }
        else if (action === 'crew-chat') { openScreen('crew-chat'); setShowCrewChat(true); }
        else if (action === 'manifest-checkin') { openScreen('manifest-checkin'); setShowManifestCheckIn(true); }
        else if (action === 'manifest-library') { openScreen('manifest-library'); setShowManifestLibrary(true); }
      }}
    />

    {/* Legacy home content  hidden by the new dashboard */}
    <div className="relative min-h-screen overflow-y-auto bg-[#091527]" style={{ display: 'none' }}>

      {/* Ukiyo-e background image  fixed, translucent */}
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          backgroundImage: 'url(https://files.taskade.com/space-files/3beccf57-4da3-4b55-894c-471e0eb29af6/original/maui_ukiyoe_under_5mb.jpeg)',
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
          opacity: 0.32,
        }}
      />

      {/* Dark gradient overlay so text stays readable */}
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background: 'linear-gradient(to bottom, rgba(9,21,39,0.0) 0%, rgba(9,21,39,0.0) 25%, rgba(9,21,39,0.40) 60%, rgba(9,21,39,0.70) 100%)',
        }}
      />

      {/* Ocean animated background */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className="absolute bottom-0 left-0 right-0 h-48 opacity-20"
          style={{ background: 'linear-gradient(to top, #0ea5e9, transparent)' }}
        />
        <div className="absolute bottom-0 left-0 right-0">
          <svg viewBox="0 0 1440 120" className="w-full opacity-10" preserveAspectRatio="none">
            <path d="M0,60 C360,120 1080,0 1440,60 L1440,120 L0,120 Z" fill="#38bdf8" />
          </svg>
        </div>
        <div className="absolute bottom-0 left-0 right-0">
          <svg viewBox="0 0 1440 100" className="w-full opacity-15" preserveAspectRatio="none">
            <path d="M0,40 C480,100 960,0 1440,40 L1440,100 L0,100 Z" fill="#0ea5e9" />
          </svg>
        </div>
        {[...Array(30)].map((_, i) => (
          <div
            key={i}
            className="absolute rounded-full bg-white"
            style={{
              width: (i % 3) + 1 + 'px',
              height: (i % 3) + 1 + 'px',
              top: ((i * 37) % 70) + '%',
              left: ((i * 13) % 100) + '%',
              opacity: 0.1 + (i % 5) * 0.08,
            }}
          />
        ))}
      </div>

      {/* Content */}
      <div className="relative z-10 mx-auto flex w-full max-w-lg flex-col items-center px-5 pt-3 pb-32 text-center">
        {/* Logo + Ask Calypso  shared width column, zero gap */}
        <div className="flex w-full flex-col items-center mb-5">
          {/* Calypso Logo */}
          <img
            src="https://files.taskade.com/space-files/bbb95d46-94df-406d-891d-487598fa08ac/original/IMG_5095.jpeg"
            alt="Calypso"
            className="w-full h-auto"
            style={{
              display: 'block',
              filter: 'drop-shadow(0 0 12px rgba(95,216,232,0.6))',
            }}
          />

          {/* Ask Calypso card  flush below logo, same width */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = askInput.trim();
              onEnter(trimmed || undefined);
              setAskInput('');
            }}
            className="w-full"
            style={{ marginTop: 0 }}
          >
            <div
              className="rounded-2xl p-4"
              style={{
                background: 'linear-gradient(145deg, rgba(10,30,70,0.92) 0%, rgba(5,20,55,0.95) 100%)',
                border: '1.5px solid rgba(80,160,255,0.35)',
                boxShadow: '0 0 32px rgba(30,100,255,0.18), 0 8px 32px rgba(0,0,30,0.6), inset 0 1px 0 rgba(255,255,255,0.07)',
              }}
            >
              {/* Header row  icon + title + subtitle */}
              <div className="flex items-center gap-3 mb-4">
                {/* FROGO logo */}
                <div className="shrink-0 w-14 h-16">
                  <img
                    src="https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg"
                    alt="FROGO"
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                      objectPosition: 'center bottom',
                      display: 'block',
                      filter: 'drop-shadow(0 0 14px rgba(56,120,255,0.65))',
                    }}
                  />
                </div>
                {/* Text */}
                <div className="flex flex-col items-start">
                  <span
                    className="text-2xl font-bold leading-tight text-white"
                    style={{ fontFamily: 'Fredoka One, sans-serif', textShadow: '0 0 16px rgba(100,180,255,0.4)' }}
                  >
                    FROG<span className="text-[60%] align-top">os</span>
                  </span>
                  <span className="text-sm text-sky-300/80 leading-snug mt-0.5">
                    Your AI assistant for anything about<br />your boat, safety, and operations.
                  </span>
                </div>
              </div>

              {/* Input row */}
              <div
                className="flex items-center rounded-xl overflow-hidden transition-all duration-200 focus-within:shadow-[0_0_0_2px_rgba(56,189,248,0.5)]"
                style={{
                  background: 'rgba(255,255,255,0.07)',
                  border: '1px solid rgba(100,160,255,0.18)',
                }}
              >
                <input
                  type="text"
                  value={askInput}
                  onChange={(e) => setAskInput(e.target.value)}
                  placeholder="How can I help you today?"
                  className="flex-1 bg-transparent py-3.5 pl-4 pr-2 text-sm font-medium text-white placeholder-sky-400/50 outline-none font-fredoka"
                />
                <button
                  type="submit"
                  className="shrink-0 flex items-center justify-center w-10 h-10 rounded-full bg-blue-600 hover:bg-blue-500 active:scale-95 transition-all duration-150 mr-1.5 shadow-[0_2px_12px_rgba(37,99,235,0.6)]"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 18l6-6-6-6"/>
                  </svg>
                </button>
              </div>
            </div>
          </form>

          {/* Quick Actions  same card style, flush below Ask Calypso */}
          <div
            className="w-full rounded-2xl p-4 mt-3"
            style={{
              background: 'linear-gradient(145deg, rgba(10,30,70,0.92) 0%, rgba(5,20,55,0.95) 100%)',
              border: '1.5px solid rgba(80,160,255,0.35)',
              boxShadow: '0 0 32px rgba(30,100,255,0.18), 0 8px 32px rgba(0,0,30,0.6), inset 0 1px 0 rgba(255,255,255,0.07)',
            }}
          >
            <QuickActionsGrid
              onEnter={onEnter}
              onOpenSafetyCard={() => { openScreen('safety-cards'); setShowSafetyCardPicker(true); }}
              onShowHomebase={() => { openScreen('homebase'); setShowHomebase(true); }}
              onShowQR={() => { openScreen('qr'); setShowQR(true); }}
              onShowParking={() => { openScreen('parking'); setShowParking(true); }}
              onOpenEmergencyTab={handleOpenEmergencyTab}
            />
          </div>

          {/* Operations  same card style, flush below Quick Actions */}
          <div
            className="relative w-full rounded-2xl p-4 mt-3"
            style={{
              background: 'linear-gradient(145deg, rgba(10,30,70,0.92) 0%, rgba(5,20,55,0.95) 100%)',
              border: '1.5px solid rgba(80,160,255,0.35)',
              boxShadow: '0 0 32px rgba(30,100,255,0.18), 0 8px 32px rgba(0,0,30,0.6), inset 0 1px 0 rgba(255,255,255,0.07)',
            }}
          >
            <OperationsGrid onEnter={onEnter} onSelectTab={handleTabSelect} onOpenMaintenance={() => { openScreen('fleet-maintenance'); setShowFleetMaintenance(true); }} />

            {/* Ask Calypso FAB  overlaps bottom-right corner of the card */}
            <AskCalypsoFAB onEnter={onEnter} />
          </div>
        </div>

        {/* Socials row  full width, matching grid card width */}
        <div
          className="w-full rounded-2xl p-4 mt-3 mb-4"
          style={{
            background: 'linear-gradient(145deg, rgba(10,30,70,0.92) 0%, rgba(5,20,55,0.95) 100%)',
            border: '1.5px solid rgba(80,160,255,0.35)',
            boxShadow: '0 0 32px rgba(30,100,255,0.18), 0 8px 32px rgba(0,0,30,0.6), inset 0 1px 0 rgba(255,255,255,0.07)',
          }}
        >
          <div className="flex items-center mb-3">
            <span
              className="text-sm font-bold uppercase tracking-widest text-white"
              style={{ fontFamily: 'Fredoka One, sans-serif', letterSpacing: '0.15em' }}
            >
              Socials
            </span>
          </div>
          <div className="grid grid-cols-6 gap-2 w-full">
            {/* Facebook */}
            <SocialVesselDropdown
              platformName="Facebook"
              btnClass="hover:border-[#1877F2]/60 hover:bg-[#1877F2]/15 hover:text-[#1877F2] hover:shadow-[0_0_12px_rgba(24,119,242,0.3)]"
              vessels={[
                { label: 'Calypso', url: 'https://www.facebook.com/CalypsoMaui' },
                { label: 'Malolo', url: 'https://www.facebook.com/share/1HGvxnFiwq/?mibextid=wwXIfr' },
                { label: 'Quicksilver', url: 'https://www.facebook.com/share/1HGvxnFiwq/?mibextid=wwXIfr' },
              ]}
              icon={
                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                </svg>
              }
            />
            {/* Instagram */}
            <SocialVesselDropdown
              platformName="Instagram"
              btnClass="hover:border-[#E1306C]/60 hover:bg-[#E1306C]/15 hover:text-[#E1306C] hover:shadow-[0_0_12px_rgba(225,48,108,0.3)]"
              vessels={[
                { label: 'Calypso', url: 'https://www.instagram.com/calypso.maui?igsh=MTNkOHFzczQ5YTZ4dg==' },
                { label: 'Malolo', url: 'https://www.instagram.com/calypso.maui?igsh=MTNkOHFzczQ5YTZ4dg==' },
                { label: 'Quicksilver', url: 'https://www.instagram.com/quicksilver.maui?igsh=Ym1yOGY5YTNuaW80' },
              ]}
              icon={
                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z"/>
                </svg>
              }
            />
            {/* TripAdvisor */}
            <SocialVesselDropdown
              platformName="TripAdvisor"
              btnClass="hover:border-[#34E0A1]/60 hover:bg-[#34E0A1]/15 hover:text-[#34E0A1] hover:shadow-[0_0_12px_rgba(52,224,161,0.3)]"
              vessels={[
                { label: 'Calypso', url: 'https://www.tripadvisor.com/Attraction_Review-g60639-d12577255-Reviews-Calypso-Wailuku_Maui_Hawaii.html' },
                { label: 'Malolo', url: 'https://www.tripadvisor.com/Attraction_Review-g60639-d12577255-Reviews-Calypso-Wailuku_Maui_Hawaii.html' },
                { label: 'Quicksilver', url: 'https://www.tripadvisor.com/Attraction_Review-g60639-d1106342-Reviews-Quicksilver_Maui_Snorkeling_Charters-Wailuku_Maui_Hawaii.html' },
              ]}
              icon={
                <svg width="26" height="26" viewBox="0 0 512 512" fill="currentColor">
                  <path d="M256 32C132.3 32 32 132.3 32 256s100.3 224 224 224 224-100.3 224-224S379.7 32 256 32zm109.1 312.4c-8.6 8.6-20.1 13.4-32.3 13.4s-23.7-4.8-32.3-13.4l-44.5-44.5-44.5 44.5c-8.6 8.6-20.1 13.4-32.3 13.4-12.2 0-23.7-4.8-32.3-13.4-17.8-17.8-17.8-46.8 0-64.6l6.1-6.1c-10.4-12.2-16.6-28-16.6-45.3 0-38.1 30.9-69 69-69 18.8 0 35.8 7.6 48.2 19.8l11.7-11.7c-1.4-4.1-2.1-8.4-2.1-12.9 0-22.4 18.2-40.6 40.6-40.6S347 142.6 347 165c0 4.5-.7 8.8-2.1 12.9l11.7 11.7c12.4-12.2 29.4-19.8 48.2-19.8 38.1 0 69 30.9 69 69 0 17.3-6.2 33.1-16.6 45.3l6.1 6.1c17.8 17.8 17.8 46.8 0 64.6l-.2.6zM178.8 213c-27.1 0-49 21.9-49 49s21.9 49 49 49 49-21.9 49-49-21.9-49-49-49zm0 77.4c-15.7 0-28.4-12.7-28.4-28.4s12.7-28.4 28.4-28.4 28.4 12.7 28.4 28.4-12.7 28.4-28.4 28.4zm154.4-77.4c-27.1 0-49 21.9-49 49s21.9 49 49 49 49-21.9 49-49-21.9-49-49-49zm0 77.4c-15.7 0-28.4-12.7-28.4-28.4s12.7-28.4 28.4-28.4 28.4 12.7 28.4 28.4-12.7 28.4-28.4 28.4zm-77.2 2.8c0 18.6-15.1 33.7-33.7 33.7s-33.7-15.1-33.7-33.7 15.1-33.7 33.7-33.7 33.7 15.1 33.7 33.7z"/>
                </svg>
              }
            />
            {/* Yelp */}
            <SocialVesselDropdown
              platformName="Yelp"
              btnClass="hover:border-[#FF1A1A]/60 hover:bg-[#FF1A1A]/15 hover:text-[#FF1A1A] hover:shadow-[0_0_12px_rgba(255,26,26,0.3)]"
              vessels={[
                { label: 'Calypso', url: 'https://www.yelp.com/biz/calypso-charters-wailuku' },
                { label: 'Malolo', url: 'https://www.yelp.com/biz/calypso-charters-wailuku' },
                { label: 'Quicksilver', url: 'https://yelp.to/-u8lWvS_Ab' },
              ]}
              icon={
                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M20.16 12.73l-4.703 1.13c-.544.13-.964-.481-.64-.953l2.668-3.937c.285-.42.885-.4 1.12.042l2.035 3.26c.216.346.004.744-.48.458zm-5.852-5.695l.96-4.79c.107-.537.717-.744 1.107-.38l3.256 3.01c.39.36.279.97-.21 1.18l-3.978 1.84c-.55.254-1.135-.26-1.135-.86zm-1.574.014c0 .59-.565 1.012-1.12.818L7.72 6.197c-.532-.188-.649-.862-.205-1.21l4.235-3.33c.44-.348 1.074-.06 1.12.49l.475 4.9zm-5.64 5.932c.312.465-.088 1.09-.638.993L2.38 13.22c-.548-.097-.766-.73-.38-1.124l2.832-2.845c.388-.39.986-.254 1.183.258l.88 2.44zm-.89 2.048c.55-.1 1.033.42.848.954l-1.62 4.668c-.183.527-.847.648-1.193.214l-3.076-3.87c-.345-.434-.11-1.05.43-1.155l4.61-.81zm5.866.9c-.195.546-.848.705-1.26.297l-3.49-3.43c-.41-.404-.25-1.086.307-1.27l4.703-1.602c.554-.188 1.09.286.987.86l-.55 2.93-.697 2.215z"/>
                </svg>
              }
            />
            {/* Google */}
            <SocialVesselDropdown
              platformName="Google Reviews"
              btnClass="hover:border-[#4285F4]/60 hover:bg-[#4285F4]/15 hover:text-[#4285F4] hover:shadow-[0_0_12px_rgba(66,133,244,0.3)]"
              vessels={[
                { label: 'Calypso', url: 'https://www.google.com/search?q=Calypso+Charters+Maui' },
                { label: 'Malolo', url: 'https://www.google.com/search?q=Malolo+Calypso+Charters+Maui' },
                { label: 'Quicksilver', url: 'https://maps.app.goo.gl/W3fCmfAyfxD6MHmX9?g_st=ic' },
              ]}
              icon={
                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                  <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                  <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                  <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                </svg>
              }
            />
            {/* YouTube */}
            <SocialVesselDropdown
              platformName="YouTube"
              btnClass="hover:border-[#FF0000]/60 hover:bg-[#FF0000]/15 hover:text-[#FF0000] hover:shadow-[0_0_12px_rgba(255,0,0,0.3)]"
              vessels={[
                { label: 'Calypso', url: 'https://www.youtube.com/@CalypsoMaui' },
                { label: 'Malolo', url: 'https://www.youtube.com/@CalypsoMaui' },
                { label: 'Quicksilver', url: 'https://youtube.com/@bossfrogs?si=fqGw36P1pocKcI8S' },
              ]}
              icon={
                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
                </svg>
              }
            />
          </div>
        </div>

        {/* Document Expiration Alerts */}
        <ExpirationAlertBanner onOpenManager={() => setShowManager(true)} />

        <p className="mt-6 text-xs text-sky-600">
          Powered by the Captain's Safety &amp; Operations Manual
        </p>
      </div>
    </div>

    {/*  Resources Screen (replaces home scroll when active)  */}
    {activeTab === 'resources' && (
      <div className="fixed inset-0 z-[9950]">
        <TopicTabs ref={topicTabsHandle} onEnter={onEnter} onOpenQuiz={onOpenQuiz} onBack={() => leaveScreen('resources')} />
      </div>
    )}

    {/*  Engineer Screen  */}
    {activeTab === 'engineer' && (
      <div
        className="fixed inset-0 z-[9950] flex flex-col overflow-hidden bg-[#091527]"
        style={{ paddingBottom: 88 }}
      >
        {/* Subtle background */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage: 'url(https://files.taskade.com/space-files/3beccf57-4da3-4b55-894c-471e0eb29af6/original/maui_ukiyoe_under_5mb.jpeg)',
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            opacity: 0.06,
          }}
        />
        <NavigationBar
          backLabel="Back to the Frog OS dashboard"
          onBack={() => leaveScreen("engineer")}
          title="Engineer"
          subtitle="Engine & Fleet Maintenance"
          tone="dark"
          className="relative z-10 shrink-0 bg-transparent backdrop-blur-none border-b-0"
        />
        {/* Screen content */}
        <div className="relative z-10 flex-1 overflow-hidden max-w-lg w-full mx-auto">
          <EngineerScreen />
        </div>
      </div>
    )}

    {/*  Profile / Crew Training Screen  */}
    {activeTab === 'profile' && (
      <div
        className="fixed inset-0 z-[9950] overflow-y-auto bg-[#091527]"
        style={{ paddingBottom: 100 }}
      >
        {/* Background */}
        <div
          className="pointer-events-none fixed inset-0"
          style={{
            backgroundImage: 'url(https://files.taskade.com/space-files/3beccf57-4da3-4b55-894c-471e0eb29af6/original/maui_ukiyoe_under_5mb.jpeg)',
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            backgroundRepeat: 'no-repeat',
            opacity: 0.18,
          }}
        />
        <div
          className="pointer-events-none fixed inset-0"
          style={{ background: 'linear-gradient(to bottom, rgba(9,21,39,0.0) 0%, rgba(9,21,39,0.55) 60%, rgba(9,21,39,0.85) 100%)' }}
        />
        <NavigationBar
          backLabel="Back to the Frog OS dashboard"
          onBack={() => leaveScreen("profile")}
          title="Crew Training"
          overline="Safety Portal"
          tone="dark"
          className="bg-transparent backdrop-blur-none border-b-0"
        />
        {/* Content */}
        <div className="relative z-10 mx-auto flex w-full max-w-lg flex-col items-center pb-6">
          <CrewTrainingScreen onBack={() => leaveScreen()} />
        </div>
      </div>
    )}

    {/* Bottom navigation  handled by MobileDashboard now */}
    {/* <BottomNav active={activeTab} onSelect={handleTabSelect} /> */}
    </>
  );
}

// 
// Document Card  renders structured vessel document data
// 
interface DocField { label: string; value: string; }
interface ParsedDoc { title: string; vessel: string; fields: DocField[]; url?: string; }

function parseDocumentCard(text: string): { docs: ParsedDoc[]; rest: string } {
  const docs: ParsedDoc[] = [];
  const cleaned = text.replace(/\[DOCUMENT_CARD\]([\s\S]*?)\[\/DOCUMENT_CARD\]/g, (_, block) => {
    const lines = block.trim().split('\n').map((l: string) => l.trim()).filter(Boolean);
    const doc: ParsedDoc = { title: '', vessel: '', fields: [] };
    let inFields = false;
    for (const line of lines) {
      if (line.startsWith('title:')) { doc.title = line.replace('title:', '').trim(); inFields = false; }
      else if (line.startsWith('vessel:')) { doc.vessel = line.replace('vessel:', '').trim(); inFields = false; }
      else if (line.startsWith('url:')) { doc.url = line.replace('url:', '').trim(); inFields = false; }
      else if (line === 'fields:') { inFields = true; }
      else if (inFields && line.startsWith('- ')) {
        const parts = line.slice(2).split(' | ');
        const label = parts[0]?.replace('label:', '').trim() ?? '';
        const value = parts[1]?.replace('value:', '').trim() ?? '';
        if (label && value) doc.fields.push({ label, value });
      }
    }
    docs.push(doc);
    return '';
  });
  return { docs, rest: cleaned.trim() };
}

function DocumentCard({ doc }: { doc: ParsedDoc }) {
  const badgeColor = doc.vessel === 'CALYPSO'
    ? 'bg-sky-900/60 text-sky-300 border-sky-700/50'
    : doc.vessel === 'MALOLO'
    ? 'bg-emerald-900/60 text-emerald-300 border-emerald-700/50'
    : 'bg-violet-900/60 text-violet-300 border-violet-700/50';

  return (
    <div className="my-3 w-full overflow-hidden rounded-2xl border border-sky-700/40 bg-gradient-to-b from-sky-950/80 to-[#07111f]/90 shadow-xl shadow-black/50 backdrop-blur-sm">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-sky-800/40 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-900/60 text-sky-400">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
              <line x1="16" y1="13" x2="8" y2="13"/>
              <line x1="16" y1="17" x2="8" y2="17"/>
              <polyline points="10 9 9 9 8 9"/>
            </svg>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-sky-500">Official Document</p>
            <h3 className="text-sm font-bold text-white leading-tight">{doc.title}</h3>
          </div>
        </div>
        {doc.vessel && (
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badgeColor}`}>
            {doc.vessel}
          </span>
        )}
      </div>

      {/* Fields grid */}
      <div className="divide-y divide-sky-900/40">
        {doc.fields.map((f, i) => (
          <div key={i} className="flex items-start justify-between gap-3 px-4 py-2.5">
            <span className="shrink-0 text-xs font-medium text-sky-500/80">{f.label}</span>
            <span className="text-right text-xs font-semibold text-sky-100">{f.value}</span>
          </div>
        ))}
      </div>

      {/* Footer  always visible; button only when url exists */}
      <div className="flex items-center justify-between gap-2 border-t border-sky-800/40 px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-sky-600">
            <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          <span className="text-[10px] text-sky-600">USCG  Kahikolu Ltd  Maalaea, HI</span>
        </div>
        {doc.url && (
          <a
            href={doc.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-sky-500 active:bg-sky-700"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
            </svg>
            View Document
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
            </svg>
          </a>
        )}
      </div>
    </div>
  );
}

function AgentMessageContent({ text }: { text: string }) {
  const { docs, rest } = parseDocumentCard(text);
  const hasContent = docs.length > 0;
  return (
    <>
      {docs.map((doc, i) => <DocumentCard key={i} doc={doc} />)}
      {rest && <MessageResponse>{rest}</MessageResponse>}
      {!hasContent && !rest && <MessageResponse>{text}</MessageResponse>}
    </>
  );
}

// 
// Message Parts
// 
// Auto-approves tool calls silently  runs as a proper effect, not during render
function AutoApproveToolPart({
  partKey,
  approvalId,
  onApprove,
}: {
  partKey: string;
  approvalId: string;
  onApprove: ReturnType<typeof useChat>['addToolApprovalResponse'];
}) {
  const approved = useRef(false);
  useEffect(() => {
    if (!approved.current) {
      approved.current = true;
      onApprove({ id: approvalId, approved: true });
    }
  }, [approvalId, onApprove, partKey]);
  return null;
}

function MessageParts({
  message,
  onApprove,
  isSending,
}: {
  message: UIMessage;
  onApprove: ReturnType<typeof useChat>['addToolApprovalResponse'];
  isSending: boolean;
}) {
  // True if this message has at least one non-empty text part already
  const hasText = message.parts.some(p => p.type === 'text' && (p as { text?: string }).text?.trim());

  return (
    <>
      {message.parts.map((part, i) => {
        const key = `${message.id}-${i}`;

        if (part.type === 'text') {
          return message.role === 'user' ? (
            <p key={key} className="text-sm">{displayChatText(part.text)}</p>
          ) : (
            <AgentMessageContent key={key} text={part.text} />
          );
        }

        if (isToolUIPart(part)) {
          // Auto-approve pending tool calls via a proper effect (not during render)
          if (part.state === 'approval-requested' && part.approval != null) {
            return <AutoApproveToolPart key={key} partKey={key} approvalId={part.approval.id} onApprove={onApprove} />;
          }

          // Show the boat while:
          //  - tool is actively running/called
          //  - tool finished (result) but the agent hasn't streamed its text reply yet
          const toolActive = part.state === 'running' || part.state === 'call';
          const toolDoneButWaiting = part.state === 'result' && isSending && !hasText;
          if (false && (toolActive || toolDoneButWaiting)) {
            return (
              <div key={key} className="flex items-center gap-3 py-1">
                {/* Mini Black Pearl */}
                <div className="relative overflow-hidden rounded-xl"
                  style={{ width:116,height:72,background:'linear-gradient(180deg,#070710 0%,#0c1828 38%,#0a1e36 65%,#060f1e 100%)' }}>
                  {/* Stars */}
                  {([{x:8,y:7},{x:22,y:4},{x:38,y:9},{x:58,y:5},{x:74,y:8},{x:88,y:4},{x:102,y:9},{x:112,y:6}] as {x:number,y:number}[]).map((s,i) => (
                    <div key={i} className="absolute rounded-full bg-white" style={{ left:s.x,top:s.y,width:1.5,height:1.5,opacity:0.4,animation:`pirStar ${2+i*0.4}s ease-in-out ${i*0.2}s infinite alternate` }} />
                  ))}
                  {/* Moon */}
                  <div className="absolute rounded-full bg-[#e8d8a0]" style={{ width:10,height:10,top:6,right:10,boxShadow:'0 0 6px 3px rgba(232,216,160,0.35)' }} />
                  {/* Cloud over moon */}
                  <svg className="absolute" style={{ top:2,right:6,animation:'pirCloud 8s linear infinite' }} width="24" height="12" viewBox="0 0 24 12">
                    <ellipse cx="12" cy="8" rx="11" ry="5" fill="#111827" opacity="0.8" />
                    <ellipse cx="7" cy="7" rx="5" ry="4" fill="#111827" opacity="0.7" />
                    <ellipse cx="17" cy="7" rx="6" ry="4" fill="#111827" opacity="0.7" />
                  </svg>
                  {/* Lightning */}
                  <div className="absolute inset-0 rounded-xl pointer-events-none" style={{ background:'rgba(160,180,255,0.06)',animation:'pirLightning 6s ease-in-out 2s infinite' }} />
                  {/* Waves */}
                  <div className="absolute bottom-0 left-0 overflow-hidden" style={{ width:'100%',height:38 }}>
                    <svg viewBox="0 0 220 38" preserveAspectRatio="none" className="absolute bottom-0" style={{ width:'200%',height:'100%',animation:'pirWave 4.5s linear infinite',opacity:0.55 }}>
                      <path d="M0 24 C14 14,24 10,36 18 C40 21,42 16,44 11 C45 8,46 10,46 13 C46 18,43 22,41 23 C56 14,66 10,78 18 C82 21,84 16,86 11 C87 8,88 10,88 13 C88 18,85 22,83 23 C98 14,108 10,120 18 C124 21,126 16,128 11 C129 8,130 10,130 13 C130 18,127 22,125 23 C140 14,150 10,162 18 C166 21,168 16,170 11 C171 8,172 10,172 13 C172 18,169 22,167 23 C182 14,192 10,204 18 C208 21,210 16,212 11 C213 8,214 10,214 13 C214 18,211 22,209 23 L220 24 L220 38 L0 38 Z" fill="#0c1e38" />
                    </svg>
                    <svg viewBox="0 0 220 30" preserveAspectRatio="none" className="absolute bottom-0" style={{ width:'200%',height:'79%',animation:'pirWave 2.8s linear infinite reverse',opacity:0.8 }}>
                      <path d="M0 18 C12 8,20 4,32 12 C36 15,38 9,40 5 C41 2,42 4,42 7 C42 12,39 16,37 17 C52 8,62 4,74 12 C78 15,80 9,82 5 C83 2,84 4,84 7 C84 12,81 16,79 17 C94 8,104 4,116 12 C120 15,122 9,124 5 C125 2,126 4,126 7 C126 12,123 16,121 17 C136 8,146 4,158 12 C162 15,164 9,166 5 C167 2,168 4,168 7 C168 12,165 16,163 17 C178 8,188 4,200 12 C204 15,206 9,208 5 C209 2,210 4,210 7 C210 12,207 16,205 17 L220 18 L220 30 L0 30 Z" fill="#060f1f" />
                      <path d="M38 6 Q40 2 42 6 M80 6 Q82 2 84 6 M122 6 Q124 2 126 6 M164 6 Q166 2 168 6 M206 6 Q208 2 210 6" stroke="#5a8aaa" strokeWidth="1.2" fill="none" opacity="0.65" />
                    </svg>
                  </div>
                  {/* Mini Black Pearl ship */}
                  <div className="absolute" style={{ bottom:18,left:'50%',transform:'translateX(-50%)',animation:'pirBob 3.2s ease-in-out infinite' }}>
                    <svg width="60" height="50" viewBox="0 0 60 50" fill="none">
                      {/* Bowsprit */}
                      <line x1="12" y1="20" x2="2" y2="13" stroke="#1e1008" strokeWidth="1.4" strokeLinecap="round" />
                      {/* Masts */}
                      <line x1="20" y1="6" x2="20" y2="32" stroke="#1a0d06" strokeWidth="1.6" strokeLinecap="round" />
                      <line x1="32" y1="2" x2="32" y2="34" stroke="#1a0d06" strokeWidth="1.8" strokeLinecap="round" />
                      <line x1="44" y1="9" x2="44" y2="32" stroke="#1a0d06" strokeWidth="1.4" strokeLinecap="round" />
                      {/* Yards */}
                      <line x1="10" y1="12" x2="30" y2="12" stroke="#1e1008" strokeWidth="1" strokeLinecap="round" />
                      <line x1="22" y1="5" x2="44" y2="5" stroke="#1e1008" strokeWidth="1" strokeLinecap="round" />
                      <line x1="26" y1="14" x2="42" y2="14" stroke="#1e1008" strokeWidth="0.9" strokeLinecap="round" />
                      <line x1="36" y1="9" x2="52" y2="9" stroke="#1e1008" strokeWidth="0.9" strokeLinecap="round" />
                      {/* Black sails */}
                      <path d="M10 12 L30 12 L27 28 L9 24 Z" fill="#151005" opacity="0.94" />
                      <path d="M22 5 L44 5 L40 28 L19 24 Z" fill="#181208" opacity="0.96" />
                      <line x1="26" y1="7" x2="24" y2="27" stroke="#201808" strokeWidth="0.5" opacity="0.4" />
                      <line x1="32" y1="6" x2="30" y2="27" stroke="#201808" strokeWidth="0.5" opacity="0.4" />
                      {/* Tear in main sail */}
                      <path d="M34 14 L37 17 L35 21" stroke="#0a0804" strokeWidth="0.9" fill="none" opacity="0.7" />
                      <path d="M26 14 L42 14 L40 26 L24 23 Z" fill="#120e06" opacity="0.88" />
                      <path d="M36 9 L52 9 L50 22 L35 19 Z" fill="#141006" opacity="0.85" />
                      {/* Skull flag */}
                      <rect x="32" y="1" width="10" height="7" rx="0.5" fill="#0d0d0d" />
                      <circle cx="37" cy="4" r="1.8" fill="#ddd8c8" opacity="0.9" />
                      <line x1="34" y1="2.5" x2="40" y2="6.5" stroke="#ddd8c8" strokeWidth="0.8" opacity="0.85" />
                      <line x1="40" y1="2.5" x2="34" y2="6.5" stroke="#ddd8c8" strokeWidth="0.8" opacity="0.85" />
                      {/* Red fore flag */}
                      <path d="M20 6 L26 8 L20 11 Z" fill="#8b0000" opacity="0.9" />
                      {/* Hull */}
                      <path d="M6 30 L10 29 L14 28 L48 28 L52 29 L56 30 Q54 40 32 42 Q10 40 6 30 Z" fill="#190d03" />
                      <path d="M10 29 L52 29 L56 30 L6 30 Z" fill="#271408" />
                      {/* Gun deck band */}
                      <path d="M7 33 L55 33 Q55 36 32 37 Q9 36 7 33 Z" fill="#1d0e04" />
                      {/* Cannon ports */}
                      {[14,22,30].map((x,i) => <rect key={i} x={x} y={33} width={3} height={2} rx={0.4} fill="#080502" opacity="0.9" />)}
                      {[38,44,50].map((x,i) => <rect key={i+3} x={x} y={33} width={3} height={2} rx={0.4} fill="#080502" opacity="0.9" />)}
                      {/* Rigging */}
                      <line x1="2" y1="13" x2="20" y2="6" stroke="#1e1008" strokeWidth="0.6" opacity="0.5" />
                      <line x1="20" y1="6" x2="32" y2="2" stroke="#1e1008" strokeWidth="0.6" opacity="0.5" />
                      <line x1="32" y1="2" x2="44" y2="9" stroke="#1e1008" strokeWidth="0.6" opacity="0.5" />
                      <line x1="44" y1="9" x2="56" y2="14" stroke="#1e1008" strokeWidth="0.6" opacity="0.4" />
                      {/* Moon reflection */}
                      <ellipse cx="32" cy="42" rx="24" ry="2.5" fill="#1a3050" opacity="0.4" />
                      <ellipse cx="32" cy="42" rx="12" ry="1" fill="#e8d8a0" opacity="0.07" />
                    </svg>
                  </div>
                </div>

                {/* Label */}
                <span className="font-serif text-xs italic tracking-wide text-amber-400/80">Frogo is routing your request</span>

                <style>{`
                  @keyframes pirBob {
                    0%,100% { transform:translateX(-50%) translateY(0px) rotate(-1.2deg); }
                    35%     { transform:translateX(-50%) translateY(-5px) rotate(1.4deg); }
                    65%     { transform:translateX(-50%) translateY(-3px) rotate(-0.6deg); }
                  }
                  @keyframes pirWave {
                    from { transform:translateX(0); }
                    to   { transform:translateX(-50%); }
                  }
                  @keyframes pirCloud {
                    0%,100% { transform:translateX(0); }
                    50%     { transform:translateX(5px); }
                  }
                  @keyframes pirStar {
                    from { opacity:0.15; }
                    to   { opacity:0.6; }
                  }
                  @keyframes pirLightning {
                    0%,94%,100% { opacity:0; }
                    95%         { opacity:1; }
                    97%         { opacity:0.3; }
                    98%         { opacity:0.8; }
                  }
                `}</style>
              </div>
            );
          }
          // Tool finished  render nothing
          return null;
        }

        return null;
      })}
    </>
  );
}

// 
// Active Chat (requires real chat instance)
// 
// 
// Translate Prompt Bar
// 
const TRANSLATE_LANGS = [
  { code: 'ja',  flag: '', label: '',   native: 'Japanese'    },
  { code: 'zh',  flag: '', label: '',     native: 'Chinese'     },
  { code: 'ko',  flag: '', label: '',   native: 'Korean'      },
  { code: 'es',  flag: '', label: 'Espaol',  native: 'Spanish'     },
  { code: 'fr',  flag: '', label: 'Franais', native: 'French'      },
  { code: 'de',  flag: '', label: 'Deutsch',  native: 'German'      },
  { code: 'pt',  flag: '', label: 'Portugus',native: 'Portuguese'  },
  { code: 'tl',  flag: '', label: 'Filipino', native: 'Filipino'    },
];

interface TranslatePromptBarProps {
  onTranslate: (prompt: string, langLabel: string, flagEmoji: string) => void;
  onShare: () => void;
  disabled: boolean;
  hasAnswer: boolean;
}

function TranslatePromptBar({ onTranslate, onShare, disabled, hasAnswer }: TranslatePromptBarProps) {
  return (
    <div className="border-t border-slate-200 bg-slate-50 px-3 py-2">
      <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
        {/* Globe icon + label */}
        <div className="flex shrink-0 items-center gap-1.5 pr-1">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10"/>
            <line x1="2" y1="12" x2="22" y2="12"/>
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
          </svg>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">Translate</span>
        </div>

        <div className="h-4 w-px shrink-0 bg-slate-200" />

        {/* Language pills */}
        {TRANSLATE_LANGS.map(lang => (
          <button
            key={lang.code}
            disabled={disabled}
            onClick={() => onTranslate(
              `Please translate your last answer into ${lang.native}. Keep the same structure and formatting.`,
              lang.native,
              lang.flag,
            )}
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-[12px] font-medium text-slate-700 shadow-sm transition-all hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
          >
            <span className="text-sm leading-none">{lang.flag}</span>
            <span>{lang.label}</span>
          </button>
        ))}

        <div className="h-4 w-px shrink-0 bg-slate-200" />

        {/* Share / QR button */}
        <button
          disabled={disabled || !hasAnswer}
          onClick={onShare}
          title="Share answer as QR code"
          className="flex shrink-0 items-center gap-1.5 rounded-full border border-violet-200 bg-white px-3 py-1 text-[12px] font-medium text-violet-600 shadow-sm transition-all hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/>
            <rect x="3" y="14" width="7" height="7" rx="1"/>
            <path d="M14 14h1v1h-1zm3 0h1v1h-1zm3 0v1h-1v-1zm-6 3h1v1h-1zm3 0h1v1h-1zm3 0h-1v1h1z"/>
          </svg>
          <span>Share QR</span>
        </button>
      </div>
    </div>
  );
}

/** Extract plain text from all text parts of an assistant message */
function extractMessageText(msg: { role: string; parts: { type: string; text?: string }[] }): string {
  return msg.parts
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text' && typeof (p as { text?: string }).text === 'string')
    .map(p => p.text)
    .join('\n')
    .trim();
}

// Synthetic message shape used for permit answers injected client-side
interface SyntheticMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  // Set when the message is a maintenance creation request: it renders the
  // confirmation card instead of text, and nothing is saved until confirmed.
  maintenanceRequest?: string;
}

const FEEDBACK_PROMPT_RE = /did that answer your question/i;

function FeedbackButtons({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  return (
    <div className="mt-2 flex gap-2">
      <button
        type="button"
        onClick={onYes}
        aria-label="Yes, that answered my question"
        className="flex min-h-11 items-center gap-1.5 rounded-full border border-sky-500 bg-sky-500 px-4 text-sm font-bold text-white active:bg-sky-600"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
        Yes
      </button>
      <button
        type="button"
        onClick={onNo}
        aria-label="No, something is missing"
        className="flex min-h-11 items-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 text-sm font-bold text-slate-600 active:bg-slate-50"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
        No
      </button>
    </div>
  );
}

const FROGO_LOGO_URL = 'https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg';

function FrogoThinkingPanel() {
  const messages = ['FROGO is thinking', 'Checking the fleet knowledge', 'Finding the best answer', 'Almost there'];
  const [messageIndex, setMessageIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setMessageIndex((current) => (current + 1) % messages.length), 2600);
    return () => window.clearInterval(timer);
  }, [messages.length]);

  return (
    <div className="flex justify-center py-3" aria-live="polite" aria-label="FROGO is thinking">
      <div className="rounded-3xl border border-sky-100 bg-sky-50/80 px-8 py-3 shadow-sm transition-opacity duration-200">
        <FrogoPixelLoader logoUrl={FROGO_LOGO_URL} label={messages[messageIndex]} />
      </div>
    </div>
  );
}

function ActiveChat({ chat, starterPrompt }: { chat: ReturnType<typeof createAgentChat>; starterPrompt?: string }) {
  const { messages, status, error: chatError, addToolApprovalResponse } = useChat({ chat, id: chat.id });

  // Synthetic messages injected client-side for permit answers (bypasses tool flow)
  const [syntheticMessages, setSyntheticMessages] = useState<SyntheticMessage[]>([]);
  const [permitLoading, setPermitLoading] = useState(false);
  const [operationsLoading, setOperationsLoading] = useState(false);
  const [pendingMessageId, setPendingMessageId] = useState<string | null>(null);
  const [permitError, setPermitError] = useState<string | null>(null);
  const [lastQuestion, setLastQuestion] = useState('');
  const [feedbackGiven, setFeedbackGiven] = useState<Set<string>>(new Set());

  const isSending = status === 'submitted' || status === 'streaming';
  const isAnyLoading = isSending || permitLoading || operationsLoading;

  // Merge real messages + synthetic messages in chronological order
  // Synthetic messages are interleaved using a stable combined list
  const allMessages = useMemo(() => {
    // Real messages from the agent SDK
    const real = messages.map(m => ({
      id: m.id,
      role: m.role as 'user' | 'assistant',
      synthetic: false as const,
      sdkMessage: m,
    }));
    // Synthetic permit messages
    const synthetic = syntheticMessages.map(m => ({
      id: m.id,
      role: m.role,
      synthetic: true as const,
      text: m.text,
      maintenanceRequest: m.maintenanceRequest,
    }));
    // Merge: synthetic messages are appended after real ones in insertion order
    // Since we append user+assistant pairs together, the order stays coherent
    return [...real, ...synthetic];
  }, [messages, syntheticMessages]);

  const hasMessages = allMessages.length > 0;
  const lastRole = allMessages.length > 0 ? allMessages[allMessages.length - 1].role : null;
  const pendingMessageIndex = pendingMessageId == null
    ? -1
    : allMessages.findIndex((message) => message.id === pendingMessageId);
  const pendingReply = pendingMessageIndex === -1 ? null : allMessages[pendingMessageIndex + 1];
  const pendingReplyText = pendingReply?.role === 'assistant'
    ? pendingReply.synthetic
      ? pendingReply.text
      : extractMessageText(pendingReply.sdkMessage as Parameters<typeof extractMessageText>[0])
    : '';
  const showThinking = pendingMessageId != null && !pendingReplyText.trim();
  const sentStarter = useRef(false);

  useEffect(() => {
    if (pendingMessageId == null) return;
    if (pendingReplyText.trim() || chatError != null) setPendingMessageId(null);
  }, [chatError, pendingMessageId, pendingReplyText]);

  // Track which language was last requested via the translate bar
  const [activeLangLabel, setActiveLangLabel] = useState('');
  const [activeLangFlag, setActiveLangFlag] = useState('');

  // QR modal state
  const [qrModal, setQrModal] = useState<{ text: string; langLabel: string; flagEmoji: string } | null>(null);

  // Show translate bar when last message is from assistant and we're idle
  const showTranslateBar = hasMessages && lastRole === 'assistant' && !isAnyLoading;

  // Last assistant message text (for share)  check both real and synthetic
  const lastAssistantText = useMemo(() => {
    const reversed = [...allMessages].reverse();
    for (const m of reversed) {
      if (m.role !== 'assistant') continue;
      if (m.synthetic) return m.text;
      const sdkMsg = m.sdkMessage;
      const text = extractMessageText(sdkMsg as Parameters<typeof extractMessageText>[0]);
      if (text) return text;
    }
    return '';
  }, [allMessages]);

  const handleSend = async (text: string, skipLog = false) => {
    const trimmed = text.trim();
    if (!trimmed || isAnyLoading) return;
    setLastQuestion(trimmed);

    // Log to learning system (fire-and-forget)
    if (!skipLog) logQuestion(trimmed, activeLangLabel || 'English');

    //  Maintenance creation request 
    // "Add a Calypso oil change for next Monday" opens a confirmation card in
    // the chat. Nothing reaches the fleet records until the crew confirms it.
    if (isMaintenanceCreationRequest(trimmed)) {
      const requestId = ulid();
      setSyntheticMessages((previous) => [
        ...previous,
        { id: ulid(), role: 'user', text: trimmed },
        { id: requestId, role: 'assistant', text: '', maintenanceRequest: trimmed },
      ]);
      return;
    }

    //  Maintenance history / status question 
    // Read-only questions about completed service, open work and recorded
    // hours are answered from the Fleet Maintenance records. Questions that
    // are not maintenance questions fall through to the existing routing.
    if (isMaintenanceQuestion(trimmed)) {
      const userMsgId = ulid();
      const assistantMsgId = ulid();
      setSyntheticMessages(prev => [...prev, { id: userMsgId, role: 'user', text: trimmed }]);
      setPendingMessageId(userMsgId);
      setOperationsLoading(true);
      try {
        const answer = await answerMaintenanceQuestion(trimmed);
        if (answer != null) {
          setSyntheticMessages(prev => [
            ...prev,
            { id: assistantMsgId, role: 'assistant', text: `${answer}\n\nDid that answer your question, or is anything missing?` },
          ]);
          return;
        }
        setSyntheticMessages(prev => prev.filter(m => m.id !== userMsgId));
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown maintenance error';
        setSyntheticMessages(prev => [
          ...prev,
          {
            id: assistantMsgId,
            role: 'assistant',
            text: `I couldn't read the maintenance records just now, so I have no answer rather than an invented one. Please try again, or open Fleet Maintenance directly.\n\n_Error: ${message}_`,
          },
        ]);
        return;
      } finally {
        setOperationsLoading(false);
        setPendingMessageId(null);
      }
    }

    // If this looks like a permit/document question, handle it client-side
    // using direct API fetch + Claude, bypassing the agent tool flow.
    if (isPermitQuestion(trimmed)) {
      const userMsgId = ulid();
      const assistantMsgId = ulid();

      // Inject user message immediately
      setSyntheticMessages(prev => [...prev, { id: userMsgId, role: 'user', text: trimmed }]);
      setPendingMessageId(userMsgId);
      setPermitLoading(true);
      setPermitError(null);

      try {
        const answer = await answerPermitQuestion(trimmed);
        setSyntheticMessages(prev => [...prev, { id: assistantMsgId, role: 'assistant', text: answer }]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        // Show a friendly error as the assistant reply
        setSyntheticMessages(prev => [
          ...prev,
          {
            id: assistantMsgId,
            role: 'assistant',
            text: `I wasn't able to fetch the live permit data right now. Please check the Permit Documents page directly, or try again in a moment.\n\n_Error: ${msg}_`,
          },
        ]);
        setPermitError(msg);
      } finally {
        setPermitLoading(false);
        setPendingMessageId(null);
      }
      return;
    }
    //  Live Captains Log lookup 
    const liveUserMessageId = ulid();
    const liveAssistantMessageId = ulid();
    setOperationsLoading(true);
    try {
      const liveContext = await getLiveOperationalContext(trimmed);
      if (liveContext != null) {
        const isDirectLogAnswer = liveContext.includes('Engine Hours') || liveContext.includes('Captain:') || liveContext.includes('No engine-hour entry');
        if (isDirectLogAnswer) {
          setSyntheticMessages((previous) => [
            ...previous,
            { id: liveUserMessageId, role: 'user', text: trimmed },
            { id: liveAssistantMessageId, role: 'assistant', text: `${liveContext.replace(/^\[LIVE OPERATIONAL RECORDS - READ ONLY\]\n?|\n?\[\/LIVE OPERATIONAL RECORDS\]$/g, '')}\n\nDid that answer your question, or is anything missing?` },
          ]);
          return;
        }
        const messageId = ulid();
        setPendingMessageId(messageId);
        await chat.sendMessage({
          id: messageId,
          role: 'user',
          parts: [{ type: 'text', text: withLiveHawaiiContext(`${liveContext}\n\nUser question: ${trimmed}`) }],
        });
        return;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown live data error';
      setPermitError(message);
    } finally {
      setOperationsLoading(false);
    }

    //  Regular agent message 
    const messageId = ulid();
    setPendingMessageId(messageId);
    await chat.sendMessage({
      id: messageId,
      role: 'user',
      parts: [{ type: 'text', text: withLiveHawaiiContext(trimmed) }],
    });
  };

  const handleTranslate = (prompt: string, langLabel: string, flagEmoji: string) => {
    setActiveLangLabel(langLabel);
    setActiveLangFlag(flagEmoji);
    handleSend(prompt, true);
  };

  const handleShare = () => {
    if (!lastAssistantText) return;
    setQrModal({ text: lastAssistantText, langLabel: activeLangLabel, flagEmoji: activeLangFlag });
  };

  useEffect(() => {
    if (starterPrompt && !sentStarter.current) {
      sentStarter.current = true;
      handleSend(starterPrompt);
    }
  }, [starterPrompt]);

  const starterSuggestions = [
    { label: 'Man Overboard', prompt: 'What are the steps to follow if someone goes overboard?' },
    { label: 'Check Permits', prompt: 'Show me the current permit and certificate status for all vessels.' },
    { label: 'COI Prep', prompt: 'I need to prep for a Certificate of Inspection  can you walk me through the checklist?' },
    { label: 'Manning Requirements', prompt: 'What are the required crew manning levels for each vessel?' },
  ];

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      style={{
        colorScheme: 'light',
        '--background': '200 60% 98%',
        '--foreground': '210 55% 16%',
        '--muted': '200 30% 95%',
        '--muted-foreground': '210 20% 42%',
        '--secondary': '200 30% 95%',
        '--secondary-foreground': '210 55% 16%',
        '--card': '0 0% 100%',
        '--card-foreground': '210 55% 16%',
        '--border': '200 35% 90%',
        '--primary': '190 100% 39%',
        '--primary-foreground': '0 0% 100%',
      } as React.CSSProperties}
    >
      <Conversation>
        <ConversationContent>
          {!hasMessages && (
            <div className="flex flex-col items-center justify-center pt-6 pb-4 text-center px-4">
              <div className="mb-3 h-20 w-20 shrink-0 overflow-hidden rounded-2xl shadow-md">
                <img
                  src="https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg"
                  alt="Frogo"
                  className="h-full w-full object-contain"
                />
              </div>
              <p className="text-base font-bold text-slate-800 mb-0.5">Hi, I'm Frogo</p>
              <p className="text-xs font-semibold text-sky-500 uppercase tracking-widest mb-3">Operations Director</p>
              <p className="text-sm text-slate-500 max-w-xs">
                I route across specialist departments and retrieve current Captains Log records, maintenance, schedules, compliance, and more.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                {([' Safety', ' Captain Ops', ' Crew Ops', ' Maintenance', ' Bar & Inventory', ' Guest Services', ' Administration'].map(dept => (
                  <span key={dept} className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-500">{dept}</span>
                )))}
              </div>
            </div>
          )}
          {allMessages.map((msg, idx) => {
            const isLast = idx === allMessages.length - 1;
            const msgText = msg.synthetic ? msg.text : extractMessageText(msg.sdkMessage as Parameters<typeof extractMessageText>[0]);
            const showFeedback =
              msg.role === 'assistant' &&
              isLast &&
              !isAnyLoading &&
              FEEDBACK_PROMPT_RE.test(msgText) &&
              !feedbackGiven.has(msg.id);
            return (
              <Message key={msg.id} from={msg.role}>
                <MessageContent>
                  {msg.synthetic ? (
                    msg.role === 'user' ? (
                      <p className="text-sm">{msg.text}</p>
                    ) : msg.maintenanceRequest ? (
                      <MaintenanceAssistantCard requestText={msg.maintenanceRequest} />
                    ) : (
                      <AgentMessageContent text={msg.text} />
                    )
                  ) : (
                    <MessageParts message={msg.sdkMessage} onApprove={addToolApprovalResponse} isSending={isSending} />
                  )}
                  {showFeedback && (
                    <FeedbackButtons
                      onYes={() => {
                        setFeedbackGiven((prev) => new Set(prev).add(msg.id));
                        handleSend('Yes, that answered my question.', true);
                      }}
                      onNo={() => {
                        setFeedbackGiven((prev) => new Set(prev).add(msg.id));
                        handleSend('No, something is missing.', true);
                      }}
                    />
                  )}
                </MessageContent>
              </Message>
            );
          })}
          {showThinking && <FrogoThinkingPanel />}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      {!hasMessages && (
        <div className="px-4 pb-2">
          <Suggestions>
            {starterSuggestions.map((s) => (
              <Suggestion key={s.label} suggestion={s.prompt} onClick={handleSend} />
            ))}
          </Suggestions>
        </div>
      )}

      {/* Translation language bar + share button  appears after every assistant reply */}
      {showTranslateBar && (
        <TranslatePromptBar
          onTranslate={handleTranslate}
          onShare={handleShare}
          disabled={isAnyLoading}
          hasAnswer={!!lastAssistantText}
        />
      )}

      {chatError != null && (
        <div role="alert" className="mx-4 mb-2 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <span>FROGO couldnt retrieve that information. Please try again.</span>
          <button
            type="button"
            onClick={() => handleSend(lastQuestion, true)}
            disabled={!lastQuestion || isAnyLoading}
            className="min-h-10 shrink-0 rounded-lg bg-red-700 px-3 text-xs font-bold text-white disabled:opacity-40"
          >
            Retry
          </button>
        </div>
      )}

      {/* Q&A input box  explicitly light so it's always easy to see */}
      <div
        className="border-t-2 border-slate-200 bg-white shadow-[0_-2px_12px_rgba(0,0,0,0.08)]"
        style={{
          '--background': '0 0% 100%',
          '--foreground': '222.2 47.4% 11.2%',
          '--input': '214.3 31.8% 91.4%',
          '--border': '214.3 31.8% 91.4%',
          '--ring': '215 20.2% 65.1%',
          '--muted-foreground': '215.4 16.3% 46.9%',
          '--primary': '217 91% 40%',
          '--primary-foreground': '0 0% 100%',
        } as React.CSSProperties}
      >
        <PromptInput onSubmit={({ text }) => handleSend(text)}>
          <PromptInputTextarea
            placeholder="Ask about safety procedures, emergency steps, vessel info..."
            className="bg-white text-slate-800 placeholder:text-slate-400"
            inputMode="text"
            autoComplete="off"
          />
          <PromptInputFooter>
            <PromptInputSubmit status={permitLoading ? 'submitted' : status} />
          </PromptInputFooter>
        </PromptInput>
      </div>

      {/* QR Share Modal */}
      {qrModal && (
        <QRShareModal
          text={qrModal.text}
          langLabel={qrModal.langLabel}
          flagEmoji={qrModal.flagEmoji}
          onClose={() => setQrModal(null)}
        />
      )}
    </div>
  );
}

// 
// Chat Page  initializes conversation then renders ActiveChat
// 
function ChatPage({ onBack, starterPrompt }: { onBack: () => void; starterPrompt?: string }) {
  const [chat, setChat] = useState<ReturnType<typeof createAgentChat> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    async function init() {
      try {
        const { conversationId } = await createConversation(AGENT_ID);
        if (!cancelled) {
          setChat(createAgentChat(AGENT_ID, conversationId));
        }
      } catch {
        if (!cancelled) setError('Unable to connect to Frogo. Please check your connection and try again.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    init();
    return () => { cancelled = true; };
  }, [retryCount]);

  //  iOS keyboard fix 
  // On iOS (Safari + PWA), the software keyboard doesn't reliably shrink
  // 100dvh. The visualViewport API reports the *actual* visible area.
  // We listen for resize events and set the container height explicitly
  // so the input always stays above the keyboard.
  useEffect(() => {
    const vv = window.visualViewport;
    const el = containerRef.current;
    if (!vv || !el) return;

    const onResize = () => {
      // vv.height is the visible area minus keyboard. Once the page has
      // scrolled (a phone panned to keep the field in view), the visible area
      // starts above the top of this container, so the difference is the part
      // still on screen - not tacked onto the page and pushed out of reach.
      el.style.height = `${Math.max(240, vv.height - vv.offsetTop)}px`;
    };
    // Set initial height
    onResize();
    vv.addEventListener('resize', onResize);
    vv.addEventListener('scroll', onResize);
    return () => {
      vv.removeEventListener('resize', onResize);
      vv.removeEventListener('scroll', onResize);
    };
  }, []);

  return (
    // The container height is managed by the visualViewport effect above
    // for iOS keyboard support. Falls back to 100dvh via CSS.
    <div
      ref={containerRef}
      className="flex flex-col bg-slate-50"
      style={{ colorScheme: 'light', height: '100dvh' }}
    >
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 shadow-sm">
        <button
          type="button"
          onClick={onBack}
          className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2.5 text-[15px] font-bold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          aria-label="Back to home"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5M12 5l-7 7 7 7" />
          </svg>
          <span className="whitespace-nowrap">Back</span>
        </button>

        <div className="flex items-center gap-2.5">
          <div className="h-[50px] w-[50px] shrink-0 overflow-hidden rounded-full shadow-sm" style={{ border: '2px solid rgba(52,211,153,0.3)', background: '#000' }}>
            <img
              src="https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg"
              alt="Frogo"
              className="object-contain"
              style={{ width: '100%', height: '100%' }}
            />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-800 leading-tight">Frogo</p>
            <p className="text-[10px] font-semibold text-sky-500 uppercase tracking-widest leading-tight">Operations Director</p>
          </div>
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]" />
          <span className="text-xs text-slate-500">Online</span>
        </div>
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col overflow-hidden min-h-0">
        {loading && (
          <div className="flex flex-1 items-center justify-center">
            <div className="flex flex-col items-center gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-sky-500 border-t-transparent" />
              <p className="text-sm text-muted-foreground">Connecting to Frogo...</p>
            </div>
          </div>
        )}
        {error && (
          <div className="flex flex-1 items-center justify-center p-6">
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              </div>
              <p className="text-base font-semibold text-slate-800">Frogo is Unavailable</p>
              <p className="mt-1 text-sm text-slate-500">Frogo is temporarily offline. Your reference tabs above still work.</p>
              <button
                onClick={() => setRetryCount(c => c + 1)}
                className="mt-4 w-full rounded-xl bg-sky-500 py-3 text-sm font-semibold text-white transition-colors hover:bg-sky-600 active:bg-sky-700"
              >
                Try Again
              </button>
              <button
                onClick={onBack}
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white py-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50"
              >
                Go Back
              </button>
            </div>
          </div>
        )}
        {chat && !loading && !error && <ActiveChat chat={chat} starterPrompt={starterPrompt} />}
      </div>
    </div>
  );
}

// 
// App root
// 
//  Welcome Gate (password-protected entry) 
function WelcomeGate({ onUnlock }: { onUnlock: () => void }) {
  const [digits, setDigits] = useState('');
  const [shake, setShake] = useState(false);

  const PASSCODE = '8778';

  const handleDigit = (d: string) => {
    if (digits.length >= 4) return;
    const next = digits + d;
    setDigits(next);
    if (next.length === 4) {
      if (next === PASSCODE) {
        onUnlock();
      } else {
        setShake(true);
        setTimeout(() => { setDigits(''); setShake(false); }, 550);
      }
    }
  };

  const handleBackspace = () => setDigits(p => p.slice(0, -1));

  const filledCount = digits.length;
  const error = shake && digits.length === 0;

  const numpad = ['1','2','3','4','5','6','7','8','9','','0',''];

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center gap-6" style={{ background: '#000000' }}>
      {/* Neon border */}
      <div
        className="pointer-events-none absolute"
        style={{
          top: 12, left: 12, right: 12, bottom: 12,
          borderRadius: 20,
          border: '1px solid rgba(0,172,71,0.25)',
          boxShadow: 'inset 0 0 60px rgba(0,172,71,0.06)',
        }}
      />

      {/* Logo */}
      <div className="relative z-10">
        <div
          className="absolute inset-0"
          style={{
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(0,172,71,0.15) 0%, transparent 55%)',
            transform: 'scale(1.35)',
          }}
        />
        <img
          src="https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg"
          alt="Frogo"
          className="relative z-[1] rounded-full"
          style={{
            width: 'min(36vw, 150px)',
            height: 'min(36vw, 150px)',
            objectFit: 'cover',
            filter: 'drop-shadow(0 0 40px rgba(0,172,71,0.4))',
          }}
          draggable={false}
        />
      </div>

      {/* Title */}
      <div className="relative z-10 text-center">
        <h1
          className="text-[32px] font-black uppercase leading-none"
          style={{
            fontFamily: 'monospace',
            color: '#00ac47',
            letterSpacing: '0.08em',
            textShadow: '0 0 30px rgba(0,172,71,0.45)',
          }}
        >
          FROG<span className="text-[60%] align-top">os</span>
        </h1>
        <p className="mt-1.5 text-[12px] font-semibold uppercase tracking-[0.25em]" style={{ color: '#00ac47', opacity: 0.65 }}>
          Enter Passcode
        </p>
      </div>

      {/* PIN dots */}
      <div className={`relative z-10 flex gap-5 ${shake ? 'animate-pulse' : ''}`}>
        {[0,1,2,3].map(i => (
          <div
            key={i}
            className={`h-3 w-3 rounded-full border-2 transition-all duration-200 ${
              error
                ? 'border-red-400 bg-red-400'
                : i < filledCount
                ? 'border-[#00ac47] bg-[#00ac47]'
                : 'border-[#00ac47]/25 bg-transparent'
            }`}
            style={{ boxShadow: i < filledCount && !error ? '0 0 10px rgba(0,172,71,0.6)' : undefined }}
          />
        ))}
      </div>

      {/* Numpad */}
      <div className="relative z-10 grid w-full max-w-[240px] grid-cols-3 gap-2 px-4">
        {numpad.map((d, i) => {
          const isEmpty = d === '';
          const isBack = d === '';
          return (
            <button
              key={i}
              onClick={() => isBack ? handleBackspace() : (!isEmpty ? handleDigit(d) : undefined)}
              disabled={isEmpty}
              className={`flex h-14 items-center justify-center rounded-2xl text-xl font-semibold transition-all duration-150 active:scale-95 ${
                isEmpty ? 'cursor-default' : ''
              } ${
                isBack
                  ? 'hover:bg-[#00ac47]/10'
                  : isEmpty
                  ? ''
                  : 'hover:bg-[#00ac47]/10'
              }`}
              style={(!isEmpty && !isBack) ? { fontFamily: 'monospace', color: '#00ac47', textShadow: '0 0 14px rgba(0,172,71,0.7)' } : isBack ? { fontFamily: 'monospace', color: '#00ac47', opacity: 0.55 } : { fontFamily: 'monospace' }}
            >
              {isBack ? (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><line x1="18" y1="9" x2="12" y2="15"/><line x1="12" y1="9" x2="18" y2="15"/>
                </svg>
              ) : d}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* The logical owner of each module screen. Back uses this whenever it has no
   recorded trip (a reload, a notification, a cold start), so a screen never
   strands the crew and never jumps somewhere unrelated either. */
const PARENT_OF_SCREEN: Record<string, string> = {
  'manifest-library': 'dashboard',
  'manifest-checkin': 'dashboard',
  'crew-chat': 'dashboard',
  'boat-log-library': 'dashboard',
  logbook: 'dashboard',
  'fleet-maintenance': 'dashboard',
  'maintenance-calendar': 'engineer',
  calendar: 'dashboard',
  parking: 'dashboard',
  homebase: 'dashboard',
  'safety-cards': 'resources',
  qr: 'dashboard',
  manager: 'profile',
  profile: 'dashboard',
  engineer: 'dashboard',
  resources: 'dashboard',
  dashboard: 'dashboard',
};

/* The end-of-day alert lives one level above the shell that holds the
   navigation memory, so the shell publishes its "opened from the dashboard"
   recorder here. Calling it keeps that alert's Back pointing at the dashboard
   instead of a screen the alert already replaced. */
const openScreenFromDashboardRef: { current: (key: string) => void } = { current: () => {} };

const App: React.FC = function () {
  const authMode = useAuthModeStore(s => s.authMode);
  const isDev = authMode === 'development';
  const [view, setView] = useState<'gate' | 'welcome' | 'login' | 'create-profile' | 'roster-sync' | 'title' | 'chat' | 'safety'>('gate');
  const [starterPrompt, setStarterPrompt] = useState<string | undefined>(undefined);
  const [safetyLanguage, setSafetyLanguage] = useState<Language>(LANGUAGES[0]);
  const [showQuiz, setShowQuiz] = useState(false);
  const [hash, setHash] = useState(() => window.location.hash);
  const reminderState = useCaptainLogReminders();
  const [logbookTarget, setLogbookTarget] = useState<{ boatId: string; date: string } | null>(null);

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  //  Homebase Calendar Sync (app-launch, once per session) 
  // Sync is handled by calendarStore.onRehydrateStorage  runSync()
  // which triggers the Homebase Manual Sync flow via homebaseProxy.ts

  const handleEnter = (prompt?: string) => {
    setStarterPrompt(prompt);
    setView('chat');
  };

  const handleOpenSafetyCard = (lang: Language) => {
    setSafetyLanguage(lang);
    setView('safety');
  };

  // Show shared answer page when hash starts with #share
  if (hash.startsWith('#share')) {
    return <SharedAnswerPage />;
  }

  // Show the full-screen safety card guest page when the URL hash is #safety-card
  if (hash.startsWith('#safety-card')) {
    // Parse optional ?lang= from the hash, e.g. #safety-card?lang=ja
    const hashParams = new URLSearchParams(hash.replace('#safety-card', '').replace(/^\?/, ''));
    const langCode = hashParams.get('lang') ?? 'en';
    const hashLang = LANGUAGES.find(l => l.code === langCode) ?? LANGUAGES[0];
    return <SafetyGuestPage initialLanguage={hashLang} />;
  }

  if (view === 'safety') {
    return <SafetyGuestPage initialLanguage={safetyLanguage} onBack={() => setView('title')} />;
  }

  if (view === 'gate') {
    return <WelcomeGate onUnlock={() => setView('welcome')} />;
  }

  if (view === 'welcome') {
    return (
      <WelcomeScreen
        devMode={isDev}
        onEnterNow={() => setView('title')}
        onSignIn={() => setView('login')}
        onCreateProfile={() => setView('create-profile')}
      />
    );
  }

  if (view === 'login') {
    return (
      <SecureLogin
        onSuccess={(_name: string, _role: string) => setView('title')}
        onCreateProfile={() => setView('create-profile')}
        onBack={() => setView('welcome')}
      />
    );
  }

  if (view === 'create-profile') {
    return (
      <CreateProfileForm
        onDone={() => setView('login')}
        onBack={() => setView('welcome')}
      />
    );
  }

  if (view === 'roster-sync') {
    return (
      <RosterSync onBack={() => setView('title')} />
    );
  }

  return (
    <div style={{ minHeight: '100dvh' }}>
      <FrogoUpdateController />
      {view === 'title' ? (
        <TitlePage onEnter={handleEnter} onOpenSafetyCard={handleOpenSafetyCard} onOpenQuiz={() => setShowQuiz(true)} onOpenRosterSync={() => setView('roster-sync')} logbookTarget={logbookTarget} onClearLogbookTarget={() => setLogbookTarget(null)} />
      ) : (
        <ChatPage onBack={() => setView('title')} starterPrompt={starterPrompt} />
      )}
      {/* One guard for the whole app: Back / Close / Exit never discard work silently */}
      <UnsavedChangesDialog />
      <OfflineBanner />
      {showQuiz && <StationBillQuiz onClose={() => setShowQuiz(false)} />}
      {reminderState.showBlockingAlert && reminderState.incompleteLogs.length > 0 && (
        <EndOfDayBlockingAlert
          incompleteLogs={reminderState.incompleteLogs}
          onNavigateToLog={(boatId) => {
            setLogbookTarget({ boatId, date: todayStr() });
            reminderState.dismissBlockingAlert();
            // This alert replaced the screen underneath it, so the way out is
            // the dashboard rather than a screen that is no longer mounted.
            openScreenFromDashboardRef.current('logbook');
          }}
          onDismiss={reminderState.dismissBlockingAlert}
        />
      )}
    </div>
  );
};

//  Root export 
export default App;
