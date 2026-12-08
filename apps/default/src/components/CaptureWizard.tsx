import { useState, useRef, useCallback } from 'react';
import { NavigationBar } from '@/components/NavigationBar';
import { confirmUnsavedChanges } from '@/components/UnsavedChangesGuard';
import {
  useCaptureStore,
  CAPTURE_CATEGORIES,
  catMeta,
  type CaptureCategory,
  type CapturedFile,
  type CaptureNotification,
  type ReviewStatus,
} from '@/stores/captureStore';

const A = '#00A8C6';
const FROGO_IMG =
  'https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg';

const VESSELS = ['Calypso', 'Malolo', 'Quicksilver'];
const DEPARTMENTS = [
  'Operations', 'Safety', 'Fleet', 'Crew', 'Engineering',
  'Hospitality', 'Guest Services', 'Admin', 'HR',
];
const STATUS_OPTIONS: { id: ReviewStatus; label: string; color: string }[] = [
  { id: 'pending',    label: 'Pending Review', color: '#fbbf24' },
  { id: 'approved',   label: 'Approved',       color: '#22c55e' },
  { id: 'needs-info', label: 'Needs More Info', color: '#fb923c' },
  { id: 'filed',      label: 'Filed',          color: '#38bdf8' },
  { id: 'archived',   label: 'Archived',       color: '#94a3b8' },
];

/* ── Frogo local analysis (keyword-based, no API needed) ── */
function frogoAnalyze(fileName: string, fileType: string): {
  category: CaptureCategory;
  title: string;
  notes: string;
  vessel: string;
  department: string;
  confidence: string;
  message: string;
} {
  const n = fileName.toLowerCase();
  const today = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  if (/commission|pay(roll|stub)|earnings/i.test(n))
    return { category: 'commission', title: `Commission Report — ${today}`, notes: 'Uploaded via Capture & File', vessel: '', department: 'Admin', confidence: 'high', message: 'I think this is a commission report. I\'ll file it under Commission Reports.' };
  if (/maintenance|repair|engine|oil|filter|pump|hull/i.test(n))
    return { category: 'maintenance', title: `Maintenance Record — ${today}`, notes: 'Service/repair documentation', vessel: 'Calypso', department: 'Engineering', confidence: 'high', message: 'This looks like a maintenance or repair record. I\'ll file it under Maintenance Logs.' };
  if (/log|daily.*report|voyage|trip|pax|passenger/i.test(n))
    return { category: 'boat-log', title: `Boat Log — ${today}`, notes: 'Daily vessel log entry', vessel: 'Calypso', department: 'Operations', confidence: 'high', message: 'This looks like a daily boat log. I\'ll file it under Boat Logs.' };
  if (/safety|fire|extinguish|life.*jacket|vest|flare|epirb|drill/i.test(n))
    return { category: 'safety', title: `Safety Record — ${today}`, notes: 'Safety equipment or drill documentation', vessel: '', department: 'Safety', confidence: 'high', message: 'This looks like a safety-related document. I\'ll file it under Safety Records.' };
  if (/training|cert|license|course|cpr|first.*aid/i.test(n))
    return { category: 'training', title: `Training Material — ${today}`, notes: 'Training or certification document', vessel: '', department: 'HR', confidence: 'medium', message: 'This appears to be a training or certification document. I\'ll put it in Training Materials.' };
  if (/equipment|anchor|winch|radar|radio|gps|nav/i.test(n))
    return { category: 'equipment', title: `Equipment Record — ${today}`, notes: 'Equipment documentation or photo', vessel: 'Calypso', department: 'Fleet', confidence: 'medium', message: 'This looks like equipment documentation. I\'ll file it under Equipment Records.' };
  if (/inventory|stock|supply|provision/i.test(n))
    return { category: 'inventory', title: `Inventory Item — ${today}`, notes: 'Inventory or supply record', vessel: '', department: 'Operations', confidence: 'medium', message: 'This looks like an inventory item. I\'ll file it under Inventory.' };
  if (/receipt|invoice|purchase|procurement|expense/i.test(n))
    return { category: 'procurement', title: `Receipt — ${today}`, notes: 'Procurement or expense record', vessel: '', department: 'Admin', confidence: 'medium', message: 'This looks like a receipt or invoice. I\'ll file it under Procurement.' };
  if (/crew|employee|hire|onboard|hr/i.test(n))
    return { category: 'hr', title: `HR Document — ${today}`, notes: 'Employee or crew document', vessel: '', department: 'HR', confidence: 'medium', message: 'This appears to be an HR or crew document. I\'ll file it under HR.' };
  if (/guest|waiver|feedback|review|complaint/i.test(n))
    return { category: 'guest-services', title: `Guest Document — ${today}`, notes: 'Guest-related documentation', vessel: '', department: 'Guest Services', confidence: 'medium', message: 'This looks like a guest-related document. I\'ll file it under Guest Services.' };
  if (/cocktail|recipe|menu|bar|food|drink/i.test(n))
    return { category: 'hospitality', title: `Hospitality Document — ${today}`, notes: 'Menu, recipe, or hospitality document', vessel: '', department: 'Hospitality', confidence: 'medium', message: 'This appears to be a hospitality document — maybe a menu or recipe. I\'ll put it in Hospitality.' };
  if (/boat|vessel|fleet|coi|inspection/i.test(n))
    return { category: 'fleet', title: `Fleet Record — ${today}`, notes: 'Fleet or vessel documentation', vessel: '', department: 'Fleet', confidence: 'medium', message: 'This looks like a fleet or vessel record. I\'ll file it under Fleet Records.' };

  // Photos get analyzed by extension/type
  const isPhoto = /\.(jpg|jpeg|png|heic|heif|webp)$/i.test(n) || fileType.startsWith('image/');
  if (isPhoto)
    return { category: 'documents', title: `Photo — ${today}`, notes: 'Photo uploaded via Capture & File', vessel: '', department: '', confidence: 'low', message: "I see you've uploaded a photo. Tell me a bit more — what is this a picture of? I'll help file it in the right place." };

  return { category: 'documents', title: `Document — ${today}`, notes: 'Uploaded via Capture & File', vessel: '', department: '', confidence: 'low', message: "I've received this file. What would you like me to do with it? I can help figure out where it belongs." };
}

