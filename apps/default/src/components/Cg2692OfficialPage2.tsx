import type { ChangeEvent, CSSProperties } from 'react';
import type { Cg2692Sources, Cg2692Values } from '@/lib/cg2692Data';
import type { IncidentChemicalTestingEvidence } from '@/lib/incidentReportDB';

const PAGE_2_ART = 'https://files.taskade.com/space-files/a1d4619d-8102-4641-83da-2c6f1440bb7a/original/CG-2692-Page-2.png';

type Choice = { key: string; label: string; left: number; top: number; width: number };
type TextField = { key: string; label: string; left: number; top: number; width: number; height: number; multiline?: boolean };

const choices: Choice[] = [
  { key: 'Yes', label: 'Yes, this casualty was an SMI', left: 5.4, top: 6.7, width: 6.1 },
  { key: 'No', label: 'No, this casualty was not an SMI', left: 11.8, top: 6.7, width: 6.0 },
  { key: 'Not at this Time, But is likely to Become an SMI', label: 'Not at this time, but likely to become an SMI', left: 18.0, top: 6.7, width: 77.0 },
  { key: 'Yes', label: 'Evidence of alcohol or drug use: Yes', left: 5.4, top: 13.8, width: 6.1 },
  { key: 'No', label: 'Evidence of alcohol or drug use: No', left: 11.9, top: 13.8, width: 6.1 },
  { key: 'Yes', label: 'Refused timely chemical testing: Yes', left: 52.8, top: 13.8, width: 6.0 },
  { key: 'No', label: 'Refused timely chemical testing: No', left: 59.4, top: 13.8, width: 6.0 },
  { key: 'Yes', label: 'Alcohol use contributed: Yes', left: 5.7, top: 31.0, width: 6.0 },
  { key: 'No', label: 'Alcohol use contributed: No', left: 12.0, top: 31.0, width: 6.0 },
];

const textFields: TextField[] = [
  { key: 'page2TestingNarrative', label: '24c. Individuals with evidence of use, intoxication, or refusal', left: 3.1, top: 18.5, width: 93.5, height: 10.8, multiline: true },
  { key: 'page2ActivityOperation', label: '25a. Activity or operation being conducted', left: 5.3, top: 35.2, width: 89.1, height: 10.1, multiline: true },
  { key: 'casualtyDescription', label: '25b. Description of the casualty', left: 5.3, top: 49.0, width: 89.1, height: 20.8, multiline: true },
  { key: 'page2Comments', label: '25c. Other comments and emergency response equipment', left: 5.3, top: 73.0, width: 89.1, height: 12.0, multiline: true },
  { key: 'reporterName', label: '26. Reporter printed name', left: 3.4, top: 88.4, width: 30.0, height: 1.5 },
  { key: 'reporterSignature', label: '27. Reporter signature, entered by the reporter', left: 35.5, top: 88.7, width: 42.0, height: 1.5 },
  { key: 'reporterDate', label: '28. Date', left: 79.3, top: 88.4, width: 16.0, height: 1.5 },
  { key: 'reporterTitle', label: '29. Reporter title', left: 3.4, top: 91.6, width: 31.0, height: 1.5 },
  { key: 'reporterAddress', label: '30. Reporter address', left: 35.5, top: 91.6, width: 60.0, height: 1.7, multiline: true },
  { key: 'reporterPhone', label: '31. Reporter telephone number', left: 3.4, top: 94.8, width: 31.0, height: 1.5 },
  { key: 'reporterEmail', label: '32. Reporter email', left: 35.5, top: 94.8, width: 60.0, height: 1.5 },
];

function explicitPositiveEvidence(value: string): boolean {
  const text = (value || '').trim().toLowerCase();
  if (!text || /\b(?:negative|not detected|none detected|no positive|not positive|not intoxicated|no evidence|no alcohol|no drug)\b/.test(text)) return false;
  return /\b(?:positive|detected|intoxicated|intoxication|evidence of (?:alcohol|drug) use)\b/.test(text);
}

export function verifiedTestingAnswers(evidence?: IncidentChemicalTestingEvidence) {
  const verifiedBy = (evidence?.verifiedBy || '').trim();
  const sourceDescription = (evidence?.sourceDescription || '').trim();
  if (!evidence?.verified || !verifiedBy || !sourceDescription) {
    return { useEvidence: '', refusal: '', narrative: '' };
  }

  const people = (evidence.people || []).filter((person) => person.directlyInvolved);
  const useEvidence = [evidence.explanation, ...people.map((person) => person.alcoholResult)]
    .some((value) => explicitPositiveEvidence(value || '')) ? 'Yes' : '';
  const refusal = people.some((person) => person.drugUrineWithin32Hours === 'Refused' || person.alcoholWithin2Hours === 'Refused') ? 'Yes' : '';
  const details = people.flatMap((person) => {
    const facts = [
      person.drugUrineWithin32Hours ? `Drug urine test within 32 hours: ${person.drugUrineWithin32Hours}${person.drugSpecimenAt ? ` (${person.drugSpecimenAt})` : ''}` : '',
      person.alcoholWithin2Hours ? `Alcohol test within 2 hours: ${person.alcoholWithin2Hours}` : '',
      person.alcoholSpecimen ? `Alcohol specimen: ${person.alcoholSpecimen}${person.alcoholSpecimenAt ? ` at ${person.alcoholSpecimenAt}` : ''}` : '',
      (person.alcoholResult || '').trim() ? `Recorded alcohol result: ${person.alcoholResult.trim()}` : '',
    ].filter(Boolean);
    const name = (person.name || '').trim() || 'Directly involved individual';
    return facts.length > 0 ? [`${name}: ${facts.join('; ')}`] : [];
  });
  const narrativeFacts = [(evidence.explanation || '').trim(), ...details].filter(Boolean);
  const narrative = narrativeFacts.length > 0
    ? [...narrativeFacts, `Verified by ${verifiedBy}; source: ${sourceDescription}.`].join('\n')
    : '';
  return { useEvidence, refusal, narrative };
}

