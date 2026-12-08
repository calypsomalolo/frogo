import * as React from 'react';
import { useState, useEffect, useMemo } from 'react';
import { useAuth } from 'react-oidc-context';
import { useCalendarStore, isToday } from '../stores/calendarStore';
import { QuickActionsGrid, type QATile } from './QuickActionsGrid';
import { DocumentsPanel, useDocStore, type DocCategory } from './DocumentsPanel';
import { CaptureWizard } from './CaptureWizard';
import { CommissionReportNative } from './CommissionReportNative';
import { CommissionReportLibrary } from './CommissionReportLibrary';
import { loadRegulatoryDocuments, regulatoryExpiry } from '@/lib/regulatoryDocumentRegister';
import type { DocumentCounts } from './documents/types';
import { InventoryDashboard } from './InventoryDashboard';
import { MUSICIAN_DAYS, useMusicianScheduleStore, type MusicianDay } from '@/stores/musicianScheduleStore';
import { BookOpen, ClipboardList, Wrench, ChevronRight } from 'lucide-react';

const FROGO_IMG = 'https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg';
const A = '#00A8C6';

const WEATHER_WEBCAMS = [
  {
    label: 'Molokini Cam',
    description: 'Live crater camera',
    href: 'https://molokini.live/',
  },
  {
    label: 'Grand Wailea Webcam',
    description: 'Live resort camera',
    href: 'https://www.ozolio.com/explore/XWEE00001592',
  },
] as const;

export type DashboardTab = 'home' | 'operations' | 'fleet' | 'crew' | 'more';

/* ── Maritime action card (mobile home quick actions)
   Literal hues: this surface pins its own light warm-sand palette below. ── */
const MARITIME_NAVY = '#12395c';
const MARITIME_CARD_STYLE: React.CSSProperties = {
  borderColor: '#cfe3ef',
  background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)',
  boxShadow: '0 2px 8px rgba(15,47,79,0.06)',
};

function MaritimeActionCard({ icon, title, description, onClick, layout = 'row' }: {
  icon: React.ReactNode;
  title: string;
  description: string;
  onClick: () => void;
  layout?: 'row' | 'stack';
}) {
  const isRow = layout === 'row';
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative w-full overflow-hidden rounded-[18px] border text-left transition-transform duration-200 active:scale-[0.985] ${isRow ? 'flex min-h-[68px] items-center gap-3 px-4 py-3.5' : 'flex min-h-[118px] flex-col gap-2 px-3.5 py-3.5'}`}
      style={MARITIME_CARD_STYLE}
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: A }} />
      {isRow ? (
        <>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: 'rgba(0,168,198,0.10)' }}>
            {icon}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-bold leading-tight text-[#0f2233]">{title}</span>
            <span className="mt-0.5 block truncate text-[12px] leading-tight text-[#5c7386]">{description}</span>
          </span>
          <ChevronRight size={18} strokeWidth={2} className="shrink-0 text-[#8aa4b5]" />
        </>
      ) : (
        <>
          <span className="flex w-full items-start justify-between">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl" style={{ background: 'rgba(0,168,198,0.10)' }}>
              {icon}
            </span>
            <ChevronRight size={16} strokeWidth={2} className="mt-1 shrink-0 text-[#8aa4b5]" />
          </span>
          <span className="min-w-0">
            <span className="block text-[13.5px] font-bold leading-tight text-[#0f2233]">{title}</span>
            <span className="mt-1 block text-[11px] leading-snug text-[#5c7386]">{description}</span>
          </span>
        </>
      )}
    </button>
  );
}

/* ── Menu Row (shared by bottom sheet) ── */
function MenuRow({ icon, label, sub, onView, onQr, accentColor = 'rose', isLast }: {
  icon: React.ReactNode; label: string; sub: string; viewUrl?: string;
  onView: () => void; onQr: () => void; accentColor?: 'rose' | 'amber'; isLast?: boolean;
}) {
  const textCls = accentColor === 'amber' ? 'text-amber-200' : 'text-rose-200';
  const subCls = accentColor === 'amber' ? 'text-amber-400/60' : 'text-rose-400/60';
  const btnCls = accentColor === 'amber' ? 'text-amber-300 hover:bg-amber-900/30' : 'text-rose-300 hover:bg-rose-800/30';
  return (
    <div className={`flex items-center ${isLast ? '' : 'border-b border-rose-900/30'}`}>
      <div className="flex flex-1 items-center gap-3 px-5 py-4">
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${accentColor === 'amber' ? 'bg-amber-500/15' : 'bg-rose-500/15'}`}>{icon}</span>
        <div className="flex flex-col text-left">
          <span className={`text-base font-semibold ${textCls}`}>{label}</span>
          <span className={`text-[11px] font-normal ${subCls}`}>{sub}</span>
        </div>
      </div>
      <div className="flex shrink-0 items-stretch divide-x divide-rose-800/40 border-l border-rose-800/40">
        <button onClick={onView} className={`flex flex-col items-center justify-center gap-1 px-4 py-3 hover:text-white transition-colors ${btnCls}`}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
          <span className="text-[9px] font-bold uppercase tracking-wide opacity-70">View</span>
        </button>
        <button onClick={onQr} className={`flex flex-col items-center justify-center gap-1 px-4 py-3 hover:text-white transition-colors ${btnCls}`}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h1v1h-1zm3 0h1v1h-1zm3 0v1h-1v-1zm-6 3h1v1h-1zm3 0h1v1h-1zm3 0h-1v1h1z"/></svg>
          <span className="text-[9px] font-bold uppercase tracking-wide opacity-70">Scan</span>
        </button>
      </div>
    </div>
  );
}

/* ── Menu QR overlay ── */
function MenuQrOverlay({ label, url, onClose }: { label: string; url: string; onClose: () => void }) {
  const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(url)}&color=2d0a14&bgcolor=ffffff&qzone=2&format=png`;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  const handleCopy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch {} };
  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className="relative z-10 w-full max-w-xs rounded-2xl border border-rose-700/50 shadow-2xl shadow-black/70 overflow-hidden" style={{ background: 'linear-gradient(145deg, #2d0a14 0%, #1a0509 100%)' }} onClick={e => e.stopPropagation()}>
        <div className="h-1 w-full bg-gradient-to-r from-rose-600 via-pink-500 to-orange-400" />
        <button onClick={onClose} aria-label="Close" className="absolute right-2 top-2 z-10 flex min-h-12 min-w-12 items-center justify-center rounded-xl text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
        <div className="px-6 pb-6 pt-5 flex flex-col items-center gap-4">
          <div className="text-center">
            <div className="flex items-center justify-center gap-2 mb-1">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fb7185" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h1v1h-1zm3 0h1v1h-1zm3 0v1h-1v-1zm-6 3h1v1h-1zm3 0h1v1h-1zm3 0h-1v1h1z"/></svg>
              <p className="text-[11px] font-bold uppercase tracking-widest text-rose-400/80">Scan to View</p>
            </div>
            <p className="text-base font-bold text-white">{label}</p>
            <p className="text-[11px] text-rose-400/60 mt-0.5">Guest scans with their camera</p>
          </div>
          <div className="flex justify-center">
            <div className="rounded-2xl border-2 border-rose-700/40 bg-white p-3 shadow-lg shadow-black/40">
              <img src={qrSrc} alt={`QR code for ${label}`} className="h-[220px] w-[220px] block rounded-lg" />
            </div>
          </div>
          <p className="text-center text-[11px] text-rose-300/50 leading-relaxed">Point any phone camera at this code — opens instantly, no app needed</p>
          <div className="flex w-full gap-2 items-stretch">
            <div className="flex-1 min-w-0 rounded-xl border border-rose-800/40 bg-rose-950/50 px-3 py-2 flex items-center overflow-hidden">
              <p className="truncate text-[10px] text-rose-400/60 font-mono w-full">{url}</p>
            </div>
            <button onClick={handleCopy} className="shrink-0 rounded-xl border border-rose-700/40 bg-rose-900/40 px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-rose-300 hover:bg-rose-800/50 transition-colors">
              {copied ? '✓ Copied' : 'Copy'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function windDirLabel(deg: number): string {
  const dirs = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
  const i = Math.round(deg / 22.5) % 16;
  return dirs[i];
}

function weatherScene(code: number): { bg: string; border: string; rain: boolean; lightning: boolean } {
  if (code === 0) return {
    bg: 'linear-gradient(170deg, #f59e0b 0%, #ea580c 18%, #c2410c 35%, rgba(15,23,42,0.85) 55%, rgba(3,18,40,0.98) 100%)',
    border: '1.5px solid rgba(251,191,36,0.4)',
    rain: false, lightning: false,
  };
  if (code >= 1 && code <= 3) return {
    bg: 'linear-gradient(170deg, #38bdf8 0%, #0ea5e9 20%, #0284c7 38%, rgba(15,23,42,0.85) 58%, rgba(3,18,40,0.98) 100%)',
    border: '1.5px solid rgba(56,189,248,0.4)',
    rain: false, lightning: false,
  };
  if (code >= 51 && code <= 67) return {
    bg: 'linear-gradient(170deg, #64748b 0%, #475569 22%, #1e293b 45%, rgba(15,23,42,0.92) 65%, rgba(3,18,40,0.99) 100%)',
    border: '1.5px solid rgba(148,163,184,0.35)',
    rain: true, lightning: false,
  };
  if (code >= 80 && code <= 82) return {
    bg: 'linear-gradient(170deg, #94a3b8 0%, #64748b 25%, #334155 48%, rgba(15,23,42,0.92) 65%, rgba(3,18,40,0.99) 100%)',
    border: '1.5px solid rgba(148,163,184,0.35)',
    rain: true, lightning: false,
  };
  if (code >= 95) return {
    bg: 'linear-gradient(170deg, #4c1d95 0%, #5b21b6 18%, #1e1b4b 38%, rgba(15,23,42,0.88) 58%, rgba(3,18,40,0.99) 100%)',
    border: '1.5px solid rgba(168,85,247,0.4)',
    rain: true, lightning: true,
  };
  return {
    bg: 'linear-gradient(170deg, #0ea5e9 0%, #0369a1 35%, rgba(15,23,42,0.85) 55%, rgba(3,18,40,0.98) 100%)',
    border: '1.5px solid rgba(34,211,238,0.35)',
    rain: false, lightning: false,
  };
}

function useWeather() {
  const [w, setW] = useState<{ temp: number; cond: string; ico: string; wind: number; windDir: number; code: number } | null>(null);
  useEffect(() => {
    let c = false;
    fetch('https://api.open-meteo.com/v1/forecast?latitude=20.79&longitude=-156.51&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m&temperature_unit=fahrenheit&timezone=Pacific%2FHonolulu&wind_speed_unit=mph')
      .then(r => r.json()).then(d => {
        if (c) return;
        const code = d.current.weather_code as number;
        let cond = 'Clear', ico = '☀️';
        if (code >= 1 && code <= 3) { cond = 'Partly Cloudy'; ico = '⛅'; }
        else if (code >= 51 && code <= 67) { cond = 'Rain'; ico = '🌧️'; }
        else if (code >= 80) { cond = 'Showers'; ico = '🌦️'; }
        setW({
          temp: Math.round(d.current.temperature_2m),
          cond,
          ico,
          wind: Math.round(d.current.wind_speed_10m),
          windDir: d.current.wind_direction_10m ?? 0,
          code,
        });
      }).catch(() => { if (!c) setW({ temp: 84, cond: 'Partly Cloudy', ico: '⛅', wind: 12, windDir: 45, code: 1 }); });
    return () => { c = true; };
  }, []);
  return w;
}

/* ── Social QR Modal ── */
interface SocialQrModalProps { vessel: string; url: string; platformName: string; onClose: () => void; }
function SocialQrModal({ vessel, url, platformName, onClose }: SocialQrModalProps) {
  const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(url)}&color=0a1628&bgcolor=ffffff&qzone=2&format=png`;
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [onClose]);
  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className="relative z-10 w-full max-w-xs rounded-2xl border border-border bg-card p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
        <button onClick={onClose} aria-label="Close" className="absolute right-2 top-2 z-10 flex min-h-12 min-w-12 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
        <div className="mb-4 text-center">
          <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Share via QR</p>
          <p className="mt-0.5 text-base font-bold text-foreground">{vessel}</p>
          <p className="text-xs text-muted-foreground">{platformName}</p>
        </div>
        <div className="flex justify-center">
          <div className="rounded-xl border border-border bg-white p-3 shadow-lg">
            <img src={qrSrc} alt={`QR code for ${vessel} ${platformName}`} className="h-[220px] w-[220px] block" />
          </div>
        </div>
        <p className="mt-4 text-center text-[11px] text-muted-foreground/70 leading-relaxed">Guest scans with phone camera to open the {platformName} review page directly</p>
        <a href={url} target="_blank" rel="noopener noreferrer" className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-muted py-2 text-xs font-semibold text-foreground transition-colors hover:bg-accent">
          Open page
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
        </a>
      </div>
    </div>
  );
}

