import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/* ── Destination categories ── */
export const CAPTURE_CATEGORIES = [
  { id: 'documents',        label: 'Documents',           color: '#38bdf8', icon: 'file' },
  { id: 'commission',       label: 'Commission Reports',  color: '#22c55e', icon: 'bar-chart' },
  { id: 'boat-log',         label: 'Boat Logs',           color: '#38bdf8', icon: 'clipboard' },
  { id: 'maintenance',      label: 'Maintenance Logs',    color: '#fb923c', icon: 'wrench' },
  { id: 'equipment',        label: 'Equipment Records',   color: '#a78bfa', icon: 'anchor' },
  { id: 'training',         label: 'Training Materials',  color: '#f472b6', icon: 'graduation' },
  { id: 'safety',           label: 'Safety Records',      color: '#ef4444', icon: 'shield' },
  { id: 'inventory',        label: 'Inventory',           color: '#fbbf24', icon: 'package' },
  { id: 'procurement',      label: 'Procurement',         color: '#34d399', icon: 'receipt' },
  { id: 'hr',               label: 'HR',                  color: '#818cf8', icon: 'users' },
  { id: 'guest-services',   label: 'Guest Services',      color: '#06b6d4', icon: 'smile' },
  { id: 'hospitality',      label: 'Hospitality',         color: '#e879f9', icon: 'coffee' },
  { id: 'fleet',            label: 'Fleet Records',       color: '#0ea5e9', icon: 'ship' },
] as const;

export type CaptureCategory = typeof CAPTURE_CATEGORIES[number]['id'];

export type ReviewStatus = 'pending' | 'approved' | 'needs-info' | 'filed' | 'archived';

export interface CapturedFile {
  id: string;
  title: string;
  category: CaptureCategory;
  date: string;
  uploadedBy: string;
  vessel: string;
  department: string;
  notes: string;
  tags: string[];
  relatedEmployee: string;
  relatedEquipment: string;
  fileType: string;
  fileName: string;
  fileDataUrl: string;       // base64 data URL for preview
  status: ReviewStatus;
  createdAt: string;
  frogoSuggestion: string;   // what Frogo recommended
}

export interface CaptureNotification {
  id: string;
  type: 'upload' | 'maintenance' | 'safety' | 'training' | 'needs-category';
  message: string;
  fileId: string;
  read: boolean;
  createdAt: string;
}

interface CaptureStore {
  files: CapturedFile[];
  notifications: CaptureNotification[];
  addFile: (f: CapturedFile) => void;
  updateFile: (id: string, partial: Partial<CapturedFile>) => void;
  deleteFile: (id: string) => void;
  addNotification: (n: CaptureNotification) => void;
  markNotifRead: (id: string) => void;
  clearNotifications: () => void;
}

export const useCaptureStore = create<CaptureStore>()(
  persist(
    (set) => ({
      files: [],
      notifications: [],
      addFile: (f) => set((s) => ({ files: [f, ...s.files] })),
      updateFile: (id, partial) =>
        set((s) => ({ files: s.files.map((f) => (f.id === id ? { ...f, ...partial } : f)) })),
      deleteFile: (id) => set((s) => ({ files: s.files.filter((f) => f.id !== id) })),
      addNotification: (n) => set((s) => ({ notifications: [n, ...s.notifications] })),
      markNotifRead: (id) =>
        set((s) => ({ notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) })),
      clearNotifications: () => set({ notifications: [] }),
    }),
    { name: 'frogo:captures' },
  ),
);

export function catMeta(id: CaptureCategory) {
  return CAPTURE_CATEGORIES.find((c) => c.id === id) || CAPTURE_CATEGORIES[0];
}