interface Cg2692OfficialPage2Props {
  values: Cg2692Values;
  sources: Cg2692Sources;
  evidence?: IncidentChemicalTestingEvidence;
  locked: boolean;
  onChange: (key: string, value: string) => void;
}

function position(left: number, top: number, width: number, height: number): CSSProperties {
  return { left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` };
}

export function Cg2692OfficialPage2({ values, sources, evidence, locked, onChange }: Cg2692OfficialPage2Props) {
  const derived = verifiedTestingAnswers(evidence);
  const fieldValue = (key: string, fallback = '') => Object.prototype.hasOwnProperty.call(values, key) ? values[key] : fallback;
  const activityFallback = [
    values.vesselActivity === 'Other' ? values.vesselActivityOther : values.vesselActivity,
    values.tripOperation,
  ].filter((part) => (part || '').trim()).join(' - ');
  const commentsFallback = [values.emergencyResponse, values.medicalTreatment, values.additionalComments]
    .filter((part) => (part || '').trim()).join('\n');
  const choiceValue = (key: string, fallback = '') => fieldValue(key, fallback);
  const selectionFor = (index: number): string => {
    if (index < 3) return choiceValue('seriousMarineIncident');
    if (index < 5) return choiceValue('page2EvidenceUse', derived.useEvidence);
    if (index < 7) return choiceValue('page2TestingRefusal', derived.refusal);
    return choiceValue('page2AlcoholContributed');
  };

  return (
    <div className="w-full overflow-x-auto">
      <div className="relative mx-auto w-full min-w-[640px] max-w-[850px] overflow-hidden bg-white shadow-sm" style={{ aspectRatio: '1700 / 2200' }}>
        <img
          src={PAGE_2_ART}
          alt="Official U.S. Coast Guard CG-2692, May 2025, Page 2"
          className="absolute inset-0 h-full w-full select-none object-fill"
          draggable={false}
        />
        {choices.map((choice, index) => {
          const current = selectionFor(index);
          const selected = current === choice.key;
          const answerKey = index < 3 ? 'seriousMarineIncident' : index < 5 ? 'page2EvidenceUse' : index < 7 ? 'page2TestingRefusal' : 'page2AlcoholContributed';
          const groupOptions = choices.filter((_, itemIndex) => {
            if (answerKey === 'seriousMarineIncident') return itemIndex < 3;
            if (answerKey === 'page2EvidenceUse') return itemIndex >= 3 && itemIndex < 5;
            if (answerKey === 'page2TestingRefusal') return itemIndex >= 5 && itemIndex < 7;
            return itemIndex >= 7;
          });
          const allowed = groupOptions.some((option) => option.key === current);
          return (
            <button
              key={`${choice.label}-${index}`}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={choice.label}
              disabled={locked}
              onClick={() => onChange(answerKey, selected ? '' : choice.key)}
              className="absolute z-10 cursor-pointer disabled:cursor-default"
              style={{ ...position(choice.left, choice.top, choice.width, index < 3 ? 2.0 : 2.2), background: 'transparent', border: 0, padding: 0 }}
              data-has-answer={allowed || undefined}
            >
              {selected && <span aria-hidden="true" className="absolute left-[3%] top-[-10%] font-black leading-none text-black" style={{ fontSize: 'clamp(10px, 1.15vw, 17px)' }}>✓</span>}
            </button>
          );
        })}
        {textFields.map((field) => {
          const fallback = field.key === 'page2TestingNarrative' ? derived.narrative
            : field.key === 'page2ActivityOperation' ? activityFallback
              : field.key === 'page2Comments' ? commentsFallback
                : field.key === 'reporterSignature' && sources.reporterSignature !== 'user' ? '' : '';
          const value = field.key === 'reporterSignature' && sources.reporterSignature !== 'user'
            ? ''
            : fieldValue(field.key, fallback);
          const style: CSSProperties = {
            ...position(field.left, field.top, field.width, field.height),
            resize: 'none',
            borderRadius: '1px',
            color: '#111111',
            fontFamily: 'Arial, sans-serif',
            fontSize: 'clamp(7px, 0.62vw, 10px)',
            lineHeight: 1.25,
            padding: '1px 3px',
            outline: 'none',
            overflow: 'auto',
          };
          const common = {
            'aria-label': field.label,
            disabled: locked,
            value,
            onChange: (event: ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => onChange(field.key, event.currentTarget.value),
            className: 'absolute z-20 border border-transparent bg-white/10 focus:border-emerald-700 focus:bg-white/90 disabled:cursor-default',
            style,
          };
          return field.multiline
            ? <textarea key={field.key} {...common} />
            : <input key={field.key} {...common} type={field.key === 'reporterDate' ? 'date' : 'text'} />;
        })}
      </div>
      <div className="mx-auto mt-2 max-w-[850px] text-[11px] text-stone-600">
        The signature box is left blank unless the reporter enters a signature. Unverified drug or alcohol information stays blank.
      </div>
    </div>
  );
}