/* ── Social Vessel Dropdown ── */
interface SocialVesselDropdownProps { btnClass: string; vessels: { label: string; url: string }[]; icon: React.ReactNode; platformName: string; }
function SocialVesselDropdown({ btnClass, vessels, icon, platformName }: SocialVesselDropdownProps) {
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState<{ vessel: string; url: string } | null>(null);
  const ref = React.useRef<HTMLDivElement>(null);
  useEffect(() => { const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }; document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h); }, []);
  return (
    <>
      <div ref={ref} className="relative w-full">
        <button onClick={() => setOpen(o => !o)} aria-label="Choose vessel" className={`flex w-full aspect-square items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-all duration-200 active:scale-90 ${btnClass}`}>{icon}</button>
        {open && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
            <div className="absolute bottom-full left-1/2 z-50 mb-2 w-48 -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-card py-1 shadow-xl backdrop-blur-md">
              <p className="px-3 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">Choose vessel</p>
              {vessels.map(({ label, url }) => (
                <div key={label} className="flex items-center gap-1 px-2 py-1 hover:bg-muted transition-colors">
                  <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)} className="flex flex-1 items-center gap-2 py-1 text-sm font-medium text-foreground hover:text-primary">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" />{label}
                  </a>
                  <button onClick={e => { e.stopPropagation(); setOpen(false); setQr({ vessel: label, url }); }} title={`Share ${label} QR`} className="flex items-center gap-1 rounded-md border border-border bg-muted px-2 py-1 text-[10px] font-bold text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:scale-95">
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3m0 4v-4h4M14 21h4"/></svg>
                    Share
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      {qr && <SocialQrModal vessel={qr.vessel} url={qr.url} platformName={platformName} onClose={() => setQr(null)} />}
    </>
  );
}

/* ── Socials Section — matches dashboard card style ── */
function SocialsSection() {
  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[15px] font-bold text-foreground">Socials</h2>
      </div>
      <div className="grid grid-cols-6 gap-2 w-full">
        {/* Facebook */}
        <SocialVesselDropdown
          platformName="Facebook"
          btnClass="hover:border-[#1877F2]/40 hover:bg-[#1877F2]/10 hover:text-[#1877F2] hover:shadow-[0_0_12px_rgba(24,119,242,0.15)]"
          vessels={[
            { label: 'Calypso', url: 'https://www.facebook.com/CalypsoMaui' },
            { label: 'Malolo', url: 'https://www.facebook.com/share/1HGvxnFiwq/?mibextid=wwXIfr' },
            { label: 'Quicksilver', url: 'https://www.facebook.com/share/1HGvxnFiwq/?mibextid=wwXIfr' },
          ]}
          icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>}
        />
        {/* Instagram */}
        <SocialVesselDropdown
          platformName="Instagram"
          btnClass="hover:border-[#E1306C]/40 hover:bg-[#E1306C]/10 hover:text-[#E1306C] hover:shadow-[0_0_12px_rgba(225,48,108,0.15)]"
          vessels={[
            { label: 'Calypso', url: 'https://www.instagram.com/calypso.maui?igsh=MTNkOHFzczQ5YTZ4dg==' },
            { label: 'Malolo', url: 'https://www.instagram.com/calypso.maui?igsh=MTNkOHFzczQ5YTZ4dg==' },
            { label: 'Quicksilver', url: 'https://www.instagram.com/quicksilver.maui?igsh=Ym1yOGY5YTNuaW80' },
          ]}
          icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z"/></svg>}
        />
        {/* TripAdvisor */}
        <SocialVesselDropdown
          platformName="TripAdvisor"
          btnClass="hover:border-[#34E0A1]/40 hover:bg-[#34E0A1]/10 hover:text-[#34E0A1] hover:shadow-[0_0_12px_rgba(52,224,161,0.15)]"
          vessels={[
            { label: 'Calypso', url: 'https://www.tripadvisor.com/Attraction_Review-g60639-d12577255-Reviews-Calypso-Wailuku_Maui_Hawaii.html' },
            { label: 'Malolo', url: 'https://www.tripadvisor.com/Attraction_Review-g60639-d12577255-Reviews-Calypso-Wailuku_Maui_Hawaii.html' },
            { label: 'Quicksilver', url: 'https://www.tripadvisor.com/Attraction_Review-g60639-d1106342-Reviews-Quicksilver_Maui_Snorkeling_Charters-Wailuku_Maui_Hawaii.html' },
          ]}
          icon={<svg width="24" height="24" viewBox="0 0 512 512" fill="currentColor"><path d="M256 32C132.3 32 32 132.3 32 256s100.3 224 224 224 224-100.3 224-224S379.7 32 256 32zm109.1 312.4c-8.6 8.6-20.1 13.4-32.3 13.4s-23.7-4.8-32.3-13.4l-44.5-44.5-44.5 44.5c-8.6 8.6-20.1 13.4-32.3 13.4-12.2 0-23.7-4.8-32.3-13.4-17.8-17.8-17.8-46.8 0-64.6l6.1-6.1c-10.4-12.2-16.6-28-16.6-45.3 0-38.1 30.9-69 69-69 18.8 0 35.8 7.6 48.2 19.8l11.7-11.7c-1.4-4.1-2.1-8.4-2.1-12.9 0-22.4 18.2-40.6 40.6-40.6S347 142.6 347 165c0 4.5-.7 8.8-2.1 12.9l11.7 11.7c12.4-12.2 29.4-19.8 48.2-19.8 38.1 0 69 30.9 69 69 0 17.3-6.2 33.1-16.6 45.3l6.1 6.1c17.8 17.8 17.8 46.8 0 64.6l-.2.6zM178.8 213c-27.1 0-49 21.9-49 49s21.9 49 49 49 49-21.9 49-49-21.9-49-49-49zm0 77.4c-15.7 0-28.4-12.7-28.4-28.4s12.7-28.4 28.4-28.4 28.4 12.7 28.4 28.4-12.7 28.4-28.4 28.4zm154.4-77.4c-27.1 0-49 21.9-49 49s21.9 49 49 49 49-21.9 49-49-21.9-49-49-49zm0 77.4c-15.7 0-28.4-12.7-28.4-28.4s12.7-28.4 28.4-28.4 28.4 12.7 28.4 28.4-12.7 28.4-28.4 28.4zm-77.2 2.8c0 18.6-15.1 33.7-33.7 33.7s-33.7-15.1-33.7-33.7 15.1-33.7 33.7-33.7 33.7 15.1 33.7 33.7z"/></svg>}
        />
        {/* Yelp */}
        <SocialVesselDropdown
          platformName="Yelp"
          btnClass="hover:border-[#FF1A1A]/40 hover:bg-[#FF1A1A]/10 hover:text-[#FF1A1A] hover:shadow-[0_0_12px_rgba(255,26,26,0.15)]"
          vessels={[
            { label: 'Calypso', url: 'https://www.yelp.com/biz/calypso-charters-wailuku' },
            { label: 'Malolo', url: 'https://www.yelp.com/biz/calypso-charters-wailuku' },
            { label: 'Quicksilver', url: 'https://yelp.to/-u8lWvS_Ab' },
          ]}
          icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M20.16 12.73l-4.703 1.13c-.544.13-.964-.481-.64-.953l2.668-3.937c.285-.42.885-.4 1.12.042l2.035 3.26c.216.346.004.744-.48.458zm-5.852-5.695l.96-4.79c.107-.537.717-.744 1.107-.38l3.256 3.01c.39.36.279.97-.21 1.18l-3.978 1.84c-.55.254-1.135-.26-1.135-.86zm-1.574.014c0 .59-.565 1.012-1.12.818L7.72 6.197c-.532-.188-.649-.862-.205-1.21l4.235-3.33c.44-.348 1.074-.06 1.12.49l.475 4.9zm-5.64 5.932c.312.465-.088 1.09-.638.993L2.38 13.22c-.548-.097-.766-.73-.38-1.124l2.832-2.845c.388-.39.986-.254 1.183.258l.88 2.44zm-.89 2.048c.55-.1 1.033.42.848.954l-1.62 4.668c-.183.527-.847.648-1.193.214l-3.076-3.87c-.345-.434-.11-1.05.43-1.155l4.61-.81zm5.866.9c-.195.546-.848.705-1.26.297l-3.49-3.43c-.41-.404-.25-1.086.307-1.27l4.703-1.602c.554-.188 1.09.286.987.86l-.55 2.93-.697 2.215z"/></svg>}
        />
        {/* Google Reviews */}
        <SocialVesselDropdown
          platformName="Google Reviews"
          btnClass="hover:border-[#4285F4]/40 hover:bg-[#4285F4]/10 hover:text-[#4285F4] hover:shadow-[0_0_12px_rgba(66,133,244,0.15)]"
          vessels={[
            { label: 'Calypso', url: 'https://www.google.com/search?q=Calypso+Charters+Maui' },
            { label: 'Malolo', url: 'https://www.google.com/search?q=Malolo+Calypso+Charters+Maui' },
            { label: 'Quicksilver', url: 'https://maps.app.goo.gl/W3fCmfAyfxD6MHmX9?g_st=ic' },
          ]}
          icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>}
        />
        {/* YouTube */}
        <SocialVesselDropdown
          platformName="YouTube"
          btnClass="hover:border-[#FF0000]/40 hover:bg-[#FF0000]/10 hover:text-[#FF0000] hover:shadow-[0_0_12px_rgba(255,0,0,0.15)]"
          vessels={[
            { label: 'Calypso', url: 'https://www.youtube.com/@CalypsoMaui' },
            { label: 'Malolo', url: 'https://www.youtube.com/@CalypsoMaui' },
            { label: 'Quicksilver', url: 'https://youtube.com/@bossfrogs?si=fqGw36P1pocKcI8S' },
          ]}
          icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>}
        />
      </div>
    </section>
  );
}

function greeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'Good morning';
  if (h >= 12 && h < 17) return 'Good afternoon';
  return 'Good evening';
}

const MORNING_HERO = 'https://files.taskade.com/space-files/04342c73-58d9-423f-8aaa-e9fbfb1e004c/original/254BAAD6-308E-4B5F-9A7C-7E80A8E5DAE6.png';
const AFTERNOON_HERO = 'https://files.taskade.com/space-files/60923a5a-a2d6-4fe9-ab6c-36e8660c1080/original/61F258DF-7181-42B9-A25B-5CD022BC6206.png';
const EVENING_HERO = 'https://files.taskade.com/space-files/8f267f77-e691-43ea-ad20-d31aff6a8b05/original/4EC1B713-31B4-4A31-AF76-9C50125DF437.png';

function heroImage() {
  const h = new Date().getHours();
  if (h >= 17 && h < 21) return EVENING_HERO;
  if (h >= 12 && h < 17) return AFTERNOON_HERO;
  return MORNING_HERO;
}

const TABS: DashboardTab[] = ['home','operations','fleet','crew','more'];

function ni(id: DashboardTab, a: boolean) {
  const s = 'currentColor';
  const f = a ? 'currentColor' : 'none';
  const p = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none' as const, stroke: s, strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (id) {
    case 'home': return <svg {...p} fill={f}><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>;
    case 'operations': return <svg {...p}><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M14.7 15.3a1 1 0 0 0 0 1.4l.6.6a1 1 0 0 0 1.4 0l1.3-1.3a2.5 2.5 0 0 1-3.3 3.3L12 22l-2.7-2.7a2.5 2.5 0 0 1 3.3-3.3l1.1-1.1z"/></svg>;
    case 'safety': return <svg {...p}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>;
    case 'fleet': return <svg {...p}><path d="M18 17H6"/><path d="M2 20h20"/><path d="M5 14l2-6h10l2 6"/><line x1="12" y1="8" x2="12" y2="4"/></svg>;
    case 'crew': return <svg {...p}><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>;
    default: return <svg {...p} strokeWidth={2}><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/><circle cx="5" cy="12" r="1.5"/></svg>;
  }
}

