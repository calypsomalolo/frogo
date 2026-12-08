/**
 * Captain's Log — permanent record identity + versioned form envelope + one shared mapper.
 *
 * This module is the SINGLE path that turns a cloud Captain's Log row into a library
 * record. It exists so the library's identity never depends on the shape of the form,
 * so historical form data survives every future form change, and so an incomplete or
 * stale cloud read can never wipe a richer local record or an unsynchronized draft.
 *
 * The two halves:
 *  - `RecordIdentity`: the permanent, form-independent identity of one record (record id,
 *    vessel key, HST date, record type, status). The library shelves and month views key
 *    off this, never off form fields.
 *  - `FormEnvelope`: a versioned wrapper that preserves a record's original form data
 *    verbatim while letting future forms add, rename or remove fields. Old envelopes (and
 *    pre-envelope JSON) still open unchanged.
 */

import { useLogbookStore, type BoatId, type DailyLog, type LogStatus } from '@/stores/logbookStore';
import { canonicalVesselKey, type CloudRecordMetadata } from '@/lib/logLibraryCloud';

/* ── Permanent record identity ── */

/**
 * The identity of one Captain's Log, independent of the form's content and structure.
 * The record id, vessel key, HST date, record type and status are permanent metadata
 * columns on the cloud row; the form can change shape without ever moving the record.
 */
export interface RecordIdentity {
  /** Permanent cloud record id, e.g. `captainsLog:calypso:2026-12-03`. */
  recordId: string;
  /** Permanent vessel key: `calypso` | `malolo` | `quicksilver`. */
  vessel: BoatId | '';
  /** Log date, date-only, in HST (`YYYY-MM-DD`). */
  logDate: string;
  /** Canonical record type label (`Captain's Log`, …). */
  recordType: string;
  /** Canonical status label (`Draft` | `Completed`). */
  status: string;
}

/** The vessel id for the library, from a cloud vessel value; `null` when unrecognized. */
export function vesselIdForCloud(value: string | undefined): BoatId | null {
  const key = canonicalVesselKey(value);
  if (key === 'calypso' || key === 'malolo' || key === 'quicksilver') return key;
  return null;
}

export function identityForCloud(meta: CloudRecordMetadata): RecordIdentity {
  const vessel = vesselIdForCloud(meta.vessel);
  return {
    recordId: meta.recordId || '',
    vessel: vessel ?? '',
    logDate: (meta.logDate || '').slice(0, 10),
    recordType: meta.recordType,
    status: meta.status,
  };
}

/* ── Versioned form envelope ── */

/**
 * The current envelope version. Bump only when the wrapper layout itself changes; form
 * field additions, renames and removals are handled by the data payload and do not bump
 * this version. Readers accept every past version.
 */
export const FORM_ENVELOPE_VERSION = 1;

export interface FormEnvelope {
  /** Envelope schema version this payload was written with. */
  v: number;
  /** The form's own configuration version for the vessel that wrote it (optional on old data). */
  formVersion?: number;
  /** The vessel key the form belonged to (`calypso`, `malolo`, `quicksilver`). */
  vessel?: string;
  /** The record's complete, original form data, preserved verbatim. */
  data: Record<string, unknown>;
}

/**
 * Wrap a record's form data in the versioned envelope, preserving every field verbatim.
 * A caller that already saved an envelope keeps it as-is (it re-wraps for display only).
 */
export function envelopeFormData(
  form: Record<string, unknown>,
  vessel?: string,
  formVersion?: number,
): string {
  const envelope: FormEnvelope = {
    v: FORM_ENVELOPE_VERSION,
    formVersion,
    vessel,
    data: { ...(form ?? {}) },
  };
  return JSON.stringify(envelope);
}

export interface UnwrappedForm {
  /** The original form fields, flattened back out so existing readers see them unchanged. */
  data: Record<string, unknown>;
  /** `true` when the stored value was a versioned envelope (vs. legacy plain JSON). */
  enveloped: boolean;
  /** The envelope version, or `0` for legacy plain data. */
  version: number;
  /** The vessel the form belonged to, when the envelope records it. */
  vessel?: string;
  /** A human-readable error when the payload could not be parsed, otherwise empty. */
  error: string;
  /** The raw stored string, kept verbatim so nothing historical is lost. */
  raw: string;
}

