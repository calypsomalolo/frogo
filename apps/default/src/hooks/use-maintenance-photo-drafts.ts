import { useRef, useState, type SetStateAction } from 'react';
import { buildPhotoDraft, type PhotoDraft } from '@/components/WorkOrderPhotoSection';
import { uploadPhoto, retainMaintenancePhotos, synchronizeMaintenancePhotos, type UploadedPhoto } from '@/lib/workOrderPhotos';

/** Stage bytes before uploading; only a confirmed primary save enables attachment. */
export function useMaintenancePhotoDrafts(boat: string, person: string, phase?: 'before' | 'during' | 'after') {
  const [photos, updatePhotos] = useState<UploadedPhoto[]>([]);
  const selection = useRef<UploadedPhoto[]>([]);
  const setPhotos = (next: SetStateAction<UploadedPhoto[]>) => {
    selection.current = typeof next === 'function' ? next(selection.current) : next;
    updatePhotos(selection.current);
  };
  const drafts = useRef<PhotoDraft[]>([]);
  const scope = useRef(crypto.randomUUID());
  const capture = async (file: File): Promise<UploadedPhoto> => {
    const draft = await buildPhotoDraft(file);
    if (!drafts.current.some((item) => item.key === draft.key)) drafts.current.push(draft);
    await retainMaintenancePhotos('', scope.current, boat, person, [draft], phase, false);
    const uploaded = await uploadPhoto(draft.file);
    const stored = drafts.current.find((item) => item.key === draft.key);
    if (stored) stored.uploaded = uploaded;
    return uploaded;
  };
  const retain = async (id: string, submissionKey: string, readyToAttach: boolean) => {
    const selected = drafts.current.filter((draft) => !draft.uploaded || selection.current.some((photo) => photo.url === draft.uploaded?.url));
    await retainMaintenancePhotos(id, submissionKey || scope.current, boat, person, selected, phase, readyToAttach);
  };
  const stage = (id: string, key = '') => retain(id, key, false);
  const commit = async (id: string, key = '') => {
    await retain(id, key, true);
    void synchronizeMaintenancePhotos().catch((error) => window.dispatchEvent(new CustomEvent('frogo:photo-sync-error', { detail: String(error) })));
  };
  return { photos, setPhotos, capture, stage, commit, submissionKey: scope.current };
}
