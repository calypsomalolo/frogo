import { useState, useEffect, useRef, useCallback } from 'react';
import { MessageCircle, Send, ArrowLeft, Users, Ship } from 'lucide-react';

const PROJECT_ID = 'L9mUAFCSkTaLGLzH';
const API_BASE = '/api/taskade';

interface ChatMessage {
  id: string;
  text: string;
  sender: string;
  senderId: string;
  channelId: string;
  channelName: string;
  sentAt: string;
}

interface Channel {
  id: string;
  name: string;
  vessel: 'calypso' | 'malolo' | 'quicksilver' | 'all';
}

const CHANNELS: Channel[] = [
  { id: 'calypso-crew', name: 'Calypso Crew', vessel: 'calypso' },
  { id: 'malolo-crew', name: 'Malolo Crew', vessel: 'malolo' },
  { id: 'quicksilver-crew', name: 'Quicksilver Crew', vessel: 'quicksilver' },
  { id: 'all-crew', name: 'All Crew', vessel: 'all' },
];

const VESSEL_COLORS: Record<string, string> = {
  calypso: '#ec4899',
  malolo: '#3b82f6',
  quicksilver: '#f59e0b',
  all: '#22c55e',
};

const VESSEL_BG: Record<string, string> = {
  calypso: 'rgba(236,72,153,0.15)',
  malolo: 'rgba(59,130,246,0.15)',
  quicksilver: 'rgba(245,158,11,0.15)',
  all: 'rgba(34,197,94,0.15)',
};

