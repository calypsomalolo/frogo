import { BOATS } from '@/stores/logbookStore';
import { TRIP_LABELS } from './manifestCheckins';
import { loadManifestCaptainLog } from './manifestCaptainLog';
import { manifestHawaiiStamp } from './manifestFinalHtml';
import type { ArchivedPassengerSummary, ManifestPassengerIndex } from './manifestPassengerArchive';

type Details = Array<[string, string]>;
const requiredConditions = ['Wind direction', 'Wind speed (as recorded)', 'Visibility (as recorded)', 'Current direction', 'Current speed (as recorded)'];
function completeDestination(details: Details): Details {
  const result: Details = [...details];
  requiredConditions.forEach((label) => { if (!result.some(([key]) => key === label)) result.push([label, 'Not recorded']); });
  return result;
}
/** Frozen snapshots take precedence. Older archives get a clearly labeled read-only supplement. */
export async function addPassengerConditions(summary: ArchivedPassengerSummary, index: ManifestPassengerIndex): Promise<ArchivedPassengerSummary> {
  const boat = BOATS.find((entry) => entry.name.toLowerCase() === index.vessel.toLowerCase() || entry.id === index.vessel);
  const tripKey = (Object.keys(TRIP_LABELS) as Array<keyof typeof TRIP_LABELS>).find((key) => TRIP_LABELS[key] === index.tripType);
  const snorkel = tripKey === 'am_snorkel' || tripKey === 'pm_snorkel';
  const finish = (value: ArchivedPassengerSummary): ArchivedPassengerSummary => ({ ...value, destinations: value.destinations.map((stop) => ({ ...stop, details: completeDestination(stop.details) })) });
  if (summary.hasCaptainSnapshot) {
    const source = Object.fromEntries(summary.operating);
    const matches = (!source['Source vessel'] || source['Source vessel'].toLowerCase() === index.vessel.toLowerCase()) && (!source['Source operating date'] || source['Source operating date'] === index.tripDate.slice(0, 10)) && (!source.Trip || source.Trip === index.tripType);
    if (!matches) return { ...summary, operating: [], weather: [], destinations: [], conditionsNotice: "Captain's Log information unavailable: the archived operational source does not match this vessel/date/trip.", weatherNotice: 'Unmatched conditions are not displayed.', destinationNotice: 'Unmatched destinations are not displayed.' };
    return finish({ ...summary, destinations: snorkel ? summary.destinations : [], destinationNotice: snorkel ? summary.destinationNotice : 'No snorkel destinations are attributed to this non-snorkel trip. Operational information is retained separately.', conditionsNotice: `${summary.conditionsNotice} Source: Captain's Log snapshot preserved in the completed Manifest. The original records are unchanged.` });
  }
  if (!boat || !tripKey || !/^\d{4}-\d{2}-\d{2}$/.test(index.tripDate.slice(0, 10))) return { ...summary, conditionsNotice: "Captain's Log information unavailable: the archived vessel, date or trip could not be matched exactly." };
  const log = await loadManifestCaptainLog({ boatId: boat.id, tripDate: index.tripDate, tripKey });
  const provenance: Details = log.provenance.map(([key, value]) => [key, key === 'Source last saved' ? manifestHawaiiStamp(value) || value : value]);
  const trip: Details = [...summary.trip];
  if (log.captain) trip.push(["Captain (matched Captain's Log supplement)", log.captain]);
  return finish({
    ...summary, trip,
    operating: [...provenance, ...log.operations], weather: log.weather,
    destinations: snorkel ? log.destinations.map((stop, position) => ({ title: `DESTINATION ${position + 1}`, details: stop.details })) : [],
    conditionsNotice: `This older completed Manifest contains no Captain's Log snapshot. ${log.message} Any conditions below are a read-only supplement from the currently saved matching log, not a change to the historical Manifest.`,
    weatherNotice: 'Conditions and units are preserved as recorded. Day-level weather is trip context, not a measurement at each snorkel spot. No missing weather is inferred.',
    destinationNotice: snorkel ? "No used snorkel destinations were recorded in the matching Captain's Log trip fields." : 'No snorkel destinations are attributed to this non-snorkel trip. Operational information is retained separately.',
  });
}
