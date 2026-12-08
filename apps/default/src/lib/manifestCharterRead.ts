/*
 * Reads a private charter passenger document (already uploaded to Frogo Media)
 * and returns the passenger names printed on it.
 *
 * The document is never touched - its file URL is handed to the "Charter
 * Manifest: Read Passenger Document" automation, which reads every page and
 * asks an AI step to extract each distinct passenger name. Nothing here
 * invents a passenger that is not listed - a document that cannot be read
 * comes back with `unreadable` set and an empty list.
 */

import { readDatedCharterRows } from './charterRows';
import { CharterHttpError, rateLimitDelay } from './charterRecovery';

const CHARTER_READER_FLOW_ID = '01M3J4EC3PRZ3N8A7KDQ87KGXE';
/* Reading a scanned multi-page document end to end (OCR + AI extraction) takes a while. */
const READ_TIMEOUT_MS = 120000;

export interface CharterPassengerRead {
  passengerId: string;
  fullName: string;
  lastName: string;
  sourceLine?: string;
  sourceRow?: number;
  sourcePage?: number;
  readerRow?: number;
  issue?: string;
}

export interface CharterReadResult {
  passengers: CharterPassengerRead[];
  rawText: string;
  sourceRows?: number;
  unmatchedRows?: number;
  /** Plain-language reason the document could not be read, when it could not. */
  unreadable: string;
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  return '';
}

function coercePassengers(raw: unknown): CharterPassengerRead[] {
  let source: unknown = raw;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(source)) return [];
  const passengers: CharterPassengerRead[] = [];
  source.forEach((entry, index) => {
    const row = entry && typeof entry === 'object' ? entry as Record<string, unknown> : {};
    const fullName = typeof row.fullName === 'string' ? row.fullName : '';
    const lastName = asText(row.lastName);
    passengers.push({
      passengerId: crypto.randomUUID(), fullName, lastName, readerRow: index + 1,
      ...(!fullName.trim() ? { issue: 'The reader returned a blank passenger name.' } : {}),
    });
  });
  return passengers;
}

/** The reader's answer, whether it came back at the top level or inside a gateway envelope. */
function readResultFromResponse(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== 'object') return null;
  const source = body as Record<string, unknown>;
  if (typeof source.passengersJson === 'string' || Array.isArray(source.passengersJson)) {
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
    if (!response.ok) {
      console.warn(`Charter OCR POST returned ${response.status}`);
      throw new CharterHttpError(response.status, rateLimitDelay(response.headers), 'Charter OCR');
    }
    return await response.json();
  } finally {
    window.clearTimeout(timer);
  }
}

/** Reads one charter document. `fileUrl` must already be a permanent Frogo Media reference. */
export async function readCharterDocument(file: { fileUrl: string; fileName: string }): Promise<CharterReadResult> {
  const fileUrl = (file.fileUrl || '').trim();
  const empty: CharterReadResult = { passengers: [], rawText: '', unreadable: '' };
  if (!fileUrl) {
    return { ...empty, unreadable: 'No charter document was uploaded, so nothing could be read.' };
  }

  const body = { documentUrl: fileUrl, filename: file.fileName || '' };
  // Never submit the same OCR job to a second endpoint after a timeout or 429.
  const result = readResultFromResponse(await postToReader(`/api/taskade/webhooks/${CHARTER_READER_FLOW_ID}/run`, body));
  if (!result) throw new Error('The reader returned no passenger result. Your uploaded document is retained; resume reading later.');

  const rawText = asText(result.rawText);
  const dated = readDatedCharterRows(rawText);
  if (dated.sourceRows > 0) {
    return {
      passengers: dated.passengers,
      rawText,
      sourceRows: dated.sourceRows,
      unmatchedRows: dated.unmatchedRows.length,
      unreadable: '',
    };
  }
  return {
    passengers: coercePassengers(result.passengersJson),
    rawText,
    unreadable: asText(result.unreadable),
  };
}
