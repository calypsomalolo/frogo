import type { IncidentChemicalLab, IncidentChemicalTestPerson, IncidentChemicalTestingEvidence } from '@/lib/incidentReportDB';

const EMPTY_LAB = (): IncidentChemicalLab => ({ name: '', address: '', telephone: '', email: '' });
const EMPTY_PERSON = (): IncidentChemicalTestPerson => ({
  id: crypto.randomUUID(), name: '', directlyInvolved: false, uscgCredentialed: '',
  drugUrineWithin32Hours: '', drugSpecimenAt: '', alcoholWithin2Hours: '',
  alcoholSpecimen: '', alcoholSpecimenAt: '', alcoholResult: '',
});
const EMPTY_EVIDENCE = (): IncidentChemicalTestingEvidence => ({
  verified: false, verifiedBy: '', verifiedAt: '', sourceDescription: '', explanation: '',
  people: [], drugLab: EMPTY_LAB(), alcoholLab: EMPTY_LAB(),
});

function TextField({ label, value, onChange, type = 'text' }: { label: string; value: string; onChange: (value: string) => void; type?: string }) {
  return <label className="flex min-w-0 flex-col gap-1 text-[10px] font-bold text-slate-600">{label}<input type={type} value={value} onChange={(event) => onChange(event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500" /></label>;
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  return <label className="flex min-w-0 flex-col gap-1 text-[10px] font-bold text-slate-600">{label}<select value={value} onChange={(event) => onChange(event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"><option value="">Not recorded</option>{options.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>;
}

function LabFields({ title, value, onChange }: { title: string; value: IncidentChemicalLab; onChange: (next: IncidentChemicalLab) => void }) {
  const set = (key: keyof IncidentChemicalLab, field: string) => onChange({ ...value, [key]: field });
  return <fieldset className="rounded-lg border border-slate-200 p-3"><legend className="px-1 text-[10px] font-black text-slate-700">{title}</legend><div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><TextField label="Laboratory or tester name" value={value.name} onChange={(v) => set('name', v)} /><TextField label="Address" value={value.address} onChange={(v) => set('address', v)} /><TextField label="Telephone" value={value.telephone} onChange={(v) => set('telephone', v)} /><TextField label="Email" value={value.email} onChange={(v) => set('email', v)} /></div></fieldset>;
}

export function IncidentChemicalTestingEvidenceEditor({ value, onChange }: { value?: IncidentChemicalTestingEvidence; onChange: (value: IncidentChemicalTestingEvidence) => void }) {
  const evidence = value || EMPTY_EVIDENCE();
  const setPerson = (id: string, patch: Partial<IncidentChemicalTestPerson>) => onChange({ ...evidence, people: evidence.people.map((person) => person.id === id ? { ...person, ...patch } : person) });
  const addPerson = () => onChange({ ...evidence, people: [...evidence.people, EMPTY_PERSON()] });
  const setVerification = (verified: boolean) => onChange({ ...evidence, verified, verifiedAt: verified ? new Date().toISOString() : '' });

  return <section className="rounded-xl border border-sky-200 bg-sky-50/80 p-4 text-slate-900">
    <h2 className="text-sm font-black">Structured chemical-testing records</h2>
    <p className="mt-1 text-xs leading-relaxed text-slate-600">Record only facts checked against testing records. The test-strip photograph remains evidence only and is never read as a test time or result. These details can support CG-2692B autofill; they do not determine reportability.</p>
    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
      <TextField label="Verified by" value={evidence.verifiedBy} onChange={(verifiedBy) => onChange({ ...evidence, verifiedBy })} />
      <TextField label="Source record checked" value={evidence.sourceDescription} onChange={(sourceDescription) => onChange({ ...evidence, sourceDescription })} />
    </div>
    <label className="mt-3 flex min-h-11 items-center gap-2 text-xs font-bold"><input type="checkbox" checked={evidence.verified} onChange={(event) => setVerification(event.target.checked)} />I checked these entries against the source record</label>
    {!evidence.verified && <p className="text-[10px] text-amber-800">Until verified, these entries will not autofill CG-2692B.</p>}
    <div className="mt-3 flex flex-col gap-3">
      {evidence.people.map((person, index) => <fieldset key={person.id} className="rounded-lg border border-sky-200 bg-white p-3"><legend className="px-1 text-[10px] font-black text-slate-700">Person {index + 1}</legend><div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <TextField label="Name (Last, First, Middle)" value={person.name} onChange={(v) => setPerson(person.id, { name: v })} />
        <Choice label="Directly involved" value={person.directlyInvolved ? 'Yes' : 'No'} options={['Yes', 'No']} onChange={(v) => setPerson(person.id, { directlyInvolved: v === 'Yes' })} />
        <Choice label="USCG credentialed" value={person.uscgCredentialed} options={['Yes', 'No']} onChange={(v) => setPerson(person.id, { uscgCredentialed: v as IncidentChemicalTestPerson['uscgCredentialed'] })} />
        <Choice label="Urine sample within 32 hours" value={person.drugUrineWithin32Hours} options={['Yes', 'No', 'Refused']} onChange={(v) => setPerson(person.id, { drugUrineWithin32Hours: v as IncidentChemicalTestPerson['drugUrineWithin32Hours'] })} />
        <TextField label="Drug specimen collection time (local)" type="datetime-local" value={person.drugSpecimenAt} onChange={(v) => setPerson(person.id, { drugSpecimenAt: v })} />
        <Choice label="Alcohol specimen within 2 hours" value={person.alcoholWithin2Hours} options={['Yes', 'No', 'Refused']} onChange={(v) => setPerson(person.id, { alcoholWithin2Hours: v as IncidentChemicalTestPerson['alcoholWithin2Hours'] })} />
        <Choice label="Alcohol specimen type" value={person.alcoholSpecimen} options={['Saliva', 'Blood', 'Breath']} onChange={(v) => setPerson(person.id, { alcoholSpecimen: v as IncidentChemicalTestPerson['alcoholSpecimen'] })} />
        <TextField label="Alcohol specimen collection time (local)" type="datetime-local" value={person.alcoholSpecimenAt} onChange={(v) => setPerson(person.id, { alcoholSpecimenAt: v })} />
        <TextField label="Alcohol test result (as recorded)" value={person.alcoholResult} onChange={(v) => setPerson(person.id, { alcoholResult: v })} />
      </div><button type="button" onClick={() => onChange({ ...evidence, people: evidence.people.filter((p) => p.id !== person.id) })} className="mt-2 min-h-11 rounded-lg px-3 text-xs font-bold text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">Remove person</button></fieldset>)}
    </div>
    <button type="button" onClick={addPerson} className="mt-3 min-h-11 rounded-lg border border-sky-300 bg-white px-3 text-xs font-bold text-sky-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">Add person with testing record</button>
    <label className="mt-3 flex flex-col gap-1 text-[10px] font-bold text-slate-600">Explanation recorded for absent or delayed tests<textarea value={evidence.explanation} onChange={(event) => onChange({ ...evidence, explanation: event.target.value })} rows={3} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500" /></label>
    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2"><LabFields title="Drug-testing laboratory" value={evidence.drugLab} onChange={(drugLab) => onChange({ ...evidence, drugLab })} /><LabFields title="Alcohol-testing laboratory or individual" value={evidence.alcoholLab} onChange={(alcoholLab) => onChange({ ...evidence, alcoholLab })} /></div>
  </section>;
}
