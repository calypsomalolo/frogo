import { useState, useEffect, useRef } from 'react';
import { useChat } from '@ai-sdk/react';
import { createConversation, createAgentChat } from '@/lib/agent-chat/v2';
import { ulid } from 'ulidx';
import { FrogoPixelLoader } from '@/components/FrogoPixelLoader';

const AGENT_ID = '01M08NX3XB3908BBH85AN51JG6';
const CFR_PDF_URL = 'https://files.taskade.com/space-files/ab7db616-9cb5-4167-9189-699a7ff7ad04/original/Cfr2026.pdf';
const FROGO_LOGO_URL = 'https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg';

const CFR_QUICK_TOPICS = [
  { label: 'Manning Requirements', prompt: 'What are the manning requirements for a small passenger vessel under 46 CFR Subchapter T?' },
  { label: 'COI Validity & Renewal', prompt: 'How long is a Certificate of Inspection valid under 46 CFR 176.107, and what is required to renew it?' },
  { label: 'Life Jacket Rules', prompt: 'What are the life jacket requirements under 46 CFR Part 180 for small passenger vessels, including child-size requirements?' },
  { label: 'Fire Extinguisher Reqs', prompt: 'What fire extinguisher types and quantities are required under 46 CFR 181.500 for small passenger vessels?' },
  { label: 'Stability Requirements', prompt: 'Explain the intact stability requirements under 46 CFR Part 178 for non-sailing small passenger vessels.' },
  { label: 'Hull Exam Intervals', prompt: 'What are the drydock and hull examination intervals under 46 CFR 176.600 for small passenger vessels?' },
  { label: 'Route Classifications', prompt: 'Explain the route classifications (oceans, coastwise, limited coastwise, lakes/bays/sounds, rivers) under 46 CFR Subchapter T.' },
  { label: 'EPIRB Requirements', prompt: 'When is an EPIRB required on a small passenger vessel under 46 CFR 180.64, and what type is required?' },
];


function MessageText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return (
    <span style={{ whiteSpace: 'pre-wrap' }}>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a
            key={i}
            href={p}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-300 underline decoration-sky-500/50 underline-offset-2 hover:text-sky-200"
          >
            {p}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </span>
  );
}

