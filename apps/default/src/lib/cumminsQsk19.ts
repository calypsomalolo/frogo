// Cummins QSK19 MCRS manufacturer reference for Calypso's two main engines.
//
// Everything here is transcribed from the manufacturer ratings sheet the operator
// supplied: "QSK19 MCRS Marine Propulsion & Auxiliary Engines, IMO Tier II and
// EPA Tier 3 certified", bulletin M10109. It is reference information only: it
// never replaces the Captain's Log hour readings, the serial number, the
// maintenance schedule or any work order, and nothing here is written back to
// those systems.
//
// Page two lists features and benefits, then a separate "Optional Equipment"
// list. The two are kept apart on purpose: nothing on the optional list is
// claimed to be fitted to Calypso.

export const CUMMINS_ENGINE_IDS = ['CALY-ENG-PORT', 'CALY-ENG-STBD'] as const;

/** One reusable photograph, used at the top of both Calypso main engine cards. */
export const QSK19_PHOTO = {
  src: 'https://files.taskade.com/space-files/8df1cf74-07d5-4f4e-9f33-7dfebc942523/original/cummins-qsk19-mcrs.png',
  alt: 'Cummins QSK19 MCRS marine propulsion engine on its mounting rails, front three-quarter view',
  caption: 'Cummins QSK19 MCRS marine propulsion engine. Manufacturer engine image.',
} as const;

/** The manufacturer document, shared by both engine cards. */
export const QSK19_MANUAL = {
  title: 'QSK19 MCRS Marine Propulsion & Auxiliary Engines',
  subtitle: 'IMO Tier II and EPA Tier 3 certified ratings sheet, two pages, bulletin M10109',
  fileName: 'QSK19_IMO_Tier_II_and_EPA_Tier_3_Certified_Ratings_SS.pdf',
  dropboxPath: '/Calypso/Engines/QSK19_IMO_Tier_II_and_EPA_Tier_3_Certified_Ratings_SS.pdf',
  url: 'https://files.taskade.com/space-files/9056ba51-9d41-4f16-a57a-29f22ca6acd9/original/QSK19_IMO_Tier_II_and_EPA_Tier_3_Certified_Ratings_SS.pdf',
} as const;

export type CumminsSpec = { label: string; value: string };

export const QSK19_SPECS: CumminsSpec[] = [
  { label: 'Manufacturer', value: 'Cummins' },
  { label: 'Engine family', value: 'QSK19 MCRS' },
  { label: 'Engine model', value: 'QSK19-M' },
  { label: 'Application', value: 'Marine propulsion' },
  { label: 'Rated power', value: '660 HP / 492 kW' },
  { label: 'Rated speed', value: '1,800 RPM' },
  { label: 'Rating definition', value: 'Continuous' },
  { label: 'Configuration', value: 'In-line 6-cylinder, 4-stroke diesel' },
  { label: 'Displacement', value: '19 L / 1,150 in³' },
  { label: 'Bore', value: '159 mm (6.25 in)' },
  { label: 'Stroke', value: '159 mm (6.25 in)' },
  { label: 'Rotation', value: 'Counterclockwise facing flywheel' },
  { label: 'Aspiration', value: 'Turbocharged / Aftercooled' },
  { label: 'Emissions', value: 'IMO Tier II / EPA Tier 3' },
];

/** Manufacturer reference sizes. Installation and options change the real figures. */
export const QSK19_DIMENSIONS: CumminsSpec[] = [
  { label: 'Length', value: '2,007 mm / 79 in' },
  { label: 'Width', value: '963 mm / 38 in' },
  { label: 'Height', value: '1,880 mm / 74 in' },
  { label: 'Weight', value: '2,189 kg / 4,825 lb' },
];

export type Qsk19SystemDetail = { title: string; detail: string };

/** Page-two "Features and Benefits", one entry per system on the sheet. */
export const QSK19_SYSTEM_DETAILS: Qsk19SystemDetail[] = [
  {
    title: 'Engine design',
    detail: 'Reliable base engine with common components from the proven K19, K38 and K50 engines. Cast-iron ductile single-piece piston with nitride-coated rings and a hardened cylinder liner.',
  },
  {
    title: 'Fuel system',
    detail: 'Modular Common Rail fuel system with constant high injection pressure regardless of engine speed or load. Low noise and vibration, idle stability, low-end torque.',
  },
  {
    title: 'Cooling system',
    detail: 'Single-loop cooling removes the need for two keel coolers. Engine-mounted titanium plate heat exchanger: durable, with minimal maintenance.',
  },
  {
    title: 'Exhaust system',
    detail: 'Water-cooled exhaust manifold lowers surface temperatures. Cast single-piece construction that removes potential exhaust leakage.',
  },
  {
    title: 'Air system',
    detail: 'Marine grade air cleaner, mounted or remote, with a replaceable element. Water-cooled turbocharger optimised for vessel operating conditions.',
  },
  {
    title: 'Lubrication system',
    detail: 'Standard capacity 60.6 L (16 U.S. gal) oil pan with shallow, rear or front sump, as configured. Spin-on oil filters on the service side.',
  },
  {
    title: 'Electronics',
    detail: '24-volt Quantum System electronics with a CM850 ECM for monitoring, diagnostics, prognostics and engine protection. Simplified customer interface box.',
  },
  {
    title: 'Certifications',
    detail: 'Complies with IMO Tier II and EPA Tier 3. Designed to meet IACS and SOLAS requirements. Class approvals vary, so confirm the list with Cummins.',
  },
];

/** Equipment the sheet lists as available but not fitted as standard. */
export const QSK19_OPTIONAL_EQUIPMENT: string[] = [
  'C Command panels',
  'ELIMINATOR',
  'Premium coolant hose connections',
  'Duplex lube oil and fuel filtration',
  'Integral marine gear oil cooler',
  'SAE A or B auxiliary drive',
  'Front PTO adaptor',
  'Fully integrated, type-approved alarm and safety system',
];

/** True when this library record is one of the two Calypso main engines. */
export function isCalypsoMainEngine(equipmentId: string): boolean {
  return (CUMMINS_ENGINE_IDS as readonly string[]).includes((equipmentId || '').trim().toUpperCase());
}

/** Manufacturer specifications as the "Label | Value" lines the library row stores. */
export const QSK19_SPEC_LINES = [
  ...QSK19_SPECS.map((spec) => `${spec.label} | ${spec.value}`),
  ...QSK19_DIMENSIONS.map((spec) => `Reference ${spec.label.toLowerCase()} | ${spec.value}`),
];
