import { createNode, deleteNode, getNodes, updateNode, trackManifestOperation } from './manifestPersistence';
import { getFieldValue, getFieldNumber } from '@/lib/genesis-data/fields';
import type { GenesisNode } from '@/lib/genesis-data';
import { CHECKINS_PROJECT_ID, PARTIES_PROJECT_ID, type ManifestCheckIn, type ManifestParty } from './manifestCheckins';

const T = {
  status: '/attributes/@tbsta', paidAt: '/attributes/@tbat1', paidBy: '/attributes/@tbby1',
  id: '/attributes/@tiid1', partyId: '/attributes/@tiprt', manifestKey: '/attributes/@tikey',
  boat: '/attributes/@tiboa', trip: '/attributes/@titrp', date: '/attributes/@tidat',
  category: '/attributes/@ticat', name: '/attributes/@tinam', quantity: '/attributes/@tiqty',
  updatedAt: '/attributes/@tiupd', closedAt: '/attributes/@tbclo',
};
export type TabCategory = 'drink' | 'retail' | 'photo' | 'other';
export interface TabItem {
  nodeId: string;
  itemId: string;
  partyId: string;
  manifestKey: string;
  category: TabCategory;
  name: string;
  quantity: number;
}
export interface TabSnapshot { opened: boolean; paid: boolean; closed: boolean; paidAt: string; paidBy: string; closedAt: string; items: TabItem[] }
export function groupTabItems(items: TabItem[]): { name: string; quantity: number }[] {
  const groups = new Map<string, { name: string; quantity: number }>();
  for (const item of items) {
    const key = item.name.trim().toLocaleLowerCase();
    const group = groups.get(key);
    if (group) group.quantity += item.quantity;
    else groups.set(key, { name: item.name.trim(), quantity: item.quantity });
  }
  return [...groups.values()];
}
function itemSignature(items: TabItem[]): string {
  return JSON.stringify(items.map(({ itemId, name, category, quantity }) => [itemId, name, category, quantity]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
}
export const TAB_CATEGORIES: Record<TabCategory, string> = { drink: 'Drinks', retail: 'Retail', photo: 'Photo packages', other: 'Other' };

function itemFromNode(node: GenesisNode): TabItem {
  return {
    nodeId: node.id, itemId: getFieldValue(node, T.id) ?? '',
    partyId: getFieldValue(node, T.partyId) ?? '', manifestKey: getFieldValue(node, T.manifestKey) ?? '',
    category: (({ Drinks: 'drink', Retail: 'retail', 'Photo packages': 'photo', Other: 'other' } as Record<string, TabCategory>)[getFieldValue(node, T.category) ?? ''] ?? (getFieldValue(node, T.category) || 'other')) as TabCategory,
    name: getFieldValue(node, T.name) ?? '', quantity: getFieldNumber(node, T.quantity) ?? 0,
  };
}
function tabStatus(node: GenesisNode): 'unpaid' | 'closed' | 'paid' {
  const value = (getFieldValue(node, T.status) ?? '').toLowerCase();
  return value === 'paid' ? 'paid' : value === 'closed' ? 'closed' : 'unpaid';
}
export function tabIsPaid(node: GenesisNode | undefined): boolean {
  return Boolean(node && tabStatus(node) === 'paid');
}
export async function readTabRows(): Promise<GenesisNode[]> { return getNodes(PARTIES_PROJECT_ID); }
export function tabFromRows(rows: GenesisNode[], partyId: string, manifestKey: string): TabSnapshot {
  const party = rows.find((row) => row.id === partyId && getFieldValue(row, '/attributes/@mpmid') === manifestKey);
  const items = rows.filter((row) => getFieldValue(row, T.partyId) === partyId && getFieldValue(row, T.manifestKey) === manifestKey && getFieldValue(row, T.id)).map(itemFromNode);
  const status = party ? tabStatus(party) : 'unpaid';
  return {
    opened: status === 'paid' || Boolean(party && (getFieldValue(party, T.status) ?? '').toLowerCase() === 'unpaid') || items.length > 0,
    paid: tabIsPaid(party), closed: Boolean(party && ['closed', 'paid'].includes((getFieldValue(party, T.status) ?? '').toLowerCase())),
    paidAt: party ? getFieldValue(party, T.paidAt) ?? '' : '',
    paidBy: party ? getFieldValue(party, T.paidBy) ?? '' : '',
    closedAt: party ? getFieldValue(party, T.closedAt) ?? '' : '',
    items,
  };
}
async function requireParty(checkIn: ManifestCheckIn, party: ManifestParty): Promise<GenesisNode> {
  if (!party.nodeId || !checkIn.checkInKey) throw new Error('This party is not saved yet.');
  const rows = await readTabRows();
  const found = rows.find((row) => row.id === party.nodeId && getFieldValue(row, '/attributes/@mpmid') === checkIn.checkInKey);
  if (!found) throw new Error('Party changed on another device. Refresh this tab.');
  return found;
}
async function markTabOpenImpl(checkIn: ManifestCheckIn, party: ManifestParty): Promise<void> {
  const current = await requireParty(checkIn, party);
  if (getFieldValue(current, T.status)) return;
  await updateNode(PARTIES_PROJECT_ID, current.id, { [T.status]: 'unpaid' });
}
function validateItem(input: { name: string; category: TabCategory; quantity: number }) {
  if (!input.name.trim()) throw new Error('Enter an item name.');
  if (!Object.keys(TAB_CATEGORIES).includes(input.category)) throw new Error('Choose an item category.');
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 9999) throw new Error('Quantity must be a whole number from 1 to 9999.');
}
async function saveTabItemImpl(checkIn: ManifestCheckIn, party: ManifestParty, input: { itemId?: string; name: string; category: TabCategory; quantity: number }): Promise<void> {
  const current = await requireParty(checkIn, party);
  if (tabIsPaid(current)) throw new Error('This tab is paid. Correct the payment status before changing items.');
  if (tabStatus(current) === 'closed') throw new Error('Reopen the tab before changing items.');
  validateItem(input);
  const fields = {
    '/text': input.name.trim(), [T.name]: input.name.trim(), [T.category]: input.category,
    [T.quantity]: String(input.quantity), [T.updatedAt]: new Date().toISOString(),
  };
  if (input.itemId) {
    const rows = await readTabRows();
    const item = rows.find((row) => getFieldValue(row, T.id) === input.itemId && getFieldValue(row, T.partyId) === party.nodeId && getFieldValue(row, T.manifestKey) === checkIn.checkInKey);
    if (!item) throw new Error('This item changed on another device. Refresh this tab.');
    await updateNode(PARTIES_PROJECT_ID, item.id, fields);
  } else {
    await createNode(PARTIES_PROJECT_ID, { ...fields, [T.id]: crypto.randomUUID(), [T.partyId]: party.nodeId as string,
      [T.manifestKey]: checkIn.checkInKey, [T.boat]: checkIn.boatId, [T.trip]: checkIn.tripKey, [T.date]: checkIn.tripDate });
  }
}
async function removeTabItemImpl(checkIn: ManifestCheckIn, party: ManifestParty, itemId: string): Promise<void> {
  const current = await requireParty(checkIn, party);
  if (tabIsPaid(current)) throw new Error('Correct the payment status before removing items.');
  if (tabStatus(current) === 'closed') throw new Error('Reopen the tab before removing items.');
  const rows = await readTabRows();
  const item = rows.find((row) => getFieldValue(row, T.id) === itemId && getFieldValue(row, T.partyId) === party.nodeId && getFieldValue(row, T.manifestKey) === checkIn.checkInKey);
  if (!item) throw new Error('This item changed on another device. Refresh this tab.');
  await deleteNode(PARTIES_PROJECT_ID, item.id);
}
async function setTabClosedImpl(checkIn: ManifestCheckIn, party: ManifestParty, closed: boolean, expectedItems?: TabItem[]): Promise<void> {
  const current = await requireParty(checkIn, party);
  if (tabIsPaid(current)) throw new Error('Correct the payment status before reopening this tab.');
  const status = tabStatus(current);
  if (closed && status === 'closed') throw new Error('This tab was closed on another device. Refresh to see the latest list.');
  if (!closed && status !== 'closed') throw new Error('This tab has already been reopened. Refresh to see the latest list.');
  if (closed) {
    const rows = await readTabRows();
    const actual = tabFromRows(rows, current.id, checkIn.checkInKey).items;
    if (actual.length && (!expectedItems || itemSignature(actual) !== itemSignature(expectedItems))) throw new Error('Items changed on another device. Review the updated list before closing.');
  }
  await updateNode(PARTIES_PROJECT_ID, current.id, { [T.status]: closed ? 'closed' : 'unpaid', [T.closedAt]: closed ? new Date().toISOString() : '' });
}
async function setTabPaymentImpl(checkIn: ManifestCheckIn, party: ManifestParty, paid: boolean, crewName: string): Promise<void> {
  const crew = crewName.trim();
  if (!crew) throw new Error('Sign in as a crew member before changing payment.');
  const manifestRows = await getNodes(CHECKINS_PROJECT_ID);
  const manifest = manifestRows.find((row) => getFieldValue(row, '/attributes/@mckey') === checkIn.checkInKey);
  if (!manifest || (getFieldValue(manifest, '/attributes/@mcsta') ?? '').toLowerCase() !== 'completed') throw new Error('Finish the final snorkel destination before settling tabs.');
  const current = await requireParty(checkIn, party);
  if (tabIsPaid(current) === paid) throw new Error('Payment changed on another device. Refresh this tab.');
  if (paid && tabStatus(current) !== 'closed') throw new Error('Close the tab and ring up the items in Square before marking Paid.');
  await updateNode(PARTIES_PROJECT_ID, current.id, {
    [T.status]: paid ? 'paid' : 'closed', [T.paidAt]: paid ? new Date().toISOString() : '', [T.paidBy]: paid ? crew : '',
  });
}

export interface OpenTabSummary {
  partyId: string;
  partyNumber: number;
  partyName: string;
  items: { name: string; quantity: number }[];
}

async function closeAllOpenTabsImpl(checkIn: ManifestCheckIn, parties: ManifestParty[]): Promise<OpenTabSummary[]> {
  const initialRows = await readTabRows();
  const tabsToClose = parties.flatMap((party) => {
    if (!party.nodeId) return [];
    const tab = tabFromRows(initialRows, party.nodeId, checkIn.checkInKey);
    return !tab.closed ? [{ party, items: tab.items }] : [];
  });
  for (const entry of tabsToClose) {
    const current = await requireParty(checkIn, entry.party);
    const status = tabStatus(current);
    if (status === 'closed' || status === 'paid') continue;
    const latestRows = await readTabRows();
    const latest = tabFromRows(latestRows, current.id, checkIn.checkInKey);
    if (itemSignature(latest.items) !== itemSignature(entry.items)) {
      throw new Error(`Party ${entry.party.partyNumber} changed on another device. Review the latest tabs before closing all.`);
    }
    await updateNode(PARTIES_PROJECT_ID, current.id, { [T.status]: 'closed', [T.closedAt]: new Date().toISOString() });
  }
  return tabsToClose.map(({ party, items }) => ({
    partyId: party.nodeId as string,
    partyNumber: party.partyNumber,
    partyName: party.partyName,
    items: groupTabItems(items),
  }));
}

export const markTabOpen = (...args: Parameters<typeof markTabOpenImpl>) => trackManifestOperation(() => markTabOpenImpl(...args));
export const saveTabItem = (...args: Parameters<typeof saveTabItemImpl>) => trackManifestOperation(() => saveTabItemImpl(...args));
export const removeTabItem = (...args: Parameters<typeof removeTabItemImpl>) => trackManifestOperation(() => removeTabItemImpl(...args));
export const setTabClosed = (...args: Parameters<typeof setTabClosedImpl>) => trackManifestOperation(() => setTabClosedImpl(...args));
export const setTabPayment = (...args: Parameters<typeof setTabPaymentImpl>) => trackManifestOperation(() => setTabPaymentImpl(...args));
export const closeAllOpenTabs = (...args: Parameters<typeof closeAllOpenTabsImpl>) => trackManifestOperation(() => closeAllOpenTabsImpl(...args));
