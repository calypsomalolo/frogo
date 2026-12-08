import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, MouseEvent, PointerEvent, ReactNode, RefObject } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, CircleHelp, ClipboardList, Crosshair, FileText, Link2, Minus, Move, Plus, Search, ShipWheel, Wrench, X } from 'lucide-react';
import { getFieldNumber, getFieldValue } from '@/lib/genesis-data/fields';
import { createNode, getNodes, updateNode, type GenesisNode } from '@/lib/genesis-data';
import { uploadFile } from '@/lib/genesis-data/upload';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import type { ServiceForecast } from '@/lib/serviceForecast';
import { documentedServiceEvent, type ServiceEvent } from '@/lib/serviceHistory';
import { CalypsoHullArtwork, type NormalizedRegionPoint } from '@/components/CalypsoHullArtwork';

const LAYOUT_PROJECT_ID = 'YuAJjEuekzNgcNpw';
const BOATS = ['Calypso', 'Malolo', 'Quicksilver'] as const;
const MAP_LAYERS = ['Hull / Machinery', 'Main Deck', 'Upper Deck / Bridge', 'Observation Deck'] as const;
const SYSTEMS = ['General Maintenance', 'Main Engines', 'Generators', 'Cooling System', 'Fuel System', 'Transmissions', 'Impellers & Zincs', 'Batteries & Electrical', 'Plumbing', 'Rudders & Steering', 'EPIRB & Safety', 'Equipment Details'];
type Boat = typeof BOATS[number];
type MapLayer = typeof MAP_LAYERS[number];
type MapRecord = {
  id: string;
  title: string;
  boat: string;
  kind: string;
  mapLayer: string;
  geometryPath: string;
  reviewNote: string;
  layoutStatus: string;
  parentId: string;
  equipmentId: string;
  linkStatus: string;
  componentType: string;
  maintenanceSystem: string;
  model: string;
  serialNumber: string;
  photo: string;
  meterAssociation: string;
  serviceInterval: string;
  normalizedRegion: string;
  artworkUrl: string;
  inventoryStatus: string;
  x: number | null;
  y: number | null;
  width: number | null;
  height: number | null;
  notes: string;
};
export type VesselMapComponent = MapRecord;
type LinkAction = (recordId: string, equipmentId: string) => Promise<void>;
type ComponentAction = (component: MapRecord) => void;

type Props = {
  initialBoat: Boat;
  initialLayer?: MapLayer;
  maintenanceRows: MaintenanceRow[];
  serviceForecasts: Map<string, ServiceForecast>;
  onBack: () => void;
  onAddServiceRecord: ComponentAction;
  onNewWorkOrder: ComponentAction;
  onOpenRecord: (row: MaintenanceRow) => void;
  onLinkRecord: LinkAction;
  /** Information-only view: the map can be read and searched, but offers no editing. */
  readOnly?: boolean;
  /** Draws the map inside a screen that already has its own frame, instead of covering the page. */
  embedded?: boolean;
  /** Wording for the map's own back control, for a screen that is not Fleet Maintenance. */
  backLabel?: string;
};

const text = (node: GenesisNode, label: string, fieldId: string) => getFieldValue(node, label, `/attributes/${fieldId}`, fieldId) ?? '';
const title = (node: GenesisNode) => getFieldValue(node, '/text', 'text') ?? '';
const asMapRecord = (node: GenesisNode): MapRecord => ({
  id: node.id,
  title: title(node),
  boat: text(node, 'Boat', '@vboat'),
  kind: text(node, 'Record Type', '@vkind'),
  mapLayer: text(node, 'Map Layer', '@vdeck'),
  geometryPath: text(node, 'Geometry Path', '@vpath'),
  reviewNote: text(node, 'Review Note', '@vrevw'),
  layoutStatus: text(node, 'Layout Status', '@vstat'),
  parentId: text(node, 'Parent ID', '@vprnt'),
  equipmentId: text(node, 'Equipment ID', '@veqid'),
  linkStatus: text(node, 'Link Status', '@vlink'),
  componentType: text(node, 'Component Type', '@vtype'),
  maintenanceSystem: text(node, 'Maintenance System', '@vsyst'),
  model: text(node, 'Model', '@vmodl'),
  serialNumber: text(node, 'Serial Number', '@vserl'),
  photo: text(node, 'Equipment Photo', '@vphot'),
  meterAssociation: text(node, 'Meter Association', '@vmter'),
  serviceInterval: text(node, 'Service Interval', '@vintv'),
  normalizedRegion: text(node, 'Normalized Region', '@vreg1'),
  artworkUrl: text(node, 'Artwork URL', '@vimg1'),
  inventoryStatus: text(node, 'Inventory Status', '@varch'),
  x: getFieldNumber(node, 'X', '/attributes/@vxpos') || null,
  y: getFieldNumber(node, 'Y', '/attributes/@vypos') || null,
  width: getFieldNumber(node, 'Width', '/attributes/@vwidt'),
  height: getFieldNumber(node, 'Height', '/attributes/@vhght'),
  notes: text(node, 'Notes', '@vnote'),
});
const displayRecord = (row: MaintenanceRow) => row.item || row.title || row.system || 'Maintenance record';
const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
const mapLayerLabel = (layer: string) => layer === 'Hull / Machinery' ? 'Hull & Machinery' : layer === 'Upper Deck / Bridge' ? 'Upper Deck & Bridge' : layer;
const safeUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
};
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function FleetMaintenanceVesselMap(props: Props) {
  return <VesselMapBody key={`${props.readOnly ? 'read' : 'edit'}:${props.initialBoat}`} {...props} />;
}

