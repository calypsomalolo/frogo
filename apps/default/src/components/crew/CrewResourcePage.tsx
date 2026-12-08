import { useState } from 'react';
import type { ReactNode } from 'react';
import { BookOpen, ClipboardCheck, ListChecks, MessageCircle, QrCode } from 'lucide-react';
import { CREW_RESOURCES, type CrewResourceId } from '@/config/crewResourcesHome';
import {
  BoatImage,
  CREW_TILE_GRID,
  CrewButton,
  CrewEyebrow,
  CrewPanel,
  CrewQuietButton,
  CrewScreenShell,
  CrewSectionNote,
  CrewSectionTitle,
  CrewStatusPill,
} from './crewSurface';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';

export type CrewTab = {
  id: string;
  label: string;
  icon: ReactNode;
  items: string[];
  prompt: string;
  emergency?: Array<{ role: string; mob: string; fire: string; abandon: string }>;
  stationBillPrompt?: string;
};

export type CrewCoiData = Record<string, { items: string[]; prompt: string; docUrl: string; expiryDate: string }>;

export type CrewManualLink = { id: string; title: string; detail: string; href?: string };

export type CrewMenuLink = {
  id: string;
  title: string;
  detail: string;
  /** Opens a web menu in a new tab. */
  viewHref?: string;
  /** Opens an in-app image viewer. */
  viewImage?: 'cocktail' | 'recipe';
  qrLabel: string;
  qrUrl: string;
};

type Props = {
  id: Exclude<CrewResourceId, 'mooring' | 'devicecodes'>;
  /** The Ops Manual tab definitions, passed in so this screen never copies any content. */
  tabs: ReadonlyArray<CrewTab>;
  coiVessels: ReadonlyArray<string>;
  coiData: CrewCoiData;
  coiDaysRemaining: (expiryDate: string) => number;
  crewManuals: ReadonlyArray<CrewManualLink>;
  menus: ReadonlyArray<CrewMenuLink>;
  /** One Back control only: it returns to the resource list, or to the previous boat. */
  onBack: () => void;
  onAsk: (prompt: string) => void;
  onOpenQuiz?: () => void;
  onOpenCocktail: () => void;
  onOpenRecipe: () => void;
  onOpenQr: (label: string, url: string) => void;
  onOpenCoiChecklist: (vessel: string) => void;
  onOpenTBoat: () => void;
  onOpenCfr?: () => void;
};

/** Solid fills that keep the Menus screen in the Maintenance button family. */
const MENU_FILL = '#B03A5B';
const MENU_FILL_SHADE = '#8C2C47';
const QR_FILL = '#52606D';
const QR_FILL_SHADE = '#3B4753';

/** Manuals rotate through the same colours the Crew Resources tiles use. */
const MANUAL_FILLS = [
  { color: '#4457A8', shade: '#33428A' },
  { color: '#0F7C74', shade: '#0A5C56' },
  { color: '#1F6FB2', shade: '#16568B' },
  { color: '#6B4CA0', shade: '#52377D' },
];

const QUIZ_FILL = '#C25E12';
const QUIZ_FILL_SHADE = '#97480C';

const BookIcon = () => <BookOpen size={22} strokeWidth={2.3} aria-hidden />;

const COI_FILL = '#B4761B';
const COI_FILL_SHADE = '#8E5C13';

/** Days to expiry in plain words, so the tile never hides the fact behind a colour. */
function expiryWords(days: number): string {
  if (days < 0) return `Expired ${Math.abs(days)} days ago`;
  if (days === 0) return 'Expires today';
  return `Expires in ${days} days`;
}

function toneFor(days: number): 'good' | 'warn' | 'bad' {
  if (days < 0) return 'bad';
  return days <= 30 ? 'warn' : 'good';
}

function pillWords(days: number): string {
  if (days < 0) return `EXPIRED ${Math.abs(days)}d ago`;
  if (days === 0) return 'EXPIRES TODAY';
  return `${days}d to expiry`;
}

const DOC_ICON = (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
  </svg>
);

/**
 * One Crew Resources section, drawn with the Maintenance reading frame.
 *
 * Every word, number, document and expiry date comes from the data the app already
 * held (the Ops Manual tab definitions, the COI record, the manual links and the menu
 * links). This component only changes how that content is presented, and it reports
 * actions upward, so no existing behaviour is re-implemented here.
 */
