import {
  BookOpen,
  ClipboardCheck,
  FlaskConical,
  Info,
  ListChecks,
  Map,
  Phone,
  QrCode,
  ShieldAlert,
  Ship,
  Utensils,
  Waves,
} from 'lucide-react';

/**
 * Crew Resources, drawn with the same approved visual language as the Frog OS
 * Maintenance home screen: white page, navy header, one glowing icon well per
 * tile, a plain-English label and a one-line detail.
 *
 * Each tile is a door to a screen that already exists. Nothing here opens a
 * copy of a feature: the ids map to the same content the Ops Manual tabs show.
 */

export type CrewResourceId =
  | 'emergency'
  | 'contacts'
  | 'molokini'
  | 'snorkel'
  | 'coi'
  | 'vessels'
  | 'jobset'
  | 'crewmanuals'
  | 'menus'
  | 'mooring'
  | 'devicecodes';

export interface CrewResourceTile {
  id: CrewResourceId;
  label: string;
  detail: string;
  icon: typeof Info;
  /** Icon well and arrow colour. */
  color: string;
  /** One shade darker, for the depth line under the tile. */
  shade: string;
  /** True when the tile opens a screen owned elsewhere in Frog OS. */
  external?: boolean;
}

export const CREW_RESOURCES: CrewResourceTile[] = [
  {
    id: 'emergency',
    label: 'Emergency Procedures',
    detail: 'Fire, man overboard and abandon ship',
    icon: ShieldAlert,
    color: '#C4392B',
    shade: '#9B2A20',
  },
  {
    id: 'contacts',
    label: 'Important Contacts',
    detail: 'Who to call, and when',
    icon: Phone,
    color: '#1F6FB2',
    shade: '#16568B',
  },
  {
    id: 'molokini',
    label: 'Molokini Rules',
    detail: 'Rules and permits for the crater',
    icon: FlaskConical,
    color: '#0F7C74',
    shade: '#0A5C56',
  },
  {
    id: 'snorkel',
    label: 'Snorkel Briefing',
    detail: 'The safety briefing crew give guests',
    icon: Waves,
    color: '#2E7D4F',
    shade: '#21603B',
  },
  {
    id: 'coi',
    label: 'Certificate of Inspection',
    detail: "Each boat's COI and its expiry",
    icon: ClipboardCheck,
    color: '#B4761B',
    shade: '#8E5C13',
  },
  {
    id: 'vessels',
    label: 'Vessel Specs',
    detail: 'Engines, capacity and dimensions',
    icon: Ship,
    color: '#6B4CA0',
    shade: '#52377D',
  },
  {
    id: 'jobset',
    label: 'Job Set & Station Bill',
    detail: 'Daily duties and emergency stations',
    icon: ListChecks,
    color: '#C25E12',
    shade: '#97480C',
  },
  {
    id: 'crewmanuals',
    label: 'Crew Manuals',
    detail: 'Safety and operations manuals',
    icon: BookOpen,
    color: '#4457A8',
    shade: '#33428A',
  },
  {
    id: 'menus',
    label: 'Menus & Recipes',
    detail: 'What is served, and how it is made',
    icon: Utensils,
    color: '#B03A5B',
    shade: '#8C2C47',
  },
  {
    id: 'mooring',
    label: 'Mooring Maps',
    detail: 'Maui mooring buoys, with zoom',
    icon: Map,
    color: '#0C7C93',
    shade: '#075C6E',
    external: true,
  },
  {
    id: 'devicecodes',
    label: 'Square Device Code Library',
    detail: 'Terminal pairing codes for every boat',
    icon: QrCode,
    color: '#5A4A8A',
    shade: '#43366A',
    external: true,
  },
];
