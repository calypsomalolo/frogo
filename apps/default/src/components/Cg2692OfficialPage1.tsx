import type { CSSProperties } from 'react';
import { CG2692_SOURCE_LABEL, multiHas, multiToggle, type Cg2692Sources, type Cg2692Values } from '@/lib/cg2692Data';

const PAGE_1_ART = 'https://files.taskade.com/space-files/998fa5f8-0f0a-4f6d-9537-9b0ffb8faf27/original/CG-2692-Page-1.png';

type OverlayField = {
  key: string;
  label: string;
  left: number;
  top: number;
  width: number;
  height?: number;
  multiline?: boolean;
  numeric?: boolean;
};

const fields: OverlayField[] = [
  { key: 'vesselName', label: '1. Vessel or Facility Name', left: 3.3, top: 10.1, width: 30.0, height: 1.4 },
  { key: 'officialNumber', label: '2. Vessel Official Number or IMO Number', left: 36.0, top: 10.1, width: 29.5, height: 1.4 },
  { key: 'flag', label: '3. Vessel Flag', left: 69.0, top: 10.1, width: 27.5, height: 1.4 },
  { key: 'vesselLength', label: '4. Vessel Length', left: 3.3, top: 13.3, width: 15.7, height: 1.3 },
  { key: 'grossTonnage', label: '5. Vessel Gross Tons', left: 36.0, top: 13.3, width: 29.5, height: 1.3 },
  { key: 'propulsion', label: '6. Vessel Propulsion Type', left: 69.0, top: 13.3, width: 27.5, height: 1.3 },
  { key: 'vesselType', label: '7. Vessel or Facility Type', left: 3.3, top: 16.3, width: 30.0, height: 1.3 },
  { key: 'vesselService', label: '8. Vessel or Facility Service or Occupation', left: 36.0, top: 16.3, width: 60.5, height: 1.3 },
  { key: 'vesselsTowedEmpty', label: '9b. Number of vessels towed empty', left: 33.1, top: 20.6, width: 5.6, height: 1.0, numeric: true },
  { key: 'vesselsTowedLoaded', label: '9b. Number of vessels towed loaded', left: 33.1, top: 22.2, width: 5.6, height: 1.0, numeric: true },
  { key: 'vesselsTowedTotal', label: '9b. Total number of vessels towed', left: 33.1, top: 23.7, width: 5.6, height: 0.9, numeric: true },
  { key: 'maximumTowLength', label: '9c. Maximum tow length in feet', left: 53.3, top: 20.6, width: 5.4, height: 1.0, numeric: true },
  { key: 'maximumTowWidth', label: '9c. Maximum tow width in feet', left: 53.3, top: 22.4, width: 5.4, height: 1.0, numeric: true },
  { key: 'casualtyDate', label: '19. Date of occurrence', left: 3.3, top: 86.1, width: 16.0, height: 1.2 },
  { key: 'casualtyTime', label: '19. Local time of occurrence', left: 20.0, top: 86.1, width: 10.0, height: 1.2 },
  { key: 'waterway', label: '20. Body of water or waterway', left: 34.0, top: 86.2, width: 24.0, height: 1.1 },
  { key: 'latitude', label: '20. Latitude', left: 64.0, top: 86.2, width: 8.0, height: 1.1 },
  { key: 'longitude', label: '20. Longitude', left: 64.0, top: 87.7, width: 8.0, height: 1.1 },
  { key: 'riverMileMarker', label: '20. River mile marker', left: 86.0, top: 86.2, width: 10.5, height: 1.1 },
  { key: 'vesselDamageEstimate', label: '21. Estimated vessel damage cost', left: 8.0, top: 89.9, width: 10.0, height: 1.0, numeric: true },
  { key: 'cargoDamageEstimate', label: '21. Estimated cargo damage cost', left: 20.0, top: 89.9, width: 10.0, height: 1.0, numeric: true },
  { key: 'facilityDamageEstimate', label: '21. Estimated facility damage cost', left: 8.0, top: 91.3, width: 10.0, height: 0.8, numeric: true },
  { key: 'otherDamageEstimate', label: '21. Estimated other damage cost', left: 20.0, top: 91.3, width: 10.0, height: 0.8, numeric: true },
  { key: 'propertyDamageDescription', label: '21. Describe the extent of property damage', left: 34.2, top: 89.0, width: 62.5, height: 2.7, multiline: true },
  { key: 'personsTotal', label: '22. Total number of persons', left: 12.5, top: 95.3, width: 6.0, height: 1.2, numeric: true },
  { key: 'totalAboard', label: '22. Persons on board the vessel', left: 35.0, top: 95.3, width: 6.0, height: 1.2, numeric: true },
  { key: 'personsInjured', label: '22. Injured persons', left: 47.5, top: 95.3, width: 6.0, height: 1.2, numeric: true },
  { key: 'personsDeceased', label: '22. Deceased persons', left: 65.0, top: 95.3, width: 6.0, height: 1.2, numeric: true },
  { key: 'personsMissing', label: '22. Missing persons', left: 83.0, top: 95.3, width: 6.0, height: 1.2, numeric: true },
];

