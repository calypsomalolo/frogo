import { createNode, getNodes, updateNode } from '@/lib/genesis-data';
import type { GenesisNode } from '@/lib/genesis-data';
import { getFieldValue } from '@/lib/genesis-data/fields';

const PROJECT_ID = 'TjPzMUKZ83vUSiVf';
const PREFIX = 'coiChecklist:';

const F = {
  text: '/text',
  note: '/attributes/note',
  vessel: 'Vessel',
  createdBy: 'Created By',
  createdDate: 'Created Date',
  lastEditedBy: 'Last Edited By',
  lastEditedDate: 'Last Edited Date',
  version: 'Version',
  recordId: 'Record ID',
  completeFormData: 'Complete HTML Form Data',
} as const;

export type CoiChecklistCloudState = {
  nodeId: string;
  recordId: string;
  vessel: string;
  checkedIds: string[];
  version: number;
  lastEditedDate: string;
  lastEditedBy: string;
};

export type CoiChecklistSaveResult = {
  success: boolean;
  state: CoiChecklistCloudState;
  conflict?: {
    serverVersion: number;
    lastEditedBy: string;
    lastEditedDate: string;
  };
};

function recordIdFor(vessel: string): string {
  return `${PREFIX}${vessel.trim().toLowerCase()}`;
}

function nodeToState(node: GenesisNode): CoiChecklistCloudState | null {
  const recordId = getFieldValue(node, F.recordId) ?? '';
  const payload = getFieldValue(node, F.completeFormData) ?? '';
  if (!recordId.startsWith(PREFIX) || !payload) return null;

  try {
    const saved = JSON.parse(payload) as Partial<CoiChecklistCloudState>;
    return {
      nodeId: node.id,
      recordId,
      vessel: saved.vessel || getFieldValue(node, F.vessel) || '',
      checkedIds: Array.isArray(saved.checkedIds) ? saved.checkedIds.filter((id): id is string => typeof id === 'string') : [],
      version: Number(getFieldValue(node, F.version) || saved.version || 1),
      lastEditedDate: saved.lastEditedDate || getFieldValue(node, F.lastEditedDate) || '',
      lastEditedBy: saved.lastEditedBy || getFieldValue(node, F.lastEditedBy) || '',
    };
  } catch {
    return null;
  }
}

async function loadRecord(vessel: string): Promise<CoiChecklistCloudState | null> {
  const nodes = await getNodes(PROJECT_ID);
  const recordId = recordIdFor(vessel);
  return nodes
    .map(nodeToState)
    .find((state): state is CoiChecklistCloudState => state !== null && state.recordId === recordId) ?? null;
}

export async function loadCoiChecklist(vessel: string): Promise<CoiChecklistCloudState | null> {
  return loadRecord(vessel);
}

export async function saveCoiChecklist(
  vessel: string,
  checkedIds: string[],
  clientVersion: number,
  updatedBy: string,
): Promise<CoiChecklistSaveResult> {
  const now = new Date().toISOString();
  const recordId = recordIdFor(vessel);
  const existing = await loadRecord(vessel);
  const normalizedVessel = vessel.trim();

  if (existing) {
    if (clientVersion > 0 && existing.version > clientVersion) {
      return {
        success: false,
        state: existing,
        conflict: {
          serverVersion: existing.version,
          lastEditedBy: existing.lastEditedBy || 'Another device',
          lastEditedDate: existing.lastEditedDate || now,
        },
      };
    }

    const nextVersion = existing.version + 1;
    const state: CoiChecklistCloudState = {
      nodeId: existing.nodeId,
      recordId,
      vessel: normalizedVessel,
      checkedIds: [...checkedIds],
      version: nextVersion,
      lastEditedDate: now,
      lastEditedBy: updatedBy,
    };

    await updateNode(PROJECT_ID, existing.nodeId, {
      [F.note]: `COI checklist progress for ${normalizedVessel}`,
      [F.vessel]: normalizedVessel,
      [F.lastEditedBy]: updatedBy,
      [F.lastEditedDate]: now,
      [F.version]: String(nextVersion),
      [F.recordId]: recordId,
      [F.completeFormData]: JSON.stringify(state),
    });

    return { success: true, state };
  }

  const state: CoiChecklistCloudState = {
    nodeId: '',
    recordId,
    vessel: normalizedVessel,
    checkedIds: [...checkedIds],
    version: 1,
    lastEditedDate: now,
    lastEditedBy: updatedBy,
  };

  await createNode(PROJECT_ID, {
    [F.text]: `${normalizedVessel} COI Prep Checklist`,
    [F.note]: `COI checklist progress for ${normalizedVessel}`,
    [F.vessel]: normalizedVessel,
    [F.createdBy]: updatedBy,
    [F.createdDate]: now,
    [F.lastEditedBy]: updatedBy,
    [F.lastEditedDate]: now,
    [F.version]: '1',
    [F.recordId]: recordId,
    [F.completeFormData]: JSON.stringify(state),
  });

  const created = await loadRecord(vessel);
  return { success: true, state: created ? { ...state, nodeId: created.nodeId } : state };
}