/* ── Quick action chips for Step 2 ── */
const QUICK_ACTIONS = [
  { label: 'File this document',                cat: null as CaptureCategory | null },
  { label: 'Create a maintenance log',          cat: 'maintenance' as CaptureCategory },
  { label: 'Add to boat logs',                  cat: 'boat-log' as CaptureCategory },
  { label: 'Add to training materials',         cat: 'training' as CaptureCategory },
  { label: 'Add to equipment records',          cat: 'equipment' as CaptureCategory },
  { label: 'Add to inventory',                  cat: 'inventory' as CaptureCategory },
  { label: 'Update an existing document',       cat: 'documents' as CaptureCategory },
  { label: 'Ask Frogo where this belongs',      cat: null },
];

type WizStep = 'upload' | 'analyze' | 'confirm';

export function CaptureWizard({ onClose }: { onClose: () => void }) {
  const { addFile, addNotification } = useCaptureStore();

  const [step, setStep] = useState<WizStep>('upload');
  const [fileData, setFileData] = useState<{ name: string; type: string; dataUrl: string } | null>(null);
  const [analysis, setAnalysis] = useState<ReturnType<typeof frogoAnalyze> | null>(null);
  const [saving, setSaving] = useState(false);
  const [frogoTyping, setFrogoTyping] = useState(false);

  /* ── Confirm-form state ── */
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<CaptureCategory>('documents');
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [vessel, setVessel] = useState('');
  const [department, setDepartment] = useState('');
  const [tags, setTags] = useState('');
  const [relatedEmployee, setRelatedEmployee] = useState('');
  const [relatedEquipment, setRelatedEquipment] = useState('');
  const [status, setStatus] = useState<ReviewStatus>('pending');
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  /* ── File handling ── */
  const handleFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      setFileData({ name: file.name, type: file.type, dataUrl });
      // Run Frogo analysis
      setStep('analyze');
      setFrogoTyping(true);
      setTimeout(() => {
        const result = frogoAnalyze(file.name, file.type);
        setAnalysis(result);
        setTitle(result.title);
        setCategory(result.category);
        setNotes(result.notes);
        setVessel(result.vessel);
        setDepartment(result.department);
        setFrogoTyping(false);
      }, 1200 + Math.random() * 800);
    };
    reader.readAsDataURL(file);
  }, []);

  const onFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  }, [handleFile]);

  /* ── Quick action tap ── */
  const onQuickAction = (cat: CaptureCategory | null) => {
    if (cat) setCategory(cat);
    setStep('confirm');
  };

  /* ── Save ── */
  /* Returns true when the file was filed, so the Exit guard can leave without
     closing twice (handleSave already closes on its own path). */
  const handleSave = useCallback(async (): Promise<boolean> => {
    if (!title.trim() || !fileData) return false;
    setSaving(true);
    await new Promise((r) => setTimeout(r, 700));
    const newFile: CapturedFile = {
      id: `cap-${Date.now()}`,
      title: title.trim(),
      category,
      date,
      uploadedBy: 'Current User',
      vessel: vessel.trim(),
      department: department.trim(),
      notes: notes.trim(),
      tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
      relatedEmployee: relatedEmployee.trim(),
      relatedEquipment: relatedEquipment.trim(),
      fileType: fileData.type,
      fileName: fileData.name,
      fileDataUrl: fileData.dataUrl,
      status,
      createdAt: new Date().toISOString(),
      frogoSuggestion: analysis?.message || '',
    };
    addFile(newFile);

    // Notification
    const cm = catMeta(category);
    const notifTypes: Record<string, CaptureNotification['type']> = {
      maintenance: 'maintenance', safety: 'safety', training: 'training',
    };
    addNotification({
      id: `notif-${Date.now()}`,
      type: notifTypes[category] || 'upload',
      message: `New ${cm.label.toLowerCase()} uploaded: "${title.trim()}"`,
      fileId: newFile.id,
      read: false,
      createdAt: new Date().toISOString(),
    });

    setSaving(false);
    onClose();
    return true;
  }, [title, category, date, vessel, department, notes, tags, relatedEmployee, relatedEquipment, status, fileData, analysis, addFile, addNotification, onClose]);

  /* Nothing is typed yet on the upload step, so closing straight away is safe.
     Once a file is attached or a field is filled, ask before leaving. */
  const handleClose = useCallback(async () => {
    const dirty = Boolean(
      fileData || title.trim() || notes.trim() || tags.trim() ||
      vessel.trim() || department.trim() || relatedEmployee.trim() || relatedEquipment.trim(),
    );
    if (!dirty) {
      onClose();
      return;
    }
    /* A successful save closes the wizard itself, so only Discard closes here. */
    const choice = await confirmUnsavedChanges(() => handleSave());
    if (choice === 'discard') onClose();
  }, [fileData, title, notes, tags, vessel, department, relatedEmployee, relatedEquipment, handleSave, onClose]);

  const inputCls = 'w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-[13px] text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary/50';
  const labelCls = 'text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1 block';

  return (
    <div className="fixed inset-0 z-[9980] flex flex-col bg-background">
      {/* Hidden file inputs */}
      <input ref={fileInputRef} type="file" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt" className="hidden" onChange={onFileChange} />
      <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onFileChange} />

      {/* Header */}
      <NavigationBar
        backLabel="Close Capture and File"
        variant="close"
        onBack={handleClose}
        title="Capture & File"
        tone="dark"
        className="border-b border-border backdrop-blur-xl"
        right={<img src={FROGO_IMG} alt="Frogo" className="h-9 w-9 rounded-full" />}
      />
      <div className="px-5 pb-4 backdrop-blur-xl" style={{ background: 'rgba(var(--background-rgb, 5,5,5), 0.92)' }}>
        {/* Step indicator */}
        <div className="mt-3 flex items-center gap-2">
          {(['upload', 'analyze', 'confirm'] as WizStep[]).map((s, i) => {
            const labels = ['Upload', 'Frogo AI', 'Confirm'];
            const isActive = step === s;
            const isDone = (['upload', 'analyze', 'confirm'].indexOf(step)) > i;
            return (
              <div key={s} className="flex flex-1 flex-col items-center gap-1">
                <div className="h-1 w-full rounded-full transition-all" style={{ background: isActive ? A : isDone ? `${A}80` : 'var(--border)' }} />
                <span className="text-[9px] font-bold uppercase tracking-wider" style={{ color: isActive ? A : 'var(--muted-foreground)' }}>{labels[i]}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-5 pt-5 pb-12">
        {/* ── STEP 1: Upload ── */}
        {step === 'upload' && (
          <div className="flex flex-col items-center gap-5 pt-8">
            <div className="flex h-20 w-20 items-center justify-center rounded-3xl" style={{ background: `${A}12`, border: `2px dashed ${A}40` }}>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke={A} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
            </div>
            <div className="text-center">
              <h2 className="text-lg font-bold text-foreground">Capture &amp; File with Frogo</h2>
              <p className="mt-1 text-[13px] text-muted-foreground">Take a photo, upload a document, or snap a screenshot. Frogo will help identify and file it.</p>
            </div>

            {/* Camera button */}
            <button onClick={() => cameraInputRef.current?.click()} className="flex w-full items-center gap-3.5 rounded-2xl border border-border bg-card p-4 text-left transition-all active:scale-[0.98]">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: `${A}15` }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={A} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
              </span>
              <div>
                <p className="text-[14px] font-semibold text-foreground">Take a Photo</p>
                <p className="text-[11px] text-muted-foreground">Use your camera to capture something</p>
              </div>
            </button>

            {/* Upload photo */}
            <button onClick={() => { if (fileInputRef.current) { fileInputRef.current.accept = 'image/*'; fileInputRef.current.click(); } }} className="flex w-full items-center gap-3.5 rounded-2xl border border-border bg-card p-4 text-left transition-all active:scale-[0.98]">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: '#22c55e15' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
              </span>
              <div>
                <p className="text-[14px] font-semibold text-foreground">Upload a Photo</p>
                <p className="text-[11px] text-muted-foreground">Choose from your photo library</p>
              </div>
            </button>

            {/* Upload document */}
            <button onClick={() => { if (fileInputRef.current) { fileInputRef.current.accept = 'image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt'; fileInputRef.current.click(); } }} className="flex w-full items-center gap-3.5 rounded-2xl border border-border bg-card p-4 text-left transition-all active:scale-[0.98]">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: '#a78bfa15' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#a78bfa" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
              </span>
              <div>
                <p className="text-[14px] font-semibold text-foreground">Upload a Document</p>
                <p className="text-[11px] text-muted-foreground">PDF, Excel, Word, or screenshot</p>
              </div>
            </button>
          </div>
        )}

        {/* ── STEP 2: Frogo Analysis ── */}
        {step === 'analyze' && (
          <div className="space-y-5">
            {/* File preview */}
            {fileData && (
              <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
                {fileData.type.startsWith('image/') ? (
                  <img src={fileData.dataUrl} alt="Preview" className="h-16 w-16 rounded-xl object-cover" />
                ) : (
                  <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-muted">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-muted-foreground" strokeWidth="1.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-foreground truncate">{fileData.name}</p>
                  <p className="text-[10px] text-muted-foreground">{fileData.type || 'Unknown type'}</p>
                </div>
              </div>
            )}

            {/* Frogo speech bubble */}
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full border-2" style={{ borderColor: `${A}40` }}>
                <img src={FROGO_IMG} alt="Frogo" className="h-full w-full object-contain" />
              </div>
              <div className="flex-1 rounded-2xl rounded-tl-md border border-border bg-card p-4">
                {frogoTyping ? (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12px] text-muted-foreground italic">Frogo is analyzing</span>
                    <span className="flex gap-0.5">
                      {[0, 1, 2].map((i) => (
                        <span key={i} className="h-1.5 w-1.5 rounded-full animate-bounce" style={{ background: A, animationDelay: `${i * 0.15}s` }} />
                      ))}
                    </span>
                  </div>
                ) : analysis ? (
                  <>
                    <p className="text-[13px] font-medium text-foreground leading-relaxed">{analysis.message}</p>
                    <div className="mt-2 flex items-center gap-2">
                      <span className="rounded-full px-2 py-0.5 text-[9px] font-bold" style={{ background: catMeta(analysis.category).color + '20', color: catMeta(analysis.category).color }}>
                        {catMeta(analysis.category).label}
                      </span>
                      <span className="text-[9px] text-muted-foreground/60">Confidence: {analysis.confidence}</span>
                    </div>
                  </>
                ) : null}
              </div>
            </div>

            {/* "What would you like me to do?" prompt */}
            {!frogoTyping && analysis && (
              <div className="space-y-2.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground/50">What would you like me to do with this?</p>
                <div className="flex flex-wrap gap-2">
                  {QUICK_ACTIONS.map((qa) => (
                    <button
                      key={qa.label}
                      onClick={() => onQuickAction(qa.cat || analysis.category)}
                      className="rounded-xl border border-border bg-card px-3.5 py-2 text-[11px] font-semibold text-foreground transition-all active:scale-95"
                    >
                      {qa.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── STEP 3: Confirmation ── */}
        {step === 'confirm' && (
          <div className="space-y-4">
            {/* Frogo confirmation message */}
            <div className="flex items-start gap-3">
              <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full border-2" style={{ borderColor: `${A}40` }}>
                <img src={FROGO_IMG} alt="Frogo" className="h-full w-full object-contain" />
              </div>
              <div className="flex-1 rounded-2xl rounded-tl-md border border-border bg-card p-3">
                <p className="text-[12px] text-foreground">
                  I think this belongs in <strong style={{ color: catMeta(category).color }}>{catMeta(category).label}</strong>
                  {vessel ? ` under ${vessel}` : ''}. Would you like me to save it there?
                </p>
              </div>
            </div>

            {/* Preview thumbnail */}
            {fileData && fileData.type.startsWith('image/') && (
              <div className="rounded-2xl border border-border overflow-hidden">
                <img src={fileData.dataUrl} alt="Preview" className="w-full max-h-44 object-cover" />
              </div>
            )}

            {/* Category with change button */}
            <div>
              <label className={labelCls}>Category</label>
              <button onClick={() => setShowCategoryPicker(!showCategoryPicker)} className="flex w-full items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5 text-[13px] transition-all">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: catMeta(category).color }} />
                  <span className="font-semibold text-foreground">{catMeta(category).label}</span>
                </div>
                <span className="text-[10px] font-bold" style={{ color: A }}>Change</span>
              </button>
              {showCategoryPicker && (
                <div className="mt-2 max-h-48 overflow-y-auto rounded-xl border border-border bg-card divide-y divide-border">
                  {CAPTURE_CATEGORIES.map((c) => (
                    <button key={c.id} onClick={() => { setCategory(c.id); setShowCategoryPicker(false); }} className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-[12px] transition-all active:bg-muted/30">
                      <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />
                      <span className={category === c.id ? 'font-bold text-foreground' : 'text-muted-foreground'}>{c.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div><label className={labelCls}>Title *</label><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Document title" className={inputCls} /></div>
            <div><label className={labelCls}>Date</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></div>

            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls}>Vessel</label>
                <select value={vessel} onChange={(e) => setVessel(e.target.value)} className={inputCls}>
                  <option value="">Select…</option>
                  {VESSELS.map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </div>
              <div><label className={labelCls}>Department</label>
                <select value={department} onChange={(e) => setDepartment(e.target.value)} className={inputCls}>
                  <option value="">Select…</option>
                  {DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls}>Related Employee</label><input value={relatedEmployee} onChange={(e) => setRelatedEmployee(e.target.value)} placeholder="Optional" className={inputCls} /></div>
              <div><label className={labelCls}>Related Equipment</label><input value={relatedEquipment} onChange={(e) => setRelatedEquipment(e.target.value)} placeholder="Optional" className={inputCls} /></div>
            </div>

            <div><label className={labelCls}>Tags</label><input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Comma separated, e.g. urgent, port-engine" className={inputCls} /></div>
            <div><label className={labelCls}>Notes</label><textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes…" rows={3} className={inputCls + ' resize-none'} /></div>

            <div><label className={labelCls}>Review Status</label>
              <div className="flex flex-wrap gap-1.5">
                {STATUS_OPTIONS.map((s) => {
                  const sel = status === s.id;
                  return (
                    <button key={s.id} onClick={() => setStatus(s.id)} className="rounded-lg border px-2.5 py-1.5 text-[10px] font-bold transition-all" style={sel ? { borderColor: s.color + '60', background: s.color + '15', color: s.color } : { borderColor: 'var(--border)', color: 'var(--muted-foreground)' }}>
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Save / Cancel */}
            <div className="flex gap-2 pt-3 pb-6">
              <button onClick={() => setStep('analyze')} className="flex-1 rounded-xl border border-border bg-card py-3.5 text-[12px] font-bold text-muted-foreground transition-all active:scale-95">Back</button>
              <button onClick={handleSave} disabled={saving || !title.trim()} className="flex-1 rounded-xl py-3.5 text-[12px] font-bold text-white transition-all active:scale-95 disabled:opacity-40" style={{ background: `linear-gradient(180deg, ${A}, #0098B8)` }}>
                {saving ? 'Saving…' : 'Save & File'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
