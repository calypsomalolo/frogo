/*
 * Reads a vessel's Certificate of Inspection or Certificate of Documentation and
 * returns the particulars printed on it.
 *
 * The certificate PDF itself is never touched, renamed, moved or re-uploaded:
 * the file URL already stored on the compliance record is handed to the
 * "CG-2692 Read Vessel Certificate" automation, which converts the pages to text
 * and returns the printed values. Nothing here guesses a value - a field the
 * certificate does not show comes back empty so the CG-2692 can mark it
 * "Needs review".
 */

const READER_FLOW_ID = '01M2R3QSRESCWKSBNC22FEQBMH';
const DIRECT_ENDPOINT = `https://www.taskade.com/webhooks/flow/${READER_FLOW_ID}/sync`;
const CACHE_KEY = 'frogo:cg2692:certificate-read:v1';
/* Reading a scanned certificate end to end takes about half a minute, so the
   wait is generous before it is treated as unreadable. */
const READ_TIMEOUT_MS = 120000;

export type CertificateKind = 'COI' | 'COD';

/** Every value the reader looks for on a certificate. Blank means "not printed there". */
export interface CertificateFacts {
  documentKind: string;
  vesselName: string;
  officialNumber: string;
  imoNumber: string;
  callSign: string;
  flag: string;
  hailingPort: string;
  lengthFt: string;
  breadthFt: string;
  depthFt: string;
  grossTons: string;
  netTons: string;
  propulsion: string;
  hullMaterial: string;
  vesselType: string;
  vesselService: string;
  routePermitted: string;
  yearBuilt: string;
  ownerName: string;
  ownerAddress: string;
  operatorName: string;
  operatorAddress: string;
  maxPersons: string;
  crewRequired: string;
  issueDate: string;
  expirationDate: string;
  unreadable: string;
}

export interface CertificateRead {
  kind: CertificateKind;
  /** The document this was read from, so the CG-2692 can name it. */
  fileUrl: string;
  facts: CertificateFacts | null;
  /** Plain-language reason the certificate could not be read, when it could not. */
  error: string;
  readAt: string;
  fromCache: boolean;
}

const FACT_KEYS: Array<keyof CertificateFacts> = [
  'documentKind', 'vesselName', 'officialNumber', 'imoNumber', 'callSign', 'flag', 'hailingPort',
  'lengthFt', 'breadthFt', 'depthFt', 'grossTons', 'netTons', 'propulsion', 'hullMaterial',
  'vesselType', 'vesselService', 'routePermitted', 'yearBuilt', 'ownerName', 'ownerAddress',
  'operatorName', 'operatorAddress', 'maxPersons', 'crewRequired', 'issueDate', 'expirationDate',
  'unreadable',
];

function emptyFacts(): CertificateFacts {
  const facts = {} as CertificateFacts;
  for (const key of FACT_KEYS) facts[key] = '';
  return facts;
}

function coerceFacts(raw: unknown): CertificateFacts | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Record<string, unknown>;
  let seen = 0;
  const facts = emptyFacts();
  for (const key of FACT_KEYS) {
    const value = source[key];
    if (typeof value === 'string') {
      facts[key] = value.trim();
      if (facts[key]) seen += 1;
    } else if (typeof value === 'number') {
      facts[key] = String(value);
      seen += 1;
    }
  }
  return seen > 0 ? facts : null;
}

/** The reader's answer, whether it came back at the top level or inside a gateway envelope. */
function readFactsFromResponse(body: unknown): CertificateFacts | null {
  const direct = coerceFacts(body);
  if (direct) return direct;
  if (body && typeof body === 'object') {
    const envelope = body as Record<string, unknown>;
    const nested = coerceFacts(envelope.payload) || coerceFacts(envelope.output) || coerceFacts(envelope.result);
    if (nested) return nested;
  }
  return null;
}

/* ── Cache: a certificate file never changes, so it is read once per device ── */

interface CacheEntry {
  facts: CertificateFacts;
  readAt: string;
}

function readCache(): Record<string, CacheEntry> {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CacheEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeCache(entries: Record<string, CacheEntry>): void {
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(entries));
  } catch { /* a full or blocked store only costs a re-read */ }
}

export function cachedCertificateFacts(fileUrl: string): CacheEntry | null {
  const url = (fileUrl || '').trim();
  if (!url) return null;
  const entry = readCache()[url];
  return entry && entry.facts ? entry : null;
}

const inFlight = new Map<string, Promise<CertificateRead>>();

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
    if (!response.ok) throw new Error(`${response.status}`);
    return await response.json();
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Reads one certificate. `force` re-reads a document that is already cached,
 * which is what the "Refresh From Source Documents" button does.
 */