function VesselMapBody({ initialBoat, initialLayer, maintenanceRows, serviceForecasts, onBack, onAddServiceRecord, onNewWorkOrder, onOpenRecord, onLinkRecord, readOnly = false, embedded = false, backLabel = 'Fleet Maintenance' }: Props) {
  const [nodes, setNodes] = useState<GenesisNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const initialCheck = useRef(false);
  const refresh = useCallback(async () => {
    if (!initialCheck.current) setLoading(true);
    try {
      setNodes(await getNodes(LAYOUT_PROJECT_ID));
      setError(null);
      setUpdatedAt(Date.now());
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error(String(cause)));
    } finally {
      initialCheck.current = true;
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const onReturn = () => { if (document.visibilityState !== 'hidden') void refresh(); };
    const timer = window.setInterval(onReturn, 5 * 60 * 1000);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [refresh]);
  const records = useMemo(() => nodes.map(asMapRecord), [nodes]);
  const [boat, setBoat] = useState<Boat>(initialBoat);
  const [selectedLayer, setSelectedLayer] = useState<MapLayer>(initialLayer ?? 'Hull / Machinery');
  const [compartmentId, setCompartmentId] = useState('');
  const [componentId, setComponentId] = useState('');
  const [query, setQuery] = useState('');
  const [placement, setPlacement] = useState<'compartment' | 'component' | 'moveComponent' | 'moveCompartment' | null>(null);
  const [placementPoint, setPlacementPoint] = useState<{ x: number; y: number } | null>(null);
  const [editMode, setEditMode] = useState<'newCompartment' | 'newComponent' | 'editCompartment' | 'rename' | null>(null);
  const [equipmentDialog, setEquipmentDialog] = useState<'create' | 'edit' | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [showExistingEquipment, setShowExistingEquipment] = useState(false);
  const [movingRecord, setMovingRecord] = useState<MapRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [linkSearch, setLinkSearch] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [showLinks, setShowLinks] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const svgRef = useRef<SVGSVGElement>(null!);
  const drag = useRef<{ pointerId: number; x: number; y: number; startX: number; startY: number; moved: boolean } | null>(null);

  const vesselRecord = records.find((row) => row.kind === 'Vessel' && row.boat === boat);
  const deckLayers = records.filter((row) => row.kind === 'Deck Layer' && row.boat === boat);
  const compartments = records.filter((row) => row.kind === 'Compartment' && row.boat === boat).sort((a, b) => a.title.localeCompare(b.title));
  const components = records.filter((row) => row.kind === 'Component' && row.boat === boat);
  const shownComponents = components.filter((row) => showArchived || row.inventoryStatus.toLowerCase() !== 'archived');
  const usesSavedPlan = boat === 'Calypso' && deckLayers.length > 0;
  const visibleCompartments = compartments.filter((row) => !usesSavedPlan || row.mapLayer === selectedLayer);
  const currentCompartment = compartments.find((row) => row.id === compartmentId);
  const currentComponent = components.find((row) => row.id === componentId);
  // Information-only view: editing entry points stay inert, not merely hidden, so a crew
  // member reading the layout cannot change a record through a control the map still shows.
  const canEdit = !readOnly;
  const visibleComponents = shownComponents.filter((row) => currentCompartment ? row.parentId === currentCompartment.id : !usesSavedPlan || row.mapLayer === selectedLayer);
  const filteredComponents = shownComponents.filter((row) => `${row.title} ${row.componentType} ${row.maintenanceSystem} ${row.serialNumber} ${row.equipmentId}`.toLowerCase().includes(query.toLowerCase()));
  const linkedRows = useMemo(() => currentComponent ? maintenanceRows.filter((row) => row.equipmentId === currentComponent.equipmentId) : [], [currentComponent, maintenanceRows]);
  const serviceEvents = useMemo(() => linkedRows.map(documentedServiceEvent).filter((event): event is ServiceEvent => event !== null).sort((a, b) => b.date.localeCompare(a.date)), [linkedRows]);
  const visibleEvents = serviceEvents.filter((event) => `${event.date} ${event.component} ${event.serviceType} ${event.workPerformed} ${event.person} ${event.notes}`.toLowerCase().includes(historySearch.toLowerCase()));
  const latestByType = useMemo(() => {
    const latest = new Map<string, ServiceEvent>();
    for (const event of serviceEvents) if (!latest.has(event.serviceType)) latest.set(event.serviceType, event);
    return [...latest.values()];
  }, [serviceEvents]);
  const openWorkOrders = linkedRows.filter((row) => !['complete', 'completed'].includes(row.status.trim().toLowerCase()));
  const relevantForecasts = linkedRows.map((row) => serviceForecasts.get(row.id)).filter((forecast): forecast is ServiceForecast => Boolean(forecast));
  const forecast = relevantForecasts.find((item) => item.intervalText || item.lastService || item.latestHours != null) ?? null;
  const selectedCountLabel = `${shownComponents.length} equipment item${shownComponents.length === 1 ? '' : 's'}`;
  const selectedDeckLayer = deckLayers.find((row) => row.mapLayer === selectedLayer);

  const reloadRecords = async (marker?: string) => {
    await refresh();
    const freshNodes = await getNodes(LAYOUT_PROJECT_ID);
    const fresh = freshNodes.map(asMapRecord);
    if (!marker) return null;
    return fresh.find((row) => row.equipmentId === marker) ?? null;
  };

  const setBoatUnverified = async () => {
    if (!vesselRecord) return;
    await updateNode(LAYOUT_PROJECT_ID, vesselRecord.id, { 'Layout Status': 'Layout needs verification' });
  };

  const createLayoutRecord = async (fields: Record<string, string>, marker: string) => {
    if (!canEdit) return null;
    await createNode(LAYOUT_PROJECT_ID, fields);
    await reloadRecords();
    const freshNodes = await getNodes(LAYOUT_PROJECT_ID);
    return freshNodes.map(asMapRecord).find((row) => row.equipmentId === marker) ?? null;
  };

  const handleCanvasClick = (event: MouseEvent<SVGSVGElement>) => {
    if (drag.current?.moved) {
      drag.current = null;
      return;
    }
    if (!canEdit || !placement) return;
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const screenX = (event.clientX - rect.left) * 1000 / rect.width;
    const screenY = (event.clientY - rect.top) * 520 / rect.height;
    const point = { x: Math.round(clamp((screenX - pan.x) / zoom, 20, 980)), y: Math.round(clamp((screenY - pan.y) / zoom, 20, 500)) };
    const currentPlacement = placement;
    setPlacement(null);
    if ((currentPlacement === 'moveComponent' || currentPlacement === 'moveCompartment') && movingRecord) {
      void moveRecord(movingRecord, point);
      setMovingRecord(null);
      return;
    }
    setPlacementPoint(point);
    setEditMode(currentPlacement === 'compartment' ? 'newCompartment' : currentPlacement === 'component' ? 'newComponent' : null);
  };

  const beginPan = (event: PointerEvent<SVGSVGElement>) => {
    if (placement || event.button !== 0) return;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, startX: pan.x, startY: pan.y, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const movePan = (event: PointerEvent<SVGSVGElement>) => {
    const active = drag.current;
    const svg = svgRef.current;
    if (!active || active.pointerId !== event.pointerId || !svg) return;
    const rect = svg.getBoundingClientRect();
    const dx = (event.clientX - active.x) * 1000 / rect.width;
    const dy = (event.clientY - active.y) * 520 / rect.height;
    if (Math.abs(dx) + Math.abs(dy) > 3) active.moved = true;
    setPan({ x: active.startX + dx, y: active.startY + dy });
  };
  const endPan = (event: PointerEvent<SVGSVGElement>) => {
    if (drag.current?.pointerId === event.pointerId) {
      const moved = drag.current.moved;
      drag.current = null;
      if (moved) window.setTimeout(() => { if (drag.current) drag.current.moved = false; }, 0);
    }
  };

  const saveCompartment = async (values: { name: string; width?: string; height?: string }) => {
    if (!canEdit || !values.name.trim()) return;
    if (currentCompartment && editMode === 'editCompartment') {
      const width = clamp(Number(values.width) || currentCompartment.width || 260, 100, 480);
      const height = clamp(Number(values.height) || currentCompartment.height || 110, 70, 300);
      setSaving(true);
      setMessage('');
      try {
        if (usesSavedPlan) await setBoatUnverified();
        const fields: Record<string, string> = { '/text': values.name.trim() };
        if (usesSavedPlan) Object.assign(fields, { Width: String(width), Height: String(height), 'Geometry Path': `M0 0 H${width} V${height} H0 Z`, 'Review Note': 'Edited region. Confirm its boundary against the vessel before relying on it.' });
        await updateNode(LAYOUT_PROJECT_ID, currentCompartment.id, fields);
        await refresh();
        setMessage('Space updated. Its boundary remains flagged for review.');
      } catch {
        setMessage('The space was not updated. Check your connection and try again.');
      } finally {
        setSaving(false);
        setEditMode(null);
      }
      return;
    }
    if (boat === 'Calypso' && !placementPoint) return;
    const marker = `MAP-COMPARTMENT-${crypto.randomUUID()}`;
    const width = clamp(Number(values.width) || 260, 100, 480);
    const height = clamp(Number(values.height) || 110, 70, 300);
    setSaving(true);
    setMessage('');
    try {
      if (usesSavedPlan) await setBoatUnverified();
      const layoutFields: Record<string, string> = {
        '/text': values.name.trim(), Boat: boat, 'Record Type': 'Compartment', 'Equipment ID': marker,
      };
      if (placementPoint) Object.assign(layoutFields, { X: String(placementPoint.x), Y: String(placementPoint.y), Width: String(width), Height: String(height) });
      if (usesSavedPlan) {
        layoutFields['Map Layer'] = selectedLayer;
        layoutFields['Geometry Path'] = `M0 0 H${width} V${height} H0 Z`;
        layoutFields['Review Note'] = 'Manager-placed region. Confirm its boundary against the vessel before relying on it.';
        if (selectedDeckLayer) layoutFields['Parent ID'] = selectedDeckLayer.id;
      }
      const created = await createLayoutRecord(layoutFields, marker);
      if (created) setCompartmentId(created.id);
      setPlacementPoint(null);
      setMessage(boat === 'Calypso' ? 'Space saved. Its boundary remains flagged for review against the vessel.' : 'Named space saved for this vessel.');
    } catch {
      setMessage('The space was not saved. Check your connection and try again.');
    } finally {
      setSaving(false);
      setEditMode(null);
    }
  };

  const saveComponent = async (values: { name: string; componentType?: string; system?: string; model?: string; serial?: string; notes?: string; photo?: File | null; meterAssociation?: string; serviceInterval?: string }) => {
    if (!canEdit || !values.name.trim() || !currentCompartment) return;
    setSaving(true);
    setMessage('');
    try {
      if (usesSavedPlan) await setBoatUnverified();
      const uploadedPhoto = values.photo ? await uploadFile(values.photo) : null;
      if (currentComponent) {
        const fields: Record<string, string> = {
          '/text': values.name.trim(), 'Component Type': values.componentType?.trim() ?? '', 'Maintenance System': values.system ?? '',
          Model: values.model?.trim() ?? '', 'Serial Number': values.serial?.trim() ?? '', Notes: values.notes?.trim() ?? '',
          'Meter Association': values.meterAssociation?.trim() ?? '', 'Service Interval': values.serviceInterval?.trim() ?? '',
        };
        if (uploadedPhoto) fields['Equipment Photo'] = uploadedPhoto.url;
        await updateNode(LAYOUT_PROJECT_ID, currentComponent.id, fields);
        await refresh();
        setMessage('Equipment details saved. Its equipment ID and linked maintenance history are unchanged.');
      } else {
        const equipmentId = `EQ-${crypto.randomUUID().toUpperCase()}`;
        const fields: Record<string, string> = {
          '/text': values.name.trim(), Boat: boat, 'Record Type': 'Component', 'Parent ID': currentCompartment.id,
          'Equipment ID': equipmentId, 'Link Status': 'Unlinked', 'Inventory Status': 'active',
        };
        const optional: Array<[string, string | undefined]> = [
          ['Component Type', values.componentType], ['Maintenance System', values.system], ['Model', values.model],
          ['Serial Number', values.serial], ['Notes', values.notes], ['Meter Association', values.meterAssociation],
          ['Service Interval', values.serviceInterval],
        ];
        for (const [key, value] of optional) if (value?.trim()) fields[key] = value.trim();
        if (uploadedPhoto) fields['Equipment Photo'] = uploadedPhoto.url;
        if (usesSavedPlan) {
          fields['Map Layer'] = selectedLayer;
          fields['Review Note'] = placementPoint ? 'Manager-entered location. Verify against the vessel before relying on it.' : 'Space assignment is saved; equipment position is not marked on the drawing.';
        }
        if (placementPoint) Object.assign(fields, { X: String(placementPoint.x), Y: String(placementPoint.y) });
        const created = await createLayoutRecord(fields, equipmentId);
        if (created) setComponentId(created.id);
        setMessage('Equipment saved. Link existing maintenance records only after confirming this is the same physical asset.');
      }
      setPlacementPoint(null);
      setEquipmentDialog(null);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Equipment was not saved. Check your connection and try again.');
    } finally {
      setSaving(false);
      setEditMode(null);
    }
  };


  const saveName = async (name: string) => {
    const target = currentComponent ?? currentCompartment;
    if (!canEdit || !target || !name.trim()) return;
    setSaving(true);
    setMessage('');
    try {
      await updateNode(LAYOUT_PROJECT_ID, target.id, { '/text': name.trim() });
      await refresh();
      setMessage('Name updated.');
    } catch {
      setMessage('The name was not updated. Check your connection and try again.');
    } finally {
      setSaving(false);
      setEditMode(null);
    }
  };

  const moveRecord = async (record: MapRecord, point: { x: number; y: number }) => {
    if (!canEdit) return;
    setSaving(true);
    setMessage('');
    try {
      await setBoatUnverified();
      await updateNode(LAYOUT_PROJECT_ID, record.id, { X: String(point.x), Y: String(point.y) });
      await refresh();
      setMessage(`${record.kind} moved. Layout marked as needing verification.`);
    } catch {
      setMessage('The position was not saved. Check your connection and try again.');
    } finally {
      setSaving(false);
      setPlacementPoint(null);
    }
  };

  const markVerified = async () => {
    if (!canEdit) return;
    if (!vesselRecord || compartments.length === 0) return;
    setSaving(true);
    setMessage('');
    try {
      await updateNode(LAYOUT_PROJECT_ID, vesselRecord.id, { 'Layout Status': 'Verified' });
      await refresh();
      setMessage('Layout marked verified. Recheck it against drawings or a physical survey after future edits.');
    } catch {
      setMessage('The verification status was not saved. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const updateLinkStatus = async (status: string) => {
    if (!canEdit || !currentComponent) return;
    await updateNode(LAYOUT_PROJECT_ID, currentComponent.id, { 'Link Status': status });
    await refresh();
  };

  const attachRecord = async (row: MaintenanceRow) => {
    if (!canEdit || !currentComponent) return;
    setSaving(true);
    setMessage('');
    try {
      await onLinkRecord(row.id, currentComponent.equipmentId);
      await updateLinkStatus('Linked');
      setMessage(`Linked ${displayRecord(row)} to ${currentComponent.title}.`);
    } catch {
      setMessage('The maintenance record was not linked. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const detachRecord = async (row: MaintenanceRow) => {
    if (!canEdit || !currentComponent) return;
    setSaving(true);
    setMessage('');
    try {
      await onLinkRecord(row.id, '');
      const remaining = linkedRows.filter((candidate) => candidate.id !== row.id);
      await updateLinkStatus(remaining.length ? 'Linked' : 'Unlinked');
      setMessage(`Unlinked ${displayRecord(row)}. The maintenance record remains unchanged otherwise.`);
    } catch {
      setMessage('The maintenance record was not unlinked. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const flagReview = async () => {
    if (!canEdit) return;
    try {
      await updateLinkStatus('Needs review');
      setMessage('This equipment is flagged for a manual record-link review.');
    } catch {
      setMessage('The review flag was not saved. Check your connection and try again.');
    }
  };

  const archiveEquipment = async () => {
    if (!canEdit || !currentComponent) return;
    setSaving(true);
    try {
      const archived = currentComponent.inventoryStatus.toLowerCase() !== 'archived';
      await updateNode(LAYOUT_PROJECT_ID, currentComponent.id, { 'Inventory Status': archived ? 'archived' : 'active' });
      await refresh();
      setMessage(archived ? 'Equipment archived. Its ID and maintenance history are retained.' : 'Equipment restored to the active inventory.');
    } catch {
      setMessage('The equipment status was not saved. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const moveEquipmentToSpace = async (item: MapRecord, spaceId: string) => {
    if (!canEdit) return;
    const space = compartments.find((row) => row.id === spaceId);
    if (!space) return;
    setSaving(true);
    try {
      if (usesSavedPlan) await setBoatUnverified();
      const fields: Record<string, string> = { 'Parent ID': space.id };
      if (usesSavedPlan) {
        fields['Map Layer'] = space.mapLayer;
        if (item.mapLayer !== space.mapLayer) Object.assign(fields, { X: '0', Y: '0' });
      }
      await updateNode(LAYOUT_PROJECT_ID, item.id, fields);
      await refresh();
      setCompartmentId(space.id);
      setComponentId('');
      setShowExistingEquipment(false);
      setMessage(`${item.title} moved to ${space.title}. Its equipment ID and linked history remain unchanged.`);
    } catch {
      setMessage('The equipment was not moved. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const saveHullRegion = async (spaceId: string, points: NormalizedRegionPoint[], name: string) => {
    if (!canEdit) return;
    const space = compartments.find((row) => row.id === spaceId && row.mapLayer === 'Hull / Machinery');
    if (!space || boat !== 'Calypso') throw new Error('Choose an existing Calypso Hull & Machinery space.');
    await setBoatUnverified();
    const fields: Record<string, string> = { 'Normalized Region': JSON.stringify(points.map((point) => [point.x, point.y])) };
    if (name.trim() && name.trim() !== space.title) fields['/text'] = name.trim();
    await updateNode(LAYOUT_PROJECT_ID, space.id, fields);
    await refresh();
  };

  const removeHullRegion = async (spaceId: string) => {
    if (!canEdit) return;
    const space = compartments.find((row) => row.id === spaceId && row.mapLayer === 'Hull / Machinery');
    if (!space || boat !== 'Calypso') throw new Error('Choose an existing Calypso Hull & Machinery space.');
    await setBoatUnverified();
    await updateNode(LAYOUT_PROJECT_ID, space.id, { 'Normalized Region': '' });
    await refresh();
  };

  const exactBoatRows = maintenanceRows.filter((row) => normalize(row.boat) === normalize(boat));
  const availableLinks = exactBoatRows
    .filter((row) => !row.equipmentId || row.equipmentId === currentComponent?.equipmentId)
    .filter((row) => `${displayRecord(row)} ${row.system} ${row.side ?? ''} ${row.status} ${row.history}`.toLowerCase().includes(linkSearch.toLowerCase()))
    .sort((a, b) => displayRecord(a).localeCompare(displayRecord(b)));

  return (
    <section
      className={
        embedded
          ? 'fleet-paper relative w-full overflow-y-auto overscroll-contain bg-[#F7F8FA] p-4 pb-10 text-gray-900'
          : 'fleet-paper fixed inset-0 z-[9990] w-full overflow-y-auto overscroll-contain bg-[#F7F8FA] p-4 pb-10 text-gray-900'
      }
    >
      <header className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm md:p-5">
        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-gray-500">
          <button type="button" onClick={onBack} className="min-h-11 rounded-lg px-2 text-black hover:bg-gray-100">{backLabel}</button>
          <ChevronRight size={16} aria-hidden="true" />
          <button type="button" aria-label="Back to Vessel" title="Back to Vessel" onClick={() => { setCompartmentId(''); setComponentId(''); }} className="min-h-11 rounded-lg px-2 text-black hover:bg-gray-100">{boat}</button>
          {boat === 'Calypso' && <><ChevronRight size={16} aria-hidden="true" /><button type="button" onClick={() => { setCompartmentId(''); setComponentId(''); }} className="min-h-11 rounded-lg px-2 text-black hover:bg-gray-100">{selectedLayer}</button></>}
          {currentCompartment && <><ChevronRight size={16} aria-hidden="true" /><button type="button" onClick={() => setComponentId('')} className="min-h-11 rounded-lg px-2 text-black hover:bg-gray-100">{currentCompartment.title}</button></>}
          {currentComponent && <><ChevronRight size={16} aria-hidden="true" /><span className="max-w-48 truncate px-1 font-black text-black">{currentComponent.title}</span></>}
          <button type="button" onClick={onBack} aria-label={`Back to ${backLabel}`} className="ml-auto flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3 text-[15px] font-bold text-gray-900 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500"><ArrowLeft size={20} aria-hidden="true" /><span>Back</span></button>
        </div>
        <div className="mt-3 flex flex-col gap-4 border-t border-gray-100 pt-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-black uppercase tracking-[0.2em] text-gray-500">Fleet Maintenance / Vessel Map</p>
            <h2 className="mt-1 text-2xl font-black text-black md:text-3xl">{currentComponent?.title ?? currentCompartment?.title ?? (boat === 'Calypso' ? 'Calypso maintenance map' : `${boat} spaces and equipment`)}</h2>
            <p className="mt-1 text-sm text-gray-600">{currentComponent ? 'Equipment details and linked maintenance records' : currentCompartment ? 'Compartment components and placement' : boat === 'Calypso' ? 'Four drawing layers · hull plan opens first' : 'User-defined compartments only'}</p>
          </div>
          {!currentComponent && <label className="flex min-h-12 items-center gap-2 rounded-xl border border-gray-300 bg-white px-3 text-sm font-bold text-gray-800"><span className="sr-only">Select vessel</span><ShipWheel size={17} /><select aria-label="Select vessel" value={boat} onChange={(event) => { setBoat(event.target.value as Boat); setSelectedLayer('Hull / Machinery'); setCompartmentId(''); setComponentId(''); setQuery(''); setPan({ x: 0, y: 0 }); setZoom(1); }} className="min-h-11 min-w-36 bg-transparent outline-none">{BOATS.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>}
        </div>
      </header>

      {error && updatedAt == null ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><p className="font-black">Could not load vessel layout.</p><p className="mt-1">{error.message}</p><button type="button" onClick={() => void refresh()} className="mt-3 min-h-11 rounded-lg border border-red-300 bg-white px-4 font-bold">Retry</button></div> : null}
      {error && updatedAt != null ? <p className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-600">The last layout refresh did not complete. <button type="button" onClick={() => void refresh()} className="font-bold text-black underline">Refresh now</button></p> : null}
      {loading && updatedAt == null ? <div className="h-56 animate-pulse rounded-2xl bg-gray-200" aria-label="Loading vessel layout" /> : null}
      {message && <p role="status" className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-semibold text-gray-700">{message}</p>}

      {!currentComponent && !currentCompartment && updatedAt != null && !error?.message && <>
        <div className="flex flex-col gap-3 rounded-2xl border border-orange-200 bg-orange-50 p-4 sm:flex-row sm:items-center">
          <CircleHelp className="shrink-0 text-orange-700" size={21} aria-hidden="true" />
          <div className="min-w-0 flex-1"><p className="font-black text-orange-950">{vesselRecord?.layoutStatus || 'Layout needs verification'}</p><p className="mt-1 text-sm leading-6 text-orange-900">{boat === 'Calypso' && deckLayers.length > 0 ? 'The supplied Hull & Machinery image is shown unchanged. Regions follow visible plan partitions; port/starboard assignments and interpreted boundaries remain flagged for crew review. Red revision marks are not treated as installed.' : `No Calypso drawing is shown for ${boat}. Spaces and equipment are stored by vessel name without a schematic.`}</p></div>
          {vesselRecord?.layoutStatus === 'Verified' && <span className="rounded-full border border-green-300 bg-green-50 px-3 py-1 text-xs font-black text-green-800">Crew marked verified</span>}
        </div>
        <div className={boat === 'Calypso' ? 'grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(18rem,0.8fr)]' : 'grid gap-4'}>
          {boat === 'Calypso' && deckLayers.length > 0 && <nav aria-label="Calypso plan layers" className="flex flex-wrap gap-2 lg:col-span-2">{MAP_LAYERS.map((item) => <button key={item} type="button" aria-pressed={selectedLayer === item} onClick={() => { setSelectedLayer(item); setCompartmentId(''); setComponentId(''); setPan({ x: 0, y: 0 }); setZoom(1); }} className={`min-h-11 rounded-xl border px-4 text-sm font-bold ${selectedLayer === item ? 'border-[#C6A86A] bg-[#FDF8EC] text-[#17212B]' : 'border-gray-300 bg-white text-[#52606D] hover:bg-gray-50'}`}>{mapLayerLabel(item)}</button>)}</nav>}
          {boat === 'Calypso' && selectedLayer === 'Hull / Machinery' && <CalypsoHullArtwork artworkUrl={safeUrl(selectedDeckLayer?.artworkUrl ?? '')} spaces={visibleCompartments} selectedSpaceId={compartmentId} showManagerTools={canEdit} busy={saving} onSelectSpace={(spaceId) => { setCompartmentId(spaceId); setComponentId(''); setMessage(''); }} onSaveRegion={saveHullRegion} onRemoveRegion={removeHullRegion} />}
          <SchematicBoard hidden={boat !== 'Calypso' || selectedLayer === 'Hull / Machinery'} title={mapLayerLabel(selectedLayer)} subtitle="Tap a space to open it. Drag to pan, use +/− to zoom." zoom={zoom} pan={pan} svgRef={svgRef} placement={placement === 'compartment'} basePath={boat === 'Calypso' ? selectedDeckLayer?.geometryPath ?? '' : ''} showOrientation={boat === 'Calypso'} onCanvasClick={handleCanvasClick} onPointerDown={beginPan} onPointerMove={movePan} onPointerUp={endPan} onZoom={(next) => setZoom(clamp(next, 0.65, 2.4))} onPan={(x, y) => setPan({ x, y })}>
            {visibleCompartments.map((row) => {
              const x = row.x ?? 200;
              const y = row.y ?? 180;
              const width = row.width ?? 220;
              const height = row.height ?? 100;
              const path = row.geometryPath || `M0 0 H${width} V${height} H0 Z`;
              const count = shownComponents.filter((item) => item.parentId === row.id).length;
              const label = row.title.replace(/^(Port|Starboard) /, '');
              return <g key={row.id} role="button" tabIndex={0} aria-label={`Open compartment ${row.title}${row.reviewNote ? `. Review required: ${row.reviewNote}` : ''}`} onClick={(event) => { event.stopPropagation(); if (placement) return; setCompartmentId(row.id); setComponentId(''); setMessage(''); }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setCompartmentId(row.id); } }} className="cursor-pointer outline-none"><title>{row.reviewNote || row.title}</title><path d={path} transform={`translate(${x} ${y})`} fill={row.id === compartmentId ? '#eff6ff' : '#ffffff'} stroke="#334155" strokeWidth="3" /><text x={x + width / 2} y={y + height / 2 + (count ? -4 : 5)} textAnchor="middle" fill="#111827" fontSize={width < 90 ? 11 : 14} fontWeight="700">{label}</text>{count > 0 && <text x={x + width / 2} y={y + height / 2 + 14} textAnchor="middle" fill="#475569" fontSize="10">{count} items</text>}{row.reviewNote && <circle cx={x + width - 9} cy={y + 10} r="6" fill="#f59e0b" aria-label="Review required" />}</g>;
            })}
            {usesSavedPlan && visibleComponents.filter((item) => item.x != null && item.y != null).map((item) => <g key={item.id} role="button" tabIndex={0} aria-label={`Open ${item.title}. ${item.reviewNote || 'Positioned on plan.'}`} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); if (placement) return; setComponentId(item.id); setCompartmentId(item.parentId); setShowLinks(false); setHistorySearch(''); }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setComponentId(item.id); setCompartmentId(item.parentId); } }} className="cursor-pointer outline-none"><title>{item.title}{item.reviewNote ? ` - ${item.reviewNote}` : ''}</title><circle cx={item.x ?? 0} cy={item.y ?? 0} r="34" fill="transparent" /><circle cx={item.x ?? 0} cy={item.y ?? 0} r="14" fill="#f59e0b" stroke="#111827" strokeWidth="3" /><text x={item.x ?? 0} y={(item.y ?? 0) + 5} textAnchor="middle" fill="#111827" fontSize="12" fontWeight="900">E</text></g>)}
          </SchematicBoard>
          <aside className="space-y-4">
            <section className="rounded-2xl border border-gray-200 bg-white p-4">
              <div className="flex items-start justify-between gap-3"><div><h3 className="font-black text-black">{canEdit ? 'Layout controls' : 'Vessel layout'}</h3><p className="mt-1 text-sm text-gray-600">{!canEdit ? 'Read-only. Layout changes are made in Fleet Maintenance by a manager.' : boat === 'Calypso' && selectedLayer === 'Hull / Machinery' ? 'Hull regions are edited in the manager-only map controls.' : 'Anyone using Fleet Maintenance can configure this map.'}</p></div><Crosshair size={19} className="text-gray-500" aria-hidden="true" /></div>
              {canEdit && <button type="button" hidden={boat === 'Calypso' && selectedLayer === 'Hull / Machinery'} disabled={saving} onClick={() => { if (boat === 'Calypso') { setPlacement('compartment'); setMessage('Tap the schematic where the space should go.'); } else { setPlacementPoint(null); setEditMode('newCompartment'); } }} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-4 text-sm font-black text-[#17212B] hover:bg-[#FBF1DC] disabled:opacity-60"><Plus size={17} />{boat === 'Calypso' ? 'Place space on plan' : 'Add named space'}</button>}
              <p className="mt-3 text-xs leading-5 text-gray-500">{boat === 'Calypso' && selectedLayer === 'Hull / Machinery' ? 'The hull artwork uses separate normalized overlays. Side assignments and interpreted boundaries remain flagged for crew review.' : boat === 'Calypso' ? 'Set a rough region on the plan, then verify its boundary in person. You can adjust the space later.' : 'Save spaces by name. No vessel drawing or map position is used for this boat.'}</p>
              {canEdit && boat === 'Calypso' && compartments.length > 0 && vesselRecord?.layoutStatus !== 'Verified' && <button type="button" disabled={saving} onClick={() => void markVerified()} className="mt-3 flex min-h-11 w-full items-center justify-center rounded-xl border border-green-300 bg-green-50 px-3 text-sm font-bold text-green-900 hover:bg-green-100 disabled:opacity-60">Mark verified after drawing or survey check</button>}
              {vesselRecord?.layoutStatus === 'Verified' && <p className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-xs font-semibold text-green-900">Check the layout against the boat before relying on it. Any position edit returns it to “Layout needs verification.”</p>}
            </section>
            <section className="rounded-2xl border border-gray-200 bg-white p-4">
              <h3 className="font-black text-black">Spaces on {boat === 'Calypso' ? mapLayerLabel(selectedLayer) : boat}</h3>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">{visibleCompartments.map((row) => <button key={row.id} type="button" onClick={() => { setCompartmentId(row.id); setComponentId(''); setMessage(''); }} className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-gray-200 px-3 text-left text-sm font-bold text-gray-900 hover:bg-gray-50"><span className="min-w-0 truncate">{row.title}</span>{row.reviewNote && <span className="shrink-0 rounded-full bg-orange-50 px-2 py-1 text-[10px] font-black text-orange-800">Review</span>}</button>)}</div>
            </section>
            <section className="rounded-2xl border border-gray-200 bg-white p-4">
              <div className="flex items-center justify-between gap-3"><div><h3 className="font-black text-black">Equipment list</h3><p className="mt-1 text-sm text-gray-600">{selectedCountLabel} · searchable list</p></div><ClipboardList size={19} className="text-gray-500" aria-hidden="true" /></div>
              <label className="mt-4 flex min-h-11 items-center gap-2 rounded-xl border border-gray-300 px-3"><Search size={16} className="text-gray-500" /><span className="sr-only">Search components</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search equipment" className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></label>
              <button type="button" onClick={() => setShowArchived((current) => !current)} className="mt-2 min-h-10 rounded-lg px-2 text-xs font-bold text-gray-700 underline">{showArchived ? 'Hide archived equipment' : 'Show archived equipment'}</button>
              <div className="mt-3 max-h-72 space-y-2 overflow-y-auto overscroll-contain">{filteredComponents.length === 0 ? <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">No equipment configured for {boat} yet.</p> : filteredComponents.map((item) => <button key={item.id} type="button" onClick={() => { if (item.mapLayer && MAP_LAYERS.includes(item.mapLayer as MapLayer)) setSelectedLayer(item.mapLayer as MapLayer); setCompartmentId(item.parentId); setComponentId(item.id); setShowLinks(false); setHistorySearch(''); }} className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-gray-200 px-3 py-2 text-left hover:bg-gray-50"><span className="min-w-0 flex-1"><span className="block truncate font-bold text-black">{item.title}</span><span className="block truncate text-xs text-gray-500">{item.maintenanceSystem || item.componentType || 'Equipment'} · {boat === 'Calypso' && selectedLayer === 'Hull / Machinery' ? 'Space assignment saved' : item.x != null && item.y != null ? 'Position saved' : 'Location needs review'} · {item.linkStatus || 'Unlinked'}</span>{item.reviewNote && <span className="mt-1 block line-clamp-2 text-xs text-amber-800">{item.reviewNote}</span>}</span><ChevronRight size={17} className="shrink-0 text-gray-400" /></button>)}</div>
            </section>
          </aside>
        </div>
      </>}

      {!currentComponent && currentCompartment && updatedAt != null && <>
        <section className="flex flex-col gap-3 rounded-2xl border border-orange-200 bg-orange-50 p-4 sm:flex-row sm:items-center"><CircleHelp size={21} className="shrink-0 text-orange-700" aria-hidden="true" /><div className="min-w-0 flex-1"><p className="font-black text-orange-950">{boat === 'Calypso' ? 'Layout needs verification' : 'Named space · no drawing'}</p><p className="mt-1 text-sm text-orange-900">{boat === 'Calypso' ? 'Equipment positions are user-entered. Compare this view with the vessel before treating them as accurate.' : `This is a named space on ${boat}. No Calypso drawing or map position is shown.`}</p></div>{canEdit ? <button type="button" onClick={() => setEditMode('editCompartment')} className="min-h-11 rounded-lg border border-orange-300 bg-white px-3 text-sm font-bold text-gray-900">Edit space</button> : null}</section>
        <div className={boat === 'Calypso' ? 'grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(18rem,0.8fr)]' : 'grid gap-4'}>
          {boat === 'Calypso' && selectedLayer === 'Hull / Machinery' && <CalypsoHullArtwork artworkUrl={safeUrl(selectedDeckLayer?.artworkUrl ?? '')} spaces={visibleCompartments} selectedSpaceId={currentCompartment.id} showManagerTools={false} busy={saving} onSelectSpace={(spaceId) => { setCompartmentId(spaceId); setComponentId(''); setMessage(''); }} onSaveRegion={saveHullRegion} onRemoveRegion={removeHullRegion} />}
          <SchematicBoard hidden={boat !== 'Calypso' || selectedLayer === 'Hull / Machinery'} title={`${currentCompartment.title} · exploded schematic`} subtitle="Place only after checking the physical component position. Drag to pan, use +/− to zoom." zoom={zoom} pan={pan} svgRef={svgRef} placement={Boolean(placement)} onCanvasClick={handleCanvasClick} onPointerDown={beginPan} onPointerMove={movePan} onPointerUp={endPan} onZoom={(next) => setZoom(clamp(next, 0.65, 2.4))} onPan={(x, y) => setPan({ x, y })}>
            {visibleComponents.every((item) => item.x == null || item.y == null) && <text x="500" y="255" textAnchor="middle" fill="#475569" fontSize="18">No component positions confirmed. Choose an item from the list.</text>}
            {visibleComponents.filter((item) => item.x != null && item.y != null).map((item, index) => {
              const x = item.x ?? 180 + (index % 3) * 250;
              const y = item.y ?? 180 + Math.floor(index / 3) * 120;
              const labelX = clamp(x + 28, 40, 870);
              const labelY = clamp(y - 12, 40, 495);
              return <g key={item.id} role="button" tabIndex={0} aria-label={`Open component ${item.title}`} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); if (placement) return; setComponentId(item.id); setShowLinks(false); setHistorySearch(''); }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setComponentId(item.id); } }} className="cursor-pointer outline-none"><path d={`M ${x} ${y} L ${labelX + 90} ${labelY + 7}`} stroke="#64748b" strokeWidth="2" strokeDasharray="5 5" /><circle cx={x} cy={y} r="12" fill="#f59e0b" stroke="#111827" strokeWidth="3" /><rect x={labelX} y={labelY - 13} width="190" height="42" rx="8" fill="#fff" stroke="#111827" strokeWidth="2" /><text x={labelX + 10} y={labelY + 13} fill="#111827" fontSize="14" fontWeight="700">{item.title.slice(0, 24)}</text></g>;
            })}
          </SchematicBoard>
          <aside className="space-y-4">
            <section className="rounded-2xl border border-gray-200 bg-white p-4"><div className="flex items-center justify-between gap-3"><div><h3 className="font-black text-black">{currentCompartment.title}</h3><p className="mt-1 text-sm text-gray-600">{visibleComponents.length} equipment item{visibleComponents.length === 1 ? '' : 's'}</p></div><div className="flex gap-2"><button type="button" hidden={!canEdit} onClick={() => setEditMode('editCompartment')} aria-label="Edit space" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-gray-200"><FileText size={17} /></button><button type="button" hidden={!canEdit || boat !== 'Calypso' || selectedLayer === 'Hull / Machinery'} disabled={saving} onClick={() => { setMovingRecord(currentCompartment); setPlacement('moveCompartment'); setMessage('Tap a new position for this space.'); }} aria-label="Move space on plan" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-gray-200"><Move size={17} /></button></div></div><button type="button" hidden={!canEdit} disabled={saving} onClick={() => { setEquipmentDialog('create'); setShowExistingEquipment(false); setPlacementPoint(null); }} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-4 text-sm font-black text-[#17212B] hover:bg-[#FBF1DC] disabled:opacity-60"><Plus size={17} />{boat === 'Calypso' && selectedLayer === 'Hull / Machinery' ? 'Add Equipment' : 'Create New Equipment'}</button><button type="button" hidden={!canEdit} disabled={saving} onClick={() => setShowExistingEquipment((open) => !open)} className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-gray-300 px-3 text-sm font-bold text-gray-800"><Link2 size={16} />{showExistingEquipment ? 'Hide existing equipment' : 'Link Existing Equipment'}</button></section>
            <section className="rounded-2xl border border-gray-200 bg-white p-4"><div className="flex items-center justify-between gap-3"><h3 className="font-black text-black">Equipment</h3><button type="button" onClick={() => setShowArchived((current) => !current)} className="min-h-10 rounded-lg px-2 text-xs font-bold text-gray-700 underline">{showArchived ? 'Hide archived' : 'Show archived'}</button></div><div className="mt-3 space-y-2">{visibleComponents.length === 0 ? <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">No equipment added yet.</p> : visibleComponents.map((item) => <button key={item.id} type="button" onClick={() => setComponentId(item.id)} className="flex min-h-16 w-full items-center gap-3 rounded-xl border border-gray-200 px-3 py-2 text-left hover:bg-gray-50">{item.photo && safeUrl(item.photo) && !/\.(heic|heif)(\?|$)/i.test(item.photo) ? <img src={safeUrl(item.photo)} alt={`${item.title} photo`} className="h-12 w-12 shrink-0 rounded-lg object-cover" /> : <Wrench size={18} className="shrink-0 text-gray-500" />}<span className="min-w-0 flex-1"><span className="block truncate font-bold text-black">{item.title}</span><span className="block truncate text-xs text-gray-500">{item.componentType || item.maintenanceSystem || 'Equipment'} · {item.linkStatus || 'No records linked'}{item.inventoryStatus.toLowerCase() === 'archived' ? ' · Archived' : ''}</span>{item.reviewNote && <span className="mt-1 block line-clamp-2 text-xs text-amber-800">Review: {item.reviewNote}</span>}</span><ChevronRight size={17} className="shrink-0 text-gray-400" /></button>)}</div></section>
            {showExistingEquipment && <section className="rounded-2xl border border-gray-200 bg-white p-4"><h3 className="font-black text-black">Link Existing Equipment</h3><p className="mt-1 text-sm text-gray-600">Choose an existing {boat} item to move here. Its equipment ID and maintenance history stay attached.</p><div className="mt-3 space-y-2">{components.filter((item) => item.parentId !== currentCompartment.id && item.inventoryStatus.toLowerCase() !== 'archived').length === 0 ? <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">No other active equipment is available for this vessel.</p> : components.filter((item) => item.parentId !== currentCompartment.id && item.inventoryStatus.toLowerCase() !== 'archived').map((item) => <button key={item.id} type="button" disabled={saving} onClick={() => void moveEquipmentToSpace(item, currentCompartment.id)} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-gray-200 px-3 text-left text-sm font-bold text-gray-900 hover:bg-gray-50 disabled:opacity-60"><span className="min-w-0 truncate">{item.title}<span className="ml-2 text-xs font-medium text-gray-500">{item.linkStatus || 'Unlinked'}</span></span><span className="shrink-0 text-emerald-800">Move here →</span></button>)}</div></section>}
          </aside>
        </div>
      </>}

      {currentComponent && updatedAt != null && <>
        <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.7fr)]">
          <div className="space-y-4">
            <section className="rounded-2xl border border-gray-200 bg-white p-4 md:p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><p className="text-xs font-black uppercase tracking-[0.18em] text-gray-500">{currentComponent.componentType || 'Equipment'}{currentComponent.maintenanceSystem ? ` · ${currentComponent.maintenanceSystem}` : ''}</p><h3 className="mt-2 break-words text-2xl font-black text-black">{currentComponent.title}</h3><p className="mt-2 break-all text-xs font-bold text-gray-500">Equipment ID: {currentComponent.equipmentId || 'Not assigned'} · maintenance links are explicit</p></div><div className="flex flex-wrap gap-2">{canEdit && <><button type="button" onClick={() => setEquipmentDialog('edit')} className="min-h-11 rounded-lg border border-gray-300 px-3 text-sm font-bold">Edit Equipment</button><button type="button" disabled={saving} onClick={() => void archiveEquipment()} className="min-h-11 rounded-lg border border-gray-300 px-3 text-sm font-bold">{currentComponent.inventoryStatus.toLowerCase() === 'archived' ? 'Restore' : 'Archive'}</button></>}{canEdit && boat === 'Calypso' && selectedLayer !== 'Hull / Machinery' && <button type="button" onClick={() => { setComponentId(''); setMovingRecord(currentComponent); setPlacement('moveComponent'); setMessage(`Tap a new position for ${currentComponent.title}.`); }} className="min-h-11 rounded-lg border border-gray-300 px-3 text-sm font-bold">{currentComponent.x == null || currentComponent.y == null ? 'Set position on plan' : 'Move on schematic'}</button>}<button type="button" onClick={() => { setComponentId(''); setShowLinks(false); }} className="min-h-11 rounded-lg border border-gray-300 px-3 text-sm font-bold">Back to space</button></div></div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2"><Identity label="Model" value={currentComponent.model} /><Identity label="Serial number" value={currentComponent.serialNumber} /><Identity label="Meter association" value={currentComponent.meterAssociation} /><Identity label="Service interval" value={currentComponent.serviceInterval} /><Identity label="Linked record count" value={linkedRows.length ? String(linkedRows.length) : 'No records linked'} /><Identity label="Link status" value={currentComponent.linkStatus || 'Unlinked'} /></div>
              <label className="mt-4 block text-sm font-bold text-gray-800"><span className="mb-1 block">Space</span><select disabled={!canEdit} value={currentCompartment?.id ?? currentComponent.parentId} onChange={(event) => void moveEquipmentToSpace(currentComponent, event.target.value)} className="min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 disabled:opacity-70"><option value="" disabled>Select a space</option>{compartments.map((space) => <option key={space.id} value={space.id}>{space.title}</option>)}</select></label>
              {currentComponent.photo && safeUrl(currentComponent.photo) && (/\.(heic|heif)(\?|$)/i.test(currentComponent.photo) ? <a href={safeUrl(currentComponent.photo)} target="_blank" rel="noreferrer" className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-gray-300 px-3 text-sm font-bold">Open equipment photo</a> : <img src={safeUrl(currentComponent.photo)} alt={`${currentComponent.title} equipment`} className="mt-4 max-h-64 w-full rounded-xl object-contain bg-gray-50" />)}
              {currentComponent.reviewNote && <p className="mt-4 rounded-xl border border-orange-200 bg-orange-50 p-3 text-sm leading-6 text-orange-900">Review needed: {currentComponent.reviewNote}</p>}
              {currentComponent.notes && <p className="mt-4 whitespace-pre-wrap rounded-xl bg-gray-50 p-3 text-sm leading-6 text-gray-700">{currentComponent.notes}</p>}
              {!readOnly && <div className="mt-4 flex flex-col gap-2 sm:flex-row"><button type="button" onClick={() => onAddServiceRecord(currentComponent)} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-4 text-sm font-black text-[#17212B]"><ClipboardList size={17} />Add Service Record</button><button type="button" onClick={() => onNewWorkOrder(currentComponent)} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 text-sm font-black text-gray-900"><Wrench size={17} />New Work Order</button></div>}
            </section>
            <section className="rounded-2xl border border-gray-200 bg-white p-4 md:p-5"><div className="flex items-start justify-between gap-3"><div><h3 className="font-black text-black">Service history</h3><p className="mt-1 text-sm text-gray-600">Only completed records linked by this map key appear here. Unlinked candidates remain review-only.</p></div><FileText size={18} className="text-gray-500" aria-hidden="true" /></div>{latestByType.length > 0 && <div className="mt-3 grid gap-2 sm:grid-cols-2"><p className="sm:col-span-2 text-xs font-black uppercase tracking-wide text-gray-500">Last service by type</p>{latestByType.map((event) => <div key={event.serviceType} className="min-w-0 rounded-xl bg-gray-50 px-3 py-2"><p className="truncate text-xs font-bold text-gray-700">{event.serviceType}</p><p className="mt-1 truncate text-sm font-black text-gray-900">{event.date} · {event.workPerformed}</p></div>)}</div>}<label className="mt-3 flex min-h-11 items-center gap-2 rounded-xl border border-gray-300 px-3"><Search size={16} className="text-gray-500" /><span className="sr-only">Search service history</span><input value={historySearch} onChange={(event) => setHistorySearch(event.target.value)} placeholder="Search service history" className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></label><div className="mt-3 divide-y divide-gray-100">{visibleEvents.length === 0 ? <p className="py-4 text-sm text-gray-600">{serviceEvents.length ? 'No service events match this search.' : 'No service recorded.'}</p> : visibleEvents.map((event) => { const source = linkedRows.find((row) => row.id === event.sourceRowId); return <article key={event.id} className="py-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-bold text-black">{event.workPerformed}</p><p className="mt-1 text-sm text-gray-600">{event.date}{event.hours ? ` · ${event.hours} hours` : ''}{event.person ? ` · ${event.person}` : ''}</p></div><span className="rounded-full bg-green-50 px-2.5 py-1 text-xs font-black text-green-800">Completed</span></div>{event.notes && <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-700">{event.notes}</p>}{source && <button type="button" onClick={() => onOpenRecord(source)} className="mt-2 min-h-11 text-sm font-bold text-gray-800 underline">Open source maintenance record</button>}</article>; })}</div></section>
            <section className="rounded-2xl border border-gray-200 bg-white p-4 md:p-5"><h3 className="font-black text-black">Open work orders</h3><div className="mt-3 divide-y divide-gray-100">{openWorkOrders.length === 0 ? <p className="py-3 text-sm text-gray-600">No open work orders are linked to this component.</p> : openWorkOrders.map((row) => <button key={row.id} type="button" onClick={() => onOpenRecord(row)} className="flex min-h-14 w-full items-center justify-between gap-3 py-3 text-left"><span className="min-w-0"><span className="block truncate font-bold text-black">{displayRecord(row)}</span><span className="mt-1 block text-xs text-gray-600">{row.status || 'Open'}{row.due ? ` · Due ${row.due.slice(0, 10)}` : ''}{row.priority ? ` · ${row.priority}` : ''}</span></span><ChevronRight size={17} className="shrink-0 text-gray-400" /></button>)}</div></section>
            <section className="rounded-2xl border border-gray-200 bg-white p-4 md:p-5"><h3 className="font-black text-black">Photos and attachments</h3>{linkedRows.flatMap((row) => row.documents.split(/[\n,]+/).map((url) => ({ row, url: url.trim() }))).filter((item) => safeUrl(item.url)).length === 0 ? <p className="mt-2 text-sm text-gray-600">No linked attachments are recorded.</p> : <div className="mt-3 space-y-2">{linkedRows.flatMap((row) => row.documents.split(/[\n,]+/).map((url) => ({ row, url: url.trim() }))).filter((item) => safeUrl(item.url)).map((item, index) => <a key={`${item.row.id}-${index}`} href={safeUrl(item.url)} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-2 rounded-lg border border-gray-200 px-3 text-sm font-bold text-gray-800 hover:bg-gray-50"><FileText size={16} />{item.url.split('/').pop() || 'Open attachment'}</a>)}</div>}</section>
          </div>
          <aside className="space-y-4">
            <section className="rounded-2xl border border-gray-200 bg-white p-4"><h3 className="font-black text-black">Meter and service forecast</h3>{forecast ? <div className="mt-3 space-y-2 text-sm"><p><span className="font-bold text-gray-600">Meter:</span> {forecast.meterLabel}</p><p><span className="font-bold text-gray-600">Latest reading:</span> {forecast.latestRange ? `${forecast.latestRange[0]}–${forecast.latestRange[1]} hours` : forecast.latestHours == null ? 'Not available' : `${forecast.latestHours} hours`}{forecast.latestReadingDate ? ` · ${forecast.latestReadingDate}` : ''}</p><p><span className="font-bold text-gray-600">Reading source:</span> {forecast.latestReadingSource ? <a href={safeUrl(forecast.latestReadingSource)} target="_blank" rel="noreferrer" className="underline">Captain’s Log</a> : 'Not linked'}</p><p><span className="font-bold text-gray-600">Last service:</span> {forecast.lastService ? `${forecast.lastService.date}${forecast.baselineRange ? ` · ${forecast.baselineRange[0]}–${forecast.baselineRange[1]} hours` : forecast.baselineHours != null ? ` · ${forecast.baselineHours} hours` : ''}` : 'Not recorded'}</p><p><span className="font-bold text-gray-600">Interval:</span> {forecast.intervalText || 'Not configured'}</p><p><span className="font-bold text-gray-600">Hours remaining:</span> {forecast.hoursRemaining == null ? 'Not available' : forecast.hoursRemaining <= 0 ? `${Math.abs(forecast.hoursRemaining)} hours past interval` : `${forecast.hoursRemaining} hours`}</p><p><span className="font-bold text-gray-600">Estimated service date:</span> {forecast.estimatedDueDate || forecast.calendarDueDate || 'Not available'}</p>{forecast.stale && <p className="rounded-lg bg-orange-50 px-3 py-2 text-xs font-bold text-orange-900">Latest meter reading may be stale.</p>}{forecast.status === 'unavailable' && <p className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700">No verified meter association or interval is available for this record.</p>}</div> : <p className="mt-2 text-sm leading-6 text-gray-600">No forecast is shown until a linked maintenance record has a configured interval and verified meter association.</p>}</section>
            <section className="rounded-2xl border border-gray-200 bg-white p-4"><div className="flex items-start justify-between gap-3"><div><h3 className="font-black text-black">Existing maintenance records</h3><p className="mt-1 text-sm leading-5 text-gray-600">Review records for {boat} and link only the same physical component. Nothing is auto-matched.</p></div><Link2 size={18} className="text-gray-500" aria-hidden="true" /></div>{canEdit ? <button type="button" onClick={() => setShowLinks((open) => !open)} className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-gray-300 px-3 text-sm font-bold">{showLinks ? 'Hide record review' : 'Review and link records'}<ArrowRight size={16} /></button> : null}{canEdit && showLinks && <div className="mt-3"><label className="flex min-h-11 items-center gap-2 rounded-xl border border-gray-300 px-3"><Search size={16} className="text-gray-500" /><span className="sr-only">Search existing maintenance records</span><input value={linkSearch} onChange={(event) => setLinkSearch(event.target.value)} placeholder="Search boat records" className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></label><p className="mt-2 text-xs leading-5 text-gray-500">Confirm the vessel, system, side, and item before linking. Linking only adds this equipment ID to the existing row.</p><button type="button" onClick={() => void flagReview()} className="mt-2 min-h-10 text-xs font-bold text-orange-800 underline">Flag component for manual review</button><div className="mt-2 max-h-96 space-y-2 overflow-y-auto overscroll-contain">{availableLinks.length === 0 ? <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">No matching unlinked records found.</p> : availableLinks.map((row) => { const linked = row.equipmentId === currentComponent.equipmentId; return <article key={row.id} className="rounded-xl border border-gray-200 p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="break-words text-sm font-bold text-black">{displayRecord(row)}</p><p className="mt-1 break-words text-xs text-gray-600">{row.boat}{row.system ? ` · ${row.system}` : ''}{row.side ? ` · ${row.side}` : ''}</p><p className="mt-1 text-xs text-gray-500">{row.status || 'Status not recorded'}{row.due ? ` · ${row.due.slice(0, 10)}` : ''}</p></div><span className="shrink-0 rounded-full bg-gray-100 px-2 py-1 text-[10px] font-black text-gray-700">{linked ? 'Linked' : 'Review'}</span></div><button type="button" disabled={saving} onClick={() => void (linked ? detachRecord(row) : attachRecord(row))} className="mt-2 min-h-10 w-full rounded-lg border border-gray-300 px-3 text-xs font-black disabled:opacity-60">{linked ? 'Unlink record' : 'Link this record after review'}</button></article>; })}</div></div>}</section>
          </aside>
        </section>
      </>}

      {equipmentDialog && <EquipmentDialog initial={equipmentDialog === 'edit' ? currentComponent ?? null : null} busy={saving} onCancel={() => setEquipmentDialog(null)} onSave={(values) => void saveComponent(values)} />}
      {editMode && <RecordDialog mode={editMode} title={editMode === 'newCompartment' ? 'Add space' : editMode === 'editCompartment' ? 'Edit space' : editMode === 'newComponent' ? 'Add equipment' : currentComponent ? 'Rename equipment' : 'Rename space'} initialName={editMode === 'rename' || editMode === 'editCompartment' ? currentComponent?.title ?? currentCompartment?.title ?? '' : ''} initialWidth={currentCompartment?.width ?? 260} initialHeight={currentCompartment?.height ?? 110} showGeometry={boat === 'Calypso'} busy={saving} position={placementPoint} onCancel={() => { setEditMode(null); setPlacementPoint(null); }} onSave={(values) => { if (editMode === 'newCompartment' || editMode === 'editCompartment') void saveCompartment(values); else if (editMode === 'newComponent') void saveComponent(values); else void saveName(values.name); }} />}

      {placement && <div className="fixed bottom-4 left-1/2 z-50 flex w-[calc(100%_-_2rem)] max-w-xl -translate-x-1/2 items-center gap-3 rounded-2xl border border-gray-300 bg-white p-3 shadow-xl"><Move size={18} className="shrink-0 text-gray-700" /><p className="min-w-0 flex-1 text-sm font-bold text-gray-900">{placement === 'compartment' ? 'Tap the canvas to place a compartment.' : 'Tap the canvas to place or move a component.'}</p><button type="button" onClick={() => { setPlacement(null); setPlacementPoint(null); }} aria-label="Cancel placement" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-gray-200"><X size={17} /></button></div>}
    </section>
  );
}

type EquipmentValues = { name: string; componentType?: string; system?: string; model?: string; serial?: string; notes?: string; photo?: File | null; meterAssociation?: string; serviceInterval?: string };

function EquipmentDialog({ initial, busy, onCancel, onSave }: { initial: MapRecord | null; busy: boolean; onCancel: () => void; onSave: (values: EquipmentValues) => void }) {
  const [name, setName] = useState(initial?.title ?? '');
  const [componentType, setComponentType] = useState(initial?.componentType ?? '');
  const [system, setSystem] = useState(initial?.maintenanceSystem ?? '');
  const [model, setModel] = useState(initial?.model ?? '');
  const [serial, setSerial] = useState(initial?.serialNumber ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [meterAssociation, setMeterAssociation] = useState(initial?.meterAssociation ?? '');
  const [serviceInterval, setServiceInterval] = useState(initial?.serviceInterval ?? '');
  const [photo, setPhoto] = useState<File | null>(null);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) return;
    onSave({ name: name.trim(), componentType, system, model, serial, notes, photo, meterAssociation, serviceInterval });
  };
  return <div className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-3"><form onSubmit={submit} className="max-h-[92dvh] w-full max-w-xl overflow-y-auto overscroll-contain rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-gray-500">{initial ? 'Equipment record' : 'New equipment'}</p><h3 className="mt-1 text-xl font-black text-black">{initial ? 'Edit Equipment' : 'Create New Equipment'}</h3><p className="mt-1 text-sm text-gray-600">Only a name is required. Vessel and space come from your current selection.</p></div><button type="button" aria-label="Close equipment form" onClick={onCancel} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-gray-200"><X size={17} /></button></div><label className="mt-4 block text-sm font-bold text-gray-800"><span className="mb-1 block">Equipment name <span className="text-red-700">*</span></span><input autoFocus required value={name} onChange={(event) => setName(event.target.value)} className="min-h-12 w-full rounded-xl border border-gray-300 px-3 text-base text-gray-900" /></label><div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="block text-sm font-bold text-gray-800"><span className="mb-1 block">Equipment type</span><input value={componentType} onChange={(event) => setComponentType(event.target.value)} placeholder="Engine, pump, battery…" className="min-h-11 w-full rounded-lg border border-gray-300 px-3" /></label><label className="block text-sm font-bold text-gray-800"><span className="mb-1 block">Maintenance system</span><select value={system} onChange={(event) => setSystem(event.target.value)} className="min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3"><option value="">Select if known</option>{SYSTEMS.map((item) => <option key={item} value={item}>{item}</option>)}</select></label><label className="block text-sm font-bold text-gray-800"><span className="mb-1 block">Make / model</span><input value={model} onChange={(event) => setModel(event.target.value)} className="min-h-11 w-full rounded-lg border border-gray-300 px-3" /></label><label className="block text-sm font-bold text-gray-800"><span className="mb-1 block">Serial number</span><input value={serial} onChange={(event) => setSerial(event.target.value)} className="min-h-11 w-full rounded-lg border border-gray-300 px-3" /></label><label className="block text-sm font-bold text-gray-800"><span className="mb-1 block">Meter association</span><input value={meterAssociation} onChange={(event) => setMeterAssociation(event.target.value)} placeholder="Port engine hours, generator meter…" className="min-h-11 w-full rounded-lg border border-gray-300 px-3" /></label><label className="block text-sm font-bold text-gray-800"><span className="mb-1 block">Service interval</span><input value={serviceInterval} onChange={(event) => setServiceInterval(event.target.value)} placeholder="Every 250 hours" className="min-h-11 w-full rounded-lg border border-gray-300 px-3" /></label></div><label className="mt-3 block text-sm font-bold text-gray-800"><span className="mb-1 block">Equipment photo</span><input type="file" accept="image/*" onChange={(event) => setPhoto(event.target.files?.[0] ?? null)} className="block min-h-11 w-full rounded-lg border border-gray-300 p-2 text-sm" />{photo && <span className="mt-1 block truncate text-xs text-gray-600">Selected: {photo.name}</span>}{initial?.photo && !photo && <span className="mt-1 block text-xs text-gray-600">A photo is already saved. Choose a new one to replace it.</span>}</label><label className="mt-3 block text-sm font-bold text-gray-800"><span className="mb-1 block">Notes</span><textarea value={notes} onChange={(event) => setNotes(event.target.value)} className="min-h-20 w-full rounded-lg border border-gray-300 p-3" /></label><div className="mt-5 flex gap-2"><button type="button" onClick={onCancel} className="min-h-12 flex-1 rounded-xl border border-gray-300 px-4 text-sm font-bold">Cancel</button><button disabled={busy || !name.trim()} type="submit" className="min-h-12 flex-1 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-4 text-sm font-black text-[#17212B] disabled:opacity-50">{busy ? 'Saving…' : initial ? 'Save Equipment' : 'Create Equipment'}</button></div></form></div>;
}

function SchematicBoard({ title, subtitle, zoom, pan, svgRef, placement, hidden = false, basePath = '', showOrientation = false, onCanvasClick, onPointerDown, onPointerMove, onPointerUp, onZoom, onPan, children }:  { title: string; subtitle: string; zoom: number; pan: { x: number; y: number }; svgRef: RefObject<SVGSVGElement>; placement: boolean; hidden?: boolean; basePath?: string; showOrientation?: boolean; onCanvasClick: (event: MouseEvent<SVGSVGElement>) => void; onPointerDown: (event: PointerEvent<SVGSVGElement>) => void; onPointerMove: (event: PointerEvent<SVGSVGElement>) => void; onPointerUp: (event: PointerEvent<SVGSVGElement>) => void; onZoom: (zoom: number) => void; onPan: (x: number, y: number) => void; children: ReactNode }) {
  return <section hidden={hidden} className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm"><header className="flex flex-col gap-2 border-b border-gray-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><div><h3 className="font-black text-black">{title}</h3><p className="mt-1 text-xs text-gray-600">{subtitle}</p></div><div className="flex items-center gap-1"><button type="button" onClick={() => onZoom(zoom - 0.15)} aria-label="Zoom out" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-gray-200"><Minus size={17} /></button><span className="min-w-12 text-center text-xs font-bold tabular-nums text-gray-600">{Math.round(zoom * 100)}%</span><button type="button" onClick={() => onZoom(zoom + 0.15)} aria-label="Zoom in" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-gray-200"><Plus size={17} /></button><button type="button" onClick={() => onPan(0, 0)} aria-label="Reset pan" className="ml-1 flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-gray-200"><Crosshair size={17} /></button></div></header><div className="relative overflow-hidden bg-white"><svg ref={svgRef} viewBox="0 0 1000 520" role="img" aria-label={placement ? 'Tap to set a schematic position' : title} onClick={onCanvasClick} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onWheel={(event) => { event.preventDefault(); onZoom(clamp(zoom + (event.deltaY < 0 ? 0.08 : -0.08), 0.65, 2.4)); }} className={`block aspect-[1000/520] w-full touch-none ${placement ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}><defs><pattern id="schematic-grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M 40 0 L 0 0 0 40" fill="none" stroke="#e5e7eb" strokeWidth="1" /></pattern></defs><rect width="1000" height="520" fill="url(#schematic-grid)" /><rect x="1" y="1" width="998" height="518" fill="transparent" stroke="#d1d5db" strokeWidth="2" /><g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>{basePath && <path d={basePath} fill="#ffffff" stroke="#111827" strokeWidth="3" fillRule="evenodd" />}{children}</g>{showOrientation && <g pointerEvents="none" fill="#334155" fontSize="14" fontWeight="700"><text x="28" y="28">Stern ←</text><text x="890" y="28">Bow →</text><text x="18" y="94">Port ↑</text><text x="18" y="438">Starboard ↓</text></g>}</svg>{placement && <div className="pointer-events-none absolute inset-x-0 top-3 text-center"><span className="rounded-full bg-black px-3 py-1.5 text-xs font-black text-white">Tap to place</span></div>}</div></section>;
}

function Identity({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0 rounded-xl bg-gray-50 px-3 py-2"><p className="text-[10px] font-black uppercase tracking-wide text-gray-500">{label}</p><p className="mt-1 break-words text-sm font-bold text-gray-900">{value || 'Not recorded'}</p></div>;
}

function RecordDialog({ mode, title, initialName, initialWidth, initialHeight, showGeometry, busy, position, onCancel, onSave }: { mode: 'newCompartment' | 'newComponent' | 'editCompartment' | 'rename'; title: string; initialName: string; initialWidth: number; initialHeight: number; showGeometry: boolean; busy: boolean; position: { x: number; y: number } | null; onCancel: () => void; onSave: (values: { name: string; width?: string; height?: string; componentType?: string; system?: string; model?: string; serial?: string; notes?: string }) => void }) {
  const [name, setName] = useState(initialName);
  const [width, setWidth] = useState(String(initialWidth));
  const [height, setHeight] = useState(String(initialHeight));
  const [componentType, setComponentType] = useState('');
  const [system, setSystem] = useState('');
  const [model, setModel] = useState('');
  const [serial, setSerial] = useState('');
  const [notes, setNotes] = useState('');
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) return;
    if (mode === 'newCompartment' || mode === 'editCompartment') onSave({ name, width, height });
    else if (mode === 'newComponent') onSave({ name, componentType, system, model, serial, notes });
    else onSave({ name });
  };
  return <div className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-3"><form onSubmit={submit} className="max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-gray-500">Vessel Map</p><h3 className="mt-1 text-xl font-black text-black">{title}</h3></div><button type="button" aria-label="Close dialog" onClick={onCancel} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-gray-200"><X size={17} /></button></div>{position && mode !== 'rename' && <p className="mt-3 rounded-lg bg-gray-50 p-2 text-xs text-gray-600">Position selected: {position.x}, {position.y}</p>}<label className="mt-4 block text-sm font-bold text-gray-800"><span className="mb-1 block">Name</span><input autoFocus value={name} onChange={(event) => setName(event.target.value)} className="min-h-12 w-full rounded-xl border border-gray-300 px-3 text-base text-gray-900" /></label>{showGeometry && (mode === 'newCompartment' || mode === 'editCompartment') && <div className="mt-3 grid grid-cols-2 gap-3"><label className="text-sm font-bold text-gray-800"><span className="mb-1 block">Width</span><input type="number" min="100" max="480" value={width} onChange={(event) => setWidth(event.target.value)} className="min-h-11 w-full rounded-lg border border-gray-300 px-3" /></label><label className="text-sm font-bold text-gray-800"><span className="mb-1 block">Height</span><input type="number" min="70" max="300" value={height} onChange={(event) => setHeight(event.target.value)} className="min-h-11 w-full rounded-lg border border-gray-300 px-3" /></label></div>}{mode === 'newComponent' && <><label className="mt-3 block text-sm font-bold text-gray-800"><span className="mb-1 block">Component type</span><input value={componentType} onChange={(event) => setComponentType(event.target.value)} placeholder="Engine, pump, battery, strainer…" className="min-h-11 w-full rounded-lg border border-gray-300 px-3" /></label><label className="mt-3 block text-sm font-bold text-gray-800"><span className="mb-1 block">Maintenance system</span><select value={system} onChange={(event) => setSystem(event.target.value)} className="min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3"><option value="">Select if known</option>{SYSTEMS.map((item) => <option key={item} value={item}>{item}</option>)}</select></label><div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="text-sm font-bold text-gray-800"><span className="mb-1 block">Model</span><input value={model} onChange={(event) => setModel(event.target.value)} className="min-h-11 w-full rounded-lg border border-gray-300 px-3" /></label><label className="text-sm font-bold text-gray-800"><span className="mb-1 block">Serial number</span><input value={serial} onChange={(event) => setSerial(event.target.value)} className="min-h-11 w-full rounded-lg border border-gray-300 px-3" /></label></div><label className="mt-3 block text-sm font-bold text-gray-800"><span className="mb-1 block">Notes</span><textarea value={notes} onChange={(event) => setNotes(event.target.value)} className="min-h-20 w-full rounded-lg border border-gray-300 p-3" /></label></>}
      <div className="mt-5 flex gap-2"><button type="button" onClick={onCancel} className="min-h-12 flex-1 rounded-xl border border-gray-300 px-4 text-sm font-bold">Cancel</button><button disabled={busy || !name.trim()} type="submit" className="min-h-12 flex-1 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-4 text-sm font-black text-[#17212B] disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button></div></form></div>;
}