const partyFields: OverlayField[] = [
  { key: 'ownerName', label: '13. Owner name', left: 12.0, top: 59.1, width: 23.0, height: 1.1 },
  { key: 'ownerPhone', label: '13. Owner telephone', left: 39.0, top: 59.1, width: 10.0, height: 1.1 },
  { key: 'ownerAddress', label: '13. Owner address', left: 4.5, top: 62.0, width: 31.0, height: 3.6, multiline: true },
  { key: 'ownerEmail', label: '13. Owner email address', left: 40.0, top: 63.3, width: 10.0, height: 1.1 },
  { key: 'operatorName', label: '14. Operator or manager name', left: 55.5, top: 59.1, width: 24.0, height: 1.1 },
  { key: 'operatorPhone', label: '14. Operator telephone', left: 85.0, top: 59.1, width: 10.5, height: 1.1 },
  { key: 'operatorAddress', label: '14. Operator address', left: 54.0, top: 62.0, width: 29.0, height: 3.6, multiline: true },
  { key: 'operatorEmail', label: '14. Operator email address', left: 85.0, top: 63.3, width: 10.5, height: 1.1 },
  { key: 'masterName', label: '15. Master or person-in-charge name', left: 12.0, top: 68.0, width: 23.0, height: 1.1 },
  { key: 'masterPhone', label: '15. Master telephone', left: 39.0, top: 68.0, width: 10.0, height: 1.1 },
  { key: 'masterAddress', label: '15. Master address', left: 4.5, top: 71.0, width: 31.0, height: 3.4, multiline: true },
  { key: 'masterEmail', label: '15. Master email address', left: 40.0, top: 72.1, width: 10.0, height: 1.1 },
  { key: 'agentName', label: '16. Agent name', left: 55.5, top: 68.0, width: 24.0, height: 1.1 },
  { key: 'agentPhone', label: '16. Agent telephone', left: 85.0, top: 68.0, width: 10.5, height: 1.1 },
  { key: 'agentAddress', label: '16. Agent address', left: 54.0, top: 71.0, width: 29.0, height: 3.4, multiline: true },
  { key: 'agentEmail', label: '16. Agent email address', left: 85.0, top: 72.1, width: 10.5, height: 1.1 },
  { key: 'diveSupervisorName', label: '17. Dive supervisor name', left: 12.0, top: 76.8, width: 23.0, height: 1.1 },
  { key: 'diveSupervisorPhone', label: '17. Dive supervisor telephone', left: 39.0, top: 76.8, width: 10.0, height: 1.1 },
  { key: 'diveSupervisorAddress', label: '17. Dive supervisor address', left: 4.5, top: 79.4, width: 31.0, height: 2.2 },
  { key: 'diveSupervisorEmail', label: '17. Dive supervisor email address', left: 40.0, top: 80.0, width: 10.0, height: 1.1 },
  { key: 'pilotName', label: '18. Pilot name', left: 55.5, top: 76.8, width: 24.0, height: 1.1 },
  { key: 'pilotPhone', label: '18. Pilot telephone', left: 85.0, top: 76.8, width: 10.5, height: 1.1 },
  { key: 'pilotAddress', label: '18. Pilot address', left: 54.0, top: 79.4, width: 29.0, height: 2.2 },
  { key: 'pilotEmail', label: '18. Pilot email address', left: 85.0, top: 80.0, width: 10.5, height: 1.1 },
];