function ActiveWizard({ chat, initMessageId }: { chat: ChatType; initMessageId: string }) {
  const { messages, status } = useChat({ chat, id: chat.id });
  const [input, setInput] = useState('');
  const [loaderMounted, setLoaderMounted] = useState(false);
  const [loaderLeaving, setLoaderLeaving] = useState(false);
  const [mode, setMode] = useState<'quick' | 'detailed'>('quick');
  const bottomRef = useRef<HTMLDivElement>(null);
  const isStreaming = status === 'submitted' || status === 'streaming';

  useEffect(() => {
    if (isStreaming) {
      setLoaderMounted(true);
      setLoaderLeaving(false);
      return;
    }
    if (!loaderMounted) return;
    setLoaderLeaving(true);
    const timer = window.setTimeout(() => {
      setLoaderMounted(false);
      setLoaderLeaving(false);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [isStreaming, loaderMounted]);

  // Find where the first real user message starts (after the silent init exchange)
  const initIdx = messages.findIndex((m) => m.id === initMessageId);
  // Everything AFTER the init message (and its agent reply) is visible
  // The init is index 0 (user) and index 1 (agent reply), so real messages start at index 2
  const visibleMessages = initIdx >= 0 ? messages.slice(initIdx + 2) : messages;

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [visibleMessages]);

  const send = async (text: string) => {
    if (!text.trim() || isStreaming) return;
    setInput('');
    const marker = mode === 'detailed' ? '[MODE: Detailed Review]\n' : '[MODE: Quick Answer]\n';
    await chat.sendMessage({ id: ulid(), role: 'user', parts: [{ type: 'text', text: marker + text }] });
  };

  return (
    <>
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {visibleMessages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full py-12 text-center">
            <div className="mb-4">
              <img
                src={FROGO_LOGO_URL}
                alt="Frogo face"
                className="w-24 h-24 rounded-2xl shadow-lg"
              />
            </div>
            <h2 className="text-xl font-bold text-white mb-2">Welcome</h2>
            <p className="text-sm text-sky-300/80 max-w-sm">
              Ask me anything about <span className="font-semibold text-sky-300">46 CFR Subchapter T</span>
            </p>
          </div>
        )}
        {visibleMessages.map((msg) => {
          const textParts = msg.parts.filter((part) => part.type === 'text');
          if (textParts.length === 0) return null;
          return (
            <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${msg.role === 'user' ? 'bg-sky-600 text-white' : 'bg-white/8 text-white border border-white/10'}`}>
                {textParts.map((part, i) => part.type === 'text' ? <MessageText key={i} text={part.text} /> : null)}
              </div>
            </div>
          );
        })}
        {loaderMounted && visibleMessages.length > 0 && (
          <div
            className={`flex justify-center transition-opacity duration-200 ${loaderLeaving ? 'opacity-0' : 'opacity-100'}`}
            aria-live="polite"
            aria-label="Searching Subchapter T"
          >
            <FrogoPixelLoader logoUrl={FROGO_LOGO_URL} />
          </div>
        )}
        <div ref={bottomRef} />
      </div>
      <div className="shrink-0 border-t border-white/10 bg-sky-950/60 px-4 py-3">
        <div className="mb-2 flex items-center gap-1.5">
          <span className="mr-1 text-[10px] text-white/30">Mode</span>
          <button onClick={() => setMode('quick')} className={`rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors ${mode === 'quick' ? 'bg-sky-600 text-white' : 'bg-white/5 text-white/40 hover:text-white/70'}`}>Quick Answer</button>
          <button onClick={() => setMode('detailed')} className={`rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors ${mode === 'detailed' ? 'bg-sky-600 text-white' : 'bg-white/5 text-white/40 hover:text-white/70'}`}>Detailed Review</button>
        </div>
        <div className="flex gap-2 items-center">
          <input type="text" value={input} onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }}
            placeholder="Ask about CFR Subchapter T rules…" disabled={isStreaming}
            className="flex-1 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white placeholder-white/30 outline-none focus:border-sky-500/60 disabled:opacity-50" />
          <button onClick={() => send(input)} disabled={!input.trim() || isStreaming}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white transition-colors hover:bg-sky-500 disabled:opacity-40">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>
            </svg>
          </button>
        </div>
        <p className="mt-1.5 text-[10px] text-white/25 text-center">Citing 46 CFR Subchapter T (Parts 175–185) · 2026 Edition</p>
      </div>
    </>
  );
}

export function CfrWizardModal({ onClose }: Props) {
  const [chat, setChat] = useState<ChatType | null>(null);
  const [initMessageId, setInitMessageId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    const start = async () => {
      setLoading(true);
      try {
        const { conversationId } = await createConversation(AGENT_ID);
        if (cancelled) return;
        const c = createAgentChat(AGENT_ID, conversationId);
        const msgId = ulid();
        await c.sendMessage({
          id: msgId, role: 'user',
          parts: [{ type: 'text', text: 'You are the Subchapter T Compliance Agent. Answer strictly from your uploaded knowledge documents (CFR 2026 Rulebook and T-Boat Inspection Book, CG-840 T), using your ANSWER / CITATION / INSPECTION NOTE / VERIFY format. Default mode is Quick Answer. The CFR document is available at: ' + CFR_PDF_URL }],
        });
        if (!cancelled) { setInitMessageId(msgId); setChat(c); }
      } catch {
        if (!cancelled) setError('Could not start CFR assistant. Please try again.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    start();
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="fixed inset-0 z-[200] flex flex-col bg-[#05101f]/95 backdrop-blur-sm">
      <div className="flex shrink-0 items-center justify-between border-b border-sky-700/30 bg-sky-950/80 px-5 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-700/40 border border-sky-600/40">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-sky-300">
              <path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>
            </svg>
          </div>
          <div>
            <p className="text-sm font-bold text-white">CFR Subchapter T Wizard</p>
            <p className="text-[11px] text-sky-400/70">AI cites specific rules from 46 CFR Parts 175–185 · 2026</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <a href={CFR_PDF_URL} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-1.5 rounded-lg border border-sky-700/50 bg-sky-800/30 px-3 py-1.5 text-xs font-semibold text-sky-300 transition-colors hover:bg-sky-700/40 hover:text-white">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
            </svg>
            View PDF
          </a>
          <button
            onClick={onClose}
            aria-label="Close CFR assistant"
            className="flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-white/70 transition-colors hover:bg-white/10 hover:text-white"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
            <span>Close</span>
          </button>
        </div>
      </div>
      {loading ? (
        <div className="flex flex-1 items-center justify-center gap-3 text-sky-400">
          <svg className="h-5 w-5 animate-spin" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.4 0 0 5.4 0 12h4z"/>
          </svg>
          <span className="text-sm">Loading CFR assistant…</span>
        </div>
      ) : error ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-red-400">
          <p className="text-sm">{error}</p>
          <button onClick={onClose} className="rounded-lg border border-red-500/30 px-4 py-2 text-xs text-red-300 hover:bg-red-900/30">Close</button>
        </div>
      ) : chat ? (
        <ActiveWizard chat={chat} initMessageId={initMessageId} />
      ) : null}
    </div>
  );
}

interface Props { onClose: () => void; }
type ChatType = ReturnType<typeof createAgentChat>;
