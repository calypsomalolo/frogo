import type { GenesisNode } from '@/lib/genesis-data';
import { getCachedNodes } from '@/lib/rowCache';
import { getFieldNumber, getFieldValue } from '@/lib/genesis-data/fields';

export const SERVICE_SETTINGS_PROJECT_ID = '8MAtJ98ZXrcXRfUT';

export type ServiceSetting = {
  id: string;
  boat: string;
  /** The register row this interval was made on, when it names one. */
  equipmentId: string;
  component: string;
  serviceType: string;
  hourInterval: number | null;
  calendarIntervalDays: number | null;
  meter: string;
  notes: string;
};

const value = (node: GenesisNode, key: string) => getFieldValue(node, key, `/attributes/${key}`) ?? '';

export function asServiceSetting(node: GenesisNode): ServiceSetting {
  return {
    id: node.id,
    boat: value(node, '@boatcf'),
    equipmentId: value(node, '@eqidcf'),
    component: value(node, '@compcf'),
    serviceType: value(node, '@svcfcf'),
    hourInterval: getFieldNumber(node, '@hrint', '/attributes/@hrint'),
    calendarIntervalDays: getFieldNumber(node, '@dayint', '/attributes/@dayint'),
    meter: value(node, '@metercf'),
    notes: value(node, '@notecf'),
  };
}

export async function loadServiceSettings(): Promise<ServiceSetting[]> {
  const nodes = await getCachedNodes(SERVICE_SETTINGS_PROJECT_ID);
  return nodes.map(asServiceSetting).filter((setting) => setting.boat && setting.component && setting.serviceType);
}

/**
 * The saved interval a work order belongs to.
 *
 * A setting that names the equipment it was made on wins, so two units in the same
 * category on one boat keep their own intervals. A setting saved before equipment ids
 * existed still matches on the work order's system and service text, as it always did.
 */
export function settingForRow(
  row: { boat: string; system: string; item: string; equipmentId?: string },
  settings: ServiceSetting[],
) {
  const boat = row.boat.trim().toLowerCase();
  const component = `${row.system} ${row.item}`.trim().toLowerCase();
  const matches = settings.filter((setting) => setting.boat.trim().toLowerCase() === boat && component.includes(setting.component.trim().toLowerCase()) && component.includes(setting.serviceType.trim().toLowerCase()));
  const unit = (row.equipmentId ?? '').trim().toLowerCase();
  if (unit) {
    const exact = matches.find((setting) => setting.equipmentId.trim().toLowerCase() === unit);
    if (exact) return exact;
  }
  return matches.find((setting) => !setting.equipmentId.trim()) ?? matches[0] ?? null;
}
