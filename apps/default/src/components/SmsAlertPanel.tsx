import { useState } from 'react';

// SMS Alert automation webhook (Send SMS Alert flow)
const SMS_WEBHOOK_URL = 'https://www.taskade.com/api/automations/trigger/01KTVVM59RNCC6G1KGX7QWAA42';

const PRESET_MESSAGES = [
  'URGENT: A vessel document is expired and requires immediate attention.',
  'REMINDER: A vessel permit is expiring within 7 days — please renew soon.',
  'ACTION REQUIRED: Coast Guard inspection documents need to be updated.',
  'ALERT: Safety compliance issue detected — please review the portal.',
];

type Status = 'idle' | 'sending' | 'sent' | 'error';

export function SmsAlertPanel() {
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState(PRESET_MESSAGES[0]);
  const [customMode, setCustomMode] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const formatPhone = (raw: string) => {
    const digits = raw.replace(/\D/g, '');
    return digits.length === 10 ? `+1${digits}` : `+${digits}`;
  };

  const send = async () => {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) { setErrorMsg('Enter a valid 10-digit phone number.'); setStatus('error'); return; }
    if (!message.trim()) { setErrorMsg('Message cannot be empty.'); setStatus('error'); return; }
    setStatus('sending');
    setErrorMsg('');
    try {
      const res = await fetch(SMS_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: formatPhone(phone), body: message }),
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`SMS failed (${res.status}): ${txt}`);
      }
      setStatus('sent');
      setTimeout(() => setStatus('idle'), 3500);
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to send SMS. Check Twilio credentials.');
      setStatus('error');
    }
  };

  return (
    <div className="mt-5 w-full max-w-xs">
      <div className="overflow-hidden rounded-2xl border border-sky-700/40 bg-sky-950/50 backdrop-blur-sm">
        {/* Header */}
        <div className="flex items-center gap-2.5 border-b border-sky-800/40 px-4 py-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-600/20">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-sky-400">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
            </svg>
          </div>
          <p className="text-xs font-bold uppercase tracking-widest text-sky-400">Send SMS Alert</p>
        </div>

        <div className="px-4 py-4 flex flex-col gap-3">
          {/* Phone number */}
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-sky-500">
              Manager Phone Number
            </label>
            <input
              type="tel"
              value={phone}
              onChange={e => setPhone(e.target.value)}
              placeholder="808-555-0100"
              maxLength={14}
              className="w-full rounded-xl border border-sky-700/40 bg-sky-900/30 px-3 py-2 text-sm text-white placeholder-sky-600/50 outline-none focus:border-sky-500/70 focus:bg-sky-900/50 transition-colors"
            />
          </div>

          {/* Message selector */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-sky-500">
                Message
              </label>
              <button
                onClick={() => { setCustomMode(!customMode); setMessage(''); }}
                className="text-[10px] text-sky-500/70 hover:text-sky-400 transition-colors"
              >
                {customMode ? 'Use preset' : 'Custom'}
              </button>
            </div>

            {customMode ? (
              <textarea
                value={message}
                onChange={e => setMessage(e.target.value)}
                rows={3}
                maxLength={320}
                placeholder="Type your alert message…"
                className="w-full resize-none rounded-xl border border-sky-700/40 bg-sky-900/30 px-3 py-2 text-sm text-white placeholder-sky-600/50 outline-none focus:border-sky-500/70 transition-colors"
              />
            ) : (
              <div className="flex flex-col gap-1.5">
                {PRESET_MESSAGES.map((msg, i) => (
                  <button
                    key={i}
                    onClick={() => setMessage(msg)}
                    className={`w-full rounded-xl border px-3 py-2 text-left text-[11px] leading-snug transition-all ${
                      message === msg
                        ? 'border-sky-500/70 bg-sky-800/50 text-sky-200'
                        : 'border-sky-800/30 bg-sky-900/20 text-sky-400/70 hover:border-sky-700/50 hover:text-sky-300'
                    }`}
                  >
                    {msg}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Error */}
          {status === 'error' && (
            <p className="rounded-lg border border-red-700/40 bg-red-950/40 px-3 py-2 text-[11px] text-red-300">
              {errorMsg}
            </p>
          )}

          {/* Send button */}
          <button
            onClick={send}
            disabled={status === 'sending' || status === 'sent'}
            className={`flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition-all ${
              status === 'sent'
                ? 'border border-emerald-700/40 bg-emerald-950/50 text-emerald-300'
                : status === 'sending'
                ? 'bg-sky-700/50 text-sky-300 cursor-wait'
                : 'bg-sky-600 text-white hover:bg-sky-500 active:scale-[0.98]'
            }`}
          >
            {status === 'sent' ? (
              <>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                Sent!
              </>
            ) : status === 'sending' ? (
              <>
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
                Sending…
              </>
            ) : (
              <>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
                Send SMS Alert
              </>
            )}
          </button>

          {/* Twilio setup note */}
          <p className="text-center text-[9px] leading-relaxed text-sky-600/60">
            Requires Twilio credentials in Space Settings → Secrets
          </p>
        </div>
      </div>
    </div>
  );
}