const reasonGroups = [
  {
    key: 'reasons',
    options: [
      'Unintended grounding or unintended bridge allision',
      'Intended grounding or intended bridge allision creating a hazard',
      'Loss of main propulsion, steering, or maneuverability control',
      'Material adverse effect on seaworthiness or fitness for service',
      'Loss of life',
      'Injury requiring professional medical treatment beyond first aid',
      'Property damage in excess of $75,000',
      'Significant harm to the environment',
    ],
    positions: [
      [7.3, 27.7], [7.3, 29.4], [7.3, 31.0], [7.3, 32.7], [7.3, 33.9], [7.3, 35.5], [7.3, 37.2], [7.3, 38.8],
    ],
  },
  {
    key: 'commercialDivingReasons',
    options: [
      'Loss of life',
      'Diving injury causing incapacity for more than 72 hours',
      'Diving injury requiring hospitalization for more than 24 hours',
    ],
    positions: [[7.3, 41.8], [7.3, 43.4], [7.3, 45.0]],
  },
  {
    key: 'ocsFacilityReasons',
    options: [
      'Death',
      'Injury to 5 or more persons in a single incident',
      'Injury causing incapacity for more than 72 hours',
      'Damage to primary lifesaving or firefighting equipment',
      'Facility damage exceeding $25,000 from vessel collision',
      'Floating OCS facility damage exceeding $25,000',
    ],
    positions: [[7.3, 47.7], [7.3, 49.3], [7.3, 51.0], [7.3, 52.6], [7.3, 54.3], [7.3, 55.7]],
  },
];

const towingOptions = ['Pushing Ahead', 'Towing Astern', 'Towing Alongside'];

interface Cg2692OfficialPage1Props {
  values: Cg2692Values;
  sources: Cg2692Sources;
  conflicts: Record<string, string[]>;
  locked: boolean;
  onChange: (key: string, value: string) => void;
}

