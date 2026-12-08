import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { AlertTriangle, ArrowLeft, Battery, Calendar, ChevronRight, ClipboardList, Clock3, Droplets, FileText, Fuel, Gauge, LifeBuoy, ShipWheel, Thermometer, Users, Wrench, Zap } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { MobileCollapsibleSection } from '@/components/MobileCollapsibleSection';
import { getNodes, updateNode, type GenesisNode } from '@/lib/genesis-data';
import { createMaintenancePhotoRecord as createNode, resolveMaintenancePhotoRecord } from '@/lib/maintenancePhotoRecord';
import { getPhotoJobs } from '@/lib/maintenancePhotoStore';
import { isHistoricalImportPlaceholder, isVisibleMaintenanceRecord, maintenanceWrite } from '@/lib/maintenanceRecord';
import { CalypsoMaintenanceCenter } from '@/components/CalypsoMaintenanceCenter';
import { CompletedMaintenanceForm } from '@/components/CompletedMaintenanceForm';
import { CompletedMaintenanceHistory } from '@/components/CompletedMaintenanceHistory';
import { MaintenanceBriefing } from '@/components/MaintenanceBriefing';
import { MaintenanceBriefingReportPage } from '@/components/MaintenanceBriefingReportPage';
import { MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';
import { MaintenanceWorkflow, type MaintenanceFilter } from '@/components/MaintenanceWorkflow';
import { ENGINE_DATA_UPDATED_EVENT, loadEngineReadings, refreshEngineReadings, snapshotFor, type EngineReading } from '@/lib/engineData';
import { notifyMaintenanceDataChanged } from '@/lib/maintenanceRecord';

import { MaintenanceCalendar } from '@/components/MaintenanceCalendar';
import { MaintenanceRecordDetail, type MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { FleetMaintenanceDashboard } from '@/components/FleetMaintenanceDashboard';
import { EquipmentDetailCard } from '@/components/EquipmentDetailCard';
import { FleetEquipmentLibrary } from '@/components/FleetEquipmentLibrary';
import type { CalypsoMapLayer } from '@/components/CalypsoVesselMapTiles';
import { FleetMaintenanceVesselMap, type VesselMapComponent } from '@/components/FleetMaintenanceVesselMap';
import type { CalendarItem } from '@/lib/maintenanceCalendar';
import { buildPhotoDraft, WorkOrderPhotoSection, type PhotoDraft } from '@/components/WorkOrderPhotoSection';
import { retainMaintenancePhotos, synchronizeMaintenancePhotos, uploadPhoto, type UploadedPhoto } from '@/lib/workOrderPhotos';
import { loadServiceForecasts, type ServiceForecast } from '@/lib/serviceForecast';
import { loadServiceSettings, type ServiceSetting } from '@/lib/serviceSettings';
import type { EquipmentSide } from '@/lib/recurringMaintenance';
import { MaintenanceHomeScreen } from '@/components/maintenance/MaintenanceHomeScreen';
import { ReportProblemForm } from '@/components/maintenance/ReportProblemForm';
import { clearPendingReport, readPendingReport, writePendingReport } from '@/lib/reportAttempt';
import { loadEquipmentLibrary, type EquipmentRecord } from '@/lib/equipmentLibrary';
import { sameVessel } from '@/lib/informationCenter';
import { REPORT_PRIORITIES, type ReportPriorityId } from '@/lib/reportProblem';
import { ScheduledDueScreen } from '@/components/maintenance/ScheduledDueScreen';
import { FixList } from '@/components/maintenance/FixList';
import { RecordWorkHub, type RecordWorkRoute } from '@/components/maintenance/RecordWorkHub';
import { RecordScheduledService, type CompletionNotice } from '@/components/maintenance/RecordScheduledService';
import { RecordExistingRepair } from '@/components/maintenance/RecordExistingRepair';
import { RecordOtherWorkForm } from '@/components/maintenance/RecordOtherWork';
import { RecordWorkDone } from '@/components/maintenance/RecordWorkDone';
import { MaintenanceMoreSheet } from '@/components/maintenance/MaintenanceMoreSheet';
import { InfoHome, type InfoDestination } from '@/components/maintenance/info/InfoHome';
import { EquipmentInfoScreen, equipmentKeyFor } from '@/components/maintenance/info/EquipmentInfoScreen';
import { DocumentsScreen } from '@/components/maintenance/info/DocumentsScreen';
import { PartsSpecsScreen } from '@/components/maintenance/info/PartsSpecsScreen';
import { HistoryScreen } from '@/components/maintenance/info/HistoryScreen';
import { EngineHoursScreen } from '@/components/maintenance/info/EngineHoursScreen';
import { LayoutScreen } from '@/components/maintenance/info/LayoutScreen';
import { useMaintenanceSelection } from '@/stores/maintenanceSelectionStore';
import type { MaintenanceActionId } from '@/config/maintenanceHome';
import { readField } from '@/lib/maintenanceSelects';
import { rolloverEpirbSchedule } from '@/lib/maintenance/epirb';
import { EpirbInspectionForm } from '@/components/maintenance/EpirbInspectionForm';

const PROJECT_ID = '474wkz2BmbpiHfbW';
const VESSELS = ['Calypso', 'Malolo', 'Quicksilver'] as const;
const SYSTEMS = ['General Maintenance', 'Main Engines', 'Generators', 'Cooling System', 'Fuel System', 'Transmissions', 'Impellers & Zincs', 'Batteries & Electrical', 'Plumbing', 'Rudders & Steering', 'EPIRB & Safety', 'Equipment Details'];
const INTERVALS: Record<string, string> = { 'Main Engines': 'Oil every 250 hours', 'Fuel System': 'Filters / Racor every 250 hours', 'Impellers & Zincs': 'Every 750 hours', Transmissions: 'Oil every 1000 hours', Generators: 'Oil every 200 hours', 'EPIRB & Safety': 'Inspection monthly' };
const SYSTEM_COPY: Record<string, string> = { 'General Maintenance': 'Repairs, fabrication, deck hardware and vessel-wide projects', 'Main Engines': 'Oil, filters, mounts, engine hours, service records and details', Generators: 'Oil service, filters, seawater pumps, strainers and generator hours', 'Cooling System': 'Heat exchangers, raw-water baskets, hoses and sea strainers', 'Fuel System': 'Fuel filters, Racors, lift pumps, valves and service history', Transmissions: 'Oil service, leaks, mounts and port/starboard history', 'Impellers & Zincs': 'Main-engine impellers, pencil zincs and replacement history', 'Batteries & Electrical': 'House batteries, starting batteries, chargers, wiring and converters', Plumbing: 'Fresh water, heads, drains, valves, pumps and RO system', 'Rudders & Steering': 'Rudders, steering cylinders, orbital steering pump and hydraulic system', 'EPIRB & Safety': 'EPIRB functionality, registration, battery and expiration checks', 'Equipment Details': 'Models, serial numbers, part numbers, suppliers, fluids, specs and manuals' };
function SystemIcon({ system, className }: { system: string; className?: string }) { const Icon = system === 'Main Engines' ? Gauge : system === 'Generators' ? Zap : system === 'Cooling System' ? Thermometer : system === 'Fuel System' ? Fuel : system === 'Transmissions' || system === 'Rudders & Steering' ? ShipWheel : system === 'Impellers & Zincs' || system === 'Plumbing' ? Droplets : system === 'Batteries & Electrical' ? Battery : system === 'EPIRB & Safety' ? LifeBuoy : system === 'Equipment Details' ? ClipboardList : Wrench; return <Icon className={className} />; }
type Vessel = typeof VESSELS[number];
type Filter = 'all' | 'open' | 'due' | 'overdue' | 'critical';
type Row = MaintenanceRow;
const value = (node: GenesisNode, key: string) => readField(node, key);
const asRow = (node: GenesisNode): Row => ({ id: node.id, boat: value(node, '@boat1'), title: value(node, '/text'), system: value(node, '@equip'), item: value(node, '@item'), side: value(node, '@side1'), approved: value(node, '@approved'), status: value(node, '@status'), priority: value(node, '@prior'), due: value(node, '@due01'), person: value(node, '@assigned'), notes: value(node, '@notes1'), parts: value(node, '@parts1'), hours: value(node, '@hours'), interval: value(node, '@interval'), history: value(node, '@history'), documents: value(node, '@docs01'), lastServiced: value(node, '@lsdte'), lastServiceHours: value(node, '@lshrs'), lastServiceWork: value(node, '@lswrk'), nextService: value(node, '@nxtsv'), percent: value(node, '@pcomp'), latestUpdate: value(node, '@lstup'), latestBy: value(node, '@lstby'), latestAt: value(node, '@lstat'), equipmentId: value(node, '@eqid1'), sourceRow: value(node, '@srcrw'), sourceFile: value(node, '@srcfl') });
const completedAt = (row: Row) => row.history.match(/\d{4}-\d{2}-\d{2}/g)?.slice(-1)[0] ?? row.due.slice(0, 10);
const day = (value: string) => value.slice(0, 10);
const isOpen = (row: Row) => !['complete', 'completed'].includes(row.status.toLowerCase());
const isArchivedDuplicate = (row: Row) => row.title.toLowerCase().startsWith('archived duplicate import summary');
const isOverdue = (row: Row) => Boolean(row.due) && new Date(`${day(row.due)}T12:00:00`).getTime() < new Date().setHours(0, 0, 0, 0);
const isDueSoon = (row: Row) => { if (!row.due || isOverdue(row)) return false; const days = Math.ceil((new Date(`${day(row.due)}T12:00:00`).getTime() - new Date().setHours(0, 0, 0, 0)) / 86400000); return days <= 30; };

/**
 * Where a saved report's failed photos belong: the row id when it is known, and always the
 * attempt id the row carries, so the row can be found again if the id could not be read back.
 */
type PhotoRetryTarget = { workOrderId: string; attempt: string; boat: string; crew: string };

export function FleetMaintenanceProgram({ onBack }: { onBack: () => void }) {
  const isMobile = useIsMobile();
  const [rows, setRows] = useState<Row[]>([]);
  const savedVessel = useMaintenanceSelection((state) => state.vessel);
  const [vessel, setVessel] = useState<Vessel>(savedVessel);
  const [fleetSelection, setFleetSelection] = useState<'All Boats' | Vessel>('All Boats');
  const [detailVessel, setDetailVessel] = useState<Vessel | null>(null);
  const [detailSystem, setDetailSystem] = useState<string | undefined>(undefined);
  const [activeTile, setActiveTile] = useState<{ filter?: MaintenanceFilter; system?: string } | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [showWorkOrder, setShowWorkOrder] = useState(false);
  const [showMaintenanceRecord, setShowMaintenanceRecord] = useState(false);
  // Phase 5: the green Record Completed Work button opens a hub with three ways in.
  // The hub is the only entry; every path reuses an existing persistence route.
  const [recordRoute, setRecordRoute] = useState<RecordWorkRoute | null>(null);
  const [recordNotice, setRecordNotice] = useState<CompletionNotice | null>(null);
  const [showVesselMap, setShowVesselMap] = useState(false);
  const [initialMapLayer, setInitialMapLayer] = useState<CalypsoMapLayer | undefined>(undefined);
  const [serviceContext, setServiceContext] = useState<VesselMapComponent | null>(null);
  const [showFixList, setShowFixList] = useState(false);
  const [showDueList, setShowDueList] = useState(false);
  const [showEpirbForm, setShowEpirbForm] = useState(false);
  const [showCompletedHistory, setShowCompletedHistory] = useState(false);
  const [showBriefing, setShowBriefing] = useState(false);
  const [showFullBriefing, setShowFullBriefing] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const [calendarInitialView, setCalendarInitialView] = useState<'agenda' | undefined>(undefined);
  const [calendarInitialItem, setCalendarInitialItem] = useState<CalendarItem | undefined>(undefined);
  const [alertWorkOrder, setAlertWorkOrder] = useState<MaintenanceRow | null>(null);
  const [equipmentCard, setEquipmentCard] = useState<{ boat: string; key: string; recordId?: string } | null>(null);
  // Bumped after a work order is saved with an equipment card open, so the card re-reads
  // its own work orders and shows the new one without a second sync mechanism.
  const [equipmentCardRefresh, setEquipmentCardRefresh] = useState(0);
  const [showEquipmentLibrary, setShowEquipmentLibrary] = useState(false);
  const [libraryVessel, setLibraryVessel] = useState<string | undefined>(undefined);
  // True when the library was opened to add a unit, so it starts in its Add Equipment form.
  const [libraryAddFirst, setLibraryAddFirst] = useState(false);
  // Phase 6: Find Information opens its own center instead of the admin library. The chosen
  // destination is held here so Back always returns one level, to the center itself.
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoDestination, setInfoDestination] = useState<InfoDestination | null>(null);
  // The Information Center door to reopen when a card opened from the center is closed.
  const infoReturn = useRef<InfoDestination | null>(null);
  // The Information Center screen a maintenance record was opened from, so Back returns there.
  const recordFromInfo = useRef<InfoDestination | 'center' | null>(null);
  const [quickActionsExpanded, setQuickActionsExpanded] = useState(false);
  // A tap inside the center that opened nothing says so here, next to the records it was
  // reading. It is separate from the home screen's load error on purpose.
  const [infoError, setInfoError] = useState('');
  const [showMoreTools, setShowMoreTools] = useState(false);
  // True while the work-order form is wearing the photo-first "Report a Problem" layout.
  const [reportMode, setReportMode] = useState(false);
  // Equipment the reporting screen offers. Read once per visit; the screen never writes it.
  const [equipmentRecords, setEquipmentRecords] = useState<EquipmentRecord[]>([]);
  // Set only after the work order is confirmed saved, so the confirmation screen never
  // reports success for a save that did not land.
  const [reported, setReported] = useState<{ issue: string; priority: ReportPriorityId; equipmentLabel: string } | null>(null);
  // The reporting screen's own answers. They live here so the screen survives a re-render
  // and a failed save keeps every word, photo and choice the crew member made.
  const [reportDraft, setReportDraft] = useState<{ issue: string; priority: ReportPriorityId | '' }>({ issue: '', priority: '' });
  // One submit at a time: a second tap while a save is in flight must not add a second row.
  const submitLatch = useRef(false);

  const setMaintenanceVessel = useMaintenanceSelection((state) => state.setVessel);
  const auth = useAuth();
  // Who filed the report. The signed-in account is the truth; the crew name saved at
  // sign-in is the fallback for a session without the profile loaded.
  const reporterName = useMemo(() => {
    let crew = '';
    try {
      const raw = sessionStorage.getItem('calypso-crew');
      crew = raw ? (JSON.parse(raw) as { name?: string }).name ?? '' : '';
    } catch {
      crew = '';
    }
    return auth.user?.profile?.name || crew || auth.user?.profile?.preferred_username || '';
  }, [auth.user]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [engineReadings, setEngineReadings] = useState<EngineReading[]>([]);
  const [serviceForecasts, setServiceForecasts] = useState<Map<string, ServiceForecast>>(new Map());
  const [serviceSettings, setServiceSettings] = useState<ServiceSetting[]>([]);
  const [engineSyncing, setEngineSyncing] = useState(false);
  const [engineSyncMessage, setEngineSyncMessage] = useState('');
  const [form, setForm] = useState({ boat: 'Calypso', system: 'General Maintenance', issue: '', equipmentName: '', equipmentId: '', side: '' as EquipmentSide | '', priority: 'medium', technician: '', date: new Date().toISOString().slice(0, 10), parts: '', notes: '', status: 'open' });
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  // Mirror of the photos state for the upload guard, so an in-flight check always reads the
  // latest draft list without closing over a stale render value.
  const photosRef = useRef<PhotoDraft[]>([]);
  useEffect(() => { photosRef.current = photos; }, [photos]);
  // Set only when a report saved but its photos did not reach the record, so the crew
  // gets one clear retry button instead of a lost picture.
  const [photoRetry, setPhotoRetry] = useState<PhotoRetryTarget | null>(null);
  // Set when the pictures reached storage but the record's photo list did not take them,
  // so the confirmation names that one remaining step instead of looking unfinished.
  const [reportPhotoWarning, setReportPhotoWarning] = useState('');
  // What the last photo retry is doing, so the confirmation never looks idle after a tap.
  const [reportPhotoFeedback, setReportPhotoFeedback] = useState<{ state: 'working' | 'handled' | 'failed'; message: string } | null>(null);
  useEffect(() => {
    if (!photoRetry) return;
    const check = async () => {
      try {
        const jobs = (await getPhotoJobs()).filter((job) => (photoRetry.workOrderId && job.workOrderId === photoRetry.workOrderId) || job.submissionKey === photoRetry.attempt);
        if (jobs.length && jobs.every((job) => job.state === 'attached-and-verified')) {
          setReportPhotoWarning(''); setReportPhotoFeedback({ state: 'handled', message: 'Report saved - photos attached.' }); setPhotos([]);
          notifyMaintenanceDataChanged();
        }
      } catch (cause) { setReportPhotoWarning(cause instanceof Error ? cause.message : 'Pending photos could not be read.'); }
    };
    const listener = () => void check();
    window.addEventListener('frogo:photo-sync-updated', listener);
    void check();
    return () => window.removeEventListener('frogo:photo-sync-updated', listener);
  }, [photoRetry]);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const savedScrollTop = useRef(0);
  // Drafts whose upload is already running, so a background attach pass and a user tap on
  // Retry can never upload the same picture twice and orphan a duplicate media file.
  const uploading = useRef<Set<string>>(new Set());
  const openFullBriefing = () => { savedScrollTop.current = mainScrollRef.current?.scrollTop ?? 0; setShowFullBriefing(true); };
  useEffect(() => {
    if (!showFullBriefing && mainScrollRef.current) mainScrollRef.current.scrollTop = savedScrollTop.current;
  }, [showFullBriefing]);
  // The vessel chosen on the maintenance home screen carries into every maintenance screen.
  const chooseVessel = (next: Vessel) => {
    setVessel(next);
    setFleetSelection(next);
    setMaintenanceVessel(next);
  };
  /** Opens the existing work-order form, already scoped to the chosen boat. */
  const recoverPendingReport = async () => {
    const pending = readPendingReport();
    if (!pending) return;
    try {
      const id = await resolveMaintenancePhotoRecord(pending.attempt);
      if (!id) return;
      setPhotoRetry({ workOrderId: id, attempt: pending.attempt, boat: pending.vessel, crew: reporterName });
      submitLatch.current = true;
      void synchronizeMaintenancePhotos().catch(() => undefined);
      const savedPriority = REPORT_PRIORITIES.find((entry) => entry.id === pending.priority)?.id;
      clearPendingReport();
      setReported({
        issue: pending.issue,
        priority: savedPriority ?? 'high',
        equipmentLabel: pending.equipmentLabel || 'Not sure',
      });
    } catch {
      /* Offline: the pending report stays recorded and is checked on the next visit. */
    }
  };
  /** Opens the existing work-order form, already scoped to the chosen boat. */
  const startWorkOrder = (report: boolean) => {
    setForm((current) => ({ ...current, boat: vessel, system: 'General Maintenance', equipmentName: '', equipmentId: '', issue: '' }));
    setPhotos([]);
    setReportMode(report);
    setError('');
    setReported(null);
    setReportDraft({ issue: '', priority: '' });
    submitLatch.current = false;
    setShowWorkOrder(true);
    if (report) {
      // Gear the reporting screen from the records that already exist. A failed read
      // leaves every category usable, with "Not Sure" always available.
      setEquipmentRecords([]);
      void loadEquipmentLibrary().then(setEquipmentRecords).catch(() => undefined);
      void recoverPendingReport();
    }
  };
  /** Phase 1 routes every home button onto a screen that already exists. */
  const runHomeAction = (action: MaintenanceActionId) => {
    // Every door into the center starts clean, so a message from an earlier visit never lands
    // on a screen the crew has just opened.
    setInfoError('');
    if (action === 'fixing') setShowFixList(true);
    else if (action === 'due') setShowDueList(true);
    else if (action === 'report') startWorkOrder(true);
    // The green button carries the boat chosen above into the hub, so the crew never
    // re-picks a vessel and never records work against the wrong one.
    else if (action === 'record') { setServiceContext(null); setRecordNotice(null); setRecordRoute(null); setShowMaintenanceRecord(true); }
    // Phase 6: the crew's information center for the chosen boat opens here.
    else if (action === 'information') { setInfoDestination(null); setInfoOpen(true); }
    // The same Equipment Library Calypso uses opens on the chosen boat, so equipment is
    // added to that boat unless the person deliberately switches vessel inside it.
    else if (action === 'library') { setLibraryVessel(vessel); setLibraryAddFirst(false); setShowEquipmentLibrary(true); }
  };
  const load = async () => { setLoading(true); setError(''); try { const nextRows = (await getNodes(PROJECT_ID)).map(asRow); const nextSettings = await loadServiceSettings(); setRows(nextRows); setServiceSettings(nextSettings); setServiceForecasts(await loadServiceForecasts(nextRows, nextSettings)); try { await rolloverEpirbSchedule(); } catch { /* EPIRB rollover is best-effort; a failure here never blocks loading maintenance. */ } } catch { setError('Fleet Maintenance could not be loaded. Check your connection, then try again.'); } finally { setLoading(false); } };

  // Prefills the EXISTING work-order form from an equipment card. The card stays behind the form,
  // so closing the form returns to the equipment instead of the dashboard.
  const openWorkOrderFromEquipment = (prefill: { boat: string; system: string; equipmentName: string; equipmentId: string; side: EquipmentSide }) => {
    setVessel(prefill.boat as Vessel);
    setFleetSelection(prefill.boat as Vessel);
    setForm((current) => ({ ...current, boat: prefill.boat, system: prefill.system || current.system, equipmentName: prefill.equipmentName, equipmentId: prefill.equipmentId, side: prefill.side, issue: '' }));
    setError('');
    setShowWorkOrder(true);
  };
  /** The Equipment Library for the chosen boat, opened straight into its Add Equipment form. */
  const openLibraryToAdd = () => {
    setShowMoreTools(false);
    setLibraryVessel(vessel);
    setLibraryAddFirst(true);
    setShowEquipmentLibrary(true);
  };
  const loadEngineHistory = async (fresh = false) => {
    try {
      const readings = fresh ? await refreshEngineReadings() : await loadEngineReadings();
      setEngineReadings(readings);
      return true;
    } catch {
      return false;
    }
  };
  const syncEngineData = async () => {
    setEngineSyncing(true);
    setEngineSyncMessage('');
    const synced = await loadEngineHistory(true);
    setEngineSyncMessage(synced ? 'Engine data synchronized successfully.' : 'Engine data could not be synchronized. Check your connection and try again.');
    setEngineSyncing(false);
  };
  useEffect(() => { void load(); void loadEngineHistory(); }, []);
  useEffect(() => { const refresh = () => void load(); window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh); return () => window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh); }, []);
  useEffect(() => {
    const refresh = () => { void loadEngineHistory(true); void load(); };
    window.addEventListener(ENGINE_DATA_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(ENGINE_DATA_UPDATED_EVENT, refresh);
  }, []);
  const portEngine = useMemo(() => snapshotFor(engineReadings, vessel, 'port'), [engineReadings, vessel]);
  const starboardEngine = useMemo(() => snapshotFor(engineReadings, vessel, 'starboard'), [engineReadings, vessel]);
  const activeRows = useMemo(() => rows.filter(isVisibleMaintenanceRecord).filter((row) => !isArchivedDuplicate(row)), [rows]);
  // "What's Due?" = the chosen boat's overdue and next-30-days work as one plain list.
  const vesselRows = activeRows.filter((row) => sameVessel(row.boat, vessel) || row.title.toLowerCase().includes(vessel.toLowerCase()));
  const metrics = { open: vesselRows.filter(isOpen).length, due: vesselRows.filter((row) => isOpen(row) && isDueSoon(row)).length, overdue: vesselRows.filter((row) => isOpen(row) && isOverdue(row)).length, critical: vesselRows.filter((row) => isOpen(row) && row.priority.toLowerCase() === 'critical').length };
  const pulse = useMemo(() => {
    const recentCompleted = activeRows.filter((row) => !isOpen(row)).sort((a, b) => (completedAt(b) || '').localeCompare(completedAt(a) || '')).slice(0, 3);
    const people = [...new Set(activeRows.map((row) => row.person.trim()).filter(Boolean))].slice(0, 5);
    const pending = activeRows.filter((row) => isOpen(row) && (isOverdue(row) || isDueSoon(row))).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999')).slice(0, 3);
    return { recentCompleted, people, pending };
  }, [activeRows]);
  const filteredRows = vesselRows.filter((row) => { const matchesSearch = `${row.title} ${row.system} ${row.item} ${row.person} ${row.notes}`.toLowerCase().includes(query.toLowerCase()); const matchesFilter = filter === 'all' || (filter === 'open' && isOpen(row)) || (filter === 'due' && isDueSoon(row)) || (filter === 'overdue' && isOverdue(row)) || (filter === 'critical' && row.priority.toLowerCase() === 'critical'); return matchesSearch && matchesFilter; });
  const upcoming = filteredRows.filter((row) => isDueSoon(row) || isOverdue(row));
  const setPhoto = (key: string, changes: Partial<PhotoDraft>) => setPhotos((current) => current.map((photo) => photo.key === key ? { ...photo, ...changes } : photo));
  /** Shows each thumbnail as soon as it is ready, then uploads it straight away. */
  const addPhotos = async (files: File[]) => {
    setError('');
    for (const file of files) {
      let draft: PhotoDraft;
      try {
        draft = await buildPhotoDraft(file);
      } catch {
        setError('That photo could not be prepared. Try taking it again.');
        continue;
      }
      setPhotos((current) => [...current, draft]);
      await sendPhoto(draft);
    }
  };
  const removePhoto = (key: string) => setPhotos((current) => {
    const going = current.find((photo) => photo.key === key);
    if (going) URL.revokeObjectURL(going.preview);
    return current.filter((photo) => photo.key !== key);
  });
  /**
   * Uploads one draft to Frogo media storage, reporting progress into its card. One draft
   * is never uploaded twice concurrently: an in-flight flag makes a second caller wait for
   * the first result instead of sending the same bytes again. It returns the already-fetched
   * `uploaded` value when the picture is already stored, so a re-link never re-uploads.
   */
  const sendPhoto = async (photo: PhotoDraft): Promise<UploadedPhoto | null> => {
    if (photo.uploaded) return photo.uploaded;
    if (uploading.current.has(photo.key)) {
      // Another path is mid-upload. Poll the draft until it settles, then hand back its
      // stored photo (or null), so the waiting caller links the SAME upload, never a copy.
      for (let i = 0; i < 60; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        const current = photosRef.current.find((item) => item.key === photo.key);
        if (!current || current.uploaded) return current?.uploaded ?? null;
        if (current.status === 'failed') return null;
      }
      return null;
    }
    uploading.current.add(photo.key);
    setPhoto(photo.key, { status: 'uploading', progress: 0, error: '' });
    try {
      const uploaded = await uploadPhoto(photo.file, (percent) => setPhoto(photo.key, { progress: percent }));
      setPhoto(photo.key, { status: 'done', progress: 100, error: '', uploaded });
      return uploaded;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'The photo upload failed. Retry to try again.';
      setPhoto(photo.key, { status: 'failed', error: message });
      return null;
    } finally {
      uploading.current.delete(photo.key);
    }
  };
  const retryDeskPhoto = async (key: string) => {
    const photo = photos.find((item) => item.key === key);
    if (!photo) return;
    if (!photoRetry) { await sendPhoto(photo); return; }
    try { await synchronizeMaintenancePhotos(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Photo synchronization did not finish.'); }
  };
  /**
   * Saves a work order. The guided reporting screen passes its own answers so the save
   * never depends on state that has not landed yet, and the confirmation is raised only
   * after `createNode` for the primary record resolves.
   */
  const saveWorkOrder = async (report?: { issue: string; priority: ReportPriorityId; equipmentId: string; equipmentName: string; system: string; side?: string }) => {
    if (submitLatch.current || saving) return;
    submitLatch.current = true;
    if (report) {
      // The screen keeps its own answers, so the shared form never holds a half-typed
      // report that a later desk work order could save by accident.
      setForm((current) => ({ ...current, issue: '', equipmentName: '', equipmentId: '', side: '' as EquipmentSide | '', technician: '', parts: '', notes: '' }));
    }
    setPhotoRetry(null);
    setReportPhotoWarning("");
    const issue = (report?.issue ?? form.issue).trim();
    const boat = form.boat;
    const side = report ? (report.side ? (report.side as EquipmentSide) : '') : form.side;
    const priority = report ? report.priority : form.priority;
    const equipmentName = report ? report.equipmentName : form.equipmentName;
    const equipmentId = report ? report.equipmentId : form.equipmentId;
    const parts = report ? '' : form.parts;
    const notes = report ? '' : form.notes;
    // A guided report carries the equipment's real category as the work-order system, so the
    // board groups it with the same gear. "Not Sure" falls back to General Maintenance.
    const system = report ? (report.system || 'General Maintenance') : form.system;
    // A report is filed by the person holding the phone, so it lands on their name instead of
    // waiting to be assigned. The desk work order still asks who is assigned.
    const assigned = report ? (form.technician || reporterName) : form.technician;
    if (!issue) { submitLatch.current = false; setError('Describe the issue before saving the work order.'); return; }
    if (isHistoricalImportPlaceholder({ title: issue, item: issue, person: assigned, notes, parts })) { setError('Add real maintenance details before saving this record.'); return; }
    setSaving(true);
    setError('');
    const pending = photos.filter((photo) => photo.status !== 'done');
    const uploaded: UploadedPhoto[] = photos.filter((photo) => photo.status === 'done' && photo.uploaded).map((photo) => photo.uploaded as UploadedPhoto);
    // A work order is never held back by its photos, report or desk. The uploads are tried
    // once; whatever fails is attached afterwards against the SAME saved row, so a bad
    // connection never stops the work order from reaching the shop floor, and a retry can
    // never file a second work order.
    const photoFailures: PhotoDraft[] = [];
    for (const photo of pending) {
      const result = await sendPhoto(photo);
      if (!result) {
        photoFailures.push(photo);
        continue;
      }
      uploaded.push(result);
    }
    // The row is written only after every settled photo is accounted for (uploaded or
    // recorded as a retryable failure), so a retried photo can never leave a second
    // work order behind.
    const stamp = new Date().toISOString();
    // A report carries an attempt id inside its Created stamp. If the save lands but the
    // screen never gets to confirm it, the next visit finds the row instead of filing it again.
    const marker = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const attempt = `${stamp}|${marker}`;
    try {
      await retainMaintenancePhotos('', attempt, boat, assigned, photosRef.current, 'before');
      if (report) writePendingReport({ attempt, stamp, marker, vessel: boat, issue, priority: report.priority, equipmentLabel: equipmentName || 'Not sure', equipmentId, system, side });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The report could not be retained on this device. Keep this screen open.');
      setSaving(false); submitLatch.current = false; return;
    }
    let canonicalWorkOrderId = '';
    try {
      const result = await createNode(PROJECT_ID, maintenanceWrite({ '/text': `${boat} - ${issue}`, '/attributes/@boat1': boat, '/attributes/@equip': system, '/attributes/@item': equipmentName || issue, '/attributes/@eqid1': equipmentId, ...(side ? { '/attributes/@side1': side } : {}), '/attributes/@status': report ? 'open' : form.status, '/attributes/@prior': priority, '/attributes/@assigned': assigned, '/attributes/@due01': form.date, '/attributes/@parts1': parts, '/attributes/@notes1': notes, '/attributes/@approved': 'approved', '/attributes/@created': stamp, '/attributes/@phkey': attempt, ...(uploaded.length > 0 ? { '/attributes/@docs01': uploaded.map((photo) => photo.url).join('\n') } : {}) }));
      canonicalWorkOrderId = result.id || '';
      if (result.ignoredKeys.length) setReportPhotoWarning('Report saved, but some report fields were not accepted. Contact maintenance management.');
    } catch (cause) {
      // A lost response is not proof of a failed write. The durable receipt prevents replay.
      setError(cause instanceof Error ? cause.message : 'Save status is not confirmed yet. Do not submit a second report.');
      setPhotoRetry({ workOrderId: '', attempt: attempt || stamp, boat, crew: assigned });
      setSaving(false);
      submitLatch.current = true;
      void synchronizeMaintenancePhotos().catch(() => undefined);
      return;
    }
    // The row is saved. Its photos are attached next: the uploaded ones now, and any
    // that failed from the confirmation screen's retry, keyed to this same row so a
    // retry can never produce a second work order.
    const savedWorkOrderId = canonicalWorkOrderId;
    try {
      await retainMaintenancePhotos(savedWorkOrderId, attempt, boat, assigned, photosRef.current, 'before');
    } catch (cause) {
      setReportPhotoWarning(cause instanceof Error ? cause.message : 'Photo recovery storage failed. Keep this screen open.');
      setError('Report saved. Photo recovery storage failed; keep this screen open.');
      setReported(report ? { issue, priority: report.priority, equipmentLabel: equipmentName || 'Not sure' } : null);
      setSaving(false);
      return;
    }
    setPhotoRetry({ workOrderId: savedWorkOrderId, attempt: attempt || stamp, boat, crew: assigned });
    setReportPhotoWarning(photos.length ? 'Report saved - photos will synchronize automatically.' : '');
    notifyMaintenanceDataChanged();
    chooseVessel(boat as Vessel);
    setSaving(false);
    // A saved form cannot submit another work order while synchronization is pending.
    submitLatch.current = true;
    if (report) {
      clearPendingReport();
      setReported({ issue, priority: report.priority, equipmentLabel: equipmentName || 'Not sure' });
    } else {
      setShowWorkOrder(false);
      setReportMode(false);
    }
    void synchronizeMaintenancePhotos().catch((cause) => setReportPhotoWarning(cause instanceof Error ? cause.message : 'Photo synchronization did not finish.'));
    void load();
    // A card left open behind the form re-reads its work orders right away.
    if (equipmentCard) setEquipmentCardRefresh((current) => current + 1);
  };
  const retryReportPhotos = async () => {
    // Compatibility callback only. The confirmation no longer asks employees to retry.
    try { await synchronizeMaintenancePhotos(); }
    catch (cause) { setReportPhotoWarning(cause instanceof Error ? cause.message : 'Photo synchronization did not finish.'); }
  };
  /** Start the reporting flow over for the same vessel, with nothing carried across. */
  const reportAnotherProblem = () => {
    setReported(null);
    setPhotoRetry(null);
    setReportPhotoWarning("");
    setPhotos([]);
    setError('');
    clearPendingReport();
    submitLatch.current = false;
    setReportDraft({ issue: '', priority: '' });
    setForm((current) => ({ ...current, boat: vessel, system: 'General Maintenance', equipmentName: '', equipmentId: '', side: '' as EquipmentSide | '', issue: '', priority: 'medium', technician: '', parts: '', notes: '' }));
  };
  if (detailVessel) return <CalypsoMaintenanceCenter boat={detailVessel} initialSystem={detailSystem} onBack={() => { setDetailVessel(null); setDetailSystem(undefined); }} />;
  // One equipment card at a time. "Add to Work Order" prefills and opens the existing work-order
  // form; the card itself never creates or changes a maintenance record.
  // A card opened from the library goes back to the library, not to the dashboard.
  // A card opened from the Information Center returns to the center's landing page, so Back
  // behaves the same whether the crew member arrived through a door or through search.
  const closeEquipmentCard = () => {
    const fromInfo = infoReturn.current;
    infoReturn.current = null;
    setEquipmentCard(null);
    if (fromInfo) {
      setInfoError('');
      setInfoOpen(true);
      setInfoDestination(fromInfo);
    } else {
      setShowEquipmentLibrary(Boolean(equipmentCard?.recordId));
    }
    void load();
  };
  // A maintenance record opened from the Information Center returns to the screen it was found
  // on (a destination or the center itself), never to the Maintenance home screen. Records
  // opened anywhere else keep their existing Back route.
  const closeAlertRecord = () => {
    const fromInfo = recordFromInfo.current;
    recordFromInfo.current = null;
    setAlertWorkOrder(null);
    if (fromInfo) {
      setInfoOpen(true);
      setInfoDestination(fromInfo === 'center' ? null : fromInfo);
    }
    void load();
  };
  const openRecordFromInfo = (row: MaintenanceRow) => {
    recordFromInfo.current = infoDestination ?? 'center';
    setAlertWorkOrder(row);
  };
  // A search result opens in place on the center's front page, so the record or card it opens
  // returns there: one Back step always puts the crew back where they were.
  const noteCenterSearchOpen = () => {
    recordFromInfo.current = 'center';
    infoReturn.current = null;
  };
  // A search result or a destination hands over a record id. The cached row is used when the
  // home screen already holds it; otherwise the work order is re-read by id so the tap never
  // does nothing silently.
  const openInfoRecordById = async (rowId: string) => {
    setInfoError('');
    if (rowId === 'back') { setInfoDestination(null); return; }
    const cached = rows.find((candidate) => candidate.id === rowId);
    // The destination stays set while the record is open, so Back returns to the screen the
    // record was found on and not to the center's front page.
    if (cached) {
      openRecordFromInfo(cached);
      setInfoOpen(false);
      return;
    }
    try {
      const fresh = (await getNodes(PROJECT_ID)).map(asRow).find((candidate) => candidate.id === rowId);
      if (!fresh) { setInfoError('That maintenance record could not be found. It may have been removed.'); return; }
      openRecordFromInfo(fresh);
      setInfoOpen(false);
    } catch {
      setInfoError('That record could not be opened. Check your connection, then try again.');
    }
  };
  // Records opened from the vessel map keep their existing Back route (the map), not the center.
  const openRecordFromMap = (row: MaintenanceRow) => setAlertWorkOrder(row);
  // A card opened from the library keeps the library behind it, so going back returns there.
  const openFromCard = (row: MaintenanceRow) => setAlertWorkOrder(rows.find((candidate) => candidate.id === row.id) ?? row);
  // One equipment card at a time, resolved by library record id. The cached library is read
  // first; a cold cache is re-read by id, so a record opened from search or a destination
  // never waits on a stale list and never fails silently.
  const openInfoEquipment = async (recordId: string) => {
    const record = equipmentRecords.find((candidate) => candidate.id === recordId)
      ?? (await loadEquipmentLibrary().catch(() => [] as EquipmentRecord[])).find((candidate) => candidate.id === recordId);
    if (!record) {
      setInfoError('That equipment record could not be opened. Check your connection, then try again.');
      return;
    }
    // The destination stays set so closing the card returns to the screen it was opened from.
    infoReturn.current = infoDestination ?? 'equipment';
    setEquipmentCard(equipmentKeyFor(record, vessel));
    setInfoOpen(false);
  };
  // An equipment card opened from search sits over the center itself, so its Back (and the
  // record it opens) return to the center's front page, matching every other search result.
  const openCenterEquipment = (recordId: string) => {
    noteCenterSearchOpen();
    infoReturn.current = null;
    return openInfoEquipment(recordId);
  };
  // An error raised while the crew is in the information center has to be visible there. This
  // guard sits above both Info branches: below them the center's own screens would render over it.
  // A record open failure is not the home load's error: it names its own message and clears back
  // to the center, so a stale maintenance load cannot hide the vessel the crew is reading about.
  if (infoOpen && infoError) {
    // A failed tap returns to the screen the crew was reading, not to the center's front page.
    const returnTo = infoDestination ? () => setInfoError('') : () => { setInfoError(''); setInfoOpen(false); };
    return <div className="mx-auto w-full max-w-xl p-4"><ErrorCard message={infoError} retry={returnTo} /></div>;
  }
  // Phase 6 information center. A destination renders its own screen over the center, so
  // Back goes one level: destination -> center -> Maintenance home.
  if (infoOpen && infoDestination) {
    const openEquipment = openInfoEquipment;
    const back = () => setInfoDestination(null);
    // A record the center found is opened even when the home screen's own list is behind, so a
    // tap always lands on the real record rather than silently doing nothing. Back from that
    // record returns to this destination, the screen the crew was actually reading.
    const openInfoRecord = (row: MaintenanceRow) => {
      openRecordFromInfo(rows.find((candidate) => candidate.id === row.id) ?? row);
      setInfoOpen(false);
    };
    // Adding from the Information Center goes through the same library, opened on this boat and
    // straight into its Add form: there is one registration workflow, not a second one here.
    if (infoDestination === 'equipment') return <EquipmentInfoScreen vessel={vessel} onBack={back} onOpenEquipment={openEquipment} onAddEquipment={openLibraryToAdd} />;
    if (infoDestination === 'documents') return <DocumentsScreen vessel={vessel} onBack={back} onOpenEquipment={openEquipment} />;
    if (infoDestination === 'parts') return <PartsSpecsScreen vessel={vessel} onBack={back} onOpenEquipment={openEquipment} />;
    if (infoDestination === 'history') return <HistoryScreen vessel={vessel} onBack={back} onOpenRecord={openInfoRecord} />;
    if (infoDestination === 'hours') return <EngineHoursScreen vessel={vessel} onBack={back} onOpenRecord={(rowId) => void openInfoRecordById(rowId)} />;
    if (infoDestination === 'layout') return <LayoutScreen vessel={vessel} onBack={back} onOpenRecord={(row) => openInfoRecord(row)} />;
    // Only the six destinations exist. Anything else lands on the center rather than a
    // screen chosen by fallthrough.
  }
  if (infoOpen) return <InfoHome
    vessel={vessel}
    onBack={() => { setInfoOpen(false); setInfoDestination(null); void load(); }}
    onOpenDestination={(destination) => setInfoDestination(destination)}
    onOpenHistory={(rowId) => { noteCenterSearchOpen(); infoReturn.current = null; void openInfoRecordById(rowId); }}
    onOpenEquipment={openCenterEquipment}
    onOpenDocument={(url) => window.open(url, '_blank', 'noopener,noreferrer')}
  />;
  if (showEpirbForm) return <div className="fleet-paper fixed inset-0 z-[9999] bg-black/40 p-3 backdrop-blur-sm"><EpirbInspectionForm onDone={() => { setShowEpirbForm(false); void load(); }} /></div>;
  if (showDueList) return <ScheduledDueScreen vessel={vessel} onBack={() => { setShowDueList(false); void load(); }} />;
  if (showFixList) return <FixList vessel={vessel} loading={loading} error={error} onBack={() => { setShowFixList(false); void load(); }} onRetry={() => void load()} />;
  if (showCompletedHistory) return <CompletedMaintenanceHistory onBack={() => { setShowCompletedHistory(false); void load(); }} />;
  if (showBriefing) return <MaintenanceBriefing onBack={() => { setShowBriefing(false); void load(); }} />;
  if (showFullBriefing) return <MaintenanceBriefingReportPage onBack={() => { setShowFullBriefing(false); void load(); }} />;
  if (activeTile) return <MaintenanceWorkflow boat={vessel} filter={activeTile.filter} system={activeTile.system} onBack={() => setActiveTile(null)} />;
  // Work recorded from the vessel map's equipment card still opens the detailed record
  // screen; the green home button opens the simple three-choice hub.
  if (showMaintenanceRecord && serviceContext) return <CompletedMaintenanceForm boat={serviceContext.boat} workOrders={activeRows} componentName={serviceContext.title} equipmentId={serviceContext.equipmentId} system={serviceContext.maintenanceSystem} onBack={() => { setShowMaintenanceRecord(false); setServiceContext(null); }} onSaved={() => void load()} />;
  if (showMaintenanceRecord) {
    const finishRecording = () => {
      setRecordRoute(null);
      setRecordNotice(null);
      setServiceContext(null);
      void load();
    };
    const recorded = (notice: CompletionNotice) => { setRecordNotice(notice); setRecordRoute(null); };
    if (recordNotice) return <RecordWorkDone
      notice={recordNotice}
      onRecordMore={() => {
        // Back to the hub with the same boat, so the next piece of work is one tap away.
        setRecordNotice(null);
        setRecordRoute(null);
        void load();
      }}
      onReturn={() => { setRecordNotice(null); setShowMaintenanceRecord(false); finishRecording(); }}
    />;
    if (recordRoute === 'scheduled') return <RecordScheduledService vessel={vessel} onBack={() => setRecordRoute(null)} onRecorded={recorded} />;
    if (recordRoute === 'repair') return <RecordExistingRepair vessel={vessel} onBack={() => setRecordRoute(null)} onRecorded={recorded} />;
    if (recordRoute === 'other') return <RecordOtherWorkForm vessel={vessel} onBack={() => setRecordRoute(null)} onRecorded={recorded} />;
    return <RecordWorkHub
      vessel={vessel}
      onChoose={(route) => setRecordRoute(route)}
      onBack={() => { setShowMaintenanceRecord(false); finishRecording(); }}
    />;
  }
  // A record that could not be opened says so instead of leaving the crew on a screen that
  // looks dead. The center is one tap away underneath.
  if (alertWorkOrder) return <MaintenanceRecordDetail row={alertWorkOrder} onBack={closeAlertRecord} onSaved={closeAlertRecord} />;
  if (equipmentCard && showWorkOrder) return <>
    <EquipmentDetailCard boat={equipmentCard.boat} equipmentKey={equipmentCard.key} recordId={equipmentCard.recordId} refreshToken={equipmentCardRefresh} onBack={closeEquipmentCard} onOpenRecord={openFromCard} onAddWorkOrder={(prefill) => openWorkOrderFromEquipment(prefill)} />
    <WorkOrder form={form} setForm={setForm} saving={saving} error={error} photos={photos} addPhotos={(files) => void addPhotos(files)} removePhoto={removePhoto} retryPhoto={(key) => void retryDeskPhoto(key)} close={() => { setShowWorkOrder(false); setError(''); }} save={() => void saveWorkOrder()} />
  </>;
  if (equipmentCard) return <EquipmentDetailCard boat={equipmentCard.boat} equipmentKey={equipmentCard.key} recordId={equipmentCard.recordId} refreshToken={equipmentCardRefresh} onBack={closeEquipmentCard} onOpenRecord={openFromCard} onAddWorkOrder={(prefill) => openWorkOrderFromEquipment(prefill)} />;
  if (showEquipmentLibrary) return <FleetEquipmentLibrary initialVessel={libraryVessel} startAdding={libraryAddFirst} onBack={() => { setShowEquipmentLibrary(false); setLibraryVessel(undefined); setLibraryAddFirst(false); void load(); }} onOpenEquipment={(record) => { infoReturn.current = null; setShowEquipmentLibrary(false); setLibraryAddFirst(false); setEquipmentCard({ boat: record.vessel, key: record.linkedKey || `lib:${record.id}`, recordId: record.id }); }} />;
  if (showCalendar) return <MaintenanceCalendar onBack={() => { setShowCalendar(false); setCalendarInitialView(undefined); setCalendarInitialItem(undefined); }} initialView={calendarInitialView} initialItem={calendarInitialItem} />;
  if (showVesselMap) return <><FleetMaintenanceVesselMap initialBoat={fleetSelection === 'All Boats' ? vessel : fleetSelection} initialLayer={initialMapLayer} maintenanceRows={rows} serviceForecasts={serviceForecasts} onBack={() => { setShowVesselMap(false); setInitialMapLayer(undefined); }} onOpenRecord={openRecordFromMap} onAddServiceRecord={(component) => { setServiceContext(component); setVessel(component.boat as Vessel); setShowMaintenanceRecord(true); }} onNewWorkOrder={(component) => { const selected = component.boat as Vessel; setVessel(selected); setFleetSelection(selected); setForm((current) => ({ ...current, boat: selected, system: component.maintenanceSystem || 'General Maintenance', issue: '', equipmentName: component.title, equipmentId: component.equipmentId })); setError(''); setShowWorkOrder(true); }} onLinkRecord={async (recordId, equipmentId) => { await updateNode(PROJECT_ID, recordId, { '/attributes/@eqid1': equipmentId }); notifyMaintenanceDataChanged(); await load(); }} />{showWorkOrder && <WorkOrder form={form} setForm={setForm} saving={saving} error={error} photos={photos} addPhotos={(files) => void addPhotos(files)} removePhoto={removePhoto} retryPhoto={(key) => void retryDeskPhoto(key)} close={() => { setShowWorkOrder(false); setError(''); }} save={() => void saveWorkOrder()} />}</>;
  const homeCounts = { fixing: metrics.open, due: metrics.due + metrics.overdue };
  return <>
    <MaintenanceHomeScreen
      vessel={vessel}
      onSelectVessel={chooseVessel}
      onAction={runHomeAction}
      onBack={onBack}
      onOpenAdmin={() => setShowMoreTools(true)}
      loading={loading}
      error={error}
      counts={loading || error ? null : homeCounts}
      onRetry={() => void load()}
    />
    {showMoreTools && <MaintenanceMoreSheet
      onClose={() => setShowMoreTools(false)}
      vessel={vessel}
      serviceSettings={serviceSettings}
      onSettingsSaved={() => void load()}
      options={[
        { id: 'status', label: 'Fleet Status Dashboard', detail: 'See every work order on one screen.', icon: 'status', onSelect: () => { setShowMoreTools(false); setActiveTile({ filter: 'all' }); } },
        { id: 'open', label: 'Open Work Orders', detail: 'The same list as What Needs Fixing.', icon: 'status', onSelect: () => { setShowMoreTools(false); setShowFixList(true); } },
        { id: 'completed', label: 'Completed Work History', detail: 'Everything finished, newest first.', icon: 'briefing', onSelect: () => { setShowMoreTools(false); setShowCompletedHistory(true); } },
        { id: 'briefing', label: 'Maintenance Briefing', detail: 'This week at a glance.', icon: 'briefing', onSelect: () => { setShowMoreTools(false); setShowBriefing(true); } },
        { id: 'epirb', label: 'EPIRB Inspection', detail: 'Monthly EPIRB & self-test checklist.', icon: 'briefing', onSelect: () => { setShowMoreTools(false); setShowEpirbForm(true); } },
        { id: 'calendar', label: 'Service Calendar', detail: 'Everything scheduled by date.', icon: 'calendar', onSelect: () => { setShowMoreTools(false); setCalendarInitialView(undefined); setCalendarInitialItem(undefined); setShowCalendar(true); } },
        { id: 'library', label: 'Equipment Library', detail: 'Equipment, specs and manuals.', icon: 'library', onSelect: () => { setShowMoreTools(false); setLibraryVessel(vessel); setLibraryAddFirst(false); setShowEquipmentLibrary(true); } },
        { id: 'add-equipment', label: 'Add Equipment', detail: 'Register a new unit on this boat.', icon: 'library', onSelect: openLibraryToAdd },
        { id: 'map', label: 'Vessel Map', detail: 'Equipment plotted on the boat.', icon: 'map', onSelect: () => { setShowMoreTools(false); setInitialMapLayer(undefined); setShowVesselMap(true); } },
        // The real interval editor (ServiceSettingsPanel) lives at the foot of this sheet, so
        // this entry jumps to it instead of leaving the sheet for an unrelated screen.
        { id: 'settings', label: 'Service Settings', detail: 'Service intervals and reminders.', icon: 'settings', onSelect: () => { document.getElementById('maintenance-settings-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } },
      ]}
    />}
    {showWorkOrder && (reportMode
      ? <ReportProblemForm
          vessel={form.boat}
          equipment={equipmentRecords}
          photos={photos.map((photo) => ({ key: photo.key, url: photo.preview, name: photo.file.name, status: photo.status, error: photo.error }))}
          draft={reportDraft}
          onDraftChange={(next) => setReportDraft((current) => ({ ...current, ...next }))}
          onAddPhotos={(files: File[]) => void addPhotos(files)}
          onRemovePhoto={removePhoto}
          onSubmit={(report) => void saveWorkOrder(report)}
          onReportAnother={reportAnotherProblem}
          onDone={() => { setShowWorkOrder(false); setReportMode(false); setReported(null); setPhotoRetry(null); setReportPhotoWarning(''); setReportDraft({ issue: '', priority: '' }); setPhotos([]); setError(''); }}
          onCancel={() => { setShowWorkOrder(false); setReportMode(false); setReported(null); setPhotoRetry(null); setReportPhotoWarning(''); setReportDraft({ issue: '', priority: '' }); setPhotos([]); setError(''); }}
          onRetryPhotos={() => void retryReportPhotos()}
          photoWarning={reportPhotoWarning}
          photoFeedback={reportPhotoFeedback}
          saving={saving}
          error={error}
          submitted={reported}
        />
      : <WorkOrder form={form} setForm={setForm} saving={saving} error={error} photos={photos} addPhotos={(files) => void addPhotos(files)} removePhoto={removePhoto} retryPhoto={(key) => void retryDeskPhoto(key)} close={() => { setShowWorkOrder(false); setError(''); }} save={() => void saveWorkOrder()} />)}
  </>;
}

function MaintenancePulse({ completed, people, pending, openCount, onOpenPending, onOpenCompleted, onOpenBriefing, mobile = false }: { completed: Row[]; people: string[]; pending: Row[]; openCount: number; onOpenPending: () => void; onOpenCompleted: () => void; onOpenBriefing: () => void; mobile?: boolean }) {
  const [sectionOpen, setSectionOpen] = useState(false);
  const [completedOpen, setCompletedOpen] = useState(false);
  const [involvedOpen, setInvolvedOpen] = useState(false);
  const [pendingOpen, setPendingOpen] = useState(false);
  const hasCompleted = completed.length > 0;
  const hasPeople = people.length > 0;
  const hasPending = pending.length > 0;

  const completedBody = <>
    <button type="button" onClick={onOpenCompleted} aria-label="Open Completed Maintenance History" className="-m-2 block rounded-xl p-2 text-left hover:bg-emerald-50/60"><div className="flex items-center gap-2"><ClipboardList size={18} className="text-emerald-600" /><h3 className="text-sm font-black uppercase tracking-wide text-emerald-700">Recently completed</h3><ChevronRight size={16} className="ml-auto text-emerald-600" /></div>{hasCompleted ? <div className="mt-4 space-y-3">{completed.map((row) => <div key={row.id} className="min-w-0"><p className="truncate text-sm font-bold text-black">{row.item || row.title}</p><p className="mt-0.5 truncate text-xs text-gray-600">{row.boat || 'Fleet'}{row.person ? ` · ${row.person}` : ''}</p></div>)}</div> : <p className="mt-4 text-sm text-gray-500">Completed work will appear here.</p>}</button>
    <button type="button" onClick={onOpenBriefing} className="mt-4 flex min-h-12 items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 text-sm font-extrabold text-emerald-800 hover:bg-emerald-100"><FileText size={17} />7-Day Maintenance Briefing</button>
  </>;
  const involvedBody = hasPeople ? <div className="flex flex-wrap gap-2">{people.map((person) => <span key={person} className="rounded-full border border-violet-300 bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-900">{person}</span>)}</div> : <p className="text-sm text-gray-500">Assign a technician to show contributors here.</p>;
  const pendingBody = hasPending ? <div className="space-y-3">{pending.map((row) => { const overdue = isOverdue(row); const detail = overdue ? 'Overdue' : row.due ? `Due ${day(row.due)}` : 'Review interval'; return <div key={row.id} className="min-w-0"><p className="truncate text-sm font-bold text-black">{row.item || row.title}</p><p className={`mt-0.5 text-xs font-bold ${overdue ? 'text-red-600' : 'text-amber-700'}`}>{row.boat || 'Fleet'} · {detail}</p></div>; })}</div> : <p className="text-sm text-emerald-700">No due or overdue work in the next 30 days.</p>;

  if (!mobile) {
    return <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-[0_8px_24px_rgba(0,0,0,0.05)]"><div className="flex flex-col gap-3 border-b border-gray-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-[10px] font-black uppercase tracking-[0.22em] text-gray-500">Maintenance pulse</p><h2 className="mt-1 text-xl font-black text-black">Fleet status right now</h2><p className="mt-1 text-sm text-gray-600">{openCount} open maintenance items across the fleet.</p></div><button onClick={onOpenPending} className="min-h-11 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-4 text-sm font-black text-[#17212B]">Review due work</button></div><div className="grid divide-y divide-gray-200 md:grid-cols-3 md:divide-x md:divide-y-0"><div className="flex flex-col p-5">{completedBody}</div><div className="p-5"><div className="flex items-center gap-2"><Users size={18} className="text-violet-600" /><h3 className="text-sm font-black uppercase tracking-wide text-violet-800">Involved</h3></div><div className="mt-4">{involvedBody}</div></div><div className="p-5"><div className="flex items-center gap-2"><AlertTriangle size={18} className="text-amber-600" /><h3 className="text-sm font-black uppercase tracking-wide text-amber-800">Due for attention</h3></div><div className="mt-4">{pendingBody}</div></div></div></section>;
  }

  const attentionBadge = hasPending ? (
    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-black text-amber-800">{pending.length} due</span>
  ) : (
    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-black text-emerald-800">{openCount} open</span>
  );

  return (
    <MobileCollapsibleSection
      open={sectionOpen}
      onToggle={() => setSectionOpen((current) => !current)}
      title="Fleet Status Right Now"
      badge={attentionBadge}
      ariaLabel="Fleet Status Right Now"
      className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-[0_8px_24px_rgba(0,0,0,0.05)]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-t border-gray-200 px-5 py-3">
        <p className="text-sm text-gray-600">{openCount} open maintenance items across the fleet.</p>
        <button onClick={onOpenPending} className="min-h-11 shrink-0 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-4 text-sm font-black text-[#17212B]">Review due work</button>
      </div>
      <div className="space-y-3 p-3">
        <MobileCollapsibleSection
          open={completedOpen}
          onToggle={() => setCompletedOpen((current) => !current)}
          title={<span className="text-emerald-700">Recently Completed</span>}
          badge={hasCompleted ? <span className="shrink-0 text-[11px] font-bold tabular-nums text-gray-500">{completed.length}</span> : null}
          ariaLabel="Recently Completed"
          className="overflow-hidden rounded-xl border border-emerald-200 bg-white"
          bodyClassName="p-3"
        >
          {completedBody}
        </MobileCollapsibleSection>
        <MobileCollapsibleSection
          open={involvedOpen}
          onToggle={() => setInvolvedOpen((current) => !current)}
          title={<span className="text-violet-800">Involved</span>}
          ariaLabel="Involved"
          className="overflow-hidden rounded-xl border border-violet-200 bg-white"
          bodyClassName="p-3"
        >
          {involvedBody}
        </MobileCollapsibleSection>
        <MobileCollapsibleSection
          open={pendingOpen}
          onToggle={() => setPendingOpen((current) => !current)}
          title={<span className="text-amber-800">Due for Attention</span>}
          badge={hasPending ? <span className="shrink-0 text-[11px] font-bold tabular-nums text-gray-500">{pending.length}</span> : null}
          ariaLabel="Due for Attention"
          className="overflow-hidden rounded-xl border border-amber-200 bg-white"
          bodyClassName="p-3"
        >
          {pendingBody}
        </MobileCollapsibleSection>
      </div>
    </MobileCollapsibleSection>
  );
}

function WorkOrderStatusTiles({ metrics, onSelect, mobile = false }: { metrics: { open: number; due: number; overdue: number; critical: number }; onSelect: (filter: MaintenanceFilter) => void; mobile?: boolean }) {
  const [open, setOpen] = useState(false);
  const tileList: { key: MaintenanceFilter; label: string; sub: string; value: number; icon: React.ReactNode; border: string }[] = [
    { key: 'open', label: 'Open Work', sub: 'Work orders', value: metrics.open, icon: <ClipboardList size={48} className="text-gray-700" />, border: 'border-gray-200' },
    { key: 'due', label: 'Due Soon', sub: 'Next 30 days', value: metrics.due, icon: <Clock3 size={48} className="text-amber-600" />, border: 'border-gray-200' },
    { key: 'overdue', label: 'Overdue', sub: 'Requires attention', value: metrics.overdue, icon: <AlertTriangle size={48} className="text-orange-600" />, border: 'border-orange-200' },
    { key: 'critical', label: 'Critical', sub: 'High priority', value: metrics.critical, icon: <AlertTriangle size={48} className="text-red-600" />, border: 'border-red-200' },
  ];
  const tiles = <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{tileList.map((tile) => <button key={tile.key} onClick={() => onSelect(tile.key)} className={`flex min-h-32 items-center gap-4 rounded-xl border ${tile.border} bg-white p-4 text-left shadow-sm hover:border-gray-400`}>{tile.icon}<div><p className="text-base font-black uppercase text-black">{tile.label}</p><p className="mt-1 text-4xl font-black tabular-nums text-black">{tile.value}</p><p className="text-sm text-gray-500">{tile.sub}</p></div><ChevronRight className="ml-auto text-gray-400" /></button>)}</div>;
  if (!mobile) return <section className="mt-4">{tiles}</section>;
  const hasAttention = metrics.overdue > 0 || metrics.critical > 0;
  const badge = hasAttention ? (
    <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-black text-red-800">{metrics.overdue + metrics.critical} need attention</span>
  ) : (
    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-black text-emerald-800">{metrics.open} open</span>
  );
  return (
    <MobileCollapsibleSection
      open={open}
      onToggle={() => setOpen((current) => !current)}
      title="Work Order Status"
      badge={badge}
      ariaLabel="Work Order Status"
      className="mt-4 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm"
      bodyClassName="p-4"
    >
      {tiles}
    </MobileCollapsibleSection>
  );
}

function EquipmentSystemsGrid({ filteredRows, onSelect, mobile = false }: { filteredRows: Row[]; onSelect: (system: string) => void; mobile?: boolean }) {
  const [open, setOpen] = useState(false);
  const systemInfo = SYSTEMS.map((system) => {
    const related = filteredRows.filter((row) => `${row.system} ${row.item}`.toLowerCase().includes(system.toLowerCase().split(' ')[0].toLowerCase()));
    const warning = related.some((row) => isOverdue(row) || row.priority.toLowerCase() === 'critical');
    const tag = related.length ? `${related.length} ${related.length === 1 ? 'Item' : 'Items'}` : (INTERVALS[system] || (system === 'Cooling System' || system === 'Plumbing' || system === 'Rudders & Steering' ? 'Good' : 'Library'));
    return { system, warning, tag };
  });
  const anyWarning = systemInfo.some((info) => info.warning);
  const grid = <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{systemInfo.map(({ system, warning, tag }) => { const tagColor = warning ? 'border-amber-400 bg-amber-100 text-amber-900' : tag === 'Good' ? 'border-green-400 bg-green-100 text-green-900' : tag === 'Library' ? 'border-gray-300 bg-gray-100 text-gray-700' : tag === 'Inspection monthly' ? 'border-violet-400 bg-violet-100 text-violet-900' : 'border-gray-300 bg-gray-100 text-gray-700'; return <button key={system} onClick={() => onSelect(system)} className={`min-h-56 rounded-xl border bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-gray-400 ${warning ? 'border-amber-400' : 'border-gray-200'}`}><div className="flex items-start gap-4"><SystemIcon system={system} className="mt-1 h-12 w-12 shrink-0 text-gray-700" /><div className="min-w-0 flex-1"><div className="flex gap-2"><p className="flex-1 text-2xl font-black leading-tight text-black">{system}</p><ChevronRight size={22} className="mt-1 shrink-0 text-gray-400" /></div><p className="mt-3 text-base leading-7 text-gray-600">{SYSTEM_COPY[system]}</p></div></div><span className={`mt-4 inline-flex rounded-md border px-2.5 py-1 text-sm font-bold ${tagColor}`}>{tag === 'Oil every 250 hours' ? '250 hr' : tag === 'Oil every 200 hours' ? '200 hr' : tag === 'Every 750 hours' ? '750 hr' : tag === 'Oil every 1000 hours' ? '1000 hr' : tag === 'Inspection monthly' ? 'Monthly' : tag}</span></button>; })}</div>;
  if (!mobile) return <section className="mt-5">{grid}</section>;
  const badge = anyWarning ? (
    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-black text-amber-800">Attention noted</span>
  ) : (
    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-black text-emerald-800">{SYSTEMS.length} systems</span>
  );
  return (
    <MobileCollapsibleSection
      open={open}
      onToggle={() => setOpen((current) => !current)}
      title="Equipment Systems"
      badge={badge}
      ariaLabel="Equipment Systems"
      className="mt-5 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm"
      bodyClassName="p-4"
    >
      {grid}
    </MobileCollapsibleSection>
  );
}

function UpcomingServicePanel({ upcoming, onViewAll, onOpenDetail, mobile = false }: { upcoming: Row[]; onViewAll: () => void; onOpenDetail: () => void; mobile?: boolean }) {
  const [open, setOpen] = useState(false);
  const list = upcoming.length ? upcoming.slice(0, 4).map((row) => { const bad = isOverdue(row); const remaining = row.due ? Math.ceil((new Date(`${day(row.due)}T12:00:00`).getTime() - new Date().setHours(0, 0, 0, 0)) / 86400000) : 0; const progress = bad ? 'w-full' : remaining <= 7 ? 'w-4/5' : 'w-3/5'; return <button key={row.id} onClick={onOpenDetail} className="grid w-full grid-cols-[1fr_auto] gap-3 border-b border-gray-200 px-5 py-4 text-left last:border-b-0 hover:bg-gray-50"><div className="min-w-0"><p className="truncate text-lg font-black text-black">{row.item || row.title}</p><p className="mt-1 truncate text-sm text-gray-600">{row.system || 'Fleet maintenance'}{row.person ? ` · ${row.person}` : ''}</p></div><div className="min-w-36"><p className={`text-sm font-black ${bad ? 'text-red-600' : 'text-gray-900'}`}>{bad ? `${Math.abs(remaining)} days overdue` : row.due ? `${remaining} days remaining` : 'Review interval'}</p><p className="mt-1 text-xs text-gray-500">{row.due ? `Due ${day(row.due)}` : 'Service interval'}</p><div className="mt-3 h-2 rounded-full bg-gray-200"><div className={`h-2 rounded-full ${bad ? 'bg-red-500' : 'bg-amber-500'} ${progress}`} /></div></div></button>; }) : <div className="p-6 text-sm text-gray-500">No upcoming service matches this filter.</div>;
  if (!mobile) {
    return <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm"><div className="flex items-center justify-between border-b border-gray-200 px-5 py-4"><div className="flex items-center gap-2"><Clock3 size={19} className="text-gray-700" /><h2 className="font-black tracking-wide text-black">UPCOMING SERVICE</h2></div><button onClick={onViewAll} className="text-sm font-bold text-gray-900">View All <ChevronRight className="inline" size={16} /></button></div><div>{list}</div></div>;
  }
  const overdueCount = upcoming.filter(isOverdue).length;
  const badge = overdueCount > 0 ? (
    <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-black text-red-800">{overdueCount} overdue</span>
  ) : upcoming.length > 0 ? (
    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-black text-amber-800">{upcoming.length} upcoming</span>
  ) : (
    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-black text-emerald-800">All clear</span>
  );
  return (
    <MobileCollapsibleSection
      open={open}
      onToggle={() => setOpen((current) => !current)}
      title="Upcoming Service"
      badge={badge}
      ariaLabel="Upcoming Service"
      className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm"
    >
      <div className="flex items-center justify-end border-b border-t border-gray-200 px-5 py-3"><button onClick={onViewAll} className="text-sm font-bold text-gray-900">View All <ChevronRight className="inline" size={16} /></button></div>
      <div>{list}</div>
    </MobileCollapsibleSection>
  );
}

function ErrorCard({ message, retry }: { message: string; retry: () => void }) { return <div className="rounded-2xl border border-red-300 bg-red-50 p-8 text-center"><AlertTriangle className="mx-auto text-red-600" /><p className="mt-3 font-extrabold text-gray-900">Maintenance data is unavailable</p><p className="mt-2 text-sm text-gray-700">{message}</p><button onClick={retry} className="mt-5 min-h-12 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-5 font-bold text-[#17212B]">Try again</button></div>; }
function WorkOrder({ form, setForm, saving, error, photos, addPhotos, removePhoto, retryPhoto, close, save, captureMode = false }: { captureMode?: boolean; form: { boat: string; system: string; issue: string; equipmentName: string; equipmentId: string; side: EquipmentSide | ''; priority: string; technician: string; date: string; parts: string; notes: string; status: string }; setForm: React.Dispatch<React.SetStateAction<typeof form>>; saving: boolean; error: string; photos: PhotoDraft[]; addPhotos: (files: File[]) => void; removePhoto: (key: string) => void; retryPhoto: (key: string) => void; close: () => void; save: () => void }) { useEffect(() => { if (!captureMode) return; const timer = window.setTimeout(() => document.getElementById('frogo-wo-camera')?.click(), 350); return () => window.clearTimeout(timer); }, [captureMode]); const input = 'min-h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900 outline-none focus:border-gray-900'; const uploadingCount = photos.filter((photo) => photo.status === 'uploading' || photo.status === 'ready').length; const failedCount = photos.filter((photo) => photo.status === 'failed').length; const blocked = uploadingCount > 0; return <div className="fleet-paper fixed inset-0 z-[9999] bg-black/40 p-3 backdrop-blur-sm"><form onSubmit={(event) => { event.preventDefault(); save(); }} className="mx-auto flex h-full max-w-xl flex-col overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-2xl"><header className="flex items-center justify-between border-b border-gray-200 px-5 py-4"><div><p className="text-xs font-black uppercase tracking-widest text-gray-500">Fleet Maintenance</p><h2 className="text-xl font-black text-black">New Work Order</h2></div><button type="button" onClick={close} className="min-h-11 rounded-xl px-3 text-sm font-bold text-gray-600">Close</button></header><div className="flex-1 overflow-y-auto p-5 text-gray-900"><div className="grid gap-4 sm:grid-cols-2"><Field label="Boat"><select className={input} value={form.boat} onChange={(event) => setForm((current) => ({ ...current, boat: event.target.value }))}>{VESSELS.map((item) => <option key={item}>{item}</option>)}</select></Field><Field label="System"><select className={input} value={form.system} onChange={(event) => setForm((current) => ({ ...current, system: event.target.value }))}>{SYSTEMS.map((item) => <option key={item}>{item}</option>)}</select></Field></div><div className="mt-4 grid gap-4 sm:grid-cols-2"><Field label="Equipment or component"><input className={input} value={form.equipmentName} onChange={(event) => setForm((current) => ({ ...current, equipmentName: event.target.value }))} placeholder="Name the specific equipment" /></Field><Field label="Port / starboard"><select className={input} value={form.side} onChange={(event) => setForm((current) => ({ ...current, side: event.target.value as EquipmentSide | '' }))}><option value="">Not specified</option><option value="Port">Port</option><option value="Starboard">Starboard</option><option value="Generator">Generator</option><option value="Other">Other / vessel-wide</option></select></Field></div><div className="mt-4"><Field label="Issue description"><textarea className={`${input} min-h-24 py-3`} value={form.issue} onChange={(event) => setForm((current) => ({ ...current, issue: event.target.value }))} placeholder="Describe the required work" /></Field></div><div className="mt-4 grid gap-4 sm:grid-cols-2"><Field label="Priority"><select className={input} value={form.priority} onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value }))}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select></Field><Field label="Status"><select className={input} value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}><option value="open">Open</option><option value="scheduled">Scheduled</option><option value="inprogress">In Progress</option><option value="complete">Completed</option></select></Field><Field label="Assigned technician"><input className={input} value={form.technician} onChange={(event) => setForm((current) => ({ ...current, technician: event.target.value }))} placeholder="Name or team" /></Field><Field label="Target date"><input className={input} type="date" value={form.date} onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))} /></Field></div><div className="mt-4"><Field label="Parts needed"><textarea className={`${input} min-h-20 py-3`} value={form.parts} onChange={(event) => setForm((current) => ({ ...current, parts: event.target.value }))} placeholder="Parts, part numbers, supplier" /></Field></div><div className="mt-4"><Field label="Notes"><textarea className={`${input} min-h-20 py-3`} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} placeholder="Anything the technician should know" /></Field></div><WorkOrderPhotoSection photos={photos} add={addPhotos} remove={removePhoto} retry={retryPhoto} busy={saving} />{error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}</div><footer className="border-t border-gray-200 p-4">{blocked && <p className="mb-2 text-center text-xs font-bold text-gray-600">Waiting for every photo to finish uploading.</p>}{!blocked && failedCount > 0 && <p className="mb-2 text-center text-xs font-bold text-amber-700">{failedCount} photo{failedCount === 1 ? ' did not upload yet' : 's did not upload yet'}. Retry each one below, or save now and attach them after.</p>}<button disabled={saving || blocked} type="submit" className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-[#C6A86A] bg-[#FDF8EC] text-sm font-extrabold text-[#17212B] disabled:opacity-70">{saving ? 'Saving work order...' : uploadingCount > 0 ? `UPLOADING ${uploadingCount} ${uploadingCount === 1 ? 'PHOTO' : 'PHOTOS'}...` : 'CREATE WORK ORDER'}</button></footer></form></div>; }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block"><span className="mb-1.5 block text-xs font-extrabold text-gray-700">{label}</span>{children}</label>; }