export async function readCertificate(
  kind: CertificateKind,
  file: { fileUrl: string; vessel: string },
  options?: { force?: boolean; cacheOnly?: boolean },
): Promise<CertificateRead> {
  const fileUrl = (file.fileUrl || '').trim();
  const base: CertificateRead = { kind, fileUrl, facts: null, error: '', readAt: '', fromCache: false };
  if (!fileUrl) {
    return { ...base, error: `The ${kind} record in the compliance library has no file attached, so nothing could be read from it.` };
  }

  if (!options?.force) {
    const cached = cachedCertificateFacts(fileUrl);
    if (cached) return { ...base, facts: cached.facts, readAt: cached.readAt, fromCache: true };
  }
  if (options?.cacheOnly) return base;

  const existing = inFlight.get(fileUrl);
  if (existing && !options?.force) return existing;

  const request = (async (): Promise<CertificateRead> => {
    const body = { documentUrl: fileUrl, documentKind: kind, vesselName: file.vessel || '' };
    let facts: CertificateFacts | null = null;
    let failure = '';
    try {
      facts = readFactsFromResponse(await postToReader(`/api/taskade/webhooks/${READER_FLOW_ID}/run`, body));
    } catch (e) {
      failure = e instanceof Error ? e.message : 'unavailable';
    }
    if (!facts) {
      try {
        facts = readFactsFromResponse(await postToReader(DIRECT_ENDPOINT, body));
        failure = '';
      } catch (e) {
        failure = e instanceof Error ? e.message : 'unavailable';
      }
    }
    if (!facts) {
      return {
        ...base,
        error: `The ${kind} could not be read${failure ? ` (${failure})` : ''}. Nothing was filled in from it.`,
      };
    }
    if ((facts.unreadable || '').trim()) {
      return { ...base, facts, readAt: new Date().toISOString(), error: `The ${kind} text could not be read: ${facts.unreadable.trim()}` };
    }
    const readAt = new Date().toISOString();
    const cache = readCache();
    cache[fileUrl] = { facts, readAt };
    writeCache(cache);
    return { ...base, facts, readAt };
  })();

  inFlight.set(fileUrl, request);
  try {
    return await request;
  } finally {
    inFlight.delete(fileUrl);
  }
}

/* ── Turning printed certificate text into CG-2692 answers ── */

function firstNumber(value: string): string {
  const match = (value || '').match(/\d+(?:\.\d+)?/);
  return match ? match[0] : '';
}

function feet(value: string): string {
  const n = firstNumber(value);
  return n ? `${n} ft` : '';
}

function tonnage(value: string): string {
  const n = firstNumber(value);
  return n ? `${n} GT` : '';
}

/** A COD prints mechanical propulsion as a yes/no, so it is written out in words. */
function propulsionText(value: string): string {
  const clean = (value || '').trim();
  if (!clean) return '';
  if (/^y(es)?$/i.test(clean)) return 'Mechanical propulsion';
  if (/^n(o)?$/i.test(clean)) return '';
  return clean;
}

function address(value: string): string {
  return (value || '').replace(/\s*,\s*/g, ', ').trim();
}

export interface CertificateValue {
  key: string;
  value: string;
  source: 'coi' | 'cod';
}

/**
 * The CG-2692 answers these two certificates support, in precedence order: the
 * COI is the authority on service, type and propulsion, the COD on the official
 * number, dimensions, tonnage, flag and ownership. The caller keeps the first
 * value it is given for a field, so the order below is the precedence.
 */
export function certificateValues(coi: CertificateFacts | null, cod: CertificateFacts | null): CertificateValue[] {
  const out: CertificateValue[] = [];
  const push = (key: string, value: string, source: 'coi' | 'cod') => {
    const clean = (value || '').trim();
    if (clean) out.push({ key, value: clean, source });
  };

  if (cod) push('vesselName', cod.vesselName, 'cod');
  if (coi) push('vesselName', coi.vesselName, 'coi');
  if (coi) {
    push('vesselService', coi.vesselService, 'coi');
    push('vesselType', coi.vesselType, 'coi');
    push('propulsion', propulsionText(coi.propulsion), 'coi');
  }
  if (cod) {
    push('officialNumber', cod.officialNumber, 'cod');
    push('flag', cod.flag, 'cod');
    push('vesselLength', feet(cod.lengthFt), 'cod');
    push('grossTonnage', tonnage(cod.grossTons), 'cod');
    push('ownerName', cod.ownerName, 'cod');
    push('ownerAddress', address(cod.ownerAddress), 'cod');
    push('operatorName', cod.operatorName, 'cod');
    push('operatorAddress', address(cod.operatorAddress), 'cod');
  }
  if (coi) {
    push('officialNumber', coi.officialNumber, 'coi');
    push('flag', coi.flag, 'coi');
    push('vesselLength', feet(coi.lengthFt), 'coi');
    push('grossTonnage', tonnage(coi.grossTons), 'coi');
    push('ownerName', coi.ownerName, 'coi');
    push('ownerAddress', address(coi.ownerAddress), 'coi');
    push('operatorName', coi.operatorName, 'coi');
    push('operatorAddress', address(coi.operatorAddress), 'coi');
  }
  if (cod) {
    push('propulsion', propulsionText(cod.propulsion), 'cod');
    push('vesselService', cod.vesselService, 'cod');
    push('vesselType', cod.vesselType, 'cod');
  }
  return out;
}

/** A short line naming what the reader found on a certificate, for the source list. */
export function certificateSummary(facts: CertificateFacts | null): string {
  if (!facts) return '';
  const parts = [
    facts.officialNumber ? `Official no. ${facts.officialNumber}` : '',
    firstNumber(facts.lengthFt) ? `${firstNumber(facts.lengthFt)} ft` : '',
    firstNumber(facts.grossTons) ? `${firstNumber(facts.grossTons)} GT` : '',
    facts.vesselService || '',
  ].filter(Boolean);
  return parts.join(' · ');
}
