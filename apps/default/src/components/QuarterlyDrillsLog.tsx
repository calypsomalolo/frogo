import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { buildQuarterlyDrillRecordId, drillVerdicts, finalizeQuarterlyDrill, loadQuarterlyDrill, loadQuarterlyDrills, QUARTERS, quarterForDate, saveQuarterlyDrill, type QuarterlyDrillRecord, type Quarter } from '@/lib/quarterlyDrillsDB';
import { buildDocumentId, buildOfficialSafetyHtml, buildOfficialSafetyPdf, hstNowIso, type ComplianceLock } from '@/lib/complianceFinalization';
import { SafetyOfficialViewer } from '@/components/SafetyOfficialViewer';
import { SafetyVerdictButtons } from '@/components/safety/SafetyVerdictButtons';
import { verdictCell } from '@/components/safety/safetyVerdictHtml';

const DRILLS = [['Man Overboard / Snorkeler in Distress',['Crowd Control','MOB Key','AED / Oxygen Obtained','Ladder','Location Marked','Debris Field','Crew Kept Eye on Passenger','Designate Crew / Set Lookout','Safety Line Discussion','Approach Person From Behind','CPR','Back Down Boat','Windward Approach','Medical Professional Onboard']],['Fire on Board',['Location of Hydrants','Prepare to Abandon','Air Shutoff','Systems','Open a Hatch? Never?','Halogen','Fire Hose — How Does It Work?','Fuel Shut Off Valve','Location of Fire and Boat Placement','Maneuver Vessel']],['Abandon Ship',['EPIRB','Crowd Control','Donning Life Jackets','Deployment of Survival Craft','Static Release']]] as const;
type Signature = { crewMember:string; signature:string };
type Form = { vessel:string; date:string; captain:string; crew:string[]; period:Quarter; notes:Record<string,string>; checks:Record<string,boolean>; completed:'Complete'|'Incomplete'|''; confirmation:string; completionDate:string; additionalNotes:string; signatures?:Signature[] };
const today=()=>new Date().toISOString().slice(0,10); const key=(a:string,b:string)=>`${a}:${b}`; const signatureRows=(form:Form)=>form.signatures||Array.from({length:5},()=>({crewMember:'',signature:''})); const fresh=(vessel:string):Form=>({vessel,date:today(),captain:'',crew:['','','','',''],period:quarterForDate(today()),notes:{},checks:{},completed:'',confirmation:'',completionDate:today(),additionalNotes:'',signatures:Array.from({length:5},()=>({crewMember:'',signature:''}))});
const esc=(value:string)=>value.replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]||c));
function print(data:Form){const drills=DRILLS.map(([name,items])=>`<h2>${name}</h2><p>${esc(data.notes[name]||'No notes').replace(/\n/g,'<br>')}</p><ul style="list-style:none;padding:0">${items.map(item=>`<li style="display:flex;align-items:center;justify-content:space-between;gap:16px;padding:5px 0;border-bottom:1px solid #e2e8f0"><span>${esc(item)}</span>${verdictCell(data.checks[key(name,item)] ? 'Pass' : 'Fail')}</li>`).join('')}</ul>`).join('');const signatures=signatureRows(data).map(entry=>`<div class="signature"><span><b>Date:</b> ${esc(data.date)}</span><span><b>Crew member:</b> ${esc(entry.crewMember||'Not recorded')}</span><span><b>Signature:</b> ${esc(entry.signature||'____________________________')}</span></div>`).join('');return `<!doctype html><html><head><style>body{font-family:-apple-system,sans-serif;max-width:900px;margin:auto;padding:32px;color:#172033}h2{border-bottom:2px solid #7c3aed;padding-bottom:6px;margin-top:28px}.meta{background:#f5f3ff;padding:14px;display:flex;gap:20px;flex-wrap:wrap}li{padding:3px 0}.signature{display:grid;grid-template-columns:1fr 1.5fr 2fr;gap:16px;padding:12px 0;border-bottom:1px solid #e2e8f0}</style></head><body><h1>Quarterly Drills Log</h1><div class="meta"><b>Vessel: ${esc(data.vessel)}</b><b>Date: ${esc(data.date)}</b><b>Period: ${esc(data.period)}</b><b>Captain: ${esc(data.captain||'Not recorded')}</b></div><p><b>Crew:</b> ${esc(data.crew.filter(Boolean).join(', ')||'Not recorded')}</p>${drills}<h2>Completion</h2><p><b>Quarterly Drill Completed:</b> ${esc(data.completed||'Incomplete')}</p><p><b>Captain confirmation:</b> ${esc(data.confirmation||'Not recorded')}</p><p><b>Completion date:</b> ${esc(data.completionDate||'Not recorded')}</p><p>${esc(data.additionalNotes||'No additional notes').replace(/\n/g,'<br>')}</p><h2>Crew Signatures</h2>${signatures}</body></html>`}
/**
 * The read-only Pass / Fail answers of a finalized drill, from its own saved
 * checks, so the locked report keeps the solid green and red the crew saw.
 */