export function MobileDashboard({ activeTab, onTabChange, onAskFrogo, onQuickAction, onOpenCaptainLog, captainConfirmationRequest = 0, captainConfirmationMessage = '', isPrimaryScreen = true, onCaptainPickerOpenChange }: {
  activeTab: DashboardTab; onTabChange: (tab: DashboardTab) => void;
  onAskFrogo: () => void; onQuickAction?: (action: string) => void;
  onOpenCaptainLog?: (captainName: string, vessel: string) => void;
  captainConfirmationRequest?: number;
  captainConfirmationMessage?: string;
  isPrimaryScreen?: boolean;
  onCaptainPickerOpenChange?: (open: boolean) => void;
}) {
  const w = useWeather();
  const [weatherOpen, setWeatherOpen] = useState(false);
  const g = useMemo(() => greeting(), []);
  const hero = useMemo(() => heroImage(), []);
  const auth = useAuth();
  const crewData = useMemo(() => {
    try {
      const raw = sessionStorage.getItem('calypso-crew');
      return raw ? JSON.parse(raw) as { name: string; role: string } : null;
    } catch { return null; }
  }, []);
  const firstName = auth.user?.profile?.name?.split(' ')[0]
    ?? crewData?.name?.split(' ')[0]
    ?? auth.user?.profile?.preferred_username
    ?? '';
  const qa = (a: string) => onQuickAction?.(a);
  /* ── Today's Schedule — live from Homebase Calendar Sync ── */
  const calShifts = useCalendarStore(s => s.shifts);
  const isSyncing = useCalendarStore(s => s.isSyncing);
  const lastSyncTime = useCalendarStore(s => s.lastSyncTime);
  const lastSyncSource = useCalendarStore(s => s.lastSyncSource);
  const syncError = useCalendarStore(s => s.syncError);
  const syncDetail = useCalendarStore(s => s.syncDetail);
  const runSync = useCalendarStore(s => s.runSync);
  const musicianSchedule = useMusicianScheduleStore(s => s.schedule);
  const musicianArtistSwaps = useMusicianScheduleStore(s => s.artistSwaps);
  const setMusicianArtistSwap = useMusicianScheduleStore(s => s.setArtistSwap);
  const currentMusicianDay = new Date().toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Pacific/Honolulu' }) as MusicianDay;
  const [artistSwapDay, setArtistSwapDay] = useState<MusicianDay | null>(null);
  const [musicianScheduleOpen, setMusicianScheduleOpen] = useState(false);
  const musicianRoster = Array.from(new Set(MUSICIAN_DAYS.map((day) => musicianSchedule[day].trim()).filter(Boolean)));

  const ROLE_COLORS: Record<string, string> = {
    'Captain': '#38bdf8',
    'Lead Swim / Naturalist': A,
    'Naturalist / Safety': '#a855f7',
    'Bartender / Server': '#f59e0b',
    'Deckhand / Bow Help': '#22d3ee',
    'Deckhand': '#22d3ee',
  };

  const parseTimeToMin = (t: string) => {
    const m = t.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (!m) return 9999;
    let h = parseInt(m[1]);
    if (m[3].toUpperCase() === 'PM' && h !== 12) h += 12;
    if (m[3].toUpperCase() === 'AM' && h === 12) h = 0;
    return h * 60 + parseInt(m[2]);
  };

  const parseTimeToDate = (t: string) => {
    if (!t) return null;
    const m = t.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (!m) return null;
    let h = parseInt(m[1]);
    const min = parseInt(m[2]);
    if (m[3].toUpperCase() === 'PM' && h !== 12) h += 12;
    if (m[3].toUpperCase() === 'AM' && h === 12) h = 0;
    const d = new Date(); d.setHours(h, min, 0, 0);
    return d;
  };

  const getShiftLiveStatus = (s: typeof calShifts[0]) => {
    if (s.shiftStatus === 'Open Shift') return { label: 'Open Shift', color: '#ef4444' };
    if (s.shiftStatus === 'Time Off') return { label: 'Time Off', color: '#8b5cf6' };
    if (s.shiftStatus === 'Unpublished') return { label: 'Draft', color: '#f59e0b' };
    if (s.shiftStatus === 'Cancelled') return { label: 'Cancelled', color: '#6b7280' };
    const now = new Date();
    const start = parseTimeToDate(s.startTime);
    const end = parseTimeToDate(s.endTime);
    if (start && end && now >= start && now <= end) return { label: 'In Progress', color: A };
    if (start && now < start) return { label: 'Upcoming', color: '#64748b' };
    if (end && now > end) return { label: 'Done', color: '#22c55e' };
    return { label: 'Published', color: '#64748b' };
  };

  const scheduleDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Honolulu' });
  const scheduleDateLabel = new Date(`${scheduleDate}T12:00:00`).toLocaleDateString('en-US', {
    timeZone: 'Pacific/Honolulu', weekday: 'short', month: 'short', day: 'numeric',
  });
  const todayShifts = useMemo(() =>
    calShifts
      .filter(s => s.date === scheduleDate)
      .sort((a, b) => parseTimeToMin(a.startTime) - parseTimeToMin(b.startTime)),
    [calShifts, scheduleDate]
  );
  const [showCaptainPicker, setShowCaptainPicker] = useState(false);
  useEffect(() => {
    if (captainConfirmationRequest > 0) setShowCaptainPicker(true);
  }, [captainConfirmationRequest]);
  /* The shell needs to know whenever this question is on screen, so its Back
     answers the question instead of navigating out from under it. */
  useEffect(() => {
    onCaptainPickerOpenChange?.(showCaptainPicker);
  }, [showCaptainPicker, onCaptainPickerOpenChange]);
  const captainAssignments = useMemo(() => {
    const vesselName = (value: string) => {
      const normalized = value.toLowerCase();
      if (normalized.includes('calypso')) return 'Calypso';
      if (normalized.includes('malolo')) return 'Malolo';
      if (normalized.includes('quicksilver') || normalized.includes('quick silver')) return 'Quicksilver';
      return '';
    };
    const seen = new Set<string>();
    return todayShifts.reduce<{ id: string; captainName: string; vessel: string }[]>((assignments, shift) => {
      const isCaptain = /\b(captain|capt)\b/i.test(shift.role || '');
      const vessel = vesselName(`${shift.vessel || ''} ${shift.department || ''} ${shift.role || ''}`);
      const captainName = String(shift.employeeName || '').trim();
      const key = `${captainName.toLowerCase()}-${vessel.toLowerCase()}`;
      if (isCaptain && captainName && vessel && !seen.has(key)) {
        seen.add(key);
        assignments.push({ id: shift.id, captainName, vessel });
      }
      return assignments;
    }, []);
  }, [todayShifts]);

  const openShiftCount = todayShifts.filter(s => s.shiftStatus === 'Open Shift').length;
  const activeShiftCount = todayShifts.filter(s => {
    const now = new Date();
    const start = parseTimeToDate(s.startTime);
    const end = parseTimeToDate(s.endTime);
    return s.shiftStatus === 'Published' && start && end && now >= start && now <= end;
  }).length;

  const sourceTag = lastSyncSource === 'offline' ? ' - retained schedule' : '';
  const lastSyncLabel = lastSyncTime
    ? `Schedule: ${scheduleDateLabel} - last successful sync ${new Date(lastSyncTime).toLocaleTimeString('en-US', { timeZone: 'Pacific/Honolulu', hour: 'numeric', minute: '2-digit' })} HST${sourceTag}`
    : `Schedule: ${scheduleDateLabel} - not yet synced`;

  // Build a richer sync label that includes raw/parsed counts
  const syncDetailLabel = syncDetail
    ? (syncDetail.parsedCount > 0
        ? `${syncDetail.parsedCount} shifts (${syncDetail.rawCount} raw)`
        : syncDetail.rawCount > 0
          ? `${syncDetail.rawCount} raw shifts, 0 parsed`
          : '0 shifts')
    : null;

  const hasSyncError = !isSyncing && !!syncError;
  const hasParseWarning = !isSyncing && syncDetail && syncDetail.rawCount > 0 && syncDetail.parsedCount === 0;

  /* ── Quick Action tiles ── */
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const [navOpen, setNavOpen] = useState(false);
  const [showInventory, setShowInventory] = useState(false);
  const [showParking, setShowParking] = useState(false);
  const [showNativeCommission, setShowNativeCommission] = useState(false);
  const [showCommissionLibrary, setShowCommissionLibrary] = useState(false);
  const [showDocs, setShowDocs] = useState(false);
  const [docInitialCategory, setDocInitialCategory] = useState<DocCategory | undefined>(undefined);
  const [regulatoryCounts, setRegulatoryCounts] = useState<DocumentCounts | null>(null);
  const legacyDocs = useDocStore((state) => state.docs);
  const [vesselSheet, setVesselSheet] = useState<'commission' | 'boatlogs' | 'maintenance' | null>(null);
  const [showCapture, setShowCapture] = useState(false);
  const [menusOpen, setMenusOpen] = useState(false);
  const [cocktailMenuOpen, setCocktailMenuOpen] = useState(false);
  const [recipeCardOpen, setRecipeCardOpen] = useState(false);
  const [menuQr, setMenuQr] = useState<{ label: string; url: string } | null>(null);
  const hasDashboardOverlay = Boolean(
    showParking || showNativeCommission || showCommissionLibrary || showDocs || showCapture ||
    vesselSheet || menusOpen || cocktailMenuOpen || recipeCardOpen || menuQr || showInventory,
  );
  const isMainPage = activeTab === 'home' && isPrimaryScreen && !hasDashboardOverlay;
  useEffect(() => {
    if (!isMainPage) setNavOpen(false);
  }, [isMainPage]);

  /* Document tiles count what the library actually holds; a read failure leaves
     the counts blank rather than showing a made-up zero. */
  useEffect(() => {
    let alive = true;
    loadRegulatoryDocuments()
      .then((loaded) => {
        if (!alive) return;
        const next: DocumentCounts = { regulatory: {} };
        loaded.forEach((doc) => {
          const entry = next.regulatory[doc.groupId] ?? { total: 0, attention: 0 };
          const state = regulatoryExpiry(doc).state;
          entry.total += 1;
          if (state === "expiring" || state === "expired") entry.attention += 1;
          next.regulatory[doc.groupId] = entry;
        });
        setRegulatoryCounts(next);
      })
      .catch(() => { if (alive) setRegulatoryCounts(null); });
    return () => { alive = false; };
  }, [showDocs]);

  const qaTiles: QATile[] = [
    {
      id: 'fareharbor', label: 'FareHarbor', sub: 'Bookings & Check-In', accent: '#38bdf8',
      bg: 'linear-gradient(145deg,rgba(14,42,90,0.28) 0%,rgba(7,28,70,0.32) 100%)',
      bgImage: 'https://files.taskade.com/space-files/d5f2111a-c063-495a-a2df-ff8f49973f59/original/IMG_4961.jpeg',
      icon: <img src="https://files.taskade.com/space-files/d5f2111a-c063-495a-a2df-ff8f49973f59/original/IMG_4961.jpeg" alt="FareHarbor" className="h-full w-full object-cover" />,
      action: () => window.open('https://fareharbor.com/login/', '_blank'),
    },
    {
      id: 'homebase', label: 'Homebase', sub: 'Schedule & Time Clock', accent: '#34d399',
      bg: 'linear-gradient(145deg,rgba(6,40,28,0.28) 0%,rgba(3,28,18,0.32) 100%)',
      bgImage: 'https://files.taskade.com/space-files/2e45f3d0-dfa5-4fd7-b73e-ea392825a342/original/33B14B7C-5185-41AB-A215-0A16CC632889.png',
      icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>,
      action: () => {
        if (isIOS) window.open('https://app.joinhomebase.com/accounts/sign-in', '_blank');
        else window.open('https://app.joinhomebase.com/accounts/sign-in', '_blank');
      },
    },
    {
      id: 'parking', label: 'Parking', sub: 'Pay & QR Code', accent: '#fbbf24',
      bg: 'linear-gradient(145deg,rgba(55,35,5,0.22) 0%,rgba(40,25,2,0.25) 100%)',
      bgImage: 'https://files.taskade.com/space-files/abead755-7236-4d41-aa84-d55fb108aad0/original/IMG_4965.jpeg',
      icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 17V7h4a3 3 0 0 1 0 6H9"/></svg>,
      action: () => setShowParking(true),
    },
    {
      id: 'safetycard', label: 'Safety Card', sub: 'Key Info & Procedures', accent: '#fb923c',
      bg: 'linear-gradient(145deg,rgba(60,22,5,0.22) 0%,rgba(40,14,2,0.25) 100%)',
      bgImage: 'https://files.taskade.com/space-files/cecdfbb3-5abb-4538-9df8-c8eed45fb623/original/IMG_4968.jpeg',
      icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fb923c" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>,
      action: () => qa('safetycard'),
    },
    {
      id: 'menus', label: 'Menus', sub: 'Food & Beverage', accent: '#fb7185',
      bg: 'linear-gradient(145deg,rgba(70,10,30,0.28) 0%,rgba(50,5,20,0.32) 100%)',
      icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fb7185" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7"/></svg>,
      action: () => setMenusOpen(true),
    },
  ];

  /* ── Clean Homebase role string (strip vessel / AM-PM prefix) ── */
  const cleanRole = (raw: string): string => {
    if (!raw) return 'Crew';
    return raw
      .replace(/^\d+\s+/, '')
      .replace(/\b(Calypso|Malolo|Quicksilver)\b\s*/i, '')
      .replace(/\b(AM|PM)\b\s*/i, '')
      .trim() || raw.trim();
  };

  /* ── Local CrewRow — compact single-line ── */
  const CrewRow = ({ shift, color, isLast }: { shift: typeof todayShifts[0]; color: string; isLast: boolean }) => {
    const isOpen = shift.shiftStatus === 'Open Shift';
    const initials = shift.employeeName
      ? shift.employeeName.split(' ').map(n => n[0]).join('').slice(0, 2)
      : '??';
    const displayRole = cleanRole(shift.role);

    return (
      <div className={`flex items-center gap-2.5 px-4 py-2 ${isLast ? '' : 'border-b wood-divider'}`}>
        {isOpen ? (
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg" style={{ background: '#ef444418', border: '1.5px dashed #ef444450' }}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
          </div>
        ) : (
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold" style={{ background: color + '18', color }}>
            {initials}
          </div>
        )}
        <span className="text-[12px] font-semibold wood-captain truncate min-w-0">
          {isOpen ? 'Open Shift' : shift.employeeName || 'Unassigned'}
        </span>
        <span className="text-[11px] wood-crew truncate shrink-0">{displayRole}</span>
      </div>
    );
  };

  /* ── Local BoatCard component ── */
  const BoatCard = ({ vessel, color, shifts, isCaptain }: {
    vessel: string; color: string; shifts: typeof todayShifts; isCaptain: (s: typeof todayShifts[0]) => boolean;
  }) => {
    const captains = shifts.filter(isCaptain);
    const crew = shifts.filter(s => !isCaptain(s));
    const vesselIcons: Record<string, string> = { Calypso: '⚓', Malolo: '🐬', Quicksilver: '⚡' };

    return (
      <div className="rounded-2xl border card-wood overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b wood-divider">
          <h3 className="text-[15px] font-bold wood-boat-name">{vesselIcons[vessel] || '🚢'} {vessel}</h3>
          <span className="rounded-full px-2.5 py-0.5 text-[10px] font-bold wood-captain" style={{ background: color + '18' }}>{shifts.length} crew</span>
        </div>
        {captains.length > 0 && (
          <>
            <div className="px-4 pt-3 pb-1">
              <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-amber-500/40">Captain</p>
            </div>
            {captains.map((shift, i) => (
              <CrewRow key={shift.id} shift={shift} color={color} isLast={i === captains.length - 1 && crew.length === 0} />
            ))}
          </>
        )}
        {crew.length > 0 && (
          <>
            <div className="px-4 pt-3 pb-1">
              <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-amber-500/40">Crew</p>
            </div>
            {crew.map((shift, i) => (
              <CrewRow key={shift.id} shift={shift} color={color} isLast={i === crew.length - 1} />
            ))}
          </>
        )}
        {shifts.length === 0 && (
          <div className="px-4 py-6 text-center text-[11px] text-amber-500/30">No crew assigned</div>
        )}
      </div>
    );
  };

  /* ── Local CalypsoCard — AM Snorkel / Dinner Cruise side by side ── */
  const CalypsoCard = ({ shifts }: { shifts: typeof todayShifts }) => {
    /* ── exclusion guard: only whole-word seaman/engineer ── */
    const isExcluded = (s: typeof todayShifts[0]) =>
      /\b(seaman|engineer)\b/i.test(s.role);
    const eligible = shifts.filter(s => !isExcluded(s));

    /* ── DC classifier: matches DC, Dinner Cruise, Dinner, Captain, Capt in role or department ── */
    const isDC = (s: typeof todayShifts[0]) => {
      const r = s.role.toLowerCase().trim().replace(/\s+/g, ' ');
      const stripped = r.replace(/[^a-z0-9\s]/g, '');
      const dept = (s.department || '').toLowerCase().trim().replace(/\s+/g, ' ');
      const combined = `${r} ${dept}`;
      return /\bdc\b/i.test(r) || /\bdc\b/i.test(stripped)
        || r.includes('dinner cruise') || r.includes('dinner')
        || dept.includes('dinner cruise') || dept.includes('dinner')
        || /\bdc\b/i.test(dept);
    };
    const isCaptain = (s: typeof todayShifts[0]) =>
      /\b(captain|capt)\b/i.test(s.role.toLowerCase());

    const snorkelShifts = eligible.filter(s => !isDC(s));
    const dinnerShifts = eligible.filter(s => isDC(s));

    const snorkelCaptains = snorkelShifts.filter(isCaptain);
    const snorkelCrew = snorkelShifts.filter(s => !isCaptain(s));
    const dinnerCaptains = dinnerShifts.filter(isCaptain);
    const dinnerCrew = dinnerShifts.filter(s => !isCaptain(s));

    const renderNames = (names: string[], cls: string) =>
      names.length > 0 ? names.map((n, i) => (
        <p key={i} className={cls}>{n}</p>
      )) : <p className="text-[10px] text-amber-500/25 italic">—</p>;

    return (
      <div className="rounded-2xl border card-wood overflow-hidden">
        <img src="https://files.taskade.com/space-files/c0590bbd-cf1e-4e53-836e-8cf401bd78eb/original/IMG_4944.jpeg" alt="Calypso" className="w-full h-auto object-cover" />
        <div className="grid grid-cols-2 divide-x wood-divider">
          {/* AM SNORKEL */}
          <div className="px-3 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-cyan-400 mb-2">AM Snorkel</p>
            <div className="mb-2">
              <p className="text-[8px] font-bold uppercase tracking-[0.18em] text-amber-500/40 mb-1">Captain</p>
              {renderNames(snorkelCaptains.map(s => s.employeeName), "text-[11px] sm:text-[12px] font-medium wood-captain leading-snug")}
            </div>
            <div>
              <p className="text-[8px] font-bold uppercase tracking-[0.18em] text-amber-500/40 mb-1">Crew</p>
              {renderNames(snorkelCrew.map(s => s.employeeName), "text-[11px] sm:text-[12px] font-medium wood-crew leading-snug")}
            </div>
          </div>
          {/* DINNER CRUISE */}
          <div className="px-3 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-amber-400 mb-2">Dinner Cruise</p>
            <div className="mb-2">
              <p className="text-[8px] font-bold uppercase tracking-[0.18em] text-amber-500/40 mb-1">Captain</p>
              {renderNames(dinnerCaptains.map(s => s.employeeName), "text-[11px] sm:text-[12px] font-medium wood-captain leading-snug")}
            </div>
            <div>
              <p className="text-[8px] font-bold uppercase tracking-[0.18em] text-amber-500/40 mb-1">Crew</p>
              {renderNames(dinnerCrew.map(s => s.employeeName), "text-[11px] sm:text-[12px] font-medium wood-crew leading-snug")}
            </div>
          </div>
        </div>
      </div>
    );
  };

  /* ── Local MaloloCard — AM Snorkel / PM Snorkel / Sunset Cruise ── */
  const MaloloCard = ({ shifts }: { shifts: typeof todayShifts }) => {

    /* ── exclusion guard — only whole-word seaman/engineer ── */
    const isExcluded = (s: typeof todayShifts[0]) =>
      /\b(seaman|engineer)\b/i.test(s.role);

    const eligible = shifts.filter(s => !isExcluded(s));

    /* ── trip classifiers ── */
    const isCaptain = (s: typeof todayShifts[0]) =>
      /\b(captain|capt)\b/i.test(s.role.toLowerCase());

    /* Sunset: matches sunset, sunset cruise, cocktail, cocktail cruise,
       SC, CC, SS in role or department. Case-insensitive keyword matching.
       Does NOT match PM — PM Snorkel is a separate trip section. */
    const isSunset = (s: typeof todayShifts[0]) => {
      const r = s.role.toLowerCase().trim().replace(/\s+/g, ' ');
      const dept = (s.department || '').toLowerCase().trim().replace(/\s+/g, ' ');
      const combined = `${r} ${dept}`;
      return /sunset|cocktail/i.test(combined)
        || /\bSC\b/i.test(r) || /\bSC\b/i.test(dept)
        || /\bCC\b/i.test(r) || /\bCC\b/i.test(dept)
        || /\bSS\b/i.test(r) || /\bSS\b/i.test(dept)
        || r.includes('malolo sunset');
    };

    const isAM = (s: typeof todayShifts[0]) => {
      if (isSunset(s)) return false;
      if (/am/i.test(s.role)) return true;
      if (/pm/i.test(s.role)) return false;   // role explicitly says PM — don't let 11:30 AM startTime steal it
      return /\bAM\b/i.test(s.startTime);
    };

    const isPM = (s: typeof todayShifts[0]) => {
      if (isSunset(s) || isAM(s)) return false;
      if (/pm/i.test(s.role)) return true;
      return /\bPM\b/i.test(s.startTime);
    };

    const dedupeNames = (ss: typeof todayShifts) =>
      [...new Set(ss.map(s => s.employeeName))];

    const amShifts = eligible.filter(isAM);
    const pmShifts = eligible.filter(isPM);
    const sunsetShifts = eligible.filter(isSunset);

    const renderNames = (names: string[], cls: string) =>
      names.length > 0 ? names.map((n, i) => (
        <p key={i} className={cls}>{n}</p>
      )) : <p className="text-[10px] text-amber-500/25 italic">—</p>;

    const section = (
      label: string, accentCls: string,
      captains: typeof todayShifts, crew: typeof todayShifts,
    ) => (
      <div className="px-3 py-2.5 min-w-0">
        <p className={`text-[9px] font-bold uppercase tracking-[0.1em] leading-tight ${accentCls} mb-2 truncate`}>{label}</p>
        <div className="mb-2">
          <p className="text-[8px] font-bold uppercase tracking-[0.18em] text-amber-500/40 mb-1">Captain</p>
          {renderNames(dedupeNames(captains), "text-[11px] sm:text-[12px] font-medium wood-captain leading-snug break-words")}
        </div>
        <div>
          <p className="text-[8px] font-bold uppercase tracking-[0.18em] text-amber-500/40 mb-1">Crew</p>
          {renderNames(dedupeNames(crew), "text-[11px] sm:text-[12px] font-medium wood-crew leading-snug break-words")}
        </div>
      </div>
    );

    return (
      <div className="rounded-2xl border card-wood overflow-hidden">
        <img src="https://files.taskade.com/space-files/8d1577bc-6c13-4adf-9fec-b0f559b10d0f/original/IMG_4944.jpeg" alt="Malolo" className="w-full h-auto object-cover" />
        <div className="grid grid-cols-3 divide-x wood-divider">
          {section('AM Snorkel', 'text-cyan-400', amShifts.filter(isCaptain), amShifts.filter(s => !isCaptain(s)))}
          {section('PM Snorkel', 'text-orange-400', pmShifts.filter(isCaptain), pmShifts.filter(s => !isCaptain(s)))}
          {section('Sunset Cruise', 'text-rose-400', sunsetShifts.filter(isCaptain), sunsetShifts.filter(s => !isCaptain(s)))}
        </div>
      </div>
    );
  };

  /* ── Local QuicksilverCard ── */
  const QuicksilverCard = ({ shifts }: { shifts: typeof todayShifts }) => {
    const isExcluded = (s: typeof todayShifts[0]) =>
      /\b(seaman|engineer)\b/i.test(s.role);
    const eligible = shifts.filter(s => !isExcluded(s));

    const isCaptain = (s: typeof todayShifts[0]) =>
      /\b(captain|capt)\b/i.test(s.role.toLowerCase());

    const captains = eligible.filter(isCaptain);
    const crew = eligible.filter(s => !isCaptain(s));

    const dedupeNames = (ss: typeof todayShifts) =>
      [...new Set(ss.map(s => s.employeeName))];

    const renderNames = (names: string[], cls: string) =>
      names.length > 0 ? names.map((n, i) => (
        <p key={i} className={cls}>{n}</p>
      )) : <p className="text-[10px] text-amber-500/25 italic">—</p>;

    const hasAnyone = eligible.length > 0;

    return (
      <div className="rounded-2xl border card-wood overflow-hidden">
        <img src="https://files.taskade.com/space-files/df0ffceb-4d8e-4bfa-9ac2-b123da9e71d2/original/IMG_4944.jpeg" alt="Quicksilver" className="w-full h-auto object-cover" />
        {hasAnyone ? (
          <div className="divide-y wood-divider">
            <div className="px-3 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-violet-400 mb-2">Captain</p>
              {renderNames(dedupeNames(captains), "text-[11px] sm:text-[12px] font-medium wood-captain leading-snug break-words")}
            </div>
            <div className="px-3 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-violet-400/70 mb-2">Crew</p>
              {renderNames(dedupeNames(crew), "text-[11px] sm:text-[12px] font-medium wood-crew leading-snug break-words")}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-center py-8">
            <p className="text-[13px] text-amber-500/30 font-medium">No trips today</p>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="relative flex min-h-screen flex-col bg-background transition-colors duration-300">
      {/* Captain’s Log entry is sourced from today's already-rendered Homebase schedule. */}
      {showCaptainPicker && (
        <div className="fixed inset-0 z-[10550] flex items-end bg-slate-950/60 p-4 sm:items-center sm:justify-center" onClick={() => setShowCaptainPicker(false)}>
          <section className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl" onClick={event => event.stopPropagation()} aria-labelledby="select-captain-title">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-cyan-700">Captain’s Log</p>
                <h2 id="select-captain-title" className="mt-1 text-xl font-bold text-slate-900">Select Captain</h2>
                <p className="mt-1 text-sm text-slate-600">Who are you today? Choose today’s scheduled captain to open the assigned vessel log.</p>
                {captainConfirmationMessage && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">{captainConfirmationMessage}</p>}
              </div>
              <button type="button" onClick={() => setShowCaptainPicker(false)} aria-label="Close captain selection" className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xl text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b6e86] active:bg-slate-200">×</button>
            </div>
            {captainAssignments.length > 0 ? (
              <div className="flex flex-wrap gap-3">
                {captainAssignments.map(assignment => (
                  <button
                    key={assignment.id}
                    type="button"
                    onClick={() => { setShowCaptainPicker(false); onOpenCaptainLog?.(assignment.captainName, assignment.vessel); }}
                    className="min-h-12 rounded-full border border-cyan-200 bg-cyan-50 px-4 py-2 text-sm font-bold text-cyan-950 shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b6e86] active:scale-95 active:bg-cyan-100"
                  >
                    {assignment.captainName} <span className="font-medium text-cyan-700">— {assignment.vessel}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-600">No captain is assigned in today’s Homebase schedule yet.</p>
            )}
          </section>
        </div>
      )}

      {/* Parking Modal */}
      {showParking && <ParkingModal onClose={() => setShowParking(false)} />}

      {/* Inventory — dashboard, goods receiving, placeholders */}
      {showInventory && (
        <InventoryDashboard
          onClose={() => setShowInventory(false)}
          capturedBy={[firstName, crewData?.role].filter(Boolean).join(' · ')}
        />
      )}

      {/* Documents Panel */}
      {showDocs && (
        <DocumentsPanel
          onBack={() => setShowDocs(false)}
          initialCategory={docInitialCategory}
          documentCounts={regulatoryCounts ?? undefined}
          legacyDocs={legacyDocs}
          onOpenCommissionReports={() => { setShowDocs(false); setShowCommissionLibrary(true); }}
        />
      )}

      {/* Capture & File with Frogo */}
      {showCapture && <CaptureWizard onClose={() => setShowCapture(false)} />}

      {/* Commission Report Library — read-only payroll reporting */}
      {showCommissionLibrary && (
        <CommissionReportLibrary
          onClose={() => setShowCommissionLibrary(false)}
          onBack={() => { setShowCommissionLibrary(false); setShowDocs(true); }}
        />
      )}

      {/* Commission Report Native */}
      {showNativeCommission && <CommissionReportNative onClose={() => setShowNativeCommission(false)} />}

      {/* Vessel Sheet modals — Commission Reports / Boat Logs / Maintenance Logs */}
      {vesselSheet && (() => {
        const VESSEL_SHEETS = {
          commission: {
            title: 'Commission Reports',
            color: '#22c55e',
            icon: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>,
            vessels: [
              { label: 'Calypso', url: 'https://docs.google.com/spreadsheets/d/19-kYdTDKjJAXpJuTOlBIPBncoIK57FQ0AlSqCsBzZ8Q/edit?usp=drivesdk' },
              { label: 'Malolo', url: 'https://docs.google.com/spreadsheets/d/1tsy5evkWMAqmpKMHC-r-5ub5iN51T_mITCk6TVYLQUc/edit?usp=drivesdk' },
              { label: 'Quicksilver', url: 'https://docs.google.com/spreadsheets/d/15vJ82KPsVDyv4EklTdDjU6jFgYlJw-wekxs8EIsPqsk/edit?usp=drivesdk' },
            ],
          },
          boatlogs: {
            title: 'Boat Logs',
            color: '#38bdf8',
            icon: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>,
            vessels: [
              { label: 'Calypso', url: 'https://drive.google.com/drive/folders/16f7UGZCzWhHlBBDQajRmafiSMRY0IkTA' },
              { label: 'Malolo', url: 'https://drive.google.com/drive/folders/16f7UGZCzWhHlBBDQajRmafiSMRY0IkTA' },
              { label: 'Quicksilver', url: 'https://docs.google.com/spreadsheets/d/1XabhiGYC3ZdFQTsMn66Pb39GspVwSgskgA5RcV_OQRU/edit?usp=drivesdk' },
            ],
          },
          maintenance: {
            title: 'Maintenance Logs',
            color: '#fb923c',
            icon: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fb923c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>,
            vessels: [
              { label: 'Fleet Maintenance', url: 'https://www.taskade.com/d/474wkz2BmbpiHfbW' },
              { label: 'Calypso', url: 'https://docs.google.com/spreadsheets/d/1cvvupUNyQYfXNojNeH_EpUXqdxkGU3UVHvPLPAqDBQA/edit?usp=drivesdk' },
              { label: 'Malolo', url: 'https://docs.google.com/spreadsheets/d/14i4JGidl-joUETz2zr9H1OVBqJGF8V-4Wv6ab0hCU_8/edit?usp=drivesdk' },
              { label: 'Quicksilver', url: 'https://docs.google.com/spreadsheets/d/1XabhiGYC3ZdFQTsMn66Pb39GspVwSgskgA5RcV_OQRU/edit?usp=drivesdk' },
            ],
          },
        };
        const sheet = VESSEL_SHEETS[vesselSheet];
        return (
          <>
            <div className="fixed inset-0 z-[9990] bg-black/60 backdrop-blur-sm" onClick={() => setVesselSheet(null)} />
            <div
              className="fixed inset-x-4 z-[9999] rounded-2xl shadow-2xl shadow-black/80 flex flex-col"
              style={{ top: '50%', transform: 'translateY(-50%)', maxHeight: '80dvh', background: 'linear-gradient(145deg, rgba(10,30,70,0.98) 0%, rgba(5,20,55,0.99) 100%)', border: `1.5px solid ${sheet.color}40` }}
            >
              <div className="flex shrink-0 items-center justify-between border-b px-4 py-3.5" style={{ borderColor: `${sheet.color}25` }}>
                <div className="flex items-center gap-2">
                  {sheet.icon}
                  <span className="text-sm font-bold uppercase tracking-widest" style={{ color: sheet.color }}>{sheet.title}</span>
                </div>
                <button onClick={() => setVesselSheet(null)} className="p-1 transition-colors" style={{ color: `${sheet.color}80` }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
              </div>
              <div className="overflow-y-auto overscroll-contain">
                {sheet.vessels.map(v => (
                  <a
                    key={v.label}
                    href={v.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setVesselSheet(null)}
                    className="flex w-full items-center gap-3 px-5 py-4 text-base font-semibold transition-colors hover:text-white border-b last:border-b-0"
                    style={{ color: `${sheet.color}cc`, borderColor: `${sheet.color}15` }}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={sheet.color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1 .6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M19.38 20A11.6 11.6 0 0 0 21 14l-9-4-9 4c0 2.9.94 5.34 2.81 7.76"/><path d="M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6"/></svg>
                    <span className="flex-1">{v.label}</span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="opacity-40"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                  </a>
                ))}
              </div>
            </div>
          </>
        );
      })()}

      {/* ── Menus bottom sheet ── */}
      {menusOpen && (
        <>
          <div className="fixed inset-0 z-[100]" onClick={() => setMenusOpen(false)} />
          <div
            className="fixed inset-x-4 bottom-6 z-[110] overflow-hidden rounded-2xl shadow-2xl shadow-black/80"
            style={{ background: 'linear-gradient(145deg, rgba(60,5,25,0.98) 0%, rgba(40,3,15,0.99) 100%)', border: '1.5px solid rgba(251,113,133,0.35)' }}
          >
            <div className="flex items-center justify-between border-b border-rose-800/40 px-4 py-3.5">
              <span className="text-sm font-bold uppercase tracking-widest text-rose-300">Menus</span>
              <button onClick={() => setMenusOpen(false)} className="text-rose-400 hover:text-white transition-colors p-1">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            {/* Breakfast */}
            <MenuRow icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fb7185" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/></svg>} label="Breakfast Menu" sub="Morning snorkel charter" viewUrl="https://www.pacificwhale.org/tours/breakfast-tour/" onView={() => { setMenusOpen(false); window.open('https://www.pacificwhale.org/tours/breakfast-tour/', '_blank'); }} onQr={() => { setMenusOpen(false); setMenuQr({ label: 'Breakfast Menu', url: 'https://www.pacificwhale.org/tours/breakfast-tour/' }); }} />
            {/* Lunch */}
            <MenuRow icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fb7185" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7"/></svg>} label="Lunch Menu" sub="Midday charter service" viewUrl="https://www.pacificwhale.org/tours/lunch-tour/" onView={() => { setMenusOpen(false); window.open('https://www.pacificwhale.org/tours/lunch-tour/', '_blank'); }} onQr={() => { setMenusOpen(false); setMenuQr({ label: 'Lunch Menu', url: 'https://www.pacificwhale.org/tours/lunch-tour/' }); }} />
            {/* Dinner */}
            <MenuRow icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fb7185" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>} label="Dinner Menu" sub="Evening & sunset cruise" viewUrl="https://www.pacificwhale.org/tours/dinner-tour/" onView={() => { setMenusOpen(false); window.open('https://www.pacificwhale.org/tours/dinner-tour/', '_blank'); }} onQr={() => { setMenusOpen(false); setMenuQr({ label: 'Dinner Menu', url: 'https://www.pacificwhale.org/tours/dinner-tour/' }); }} />
            {/* Cocktail */}
            <MenuRow icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fb7185" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 22h8"/><path d="M12 11v11"/><path d="m19 3-7 8-7-8z"/></svg>} label="Cocktail Menu" sub="Malolo Sunset · 8 signature drinks" onView={() => { setMenusOpen(false); setCocktailMenuOpen(true); }} onQr={() => { setMenusOpen(false); setMenuQr({ label: 'Cocktail Menu', url: 'https://files.taskade.com/space-files/f859a2c3-b5cb-47b7-bf41-0d3d80bb4859/original/37E9C565-FD34-43EF-AC76-F1DB0539F378.png' }); }} />
            {/* Crew Recipe Card */}
            <MenuRow icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>} label="Crew Recipe Card" sub="Exact measures · build instructions" accentColor="amber" onView={() => { setMenusOpen(false); setRecipeCardOpen(true); }} onQr={() => { setMenusOpen(false); setMenuQr({ label: 'Crew Recipe Card', url: 'https://files.taskade.com/space-files/91c32efa-a22f-43c0-9934-4aeadca6d533/original/F883F52D-A950-4926-B5F2-29672369547B.png' }); }} isLast />
          </div>
        </>
      )}

      {/* ── Recipe Card fullscreen ── */}
      {recipeCardOpen && (
        <div className="fixed inset-0 z-[200] flex flex-col bg-black">
          <div className="flex shrink-0 items-center justify-between px-4 py-3" style={{ background: 'linear-gradient(to right, #1a1000, #2d1f00)' }}>
            <div className="flex items-center gap-2">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
              <span className="text-sm font-bold text-amber-200">Crew Recipe Card · Malolo Sunset Cruise</span>
            </div>
            <button onClick={() => setRecipeCardOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto overflow-x-hidden">
            <img src="https://files.taskade.com/space-files/91c32efa-a22f-43c0-9934-4aeadca6d533/original/F883F52D-A950-4926-B5F2-29672369547B.png" alt="Malolo Sunset Crew Recipe Card" className="w-full h-auto block" style={{ touchAction: 'pan-y pinch-zoom' }} />
          </div>
        </div>
      )}

      {/* ── Cocktail Menu fullscreen ── */}
      {cocktailMenuOpen && (
        <div className="fixed inset-0 z-[200] flex flex-col bg-black">
          <div className="flex shrink-0 items-center justify-between px-4 py-3" style={{ background: 'linear-gradient(to right, #1a0a00, #2d1000)' }}>
            <div className="flex items-center gap-2">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fb7185" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 22h8"/><path d="M12 11v11"/><path d="m19 3-7 8-7-8z"/></svg>
              <span className="text-sm font-bold text-rose-200">Malolo Sunset Cocktail Menu</span>
            </div>
            <button onClick={() => setCocktailMenuOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto overflow-x-hidden">
            <img src="https://files.taskade.com/space-files/f859a2c3-b5cb-47b7-bf41-0d3d80bb4859/original/37E9C565-FD34-43EF-AC76-F1DB0539F378.png" alt="Malolo Sunset Cocktail Menu" className="w-full h-auto block" style={{ touchAction: 'pan-y pinch-zoom' }} />
          </div>
        </div>
      )}

      {/* ── Menu QR modal ── */}
      {menuQr && <MenuQrOverlay label={menuQr.label} url={menuQr.url} onClose={() => setMenuQr(null)} />}

      {/* ── SLIDE-OUT NAVIGATION DRAWER ── */}
      {navOpen && (
        <div className="fixed inset-0 z-[9950]" style={{ pointerEvents: 'auto' }}>
          {/* Darkened backdrop — right side */}
          <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px] transition-opacity duration-300" onClick={() => setNavOpen(false)} />
          {/* Drawer panel */}
          <nav
            className="absolute inset-y-0 left-0 z-[1] flex flex-col overflow-hidden bg-card shadow-2xl shadow-black/60"
            style={{
              width: '82vw',
              maxWidth: 360,
              borderRight: '1px solid var(--border)',
              animation: 'slideInLeft 0.28s cubic-bezier(0.32,0.72,0,1)',
            }}
          >
            {/* Drawer header — logo + close */}
            <div className="flex shrink-0 items-center justify-between border-b border-border px-5" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)', paddingBottom: 16 }}>
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg shadow" style={{ border: `1.5px solid ${A}50` }}>
                  <img src={FROGO_IMG} alt="Frogo" className="h-full w-full object-contain" />
                </div>
                <div className="flex flex-col">
                  <span className="text-sm font-extrabold uppercase tracking-[0.22em]" style={{ color: A }}>Frogo<span className="text-[9px] align-super text-muted-foreground">OS</span></span>
                </div>
              </div>
              <button
                onClick={() => setNavOpen(false)}
                aria-label="Close navigation drawer"
                className="flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/30 px-2.5 text-[14px] font-bold text-foreground transition-colors active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-muted-foreground" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                Close
              </button>
            </div>

            {/* Scrollable menu */}
            <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-3" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 20px), 20px)' }}>
              {/* ── Primary Navigation ── */}
              <p className="mb-1.5 px-2 text-[9px] font-bold uppercase tracking-[0.2em] text-muted-foreground/40">Navigation</p>
              {([
                { id: 'home'       as DashboardTab, label: 'Home',       icon: ni('home', activeTab === 'home') },
                { id: 'crew'       as DashboardTab, label: 'Crew',       icon: ni('crew', activeTab === 'crew') },
              ]).map(({ id, label, icon }) => {
                const act = activeTab === id;
                return (
                  <button
                    key={id}
                    onClick={() => { onTabChange(id); setNavOpen(false); }}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-all mb-0.5 ${act ? 'bg-primary/10' : 'active:bg-muted/40'}`}
                  >
                    <span className={act ? 'text-primary' : 'text-muted-foreground/60'}>{icon}</span>
                    <span className={`text-[14px] font-semibold ${act ? 'text-primary' : 'text-foreground'}`}>{label}</span>
                    {act && <span className="ml-auto h-1.5 w-1.5 rounded-full" style={{ background: A }} />}
                  </button>
                );
              })}

              {/* ── Quick Access ── */}
              <div className="my-3 h-px bg-border" />
              <p className="mb-1.5 px-2 text-[9px] font-bold uppercase tracking-[0.2em] text-muted-foreground/40">Quick Access</p>
              {([
                { label: 'Boat Logs', color: '#38bdf8', action: () => { setVesselSheet('boatlogs'); setNavOpen(false); }, iconPath: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8' },
                { label: 'Documents', color: '#38bdf8', action: () => { setDocInitialCategory(undefined); setShowDocs(true); setNavOpen(false); }, iconPath: 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z' },
                { label: 'Training', color: '#f472b6', action: () => { onTabChange('crew'); setNavOpen(false); }, iconPath: 'M22 10v6M2 10l10-5 10 5-10 5z M6 12v5c3 3 10 3 12 0v-5' },
                { label: 'Inventory', color: '#fbbf24', action: () => { setShowInventory(true); setNavOpen(false); }, iconPath: 'M16.5 9.4l-9-5.19M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z M3.27 6.96L12 12.01l8.73-5.05M12 22.08V12' },
                { label: 'Crew Resources', color: '#06b6d4', action: () => { onTabChange('more'); setNavOpen(false); }, iconPath: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' },
                { label: 'Boat Log Library', color: '#D4A855', action: () => { onQuickAction?.('boat-log-library'); setNavOpen(false); }, iconPath: 'M12 2L2 7l10 5 10-5-10-5z M2 17l10 5 10-5 M2 12l10 5 10-5' },
                { label: 'Incident Reports', color: '#f87171', action: () => { onQuickAction?.('incident-reports'); setNavOpen(false); }, iconPath: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M16 13H8 M16 17H8 M10 9H9H8' },
                { label: 'Manifest Library', color: '#38bdf8', action: () => { onQuickAction?.('manifest-library'); setNavOpen(false); }, iconPath: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20 M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z' },
              ]).map(({ label, color, action, iconPath }) => (
                <button
                  key={label}
                  onClick={action}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-all mb-0.5 active:bg-muted/40"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: color + '12' }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={iconPath}/></svg>
                  </span>
                  <span className="text-[14px] font-semibold text-foreground">{label}</span>
                </button>
              ))}

              {/* ── Tools ── */}
              <div className="my-3 h-px bg-border" />
              <p className="mb-1.5 px-2 text-[9px] font-bold uppercase tracking-[0.2em] text-muted-foreground/40">Tools</p>
              <button
                onClick={() => { onTabChange('more'); setNavOpen(false); }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-all mb-0.5 active:bg-muted/40"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted/40">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-muted-foreground" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                </span>
                <span className="text-[14px] font-semibold text-foreground">Settings</span>
              </button>

            </div>
          </nav>
        </div>
      )}

      {/* HEADER */}
      <header className="relative px-5 pb-5" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)', background: `linear-gradient(to bottom, transparent 65%, #faf5eb 100%), linear-gradient(rgba(0,0,0,0.3), rgba(0,0,0,0.3)), url(${hero}) center/cover no-repeat` }}>
        <div className="absolute flex flex-col items-end gap-1.5" style={{ top: 'max(env(safe-area-inset-top, 0px), 14px)', right: 'max(env(safe-area-inset-right, 20px), 20px)' }}>
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 shrink-0 overflow-hidden rounded-lg shadow" style={{ border: `1.5px solid ${A}50` }}>
              <img src={FROGO_IMG} alt="Frogo" className="h-full w-full object-contain" />
            </div>
            <div className="flex flex-col">
              <span className="text-xs font-extrabold uppercase tracking-[0.22em]" style={{ color: A }}>Frogo<span className="text-[9px] align-super text-muted-foreground">OS</span></span>
            </div>
          </div>
          {w && (
            <button
              onClick={() => setWeatherOpen(true)}
              className="shrink-0 rounded-2xl border border-white/20 bg-white/10 backdrop-blur-sm px-3 py-1.5 text-right transition-all duration-150 active:scale-95 hover:border-cyan-500/40 hover:shadow-[0_0_12px_rgba(34,211,238,0.25)]"
            >
              <div className="flex items-center justify-end gap-1.5"><span className="text-base">{w.ico}</span><span className="text-sm font-bold text-white">{w.temp}°F</span></div>
              <p className="mt-0.5 text-[9px] text-white/80 leading-none">{w.cond}</p>
              <div className="mt-0.5 flex items-center justify-end gap-1 text-[9px] text-white/70 leading-none">
                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="-mt-px"><path d="M9.59 4.59A2 2 0 1 1 11 8H2m10.59 11.41A2 2 0 1 0 14 16H2m15.73-8.27A2.5 2.5 0 1 1 19.5 12H2"/></svg>
                <span>{w.wind} mph</span>
              </div>
            </button>
          )}
        </div>
        {isMainPage && <button
          onClick={() => setNavOpen(true)}
          aria-label="Open navigation drawer"
          className="relative z-[9940] mt-4 flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-white/20 bg-white/10 backdrop-blur-sm transition-colors active:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-white" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
        </button>}
        <div className="mt-5 flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] font-bold leading-tight text-foreground">{g}, {firstName}</h1>
            <p className="mt-1 text-[13px] text-muted-foreground">Here&rsquo;s what&rsquo;s happening today.</p>
          </div>
        </div>
      </header>

      {/* SCROLLABLE CONTENT */}
      <div
        className="flex-1 space-y-5 overflow-y-auto px-5 pb-44"
        style={{
          background: 'linear-gradient(180deg, #faf5eb 0%, #fdf0e4 40%, #e2f2f6 100%)',
          '--foreground': '210 55% 16%',
          '--muted-foreground': '210 20% 42%',
          '--card': '0 0% 100%',
          '--card-foreground': '210 55% 16%',
          '--border': '200 35% 90%',
          '--muted': '200 30% 95%',
          '--input': '200 35% 90%',
          '--secondary': '200 30% 95%',
          '--secondary-foreground': '210 55% 16%',
        } as React.CSSProperties}
      >
        <section className="grid grid-cols-2 gap-3" aria-label="Welcome actions">
          <button
            type="button"
            onClick={onAskFrogo}
            className="flex min-h-24 flex-col items-start justify-between rounded-2xl border bg-card p-4 text-left shadow-sm transition-transform active:scale-[0.98]"
            style={{ borderColor: `${A}35`, boxShadow: `0 8px 20px ${A}10` }}
          >
            <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border-2" style={{ borderColor: `${A}45`, background: `${A}08` }}>
              <img src={FROGO_IMG} alt="Frogo" className="h-full w-full object-contain" />
            </span>
            <span>
              <span className="block text-[14px] font-bold" style={{ color: A }}>Ask Frogo</span>
              <span className="mt-0.5 block text-[10px] text-muted-foreground">Your AI assistant</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setShowCapture(true)}
            className="flex min-h-24 flex-col items-start justify-between rounded-2xl border bg-card p-4 text-left shadow-sm transition-transform active:scale-[0.98]"
            style={{ borderColor: `${A}35`, boxShadow: `0 8px 20px ${A}10` }}
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: `${A}14` }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={A} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
            </span>
            <span>
              <span className="block text-[14px] font-bold text-foreground">Camera capture</span>
              <span className="mt-0.5 block text-[10px] text-muted-foreground">Capture and file</span>
            </span>
          </button>
        </section>

        {/* QUICK ACTIONS — promoted to top, same row height as overview cards */}
        <QuickActionsGrid tiles={qaTiles} />

        {/* LOG & REPORT CARDS — Captain's Log, Commission Reports, Maintenance Logs */}
        <section className="-mt-2.5 space-y-2.5" aria-label="Logs and reports">
          <button
            type="button"
            onClick={() => { onQuickAction?.('manifest-checkin'); setNavOpen(false); }}
            className="mb-0.5 flex min-h-[68px] w-full items-center gap-3 rounded-[18px] border border-[#5eab00] bg-[#b7ff25] px-4 py-3.5 text-left shadow-[0_2px_12px_rgba(92,171,0,0.3)] transition-transform duration-200 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#174000] focus-visible:ring-offset-2"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#174000]/10">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#174000" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 11l3 3L22 4 M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
            </span>
            <span className="min-w-0 flex-1 text-[15px] font-bold leading-snug text-[#102700]">Manifest Check in/ Onboard Guest Tabs</span>
            <ChevronRight size={18} strokeWidth={2} className="shrink-0 text-[#174000]" aria-hidden="true" />
          </button>
          <MaritimeActionCard
            layout="row"
            icon={<BookOpen size={20} strokeWidth={1.7} color={MARITIME_NAVY} />}
            title="Captain's Log"
            description="Complete today's vessel log"
            onClick={() => { setShowCaptainPicker(true); }}
          />
          <div className="grid grid-cols-2 gap-2.5">
            <MaritimeActionCard
              layout="stack"
              icon={<ClipboardList size={18} strokeWidth={1.7} color={MARITIME_NAVY} />}
              title="Commission Reports"
              description="Record crew commissions"
              onClick={() => setShowNativeCommission(true)}
            />
            <MaritimeActionCard
              layout="stack"
              icon={<Wrench size={18} strokeWidth={1.7} color={MARITIME_NAVY} />}
              title="Maintenance Logs"
              description="View and manage fleet maintenance"
              onClick={() => qa('maintenance')}
            />
          </div>
        </section>

        {/* TODAY'S SCHEDULE — Homebase Synced */}
        <section>
          {/* Header with sync status */}
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-bold text-foreground">Today&rsquo;s Schedule</h2>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">{todayShifts.length}</span>
            </div>
            <button onClick={() => qa('crew')} className="text-[11px] font-semibold" style={{ color: A }}>View Calendar</button>
          </div>

          {/* Sync status bar */}
          <div className="mb-3 flex items-center justify-between rounded-xl border border-border bg-card/60 px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0 flex-1 mr-2">
              <div className={`h-2 w-2 shrink-0 rounded-full ${isSyncing ? 'animate-pulse' : ''}`} style={{ background: isSyncing ? '#f59e0b' : hasSyncError || hasParseWarning ? '#ef4444' : '#22c55e', boxShadow: `0 0 6px ${isSyncing ? '#f59e0b60' : hasSyncError || hasParseWarning ? '#ef444460' : '#22c55e60'}` }} />
              <div className="min-w-0">
                <span className={`text-[11px] truncate block ${hasSyncError || hasParseWarning ? 'text-red-400' : 'text-muted-foreground'}`}>
                  {isSyncing ? 'Syncing Homebase…' : hasSyncError ? syncError : hasParseWarning ? syncError : lastSyncLabel}
                </span>
                {hasSyncError && lastSyncTime && (
                  <span className="text-[9px] text-muted-foreground/60">Displaying {scheduleDateLabel} from the last successful sync at {new Date(lastSyncTime).toLocaleTimeString('en-US', { timeZone: 'Pacific/Honolulu', hour: 'numeric', minute: '2-digit' })} HST. Retry when Homebase is available.</span>
                )}
                {syncDetailLabel && !isSyncing && (
                  <span className="text-[9px] text-muted-foreground/50">{syncDetailLabel}</span>
                )}
              </div>
            </div>
            <button
              onClick={() => runSync({ force: true })}
              disabled={isSyncing}
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider transition-all active:scale-95 disabled:opacity-40"
              style={{ color: A, background: `${A}10`, border: `1px solid ${A}25` }}
            >
              <svg className={isSyncing ? 'animate-spin' : ''} width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <polyline points="23 4 23 10 17 10"/><path d="M20.49 15A9 9 0 1 1 5.64 5.64L1 10"/>
              </svg>
              Sync
            </button>
          </div>

          {/* Quick stats row */}
          {todayShifts.length > 0 && (
            <div className="mb-3 grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-border bg-card/60 px-3 py-2 text-center">
                <p className="text-base font-bold text-foreground">{todayShifts.length}</p>
                <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">Total</p>
              </div>
              <div className="rounded-xl border border-border bg-card/60 px-3 py-2 text-center">
                <p className="text-base font-bold" style={{ color: A }}>{activeShiftCount}</p>
                <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">Active</p>
              </div>
              <div className="rounded-xl border border-border bg-card/60 px-3 py-2 text-center">
                <p className="text-base font-bold" style={{ color: openShiftCount > 0 ? '#ef4444' : '#22c55e' }}>{openShiftCount}</p>
                <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">Open</p>
              </div>
            </div>
          )}

          {/* Open shift alert banner */}
          {openShiftCount > 0 && (
            <div className="mb-3 flex items-center gap-2.5 rounded-xl px-3.5 py-2.5" style={{ background: '#ef444412', border: '1px solid #ef444425' }}>
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg" style={{ background: '#ef444420' }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                  <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-bold" style={{ color: '#ef4444' }}>{openShiftCount} open shift{openShiftCount > 1 ? 's' : ''} need{openShiftCount === 1 ? 's' : ''} coverage</p>
                <p className="text-[10px] text-muted-foreground mt-0.5">Review in Homebase to assign crew</p>
              </div>
            </div>
          )}

          {/* Boat-grouped shift cards */}
          {todayShifts.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card overflow-hidden">
              {hasParseWarning ? (
                /* Parse failure — raw data received but 0 shifts parsed */
                <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#ef4444" className="mb-3" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                    <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
                  </svg>
                  <p className="text-[13px] font-semibold text-red-400">Shift parsing failed</p>
                  <p className="text-[11px] text-muted-foreground/60 mt-1">
                    {syncDetail ? `${syncDetail.rawCount} raw shifts received but none could be parsed` : 'Check browser console for details'}
                  </p>
                  <p className="text-[10px] text-muted-foreground/40 mt-1 max-w-xs">
                    Open DevTools (F12) → Console to see [Homebase] logs
                  </p>
                  <button onClick={() => runSync({ force: true })} className="mt-3 rounded-lg px-4 py-1.5 text-[11px] font-bold transition-all active:scale-95" style={{ color: A, background: `${A}12`, border: `1px solid ${A}25` }}>
                    Retry Sync
                  </button>
                </div>
              ) : (
                /* Genuinely empty schedule */
                <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-muted-foreground/30 mb-3" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
                  </svg>
                  <p className="text-[13px] font-semibold text-muted-foreground">No shifts scheduled today</p>
                  <p className="text-[11px] text-muted-foreground/60 mt-1">Homebase syncs automatically · check back later</p>
                  <button onClick={() => runSync({ force: true })} className="mt-3 rounded-lg px-4 py-1.5 text-[11px] font-bold transition-all active:scale-95" style={{ color: A, background: `${A}12`, border: `1px solid ${A}25` }}>
                    Sync Now
                  </button>
                </div>
              )}
            </div>
          ) : (
            (() => {
              const vesselOrder = ['Calypso', 'Malolo', 'Quicksilver'];
              const VESSEL_COLORS: Record<string, string> = { Calypso: '#38bdf8', Malolo: '#fb923c', Quicksilver: '#a78bfa' };
              const grouped: Record<string, typeof todayShifts> = {};
              for (const v of vesselOrder) grouped[v] = todayShifts.filter(s => s.vessel === v);
              const unassigned = todayShifts.filter(s => !vesselOrder.includes(s.vessel));
              const isCaptain = (s: typeof todayShifts[0]) => /\bcaptain\b/i.test(s.role.toLowerCase());

              return (
                <div className="space-y-3">
                  <CalypsoCard shifts={grouped['Calypso']} />
                  <section className="overflow-hidden rounded-2xl border border-violet-300/30 bg-[#25133f] shadow-sm">
                    {(() => {
                      const todayMusician = musicianArtistSwaps[currentMusicianDay] || musicianSchedule[currentMusicianDay] || 'No musician listed';
                      return <>
                        <button type="button" onClick={() => setMusicianScheduleOpen((open) => !open)} aria-expanded={musicianScheduleOpen} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-violet-400/10">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-400/15 text-lg text-violet-100">♫</span>
                          <div className="min-w-0 flex-1">
                            <h3 className="text-[13px] font-bold text-violet-50">Dinner Cruise Musician</h3>
                            <p className="truncate text-[11px] text-violet-200/80">Today: {todayMusician}</p>
                          </div>
                          <span className="text-lg font-bold text-violet-100" aria-hidden="true">{musicianScheduleOpen ? '⌃' : '⌄'}</span>
                        </button>
                        {musicianScheduleOpen && (
                          <div className="border-t border-violet-300/20">
                            <p className="px-4 pt-3 text-[10px] text-violet-200/70">Calypso daily musician, used by Captain’s Log autofill</p>
                            <div className="mt-3 grid grid-cols-1 divide-y divide-violet-300/15 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                              {MUSICIAN_DAYS.map((day) => {
                                const isCurrentDay = day === currentMusicianDay;
                                const scheduledMusician = musicianSchedule[day];
                                const selectedArtist = musicianArtistSwaps[day] || '';
                                const isSwapOpen = artistSwapDay === day;
                                const hasRoster = musicianRoster.length > 1;
                                return <div key={day} className={isCurrentDay ? 'bg-violet-400/20 px-4 py-3' : 'px-4 py-3'}>
                                  <div className="flex items-center gap-3">
                                    <span className={isCurrentDay ? 'w-24 text-[11px] font-bold uppercase tracking-wide text-white' : 'w-24 text-[11px] font-bold uppercase tracking-wide text-violet-200/75'}>{day}{isCurrentDay ? ' · Today' : ''}</span>
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate text-sm font-semibold text-white">{selectedArtist || scheduledMusician || 'No musician listed'}</p>
                                      {selectedArtist && <p className="truncate text-[10px] text-violet-200/75">Regular: {scheduledMusician}</p>}
                                    </div>
                                    <button type="button" onClick={() => setArtistSwapDay(isSwapOpen ? null : day)} disabled={!hasRoster} className="min-h-10 shrink-0 rounded-lg border border-violet-200/30 bg-violet-100/10 px-3 text-[10px] font-bold uppercase tracking-wide text-violet-50 transition-colors hover:bg-violet-100/20 disabled:cursor-not-allowed disabled:opacity-40">
                                      Artist Swap
                                    </button>
                                  </div>
                                  {isSwapOpen && (
                                    <div className="mt-2 flex items-center gap-2 pl-[6.75rem]">
                                      <label className="sr-only" htmlFor={`artist-swap-${day}`}>Select artist swap for {day}</label>
                                      <select id={`artist-swap-${day}`} value={selectedArtist} onChange={(event) => { setMusicianArtistSwap(day, event.target.value); setArtistSwapDay(null); }} className="min-h-10 min-w-0 flex-1 rounded-lg border border-violet-200/30 bg-white px-3 text-sm font-medium text-slate-900 focus:border-violet-400 focus:outline-none">
                                        <option value="">Use regular artist{scheduledMusician ? `: ${scheduledMusician}` : ''}</option>
                                        {musicianRoster.filter((name) => name !== scheduledMusician).map((name) => <option key={name} value={name}>{name}</option>)}
                                      </select>
                                    </div>
                                  )}
                                </div>;
                              })}
                            </div>
                          </div>
                        )}
                      </>;
                    })()}
                  </section>
                  <MaloloCard shifts={grouped['Malolo']} />
                  <QuicksilverCard shifts={grouped['Quicksilver']} />
                  {unassigned.length > 0 && (
                    <BoatCard vessel="Unassigned" color="#64748b" shifts={unassigned} isCaptain={isCaptain} />
                  )}
                </div>
              );
            })()
          )}

          {/* Action buttons */}
          <div className="mt-3 grid grid-cols-3 gap-2">
            <button
              onClick={() => {
                window.location.href = 'joinhomebase://';
                setTimeout(() => { window.open('https://app.joinhomebase.com', '_blank'); }, 1500);
              }}
              className="flex flex-col items-center gap-1.5 rounded-xl border border-border bg-card/60 px-2 py-3 transition-all active:scale-95"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-muted-foreground" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
              </svg>
              <span className="text-[10px] font-semibold text-muted-foreground">Open Homebase</span>
            </button>
            <button
              onClick={() => runSync({ force: true })}
              disabled={isSyncing}
              className="flex flex-col items-center gap-1.5 rounded-xl border border-border bg-card/60 px-2 py-3 transition-all active:scale-95 disabled:opacity-40"
            >
              <svg className={isSyncing ? 'animate-spin' : ''} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={A} strokeWidth="1.8" strokeLinecap="round">
                <polyline points="23 4 23 10 17 10"/><path d="M20.49 15A9 9 0 1 1 5.64 5.64L1 10"/>
              </svg>
              <span className="text-[10px] font-semibold" style={{ color: A }}>{isSyncing ? 'Syncing…' : 'Sync Now'}</span>
            </button>
            <button
              onClick={() => qa('crew')}
              className="flex flex-col items-center gap-1.5 rounded-xl border border-border bg-card/60 px-2 py-3 transition-all active:scale-95"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-muted-foreground" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
              </svg>
              <span className="text-[10px] font-semibold text-muted-foreground">Full Calendar</span>
            </button>
          </div>
        </section>

        {/* SOCIALS — vessel picker with QR share */}
        <SocialsSection />
      </div>

      {/* WEATHER PANEL — opened by tapping the weather icon */}
      {weatherOpen && (
        <>
          <style>{`
            @keyframes weather-rain { 0% { transform: translateY(-10%); opacity:0.6; } 100% { transform: translateY(110%); opacity:0; } }
            @keyframes weather-lightning { 0%,90%,92%,98% { opacity:0; } 91%,93% { opacity:0.12; } }
            @keyframes weather-sun-pulse { 0%,100% { opacity:0.25; } 50% { opacity:0.45; } }
          `}</style>
          <div className="fixed inset-0 z-[9900]" onClick={() => setWeatherOpen(false)} />
          <div
            className="fixed inset-x-4 z-[9905] overflow-hidden rounded-2xl shadow-2xl"
            style={{
              bottom: 'calc(env(safe-area-inset-bottom,0px) + 84px)',
              background: w ? weatherScene(w.code).bg : 'linear-gradient(170deg, #0ea5e9 0%, #0369a1 40%, #0c4a6e 75%, #0f172a 100%)',
              border: w ? weatherScene(w.code).border : '1.5px solid rgba(34,211,238,0.35)',
              boxShadow: '0 8px 40px rgba(0,0,0,0.6)',
            }}
          >
            {/* Weather scene overlays */}
            {w && weatherScene(w.code).rain && (
              <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
                {Array.from({ length: 28 }).map((_, i) => (
                  <div key={i} className="absolute w-px bg-emerald-300/25"
                    style={{
                      left: `${(i * 37 + 13) % 100}%`,
                      height: `${8 + (i % 12) * 1.5}px`,
                      animation: `weather-rain ${0.5 + (i % 7) * 0.1}s linear infinite`,
                      animationDelay: `${(i * 0.17) % 1.2}s`,
                    }}
                  />
                ))}
              </div>
            )}
            {w && weatherScene(w.code).lightning && (
              <div className="pointer-events-none absolute inset-0 bg-purple-300"
                style={{ animation: 'weather-lightning 4s ease infinite' }} aria-hidden />
            )}
            {w && w.code === 0 && (
              <div className="pointer-events-none absolute right-3 top-3 h-20 w-20 rounded-full bg-yellow-300/20 blur-xl"
                style={{ animation: 'weather-sun-pulse 3s ease-in-out infinite' }} aria-hidden />
            )}
            {/* Dark scrim to keep text legible */}
            <div className="pointer-events-none absolute inset-0 z-0 bg-gradient-to-b from-black/45 via-black/10 to-black/45" aria-hidden />

            {/* Header with live weather */}
            <div className="relative z-10 flex items-center justify-between border-b border-emerald-800/40 px-4 py-3.5">
              <div className="flex items-center gap-3">
                <span className="text-sm font-bold uppercase tracking-widest text-emerald-300" style={{ fontFamily: 'Fredoka One, sans-serif' }}>
                  Weather &amp; Conditions
                </span>
                {w && (
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                    {w.ico} {w.temp}°F &middot; {w.wind} mph
                  </span>
                )}
              </div>
              <button onClick={() => setWeatherOpen(false)} className="text-emerald-500 hover:text-white transition-colors p-1">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>

            {/* Live Wind */}
            {w && (
              <div className="relative z-10 flex items-center gap-4 border-b border-emerald-900/30 px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9.59 4.59A2 2 0 1 1 11 8H2m10.59 11.41A2 2 0 1 0 14 16H2m15.73-8.27A2.5 2.5 0 1 1 19.5 12H2"/>
                  </svg>
                  <span className="text-lg font-bold text-emerald-100">{w.wind} <span className="text-[11px] font-normal text-emerald-400/60">mph</span></span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-300/80">
                  <svg
                    width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                    style={{ transform: `rotate(${w.windDir}deg)`, transition: 'transform 0.3s ease' }}
                  >
                    <line x1="12" y1="2" x2="12" y2="22"/><polyline points="17 7 12 2 7 7"/>
                  </svg>
                  <span className="font-semibold">{windDirLabel(w.windDir)}</span>
                  <span className="text-emerald-400/40">{w.windDir}°</span>
                  <span className="text-emerald-400/40 ml-0.5">Maalaea</span>
                </div>
              </div>
            )}

            {/* Predictwind */}
            <a
              href="predictwind://"
              onClick={(e) => {
                e.preventDefault();
                setWeatherOpen(false);
                window.location.href = 'predictwind://';
                setTimeout(() => { window.open('https://www.predictwind.com', '_blank'); }, 1500);
              }}
              className="relative z-10 flex w-full items-center gap-3 px-5 py-4 text-base font-semibold text-emerald-200 transition-colors hover:bg-emerald-800/30 hover:text-white border-b border-emerald-900/30"
              style={{ fontFamily: 'Fredoka One, sans-serif' }}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9.59 4.59A2 2 0 1 1 11 8H2m10.59 11.41A2 2 0 1 0 14 16H2m15.73-8.27A2.5 2.5 0 1 1 19.5 12H2"/>
                </svg>
              </span>
              <div className="flex flex-col text-left">
                <span>Predictwind</span>
                <span className="text-[11px] text-emerald-400/60 font-normal">Wind &amp; wave forecast</span>
              </div>
              <svg className="ml-auto opacity-40" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
              </svg>
            </a>

            {/* Webcams - extend WEATHER_WEBCAMS to add another live view. */}
            {WEATHER_WEBCAMS.map((webcam) => (
              <a
                key={webcam.href}
                href={webcam.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setWeatherOpen(false)}
                className="relative z-10 flex w-full items-center gap-3 border-b border-emerald-900/30 px-5 py-4 text-base font-semibold text-emerald-200 transition-colors hover:bg-emerald-800/30 hover:text-white"
                style={{ fontFamily: 'Fredoka One, sans-serif' }}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
                  </svg>
                </span>
                <div className="flex flex-col text-left">
                  <span>{webcam.label}</span>
                  <span className="text-[11px] font-normal text-emerald-400/60">{webcam.description}</span>
                </div>
                <svg className="ml-auto opacity-40" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
                </svg>
              </a>
            ))}

            {/* Predict Current */}
            <a
              href="predictcurrent://"
              onClick={(e) => {
                e.preventDefault();
                setWeatherOpen(false);
                window.location.href = 'predictcurrent://';
                setTimeout(() => { window.open('https://oceanconnect.coops.nos.noaa.gov/tidesandcurrents/index.html', '_blank'); }, 1500);
              }}
              className="relative z-10 flex w-full items-center gap-3 px-5 py-4 text-base font-semibold text-emerald-200 transition-colors hover:bg-emerald-800/30 hover:text-white"
              style={{ fontFamily: 'Fredoka One, sans-serif' }}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 12h20M2 12c3.5-5 7-5 10 0s6.5 5 10 0M2 6c3.5 5 7 5 10 0s6.5-5 10 0M2 18c3.5-5 7-5 10 0s6.5 5 10 0"/>
                </svg>
              </span>
              <div className="flex flex-col text-left">
                <span>Predict Current</span>
                <span className="text-[11px] text-emerald-400/60 font-normal">Tides &amp; current forecast</span>
              </div>
              <svg className="ml-auto opacity-40" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
              </svg>
            </a>
          </div>
        </>
      )}

    </div>
  );
}

/* ── Parking Modal ── */
function ParkingModal({ onClose }: { onClose: () => void }) {
  const PARKING_QR_URL = 'https://files.taskade.com/space-files/927906b7-50db-47b0-b959-d6cdae46e549/original/Parking QR code.png';
  const PARKING_LINK = 'https://www.parkwhiz.com/instant-park/checkout/?beacon=STPXJ2X6H';
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => { try { await navigator.clipboard.writeText(PARKING_LINK); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch {} };

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm px-4" onClick={onClose}>
      <div className="relative w-full max-w-xs rounded-3xl border border-amber-500/30 bg-card p-6 shadow-2xl text-center" onClick={e => e.stopPropagation()}>
        <button onClick={onClose} aria-label="Close" className="absolute right-2 top-2 z-10 flex min-h-12 min-w-12 items-center justify-center rounded-xl bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
        <div className="flex items-center justify-center gap-2 mb-1">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#d97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 17V7h4a3 3 0 0 1 0 6H9"/></svg>
          <p className="text-xs font-bold uppercase tracking-widest text-amber-600 dark:text-amber-400">Scan QR Code</p>
        </div>
        <h2 className="mb-5 text-lg font-bold text-foreground">Parking Payment</h2>
        <div className="mx-auto mb-5 flex h-56 w-56 items-center justify-center rounded-2xl border border-amber-400/30 bg-white p-3">
          <img src={PARKING_QR_URL} alt="Parking payment QR code" className="h-full w-full rounded-lg object-contain" />
        </div>
        <a href={PARKING_LINK} target="_blank" rel="noopener noreferrer" className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-amber-600 to-yellow-500 py-2.5 text-sm font-semibold text-white shadow-lg transition-all duration-200 hover:shadow-xl active:scale-95 mb-3">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
          Pay for Parking
        </a>
        <button onClick={handleCopy} className="w-full rounded-xl border border-border bg-muted px-3 py-2 text-[11px] font-semibold text-muted-foreground hover:bg-accent transition-colors">
          {copied ? '✓ Link Copied' : 'Copy Payment Link'}
        </button>
      </div>
    </div>
  );
}

export default MobileDashboard;
