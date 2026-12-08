/*
 * Reads a FareHarbor passenger manifest (already uploaded to Frogo Media) and
 * returns the parties printed on it.
 *
 * The manifest is never touched - its file URL is handed to the "Manifest
 * Check-In: Read Passenger Manifest" automation, which OCRs the pages and asks
 * an AI step to extract every distinct party (booking). Nothing here invents a
 * guest that is not listed - a manifest that cannot be read comes back with
 * `unreadable` set and an empty party list.
 */

const READER_FLOW_ID = '01M385Z13VQ4E5E2G1NDAVTE2W';
const DIRECT_ENDPOINT = `https://www.taskade.com/webhooks/flow/${READER_FLOW_ID}/sync`;
/* Reading a scanned manifest end to end (OCR + AI extraction) takes a while. */
const READ_TIMEOUT_MS = 120000;
const successfulReads = new Map<string, ManifestReadResult>();
const inFlightReads = new Map<string, Promise<ManifestReadResult>>();

export class ManifestReadError extends Error {
  readonly status: number;
  readonly retryAfterMs: number | null;

  constructor(status: number, retryAfterMs: number | null) {
    super(status === 429 ? 'The manifest reader is temporarily busy. Your PDF is saved. Wait a moment, then retry reading it.' : `The manifest reader returned HTTP ${status}.`);
    this.name = 'ManifestReadError';
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

const readerRequestTimes = new Map<string, number[]>();

function logReaderResponse(endpoint: string, status: number, headers: Headers): void {
  const path = new URL(endpoint, window.location.origin).pathname;
  const now = Date.now();
  const times = (readerRequestTimes.get(path) ?? []).filter((time) => now - time < 60_000);
  times.push(now);
  readerRequestTimes.set(path, times);
  const rateHeaders: Record<string, string> = {};
  for (const name of ['retry-after', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'ratelimit-limit', 'ratelimit-remaining', 'ratelimit-reset', 'x-request-id', 'request-id', 'cf-ray']) {
    const value = headers.get(name);
    if (value) rateHeaders[name] = value;
  }
  console.info('[manifest-reader-request]', { endpoint: path, operation: 'POST manifest extraction', requestsLastMinute: times.length, status, rateHeaders });
}

export interface ManifestParty {
  partyNumber: number;
  partyName: string;
  passengerCount: number;
  transferredToCalypso?: boolean;
}

export interface ManifestReadResult {
  fileUrl: string;
  fileName: string;
  rawText: string;
  vesselOnManifest: string;
  tripLabelOnManifest: string;
  charterDate: string;
  totalPassengers: number;
  totalParties: number;
  parties: ManifestParty[];
  /** Plain-language reason the manifest could not be read, when it could not. */
  unreadable: string;
}

function asNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const n = Number(value.trim());
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  return '';
}

function coerceParties(raw: unknown): ManifestParty[] {
  let source: unknown = raw;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(source)) return [];
  const parties: ManifestParty[] = [];
  source.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const row = entry as Record<string, unknown>;
    const passengerCount = asNumber(row.passengerCount);
    const partyName = asText(row.partyName);
    if (!partyName && passengerCount <= 0) return;
    const transferValue = row.transferredToCalypso ?? row.transferToCalypso ?? row.transfer;
    parties.push({
      partyNumber: asNumber(row.partyNumber) || index + 1,
      partyName: partyName || `Party ${index + 1}`,
      passengerCount: passengerCount > 0 ? passengerCount : 1,
      transferredToCalypso: transferValue === true || asText(transferValue).replace(/\s+/g, '').toLowerCase() === 'yes',
    });
  });
  return parties;
}

/** The reader's answer, whether it came back at the top level or inside a gateway envelope. */
function readResultFromResponse(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== 'object') return null;
  const source = body as Record<string, unknown>;
  if (typeof source.partiesJson === 'string' || Array.isArray(source.partiesJson) || typeof source.totalPassengers !== 'undefined') {
    return source;
  }
  const envelope = source.payload ?? source.output ?? source.result;
  if (envelope && typeof envelope === 'object') return envelope as Record<string, unknown>;
  return null;
}

async function postToReader(endpoint: string, body: Record<string, string>): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), READ_TIMEOUT_MS);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    logReaderResponse(endpoint, response.status, response.headers);
    if (!response.ok) {
      const retryAfter = response.headers.get('retry-after');
      const retryAfterMs = retryAfter ? (/^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Math.max(0, Date.parse(retryAfter) - Date.now())) : null;
      throw new ManifestReadError(response.status, Number.isFinite(retryAfterMs) ? retryAfterMs : null);
    }
    return await response.json();
  } finally {
    window.clearTimeout(timer);
  }
}

function cloneResult(result: ManifestReadResult, fileName: string): ManifestReadResult {
  return { ...result, fileName: fileName || result.fileName, parties: result.parties.map((party) => ({ ...party })) };
}

async function readManifestOnce(fileUrl: string, fileName: string): Promise<ManifestReadResult> {
  const empty: ManifestReadResult = {
    fileUrl,
    fileName,
    rawText: '',
    vesselOnManifest: '',
    tripLabelOnManifest: '',
    charterDate: '',
    totalPassengers: 0,
    totalParties: 0,
    parties: [],
    unreadable: '',
  };
  const body = { documentUrl: fileUrl, filename: fileName };
  let result: Record<string, unknown> | null = null;
  try {
    result = readResultFromResponse(await postToReader(`/api/taskade/webhooks/${READER_FLOW_ID}/run`, body));
  } catch (error) {
    if (!(error instanceof ManifestReadError) || (error.status !== 404 && error.status !== 405)) throw error;
    result = readResultFromResponse(await postToReader(DIRECT_ENDPOINT, body));
  }
  if (!result) return { ...empty, unreadable: 'The manifest response contained no readable booking data. Keep the saved PDF and retry reading it.' };

  const parties = coerceParties(result.partiesJson);
  return {
    fileUrl,
    fileName: fileName || asText(result.fileName),
    rawText: asText(result.rawText),
    vesselOnManifest: asText(result.vesselOnManifest),
    tripLabelOnManifest: asText(result.tripLabelOnManifest),
    charterDate: asText(result.charterDate),
    totalPassengers: asNumber(result.totalPassengers) || parties.reduce((sum, p) => sum + p.passengerCount, 0),
    totalParties: asNumber(result.totalParties) || parties.length,
    parties,
    unreadable: asText(result.unreadable),
  };
}

/** Reads one saved manifest, sharing in-flight requests and caching usable parses by Media URL. */
export async function readManifest(file: { fileUrl: string; fileName: string }): Promise<ManifestReadResult> {
  const fileUrl = (file.fileUrl || '').trim();
  if (!fileUrl) {
    return { fileUrl, fileName: file.fileName || '', rawText: '', vesselOnManifest: '', tripLabelOnManifest: '', charterDate: '', totalPassengers: 0, totalParties: 0, parties: [], unreadable: 'No manifest file was uploaded, so nothing could be read.' };
  }
  const cached = successfulReads.get(fileUrl);
  if (cached) return cloneResult(cached, file.fileName);
  const inFlight = inFlightReads.get(fileUrl);
  if (inFlight) return cloneResult(await inFlight, file.fileName);

  const request = readManifestOnce(fileUrl, file.fileName || '');
  inFlightReads.set(fileUrl, request);
  try {
    const result = await request;
    if (!result.unreadable && result.parties.length > 0) successfulReads.set(fileUrl, result);
    return cloneResult(result, file.fileName);
  } finally {
    inFlightReads.delete(fileUrl);
  }
}
