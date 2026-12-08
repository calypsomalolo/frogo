import { createNode, getNodes, type GenesisNode } from '@/lib/genesis-data';
import { getFieldValue } from '@/lib/genesis-data/fields';

// One row per update, so a saved update can never overwrite an earlier one.
const UPDATE_PROJECT_ID = 'JfQagpqSXFZofzzj';

const FIELD = {
  workOrder: '/attributes/@suwo1',
  boat: '/attributes/@subt1',
  status: '/attributes/@sust1',
  percent: '/attributes/@supct',
  done: '/attributes/@sudon',
  remaining: '/attributes/@surem',
  parts: '/attributes/@supts',
  updatedBy: '/attributes/@suby1',
  updatedAt: '/attributes/@suat1',
  photos: '/attributes/@suurl',
} as const;

/** The six shared statuses, in crew order. Values match the select options on both projects. */
export const STATUS_OPTIONS = [
  { value: 'new', label: 'New' },
  { value: 'inprogress', label: 'In Progress' },
  { value: 'waitparts', label: 'Waiting for Parts' },
  { value: 'onhold', label: 'On Hold' },
  { value: 'review', label: 'Ready for Review' },
  { value: 'complete', label: 'Completed' },
] as const;

export type StatusValue = (typeof STATUS_OPTIONS)[number]['value'];

export const statusLabel = (value: string) => {
  const raw = value.trim().toLowerCase();
  const exact = STATUS_OPTIONS.find((option) => option.value === raw);
  if (exact) return exact.label;
  if (raw.includes('complete')) return 'Completed';
  if (raw.includes('progress')) return 'In Progress';
  if (raw.includes('part')) return 'Waiting for Parts';
  if (raw.includes('hold') || raw.includes('defer')) return 'On Hold';
  if (raw.includes('review')) return 'Ready for Review';
  if (raw.includes('schedul')) return 'Scheduled';
  if (!raw) return 'Open';
  return `${raw.charAt(0).toUpperCase()}${raw.slice(1)}`;
};

/** Maps whatever a work order currently carries onto one of the six shared statuses. */
export const toStatusValue = (value: string): StatusValue => {
  const raw = value.trim().toLowerCase();
  const exact = STATUS_OPTIONS.find((option) => option.value === raw);
  if (exact) return exact.value;
  if (raw.includes('complete')) return 'complete';
  if (raw.includes('progress')) return 'inprogress';
  if (raw.includes('part')) return 'waitparts';
  if (raw.includes('hold') || raw.includes('defer')) return 'onhold';
  if (raw.includes('review')) return 'review';
  return 'new';
};

export const isCompleteStatus = (value: string) => toStatusValue(value) === 'complete';

export type StatusUpdate = {
  id: string;
  workOrderId: string;
  status: string;
  percent: number | null;
  done: string;
  remaining: string;
  parts: string;
  updatedBy: string;
  updatedAt: string;
  photos: string[];
};

export type StatusUpdateDraft = {
  workOrderId: string;
  boat: string;
  status: StatusValue;
  percent: string;
  done: string;
  remaining: string;
  parts: string;
  updatedBy: string;
  photoUrls: string[];
};

const clampPercent = (value: string) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return Math.max(0, Math.min(100, Math.round(numeric)));
};

/** A one-line summary of an update, used on cards and in the work order's own fields. */
export const summarize = (update: { status: string; percent: number | null; done: string; remaining: string; parts: string }) => {
  const percentText = update.percent == null ? '' : `${update.percent}%`;
  return [statusLabel(update.status), percentText, update.done, update.remaining && `Remaining: ${update.remaining}`, update.parts && `Parts: ${update.parts}`]
    .filter(Boolean)
    .join(' · ');
};

/**
 * Appends one status update to the shared timeline. Returns the stored update so
 * the caller can mirror the latest status onto the work order record itself.
 */
export async function saveStatusUpdate(draft: StatusUpdateDraft): Promise<StatusUpdate> {
  const updatedAt = new Date().toISOString();
  const percent = clampPercent(draft.percent);
  const label = statusLabel(draft.status);
  const fields: Record<string, string> = {
    '/text': `${draft.boat || 'Fleet'} - ${label}${percent == null ? '' : ` ${percent}%`}`,
    [FIELD.workOrder]: draft.workOrderId,
    [FIELD.status]: draft.status,
    [FIELD.updatedAt]: updatedAt,
  };
  if (draft.boat) fields[FIELD.boat] = draft.boat;
  if (percent != null) fields[FIELD.percent] = String(percent);
  if (draft.done.trim()) fields[FIELD.done] = draft.done.trim();
  if (draft.remaining.trim()) fields[FIELD.remaining] = draft.remaining.trim();
  if (draft.parts.trim()) fields[FIELD.parts] = draft.parts.trim();
  if (draft.updatedBy.trim()) fields[FIELD.updatedBy] = draft.updatedBy.trim();
  if (draft.photoUrls.length) fields[FIELD.photos] = draft.photoUrls.join('\n');
  await createNode(UPDATE_PROJECT_ID, fields);
  return {
    id: `${draft.workOrderId}-${updatedAt}`,
    workOrderId: draft.workOrderId,
    status: draft.status,
    percent,
    done: draft.done.trim(),
    remaining: draft.remaining.trim(),
    parts: draft.parts.trim(),
    updatedBy: draft.updatedBy.trim(),
    updatedAt,
    photos: draft.photoUrls,
  };
}

const READ = {
  workOrder: ['Work Order ID', FIELD.workOrder],
  status: ['Status', FIELD.status],
  percent: ['Percent Complete', FIELD.percent],
  done: ['Work Completed', FIELD.done],
  remaining: ['Remaining Work', FIELD.remaining],
  parts: ['Parts Used or Needed', FIELD.parts],
  updatedBy: ['Updated By', FIELD.updatedBy],
  updatedAt: ['Updated At', FIELD.updatedAt],
  photos: ['Photo URLs', FIELD.photos],
} as const;

const read = (node: GenesisNode, keys: readonly string[]) => getFieldValue(node, ...keys) ?? '';

const time = (value: string) => {
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
};

const toUpdate = (node: GenesisNode): StatusUpdate => ({
  id: node.id,
  workOrderId: read(node, READ.workOrder).trim(),
  status: read(node, READ.status),
  percent: clampPercent(read(node, READ.percent)),
  done: read(node, READ.done),
  remaining: read(node, READ.remaining),
  parts: read(node, READ.parts),
  updatedBy: read(node, READ.updatedBy),
  updatedAt: read(node, READ.updatedAt),
  photos: read(node, READ.photos)
    .split('\n')
    .map((url) => url.trim())
    .filter(Boolean),
});

/** Every update saved against one work order by any crew member, newest first. */
export async function loadStatusUpdates(workOrderId: string): Promise<StatusUpdate[]> {
  if (!workOrderId) return [];
  const nodes = await getNodes(UPDATE_PROJECT_ID);
  return nodes
    .map(toUpdate)
    .filter((update) => update.workOrderId === workOrderId)
    .sort((a, b) => time(b.updatedAt) - time(a.updatedAt));
}

export const updateStamp = (value: string) => {
  const parsed = new Date(value);
  const valid = Number.isFinite(parsed.getTime());
  if (!valid) return 'Time not recorded';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(parsed);
};