function LockedDrillResults({checks}:{checks:Record<string,boolean>}){
  return <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    <h2 className="mb-3 text-xl font-black">Drill Results</h2>
    <div className="grid gap-4 md:grid-cols-2">{DRILLS.map(([name,items])=><div key={name} className="rounded-2xl border border-slate-200 p-4"><h3 className="border-b border-slate-100 pb-2 text-lg font-black text-slate-800">{name}</h3>{items.map(item=>{const verdict=drillVerdicts(checks, checks)[key(name,item)]||'';return <div key={item} className="border-b border-slate-100 py-3 last:border-0"><p className="text-sm font-semibold text-slate-700">{item}</p><div className="mt-2"><SafetyVerdictButtons label={item} value={verdict} onChange={()=>undefined} readOnly /></div></div>})}</div>)}</div>
  </section>;
}

function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="block text-sm font-bold text-slate-700"><span className="mb-1 block">{label}</span>{children}</label>}; function Notes({value,onChange}:{value:string;onChange:(v:string)=>void}){return <textarea value={value} onChange={e=>onChange(e.target.value)} className="input min-h-32 w-full resize-y !bg-white !text-black"/>}

export function QuarterlyDrillsLog({vessel,recordId,onClose,onSaved}:{vessel:string;recordId?:string;onClose:()=>void;onSaved?:()=>void}){
  const [form,setForm]=useState<Form>(()=>fresh(vessel));
  const [status,setStatus]=useState('Ready to save');
  const [savedAt,setSavedAt]=useState('');
  const [,setVersion]=useState(0);
  const [finalStatus,setFinalStatus]=useState<'InProgress'|'Final'>('InProgress');
  const [confirming,setConfirming]=useState(false);
  const [finalizing,setFinalizing]=useState(false);
  const [committing,setCommitting]=useState(false);
  const busyRef = useRef(false);
  const committingRef = useRef(false);
  const versionRef = useRef(0);
  const writeTail = useRef<Promise<void>>(Promise.resolve());
  const prepared = useRef<Form | null>(null);
  const attempt = useRef<{ data: string; lock: ComplianceLock } | null>(null);
  const [finalDoc,setFinalDoc]=useState<{ html:string; pdfBase64:string; pdfMediaUrl?:string; documentId:string; fileNameBase:string; finalizedBy:string; finalizedAt:string }|null>(null);
  // Which items the inspector has answered, so an answered Fail shows red while
  // an unanswered item stays neutral. `checks` itself keeps its stored boolean.
  const [answered,setAnswered]=useState<Record<string,boolean>>({});
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const latest=useRef(form); latest.current=form;
  // Durable archive reference for this record, fetched off the cloud draft on
  // mount (survives reloads/navigation) so a retry reuses the already-uploaded
  // Media file instead of creating a duplicate.
  const loadedPending = useRef<{ url:string; fingerprint?:string }|null>(null);
  const pendingMediaUrl = useRef<{ key:string; url:string; fingerprint?:string }|null>(null);

  const auth = useAuth();
  const responsibleUser = useMemo(() => {
    let crew = '';
    try { const raw = sessionStorage.getItem('calypso-crew'); crew = raw ? (JSON.parse(raw) as { name?: string }).name ?? '' : ''; } catch { crew = ''; }
    return (auth.user?.profile?.name || crew || auth.user?.profile?.preferred_username || form.captain || 'Crew member').trim();
  }, [auth.user, form.captain]);

  useEffect(()=>{
    if(!recordId)return;
    loadQuarterlyDrill(recordId).then(r=>{
      if(!r)return;
      setSavedAt(r.savedAt); versionRef.current = r.version; setVersion(r.version); setFinalStatus(r.finalStatus);
      if (r.pendingPdfMediaUrl) loadedPending.current = { url: r.pendingPdfMediaUrl, fingerprint: r.pendingSnapshotFingerprint };
      if(r.formData){ try {
        const parsed = JSON.parse(r.formData) as Form & { lock?: ComplianceLock; addenda?: Array<{ authoredBy:string; note:string; dated:string }> };
        setForm({ ...parsed, signatures: signatureRows(parsed) });
        setAnswered(Object.fromEntries(Object.keys(parsed.checks ?? {}).map((k) => [k, true])));
        if (r.finalStatus === 'Final' && parsed.lock) { if (r.officialHtml) { setFinalDoc({ html: r.officialHtml, pdfBase64: '', pdfMediaUrl: parsed.lock.pdfMediaUrl, documentId: parsed.lock.documentId, fileNameBase: `${r.vessel}-Safety-Drill-${parsed.lock.documentId}`, finalizedBy: parsed.lock.finalizedBy, finalizedAt: parsed.lock.finalizedAt }); } else { void buildSnapshot(parsed, parsed.lock).then(snap => { if (snap) setFinalDoc(snap); else setStatus('Finalized document could not be rebuilt.'); }); } }
      } catch { setStatus('Saved record could not be read'); } }
    });
  },[recordId]);

  const buildSnapshot = useCallback(async (data: Form, lock: ComplianceLock) => {
    const content = {
      vessel: data.vessel,
      conductedDate: data.date,
      responsiblePerson: data.captain || lock.finalizedBy,
      crew: data.crew.filter(Boolean),
      sections: DRILLS.map(([name, items]) => ({ heading: name, rows: items.map(item => ({ label: item, value: data.checks[key(name, item)] ? 'Pass' : 'Fail' })) })),
      findings: DRILLS.flatMap(([name, items]) => items.filter(item => !data.checks[key(name, item)]).map(item => `${name}: ${item}`)),
      correctiveActions: [],
      notes: data.additionalNotes,
      signatures: signatureRows(data).filter(s => s.crewMember || s.signature),
      supportingDocs: undefined,
    };
    const meta = { documentTitle: 'Safety Drill', documentType: 'Safety Drill' as const, documentId: lock.documentId, finalizedAt: lock.finalizedAt, finalizedBy: lock.finalizedBy, migrationDate: lock.migrationDate };
    const html = buildOfficialSafetyHtml(content, meta);
    const pdfBase64 = await buildOfficialSafetyPdf(content, meta);
    const fileNameBase = `${data.vessel}-Safety-Drill-${lock.documentId}`;
    return { html, pdfBase64, documentId: lock.documentId, fileNameBase, finalizedBy: lock.finalizedBy, finalizedAt: lock.finalizedAt };
  }, []);

  const persistSnapshot = useCallback(async (data: Form) => {
    setStatus('Saving…');
    const id = recordId || buildQuarterlyDrillRecordId(data.vessel, data.date, data.period);
    const pendingEntry = pendingMediaUrl.current?.url ? pendingMediaUrl.current : loadedPending.current?.url ? loadedPending.current : null;
    const formData = pendingEntry
      ? JSON.stringify({ ...data, lock: { finalStatus: 'InProgress', pdfMediaUrl: pendingEntry.url, snapshotFingerprint: pendingEntry.fingerprint } })
      : JSON.stringify(data);
    const saved = await saveQuarterlyDrill({ recordId: id, vessel: data.vessel, date: data.date, captain: data.captain, period: data.period, completed: data.completed, formData, html: print(data), version: versionRef.current });
    versionRef.current = saved.version;
    setSavedAt(saved.savedAt); setVersion(saved.version);
    setStatus('Draft saved to cloud');
    return saved;
  }, [recordId]);

  const save = useCallback((data: Form) => {
    if (finalStatus === 'Final' || busyRef.current) return Promise.resolve();
    const queued = writeTail.current.then(async () => {
      if (busyRef.current) return;
      await persistSnapshot(data);
      onSaved?.();
    });
    writeTail.current = queued.catch(error => {
      setStatus(error instanceof Error ? `Save failed: ${error.message}` : 'Save failed. Try again.');
    });
    return writeTail.current;
  }, [finalStatus, onSaved, persistSnapshot]);

  const update = (fn: (value: Form) => Form) => {
    if (busyRef.current || finalStatus === 'Final') return;
    const next = fn(latest.current);
    latest.current = next;
    setForm(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; void save(next); }, 800);
  };

  const finishAndSave = useCallback(async () => {
    if (busyRef.current || finalStatus === 'Final') return;
    const data = latest.current;
    const missing: string[] = [];
    if (!data.captain.trim()) missing.push('Captain');
    if (data.completed !== 'Complete') missing.push('Drill completion');
    if (missing.length > 0) { setStatus(`Complete these before finalizing: ${missing.join(', ')}`); return; }
    // Flush the exact snapshot that will be signed, so the persisted draft and
    // version match what finalization locks, and no later autosave races it.
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    busyRef.current = true;
    setFinalizing(true);
    setStatus('Preparing to finalize…');
    try {
      await writeTail.current;
      await persistSnapshot(data);
      prepared.current = data;
      setStatus('Ready to finalize');
      setConfirming(true);
    } catch (error) {
      setStatus(error instanceof Error ? `Could not prepare to finalize: ${error.message}` : 'Could not prepare to finalize. Try again.');
      busyRef.current = false;
      prepared.current = null;
      setFinalizing(false);
    }
  }, [finalStatus, persistSnapshot]);

  const cancelFinalize = useCallback(() => {
    if (committingRef.current) return;
    busyRef.current = false;
    prepared.current = null;
    setConfirming(false);
    setFinalizing(false);
    setStatus('Draft saved. You can edit it or finalize again.');
  }, []);

  const confirmFinalize = useCallback(async () => {
    if (committingRef.current) return;
    if (!prepared.current) {
      setStatus('The draft is not ready to lock. Cancel and press Finish & Save again. Your entries are still here.');
      return;
    }
    busyRef.current = true;
    committingRef.current = true;
    setCommitting(true);
    setFinalizing(true);
    setStatus('Finalizing · preparing official document…');
    let completed = false;
    const data = prepared.current;
    const id = recordId || buildQuarterlyDrillRecordId(data.vessel, data.date, data.period);
    let currentVersion = versionRef.current;
    const documentId = buildDocumentId('drill', data.vessel, data.date, id);
    const dataKey = JSON.stringify(data);
    if (!attempt.current || attempt.current.data !== dataKey) {
      attempt.current = { data: dataKey, lock: { finalStatus: 'Final', documentId, finalizedAt: hstNowIso(), finalizedBy: responsibleUser } };
    }
    const lock = attempt.current.lock;
    const { finalizedAt, finalizedBy } = lock;
    try {
      // Incident-style: persist the official HTML snapshot, then lock Final.
      // PDF export is a separate document function and never a gate to Final.
      const snapshotHtml = buildOfficialSafetyHtml(
        {
          vessel: data.vessel,
          conductedDate: data.date,
          responsiblePerson: data.captain || lock.finalizedBy,
          crew: data.crew.filter(Boolean),
          sections: DRILLS.map(([name, items]) => ({ heading: name, rows: items.map(item => ({ label: item, value: data.checks[key(name, item)] ? 'Pass' : 'Fail' })) })),
          findings: DRILLS.flatMap(([name, items]) => items.filter(item => !data.checks[key(name, item)]).map(item => `${name}: ${item}`)),
          correctiveActions: [],
          notes: data.additionalNotes,
          signatures: signatureRows(data).filter(s => s.crewMember || s.signature),
          supportingDocs: undefined,
        },
        { documentTitle: 'Safety Drill', documentType: 'Safety Drill', documentId: lock.documentId, finalizedAt: lock.finalizedAt, finalizedBy: lock.finalizedBy, migrationDate: lock.migrationDate },
      );
      const finalized = await finalizeQuarterlyDrill({ recordId: id, vessel: data.vessel, date: data.date, captain: data.captain, version: currentVersion }, lock, JSON.stringify(data), snapshotHtml);
      completed = true;
      setConfirming(false);
      versionRef.current = finalized.version;
      setSavedAt(finalized.savedAt); setVersion(finalized.version); setFinalStatus('Final');
      setFinalDoc({ html: snapshotHtml, pdfBase64: '', documentId: lock.documentId, fileNameBase: `${data.vessel}-Safety-Drill-${lock.documentId}`, finalizedBy, finalizedAt });
      setStatus('Finalized · official document stored and locked');
      onSaved?.();
    } catch (error) {
      setStatus(error instanceof Error ? `Finalization failed: ${error.message}` : 'Finalization failed. Try again.');
    } finally {
      committingRef.current = false;
      busyRef.current = !completed;
      if (completed) prepared.current = null;
      setCommitting(false);
      setFinalizing(!completed);
    }
  }, [onSaved, recordId, responsibleUser]);

  const download=()=>{const url=URL.createObjectURL(new Blob([print(latest.current)],{type:'text/html'}));const a=document.createElement('a');a.href=url;a.download=`${form.vessel}-Quarterly-Drill-${form.period}-${form.date}.html`;a.click();URL.revokeObjectURL(url)};

  const addenda = useMemo<Array<{ authoredBy: string; note: string; dated: string }>>(() => { const parsed = form as Form & { addenda?: Array<{ authoredBy: string; note: string; dated: string }> }; return parsed.addenda ?? []; }, [form]);

  if (finalStatus === 'Final' && finalDoc) {
    return <SafetyOfficialViewer title="Safety Drill" documentId={finalDoc.documentId} html={finalDoc.html} pdfBase64={finalDoc.pdfBase64} pdfMediaUrl={finalDoc.pdfMediaUrl} fileNameBase={finalDoc.fileNameBase} addenda={addenda} results={<LockedDrillResults checks={form.checks} />} onBack={onClose} onExit={onClose} />;
  }
  if (finalStatus === 'Final' && !finalDoc) {
    return <div className="fixed inset-0 z-[11010] flex flex-col items-center justify-center bg-slate-100 text-slate-900"><p className="font-black">This record is locked.</p><p className="mt-2 text-sm text-slate-500">Rebuilding the official document…</p><button onClick={onClose} className="mt-4 min-h-11 rounded-xl border border-slate-300 bg-white px-4 font-bold">Back</button></div>;
  }

  return <div className="fixed inset-0 z-[11010] overflow-y-auto bg-slate-100 text-slate-900">
    <header className="sticky top-0 z-10 border-b bg-white px-4 py-3"><div className="mx-auto flex max-w-5xl items-center justify-between gap-2"><button onClick={onClose} className="min-h-11 px-3 font-bold">Back</button><div className="text-center"><h1 className="font-black">Quarterly Drills Log</h1><p className="text-xs text-slate-500">January · April · July · October · {status}{savedAt?` · ${new Date(savedAt).toLocaleString()}`:''}</p></div><div className="flex items-center gap-2"><button onClick={download} className="min-h-11 rounded-xl border px-3 font-bold">Export HTML</button><button onClick={()=>save(latest.current)} className="min-h-11 rounded-xl border px-3 font-bold">Save</button><button onClick={finishAndSave} disabled={finalizing} className="min-h-11 rounded-xl bg-slate-900 px-4 font-bold text-white">{finalizing?'Finalizing…':'Finish & Save'}</button></div></div></header>
    <main className="mx-auto max-w-5xl space-y-5 p-4 pb-16">
      <section className="grid gap-4 rounded-2xl border bg-white p-4 md:grid-cols-3">
        <Field label="Vessel"><div className="input bg-white text-black">{form.vessel}</div></Field>
        <Field label="Date"><input type="date" value={form.date} onChange={e=>update(x=>({...x,date:e.target.value,period:quarterForDate(e.target.value)}))} className="input !bg-white !text-black"/></Field>
        <Field label="Quarterly Drill Period"><select value={form.period} onChange={e=>update(x=>({...x,period:e.target.value as Quarter}))} className="input !bg-white !text-black">{QUARTERS.map(p=><option key={p}>{p}</option>)}</select></Field>
        <Field label="Captain"><input value={form.captain} onChange={e=>update(x=>({...x,captain:e.target.value}))} className="input !bg-white !text-black"/></Field>
        {form.crew.map((c,i)=><Field label={`Crew ${i+1}`} key={i}><input value={c} onChange={e=>update(x=>({...x,crew:x.crew.map((z,j)=>i===j?e.target.value:z)}))} className="input !bg-white !text-black"/></Field>)}
      </section>
      {DRILLS.map(([name,items])=><section key={name} className="rounded-2xl border bg-white p-4"><h2 className="text-xl font-black">{name}</h2><Notes value={form.notes[name]||''} onChange={v=>update(x=>({...x,notes:{...x.notes,[name]:v}}))}/><div className="mt-3 grid gap-2 md:grid-cols-2">{items.map(item=>{const verdict = drillVerdicts(form.checks, answered)[key(name,item)] || '';return <div key={item} className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-sm font-semibold text-slate-700">{item}</p><div className="mt-2"><SafetyVerdictButtons label={item} value={verdict} onChange={(next)=>{setAnswered(a=>({...a,[key(name,item)]:true}));update(x=>({...x,checks:{...x.checks,[key(name,item)]:next==='Pass'}}));}} /></div></div>})}</div></section>)}
      <section className="rounded-2xl border border-violet-200 bg-white p-4"><h2 className="text-xl font-black">Drill Completion</h2><div className="mt-3 grid grid-cols-2 gap-2">{(['Complete','Incomplete'] as const).map(v=><button key={v} onClick={()=>update(x=>({...x,completed:v}))} className="min-h-14 rounded-xl border font-black" style={{background:form.completed===v?(v==='Complete'?'#dcfce7':'#fee2e2'):'#f8fafc'}}>{v}</button>)}</div><div className="mt-4 grid gap-4 md:grid-cols-2"><Field label="Captain confirmation"><input value={form.confirmation} onChange={e=>update(x=>({...x,confirmation:e.target.value}))} className="input !bg-white !text-black"/></Field><Field label="Completion date"><input type="date" value={form.completionDate} onChange={e=>update(x=>({...x,completionDate:e.target.value}))} className="input !bg-white !text-black"/></Field></div><div className="mt-4"><Field label="Additional notes"><Notes value={form.additionalNotes} onChange={v=>update(x=>({...x,additionalNotes:v}))}/></Field></div></section>
      <section className="rounded-2xl border border-violet-200 bg-white p-4"><h2 className="text-xl font-black">Crew Signatures</h2><p className="mt-1 text-sm text-slate-500">Each crew member signs their name to acknowledge this drill.</p><div className="mt-4 space-y-3">{signatureRows(form).map((entry,index)=><div key={index} className="grid gap-3 rounded-xl border border-violet-100 bg-violet-50/40 p-3 md:grid-cols-[160px_1fr_1fr]"><div><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Date</p><p className="mt-1 font-semibold text-slate-800">{form.date}</p></div><Field label="Crew member"><input value={entry.crewMember} onChange={e=>update(x=>({...x,signatures:signatureRows(x).map((item,currentIndex)=>currentIndex===index?{...item,crewMember:e.target.value}:item)}))} className="input !bg-white !text-black"/></Field><Field label="Signature"><input value={entry.signature} onChange={e=>update(x=>({...x,signatures:signatureRows(x).map((item,currentIndex)=>currentIndex===index?{...item,signature:e.target.value}:item)}))} placeholder="Sign your name" className="input font-serif italic !bg-white !text-black"/></Field></div>)}</div></section>
    </main>
    {confirming && (
      <div className="fixed inset-0 z-[11020] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
          <h2 className="text-lg font-black text-slate-900">Finish &amp; finalize this drill?</h2>
          <p className="mt-3 text-sm text-slate-600">This will generate the official Kahikolu LTD document, assign a permanent document ID, and permanently lock this record as a completed company compliance document. It cannot be edited afterward. Corrections would require a dated, attributed addendum.</p>
          <p role="status" aria-live="polite" className="mt-3 break-words text-sm text-slate-900">{status}</p>
          <div className="mt-6 flex items-center justify-end gap-2">
            <button type="button" onClick={cancelFinalize} disabled={committing} className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 disabled:opacity-60">Cancel</button>
            <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); void confirmFinalize(); }} disabled={committing} aria-busy={committing} className="min-h-11 rounded-xl bg-slate-900 px-4 text-sm font-black text-white disabled:opacity-60">{committing ? 'Finalizing…' : status.startsWith('Finalization failed:') ? 'Retry Finalize & Lock' : 'Finalize & Lock'}</button>
          </div>
        </div>
      </div>
    )}
  </div>;
}

export function QuarterlyDrillsLibrary({vessel,onClose}:{vessel:string;onClose:()=>void}){
  const [records,setRecords]=useState<QuarterlyDrillRecord[]>([]);
  const [open,setOpen]=useState<string|undefined>();
  const reload=useCallback(()=>loadQuarterlyDrills(vessel).then(setRecords),[vessel]);
  useEffect(()=>{reload()},[reload]);
  if(open!==undefined)return <QuarterlyDrillsLog vessel={vessel} recordId={open||undefined} onClose={()=>setOpen(undefined)} onSaved={reload}/>;
  const year=new Date().getFullYear();
  const month=new Date().getMonth()+1;
  const status=(period:Quarter)=>{const done=records.some(r=>r.period===period&&r.finalStatus==='Final'&&r.date.startsWith(String(year)));if(done)return 'COMPLETE';const due={January:1,April:4,July:7,October:10}[period];return month>due?'OVERDUE':'DUE'};
  return <div className="fixed inset-0 z-[10810] flex flex-col bg-slate-100"><header className="flex items-center justify-between border-b bg-white p-3"><button onClick={onClose} className="min-h-11 font-bold">Back to Library</button><div className="text-center"><h1 className="font-black">Quarterly Drills</h1><p className="text-xs text-slate-500">{vessel} · {year}</p></div><button onClick={()=>setOpen('')} className="min-h-11 rounded-xl bg-violet-700 px-4 font-bold text-white">New Drill</button></header><main className="flex-1 overflow-y-auto p-4"><div className="mx-auto max-w-3xl space-y-3"><section className="rounded-2xl bg-white p-4"><h2 className="font-black">{vessel.toUpperCase()} — {year}</h2>{QUARTERS.map(p=>{const s=status(p);return <div key={p} className="mt-2 flex justify-between rounded-lg bg-slate-50 p-3 font-bold"><span>{p}</span><span className={s==='COMPLETE'?'text-emerald-700':s==='OVERDUE'?'text-red-700':'text-amber-700'}>{s}</span></div>})}</section>{records.map(r=><button key={r.recordId} onClick={()=>setOpen(r.recordId)} className="w-full rounded-2xl border bg-white p-4 text-left"><b>{r.period} Drill · {r.date}</b><p className="text-sm text-slate-500">{r.vessel} · {r.captain||'Captain'} · Saved {r.savedAt?new Date(r.savedAt).toLocaleString():'just now'}</p><span className={r.finalStatus==='Final'?'mt-2 inline-block rounded-full bg-slate-900 px-2 py-1 text-xs font-bold text-white':'mt-2 inline-block rounded-full bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-700'}>{r.finalStatus==='Final'?'🔒 Locked':'Open'}</span></button>)}</div></main></div>;
}