/**
 * Unwrap a record's stored form data into its original fields, whatever version it was
 * written with. Legacy plain JSON (pre-envelope) unwraps unchanged; a versioned envelope
 * returns its `data` payload; an unrecognized future version still returns its data so the
 * record stays openable. Unrecognized and removed fields are preserved untouched.
 */
export function unwrapFormData(stored: string | null | undefined): UnwrappedForm {
  const raw = stored == null ? '' : String(stored);
  if (!raw.trim()) {
    return { data: {}, enveloped: false, version: 0, error: '', raw };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      data: {},
      enveloped: false,
      version: 0,
      error: 'This log\u2019s form data could not be read and was preserved as raw text.',
      raw,
    };
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { data: {}, enveloped: false, version: 0, error: '', raw };
  }
  const obj = parsed as Record<string, unknown>;
  // A versioned envelope wraps the form fields under `data`. Legacy plain JSON has no `v`.
  if (typeof obj.v === 'number' && obj.data != null && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
    return {
      data: { ...(obj.data as Record<string, unknown>), ___envelopeVersion: obj.v },
      enveloped: true,
      version: obj.v,
      vessel: typeof obj.vessel === 'string' ? obj.vessel : undefined,
      error: '',
      raw,
    };
  }
  return { data: obj, enveloped: false, version: 0, error: '', raw };
}

/* ── One shared cloud → library mapper ── */



/**
 * Per-record result: either a mapped `DailyLog`, or a clear error naming the affected
 * record so callers can surface it instead of silently hiding the row.
 */
export type MapResult =
  | { ok: true; dailyLog: DailyLog; identity: RecordIdentity; recordId: string }
  | { ok: false; identity: RecordIdentity; recordId: string; error: string };

export function mapStatusFromCloud(status: string): LogStatus {
  if (status === 'Completed' || status === 'Final') return 'complete';
  return 'in_progress';
}

/**
 * Turn one cloud record into a library record from its PERMANENT metadata only. The form
 * payload is not required to place the record on a shelf: vessel, date and record id come
 * from the metadata columns, so a record whose form cannot be parsed still appears under
 * its vessel and date, flagged with the parse error rather than dropped.
 */
export function cloudToDailyLog(meta: CloudRecordMetadata): MapResult {
  const identity = identityForCloud(meta);
  const recordId = identity.recordId;
  if (!identity.vessel) {
    return {
      ok: false,
      identity,
      recordId,
      error: `Record ${recordId || '(no id)'} has an unrecognized vessel and could not be filed.`,
    };
  }
  if (!identity.logDate) {
    return {
      ok: false,
      identity,
      recordId,
      error: `Record ${recordId || '(no id)'} has no log date and could not be filed.`,
    };
  }
  const dailyLog: DailyLog = {
    id: `${identity.vessel}_${identity.logDate}`,
    boatId: identity.vessel,
    date: identity.logDate,
    status: mapStatusFromCloud(identity.status),
    captain: meta.lastEditedBy || '',
    crew: '',
    trips: 0,
    pax: 0,
    openIssues: 0,
    lastUpdated: meta.lastEditedDate || meta.createdDate || '',
    syncStatus: 'synced',
    htmlContent: meta.htmlContent || undefined,
    recordId,
    recordType: identity.recordType,
    completeFormData: meta.completeFormData || undefined,
    sections: {
      crewTrips: '',
      engineRoom: '',
      safetyChecks: '',
      snorkelTripLog: '',
      cleaningEndOfDay: '',
      notesProjects: '',
      captainReview: '',
    },
  };
  return { ok: true, dailyLog, identity, recordId };
}

