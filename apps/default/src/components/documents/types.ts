import type { RegulatoryGroupId } from '@/lib/regulatoryDocumentRegister';

export interface DocumentCounts {
  /** Per regulatory category: how many documents, and how many need attention. */
  regulatory: Partial<Record<RegulatoryGroupId, { total: number; attention: number }>>;
}