export function CrewResourcePage(props: Props) {
  const { id } = props;
  const resource = CREW_RESOURCES.find((r) => r.id === id);
  const title = resource?.label ?? 'Crew Resources';

  if (id === 'coi') {
    return <CoiScreen {...props} title={title} />;
  }

  if (id === 'menus') {
    return (
      <CrewScreenShell title={title} backLabel="Back to Crew Resources" onBack={props.onBack} documentTitle={`Frog OS · ${title}`}>
        <CrewSectionTitle>Menus and Recipe Cards</CrewSectionTitle>
        <CrewSectionNote>Open a menu for guests, or show the crew recipe card.</CrewSectionNote>
        <ul className="mt-3.5 space-y-3" role="list">
          {props.menus.map((menu) => (
            <li key={menu.id}>
              <CrewPanel>
                <p className="text-[17px] font-extrabold leading-tight text-[#17212B]">{menu.title}</p>
                <p className="mt-0.5 text-[13px] font-semibold text-[#52606D]">{menu.detail}</p>
                <div className="mt-3 space-y-2">
                  {menu.viewHref ? (
                    <CrewButton
                      label="Open menu"
                      color={MENU_FILL}
                      shade={MENU_FILL_SHADE}
                      icon={DOC_ICON}
                      href={menu.viewHref}
                      external
                    />
                  ) : null}
                  {menu.viewImage === 'cocktail' ? (
                    <CrewButton
                      label="Open menu"
                      color={MENU_FILL}
                      shade={MENU_FILL_SHADE}
                      icon={DOC_ICON}
                      onClick={props.onOpenCocktail}
                    />
                  ) : null}
                  {menu.viewImage === 'recipe' ? (
                    <CrewButton
                      label="Open card"
                      color={MENU_FILL}
                      shade={MENU_FILL_SHADE}
                      icon={DOC_ICON}
                      onClick={props.onOpenRecipe}
                    />
                  ) : null}
                  <CrewButton
                    label="Show QR"
                    color={QR_FILL}
                    shade={QR_FILL_SHADE}
                    icon={<QrCode size={22} aria-hidden />}
                    onClick={() => props.onOpenQr(menu.qrLabel, menu.qrUrl)}
                  />
                </div>
              </CrewPanel>
            </li>
          ))}
        </ul>
      </CrewScreenShell>
    );
  }

  if (id === 'crewmanuals') {
    return (
      <CrewScreenShell title={title} backLabel="Back to Crew Resources" onBack={props.onBack} documentTitle={`Frog OS · ${title}`}>
        <CrewSectionTitle>Manuals</CrewSectionTitle>
        <CrewSectionNote>Tap a manual to open the current document.</CrewSectionNote>
        <ul className="mt-3.5 space-y-3" role="list">
          {props.crewManuals.map((manual, index) => (
            <li key={manual.id}>
              <CrewButton
                label={manual.title}
                detail={manual.detail}
                color={MANUAL_FILLS[index % MANUAL_FILLS.length].color}
                shade={MANUAL_FILLS[index % MANUAL_FILLS.length].shade}
                icon={<BookIcon />}
                {...(manual.href ? { href: manual.href, external: true } : {})}
              />
            </li>
          ))}
        </ul>
      </CrewScreenShell>
    );
  }

  const tab = props.tabs.find((t) => t.id === id);
  if (!tab) return null;

  if (id === 'jobset') {
    return (
      <CrewScreenShell title={title} backLabel="Back to Crew Resources" onBack={props.onBack} documentTitle={`Frog OS · ${title}`}>
        <CrewSectionTitle>Daily Duties</CrewSectionTitle>
        <CrewSectionNote>Calypso · every role, every charter.</CrewSectionNote>
        <ul className="mt-3.5 space-y-2.5" role="list">
          {tab.items.map((item) => (
            <li key={item} className="flex items-start gap-2.5 rounded-2xl border border-[#DDE3EA] bg-white px-4 py-3">
              <ListChecks size={18} className="mt-0.5 shrink-0" style={{ color: MAINTENANCE_NAVY }} aria-hidden />
              <p className="text-[14px] font-semibold leading-snug text-[#17212B]">{item}</p>
            </li>
          ))}
        </ul>

        {tab.emergency && tab.emergency.length > 0 ? (
          <div className="mt-6">
            <CrewSectionTitle>Station Bill — Emergency Duties</CrewSectionTitle>
            <CrewSectionNote>Every role, held at their station.</CrewSectionNote>
            <div className="mt-3 overflow-x-auto rounded-2xl border border-[#DDE3EA] bg-white">
              <table className="w-full min-w-[520px] text-[13px]">
                <thead>
                  <tr className="border-b border-[#DDE3EA] bg-[#F4F6F9]">
                    <th scope="col" className="px-3 py-2.5 text-left font-extrabold text-[#17212B]">Role</th>
                    <th scope="col" className="px-3 py-2.5 text-left font-extrabold text-[#17212B]">M.O.B.</th>
                    <th scope="col" className="px-3 py-2.5 text-left font-extrabold text-[#17212B]">Fire</th>
                    <th scope="col" className="px-3 py-2.5 text-left font-extrabold text-[#17212B]">Abandon Ship</th>
                  </tr>
                </thead>
                <tbody>
                  {tab.emergency.map((row) => (
                    <tr key={row.role} className="border-b border-[#EDF0F4] last:border-b-0">
                      <th scope="row" className="whitespace-nowrap px-3 py-2.5 text-left font-extrabold text-[#17212B]">{row.role}</th>
                      <td className="px-3 py-2.5 font-medium text-[#52606D]">{row.mob}</td>
                      <td className="px-3 py-2.5 font-medium text-[#52606D]">{row.fire}</td>
                      <td className="px-3 py-2.5 font-medium text-[#52606D]">{row.abandon}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        <div className="mt-6 space-y-2.5">
          {props.onOpenQuiz ? (
            <CrewButton
              label="Take the Station Bill Quiz"
              detail="Check you know your own station"
              color={QUIZ_FILL}
              shade={QUIZ_FILL_SHADE}
              icon={<ListChecks size={22} strokeWidth={2.3} aria-hidden />}
              onClick={props.onOpenQuiz}
            />
          ) : null}
          <AskButton prompt={tab.prompt} onAsk={props.onAsk} label="Ask the assistant" />
        </div>
      </CrewScreenShell>
    );
  }

  return (
    <CrewScreenShell title={title} backLabel="Back to Crew Resources" onBack={props.onBack} documentTitle={`Frog OS · ${title}`}>
      <CrewSectionTitle>What You Need to Know</CrewSectionTitle>
      <CrewSectionNote>{resource?.detail ?? title}</CrewSectionNote>
      <ul className="mt-3.5 space-y-2.5" role="list">
        {tab.items.map((item) => (
          <li
            key={item}
            className="flex items-start gap-2.5 rounded-2xl border border-[#DDE3EA] bg-white px-4 py-3"
            style={{ borderLeft: `4px solid ${resource?.color ?? MAINTENANCE_NAVY}` }}
          >
            <p className="text-[14px] font-semibold leading-snug text-[#17212B]">{item}</p>
          </li>
        ))}
      </ul>
      {tab.prompt ? (
        <div className="mt-6">
          <AskButton prompt={tab.prompt} onAsk={props.onAsk} label="Ask the assistant" />
        </div>
      ) : null}
    </CrewScreenShell>
  );
}

/**
 * Certificate of Inspection: the boat list, then one boat. A single Back control stays
 * in the header and steps back one level at a time (boat, then resource list), so no
 * second or floating Back button is drawn.
 */
function CoiScreen(props: Props & { title: string }) {
  const [selectedVessel, setSelectedVessel] = useState<string | null>(null);
  const daysOf = (vessel: string) => props.coiDaysRemaining(props.coiData[vessel]?.expiryDate ?? '');

  return (
    <CrewScreenShell
      title={selectedVessel ? `${props.title} · ${selectedVessel}` : props.title}
      backLabel={selectedVessel ? 'Back to the boat list' : 'Back to Crew Resources'}
      onBack={selectedVessel ? () => setSelectedVessel(null) : props.onBack}
      documentTitle={`Frog OS · ${props.title}`}
    >
      {selectedVessel ? (
        <CoiDetail
          vessel={selectedVessel}
          data={props.coiData[selectedVessel]}
          days={daysOf(selectedVessel)}
          onAsk={props.onAsk}
          onOpenChecklist={() => props.onOpenCoiChecklist(selectedVessel)}
          onOpenTBoat={props.onOpenTBoat}
          onOpenCfr={props.onOpenCfr}
        />
      ) : (
        <>
          <CrewSectionTitle>Choose a Boat</CrewSectionTitle>
          <CrewSectionNote>Each boat has its own certificate and expiry date.</CrewSectionNote>
          <ul className={`mt-3.5 ${CREW_TILE_GRID}`} role="list">
            {props.coiVessels.map((vessel) => {
              const days = daysOf(vessel);
              return (
                <li key={vessel}>
                  <CrewButton
                    label={vessel}
                    detail={expiryWords(days)}
                    color={COI_FILL}
                    shade={COI_FILL_SHADE}
                    icon={<BoatImage name={vessel} size={44} />}
                    onClick={() => setSelectedVessel(vessel)}
                  />
                </li>
              );
            })}
          </ul>
        </>
      )}
    </CrewScreenShell>
  );
}

function AskButton({ prompt, onAsk, label }: { prompt: string; onAsk: (prompt: string) => void; label: string }) {
  return (
    <CrewQuietButton label={label} icon={<MessageCircle size={18} aria-hidden />} onClick={() => onAsk(prompt)} />
  );
}

/** One boat's certificate: the same items, expiry date and actions the Ops Manual showed. */
function CoiDetail({
  vessel,
  data,
  days,
  onAsk,
  onOpenChecklist,
  onOpenTBoat,
  onOpenCfr,
}: {
  vessel: string;
  data: { items: string[]; prompt: string; docUrl: string; expiryDate: string };
  days: number;
  onAsk: (prompt: string) => void;
  onOpenChecklist: () => void;
  onOpenTBoat: () => void;
  onOpenCfr?: () => void;
}) {
  if (!data) return null;
  return (
    <>
      <div className="rounded-2xl border border-[#DDE3EA] bg-white px-4 py-4">
        <CrewEyebrow>Certificate of Inspection</CrewEyebrow>
        <p className="mt-1 text-[21px] font-black leading-tight" style={{ color: MAINTENANCE_NAVY }}>
          {vessel}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <CrewStatusPill tone={toneFor(days)}>{pillWords(days)}</CrewStatusPill>
          <span className="text-[12px] font-semibold text-[#52606D]">Expires {data.expiryDate}</span>
        </div>
      </div>

      <div className="mt-5">
        <CrewSectionTitle>Certificate Details</CrewSectionTitle>
        <ul className="mt-3 space-y-2.5" role="list">
          {data.items.map((item) => (
            <li
              key={item}
              className="rounded-2xl border border-[#DDE3EA] bg-white px-4 py-3"
              style={{ borderLeft: `4px solid ${COI_FILL}` }}
            >
              <p className="text-[14px] font-semibold leading-snug text-[#17212B]">{item}</p>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-6 space-y-2.5">
        {data.docUrl ? (
          <CrewButton
            label="Open the certificate"
            detail="The signed COI document"
            color={COI_FILL}
            shade={COI_FILL_SHADE}
            icon={DOC_ICON}
            href={data.docUrl}
            external
          />
        ) : null}
        <CrewButton
          label="COI Prep Checklist"
          detail="Tick through every item before an inspection"
          color={MAINTENANCE_NAVY}
          shade="#0B1B33"
          icon={<ClipboardCheck size={22} strokeWidth={2.3} aria-hidden />}
          onClick={onOpenChecklist}
        />
        <CrewButton
          label="T-Boat Inspection"
          detail="The USCG inspection book"
          color="#52606D"
          shade="#3B4753"
          icon={<BookOpen size={22} strokeWidth={2.3} aria-hidden />}
          onClick={onOpenTBoat}
        />
        {onOpenCfr ? (
          <CrewButton
            label="CFR Subchapter T Wizard"
            detail="Walk through the compliance wizard"
            color="#4457A8"
            shade="#33428A"
            icon={<BookOpen size={22} strokeWidth={2.3} aria-hidden />}
            onClick={onOpenCfr}
          />
        ) : null}
        {data.prompt ? <AskButton prompt={data.prompt} onAsk={onAsk} label="Ask the assistant about this" /> : null}
      </div>
    </>
  );
}