function styleAt(left: number, top: number, width: number, height: number): CSSProperties {
  return { left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` };
}

export function Cg2692OfficialPage1({ values, sources, conflicts, locked, onChange }: Cg2692OfficialPage1Props) {
  const renderField = (field: OverlayField) => {
    const value = values[field.key] || '';
    const conflicting = (conflicts[field.key] || []).length > 1;
    const source = sources[field.key];
    const inputStyle: CSSProperties = {
      ...styleAt(field.left, field.top, field.width, field.height || 1.8),
      borderColor: conflicting ? '#c56a18' : source && source !== 'user' ? '#5b9278' : '#757575',
    };
    const className = 'absolute z-10 min-h-0 rounded-[2px] border bg-white/55 px-1 py-0.5 text-[clamp(7px,0.75vw,11px)] leading-tight text-black shadow-sm hover:bg-white/80 focus:z-20 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700';
    const title = conflicting
      ? `${field.label}. Source conflict, edit to resolve.`
      : source && source !== 'user'
        ? `${field.label}. Filled from ${CG2692_SOURCE_LABEL[source] || source}.`
        : field.label;

    if (field.multiline) {
      return <textarea key={field.key} aria-label={field.label} title={title} value={value} readOnly={locked} onChange={(event) => onChange(field.key, event.target.value)} className={`${className} resize-none`} style={inputStyle} />;
    }
    return <input key={field.key} aria-label={field.label} title={title} type={field.numeric ? 'number' : 'text'} inputMode={field.numeric ? 'decimal' : undefined} value={value} readOnly={locked} onChange={(event) => onChange(field.key, event.target.value)} className={className} style={inputStyle} />;
  };

  const renderChoice = (key: string, label: string, option: string, left: number, top: number) => {
    const checked = multiHas(values[key], option);
    const conflicting = (conflicts[key] || []).length > 1;
    return (
      <button
        key={`${key}-${option}`}
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={`${label}: ${option}`}
        title={conflicting ? `${label}. Source conflict.` : label}
        disabled={locked}
        onClick={() => onChange(key, multiToggle(values[key], option))}
        className="absolute z-10 h-[1.15%] min-h-[10px] min-w-[10px] rounded-[1px] border bg-white/95 text-[clamp(7px,0.7vw,10px)] leading-none text-black focus:outline-none focus:ring-2 focus:ring-emerald-700"
        style={{ left: `${left}%`, top: `${top}%`, width: '1.5%', borderColor: conflicting ? '#c56a18' : '#444' }}
      >
        {checked ? '✓' : ''}
      </button>
    );
  };

  return (
    <section className="flex flex-col gap-2" aria-label="Official CG-2692 Page 1">
      <p className="text-xs text-muted-foreground">
        The supplied Page 1 artwork is shown below. Editable fields share the saved draft; green-edged fields came from a source, and amber edges mark conflicts.
      </p>
      <div className="relative mx-auto w-full max-w-[850px] overflow-hidden bg-white shadow-sm" style={{ aspectRatio: '1700 / 2200' }}>
        <img src={PAGE_1_ART} alt="Official U.S. Coast Guard CG-2692, May 2025, Page 1" className="absolute inset-0 h-full w-full select-none object-fill" draggable={false} />
        {[...fields, ...partyFields].map(renderField)}
        {reasonGroups.flatMap((group) => group.options.map((option, index) => {
          const [left, top] = group.positions[index];
          return renderChoice(group.key, group.key === 'reasons' ? '10. Marine casualty reason' : group.key === 'commercialDivingReasons' ? '11. Commercial diving casualty reason' : '12. OCS facility casualty reason', option, left, top);
        }))}
        {(['Feet', 'Meters'] as const).map((option, index) => {
          const checked = values.vesselLengthUnit === option;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={`4. Vessel length unit: ${option}`}
              disabled={locked}
              onClick={() => onChange('vesselLengthUnit', checked ? '' : option)}
              className="absolute z-10 flex h-[1.15%] min-h-[10px] w-[1.7%] min-w-[11px] items-center justify-center rounded-[1px] border bg-white/95 text-[clamp(7px,0.7vw,10px)] leading-none text-black focus:outline-none focus:ring-2 focus:ring-emerald-700"
              style={{ left: `${21.0 + index * 5.8}%`, top: '13.4%', borderColor: '#444' }}
            >
              {checked ? '✓' : ''}
            </button>
          );
        })}
        {towingOptions.map((option, index) => {
          const checked = values.towingArrangement === option;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={`9a. Tow arrangement: ${option}`}
              disabled={locked}
              onClick={() => onChange('towingArrangement', checked ? '' : option)}
              className="absolute z-10 flex h-[1.45%] min-h-[11px] w-[1.8%] min-w-[12px] items-center justify-center rounded-[1px] border bg-white/95 text-[clamp(7px,0.7vw,10px)] leading-none text-black focus:outline-none focus:ring-2 focus:ring-emerald-700"
              style={{ left: '10.3%', top: `${19.8 + index * 1.55}%`, borderColor: '#444' }}
            >
              {checked ? '✓' : ''}
            </button>
          );
        })}
        {(['Yes', 'No'] as const).map((option, index) => {
          const checked = values.towBargeCausedDamage === option;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={`9d. Did a barge cause or sustain damage: ${option}`}
              disabled={locked}
              onClick={() => onChange('towBargeCausedDamage', checked ? '' : option)}
              className="absolute z-10 flex h-[1.35%] min-h-[11px] w-[1.8%] min-w-[12px] items-center justify-center rounded-[1px] border bg-white/95 text-[clamp(7px,0.7vw,10px)] leading-none text-black focus:outline-none focus:ring-2 focus:ring-emerald-700"
              style={{ left: `${69.8 + index * 6.5}%`, top: '20.4%', borderColor: '#444' }}
            >
              {checked ? '✓' : ''}
            </button>
          );
        })}
      </div>
    </section>
  );
}