export function CrewChat({ onBack }: { onBack: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeChannel, setActiveChannel] = useState<Channel>(CHANNELS[0]);
  const [newMsg, setNewMsg] = useState('');
  const [senderName, setSenderName] = useState(() => {
    try { return localStorage.getItem('crewchat:name') || ''; } catch { return ''; }
  });
  const [showNamePrompt, setShowNamePrompt] = useState(!senderName);
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pollRef = useRef<ReturnType<typeof setInterval>>();

  const fetchMessages = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/projects/${PROJECT_ID}/nodes`);
      const json = await res.json();
      const nodes = json?.payload?.nodes ?? [];
      const msgs: ChatMessage[] = nodes
        .filter((n: any) => n.fieldValues?.['/text']?.trim())
        .map((n: any) => ({
          id: n.id,
          text: n.fieldValues['/text'] || '',
          sender: n.fieldValues?.['/attributes/@sndr'] || 'Unknown',
          senderId: n.fieldValues?.['/attributes/@sndid'] || '',
          channelId: n.fieldValues?.['/attributes/@chid'] || '',
          channelName: n.fieldValues?.['/attributes/@chnm'] || '',
          sentAt: n.fieldValues?.['/attributes/@sent'] || '',
        }));
      setMessages(msgs);
    } catch {
      // silent fail - keep existing messages
    }
  }, []);

  useEffect(() => {
    fetchMessages();
    pollRef.current = setInterval(fetchMessages, 4000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [fetchMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const channelMessages = messages
    .filter(m => m.channelId === activeChannel.id)
    .sort((a, b) => (a.sentAt || '').localeCompare(b.sentAt || ''));

  const handleSend = async () => {
    const text = newMsg.trim();
    if (!text || sending) return;
    const name = senderName.trim() || 'Crew Member';
    if (!senderName.trim()) {
      setSenderName(name);
      setShowNamePrompt(false);
      try { localStorage.setItem('crewchat:name', name); } catch {}
    }
    setSending(true);
    try {
      await fetch(`${API_BASE}/projects/${PROJECT_ID}/nodes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          '/text': text,
          '/attributes/@sndr': name,
          '/attributes/@sndid': name.toLowerCase().replace(/\s+/g, '-'),
          '/attributes/@chid': activeChannel.id,
          '/attributes/@chnm': activeChannel.name,
          '/attributes/@sent': new Date().toISOString(),
        }),
      });
      setNewMsg('');
      await fetchMessages();
      inputRef.current?.focus();
    } catch {
      // silent
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const formatTime = (iso: string) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    } catch { return ''; }
  };

  const vesselColor = VESSEL_COLORS[activeChannel.vessel];
  const vesselBg = VESSEL_BG[activeChannel.vessel];

  return (
    <div className="flex flex-col h-full bg-black text-white">
      {/* Name prompt */}
      {showNamePrompt && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm p-6">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 w-full max-w-sm">
            <h2 className="text-lg font-bold text-white mb-1">Who are you?</h2>
            <p className="text-sm text-white/50 mb-4">Your crew will see this name.</p>
            <input
              type="text"
              value={senderName}
              onChange={e => setSenderName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { const n = senderName.trim() || 'Crew Member'; setSenderName(n); setShowNamePrompt(false); try { localStorage.setItem('crewchat:name', n); } catch {} } }}
              placeholder="Your name"
              className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-4 py-3 text-white text-base outline-none focus:border-zinc-500 mb-4"
              autoFocus
            />
            <button
              onClick={() => { const n = senderName.trim() || 'Crew Member'; setSenderName(n); setShowNamePrompt(false); try { localStorage.setItem('crewchat:name', n); } catch {} }}
              className="w-full py-3 rounded-xl font-semibold text-sm text-white"
              style={{ backgroundColor: vesselColor }}
            >
              Join Chat
            </button>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-white/10 shrink-0">
        <button onClick={onBack} aria-label="Back" className="flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          <span className="text-[13px] font-bold">Back</span>
        </button>
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center"
          style={{ backgroundColor: vesselBg }}
        >
          {activeChannel.vessel === 'all' ? (
            <Users className="w-5 h-5" style={{ color: vesselColor }} />
          ) : (
            <Ship className="w-5 h-5" style={{ color: vesselColor }} />
          )}
        </div>
        <div>
          <h2 className="text-sm font-bold text-white leading-tight">{activeChannel.name}</h2>
          <p className="text-[11px] text-white/40">
            {channelMessages.length} message{channelMessages.length !== 1 ? 's' : ''}
          </p>
        </div>
      </div>

      {/* Channels bar */}
      <div className="flex gap-1.5 px-4 py-2 overflow-x-auto shrink-0 no-scrollbar">
        {CHANNELS.map(ch => {
          const isActive = ch.id === activeChannel.id;
          const clr = VESSEL_COLORS[ch.vessel];
          return (
            <button
              key={ch.id}
              onClick={() => setActiveChannel(ch)}
              className="px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-all shrink-0"
              style={{
                backgroundColor: isActive ? VESSEL_BG[ch.vessel] : 'transparent',
                color: isActive ? clr : 'rgba(255,255,255,0.45)',
                border: `1px solid ${isActive ? clr : 'rgba(255,255,255,0.1)'}`,
              }}
            >
              {ch.name}
            </button>
          );
        })}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {channelMessages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-center px-6">
            <MessageCircle className="w-12 h-12 text-white/10 mb-3" />
            <p className="text-sm text-white/30">No messages yet in {activeChannel.name}</p>
            <p className="text-xs text-white/15 mt-1">Be the first to say something</p>
          </div>
        )}
        {channelMessages.map((msg, i) => {
          const isMe = msg.sender === senderName;
          const prevSender = i > 0 ? channelMessages[i - 1].sender : null;
          const showAvatar = prevSender !== msg.sender;
          return (
            <div key={msg.id} className={`flex gap-2.5 ${isMe ? 'flex-row-reverse' : ''}`}>
              {showAvatar ? (
                <div
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0"
                  style={{
                    backgroundColor: isMe ? vesselBg : 'rgba(255,255,255,0.08)',
                    color: isMe ? vesselColor : 'rgba(255,255,255,0.5)',
                  }}
                >
                  {msg.sender.charAt(0).toUpperCase()}
                </div>
              ) : (
                <div className="w-7 shrink-0" />
              )}
              <div className={`max-w-[75%] ${isMe ? 'items-end' : ''}`}>
                {showAvatar && (
                  <p className={`text-[11px] text-white/40 mb-1 ${isMe ? 'text-right' : ''}`}>
                    {msg.sender}
                  </p>
                )}
                <div
                  className="rounded-2xl px-3.5 py-2 text-sm leading-relaxed"
                  style={{
                    backgroundColor: isMe ? vesselBg : 'rgba(255,255,255,0.06)',
                  }}
                >
                  <span className="text-white/90">{msg.text}</span>
                </div>
                <p className={`text-[10px] text-white/20 mt-0.5 ${isMe ? 'text-right' : ''}`}>
                  {formatTime(msg.sentAt)}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="px-4 py-3 border-t border-white/10 shrink-0">
        <div className="flex items-center gap-2 bg-zinc-900 rounded-2xl px-4 py-1 border border-white/10 focus-within:border-white/25 transition-colors">
          <input
            ref={inputRef}
            type="text"
            value={newMsg}
            onChange={e => setNewMsg(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a message..."
            className="flex-1 bg-transparent py-2.5 text-sm text-white placeholder-white/25 outline-none"
          />
          <button
            onClick={handleSend}
            disabled={!newMsg.trim() || sending}
            className="p-2 -mr-2 rounded-xl transition-colors disabled:opacity-20"
            style={{ color: !newMsg.trim() ? 'rgba(255,255,255,0.2)' : vesselColor }}
          >
            <Send className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