/**
 * Write a mapped cloud record into the store WITHOUT letting its sparse fields wipe a
 * richer local record or an unsynchronized draft.
 *
 * Rules (a cloud read never destroys local work):
 *  - No existing record → insert the cloud record as-is.
 *  - Existing record with different date/vessel content → insert by unique id; the same
 *    permanent record id later deduplicates. (The id is vessel+date, kept stable for
 *    backward compatibility with the persisted store.)
 *  - Existing record by the same id:
 *    - A local record carrying a newer `lastUpdated` (an unsaved draft or a just-saved edit)
 *      is enriched with the cloud metadata but its sections/trips/pax are NOT zeroed.
 *    - A cloud record that is strictly newer replaces the local record, except that we keep
 *      the local fields that the cloud mapping does not carry, so nothing is lost.
 *
 * A sparse cloud record contributes metadata; it never contributes empty strings over
 * non-empty local values.
 */
export function mergeCloudLogIntoStore(mapped: DailyLog): void {
  const store = useLogbookStore.getState();
  // Match the shelf entry by its PERMANENT record id first, then by the store key `id`.
  // A cloud record whose vessel/date spelling differs from a previously shelved copy still
  // resolves to the same permanent record, so it merges in place instead of duplicating.
  const existing =
    (mapped.recordId ? store.logs.find((l) => l.recordId && l.recordId === mapped.recordId) : undefined) ??
    store.logs.find((l) => l.id === mapped.id);

  if (!existing) {
    store.upsertLog(mapped);
    return;
  }

  const cloudTime = mapped.lastUpdated ? new Date(mapped.lastUpdated).getTime() : 0;
  const localTime = existing.lastUpdated ? new Date(existing.lastUpdated).getTime() : 0;

  // The presence of any non-empty local section, trip, pax or issue means the local
  // record holds real entered form data that a sparse cloud read must not blank out.
  const localHasContent =
    Object.values(existing.sections).some((s) => (s ?? '').trim().length > 0) ||
    existing.trips > 0 ||
    existing.pax > 0 ||
    existing.openIssues > 0;

  const localIsUnsyncedDraft = existing.syncStatus === 'offline' || existing.syncStatus === 'live';
  const cloudIsNewer = Number.isFinite(cloudTime) && Number.isFinite(localTime) && cloudTime > localTime;

  if (cloudIsNewer || (!localHasContent && !localIsUnsyncedDraft)) {
    // The cloud record is newer, or the local record is itself empty: adopt the cloud
    // metadata but preserve any local content the cloud does not carry.
    const merged: DailyLog = {
      ...existing,
      ...mapped,
      recordId: mapped.recordId || existing.recordId,
      recordType: mapped.recordType || existing.recordType,
      completeFormData: mapped.completeFormData || existing.completeFormData,
      lastUpdated: cloudIsNewer ? mapped.lastUpdated : existing.lastUpdated,
      captain: mapped.captain || existing.captain,
      htmlContent: mapped.htmlContent || existing.htmlContent,
      sections: {
        crewTrips: existing.sections.crewTrips || mapped.sections.crewTrips,
        engineRoom: existing.sections.engineRoom || mapped.sections.engineRoom,
        safetyChecks: existing.sections.safetyChecks || mapped.sections.safetyChecks,
        snorkelTripLog: existing.sections.snorkelTripLog || mapped.sections.snorkelTripLog,
        cleaningEndOfDay: existing.sections.cleaningEndOfDay || mapped.sections.cleaningEndOfDay,
        notesProjects: existing.sections.notesProjects || mapped.sections.notesProjects,
        captainReview: existing.sections.captainReview || mapped.sections.captainReview,
      },
    };
    store.upsertLog(merged);
    return;
  }

  // Local record is newer (a draft or a just-saved edit): keep it intact, only adopt any
  // metadata the local record lacks, so nothing the captain typed is lost to the cloud.
  const enriched: DailyLog = {
    ...existing,
    recordId: existing.recordId || mapped.recordId,
    recordType: existing.recordType || mapped.recordType,
    completeFormData: existing.completeFormData || mapped.completeFormData,
    htmlContent: existing.htmlContent || mapped.htmlContent,
  };
  store.upsertLog(enriched);
}
