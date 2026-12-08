/**
 * Captain's Log reminder system — tracks HST time and triggers
 * browser notifications at 3PM, 5PM, 7PM, and a full-screen
 * blocking alert at 8PM if today's log is incomplete.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { loadLog } from '@/lib/captainLogDB';
import { BOATS, todayStr, type BoatId, type DailyLog } from '@/stores/logbookStore';
import { validateLogCompletion } from '@/lib/captainLogValidation';
import { useLogbookStore } from '@/stores/logbookStore';

export interface IncompleteLog {
  boatId: BoatId;
  boatName: string;
  percentage: number;
  logDate: string;
}

export type ReminderStage = 'none' | 'first' | 'second' | 'final' | 'blocking';

interface ReminderState {
  stage: ReminderStage;
  label: string;
  incompleteLogs: IncompleteLog[];
  /** Whether the blocking alert should be shown (8PM + incomplete logs) */
  showBlockingAlert: boolean;
  /** Dismiss the blocking alert for this session */
  dismissBlockingAlert: () => void;
  /** Navigate to a specific boat's log */
  navigateToLog: (boatId: BoatId) => void;
}

// ─── HST time helpers ──────────────────────────────────────────────────────

function getHstHour(): number {
  return new Date(
    new Date().toLocaleString('en-US', { timeZone: 'Pacific/Honolulu' }),
  ).getHours();
}

function getHstMinutes(): number {
  return new Date(
    new Date().toLocaleString('en-US', { timeZone: 'Pacific/Honolulu' }),
  ).getMinutes();
}

const REMINDER_HOURS = [15, 17, 19]; // 3PM, 5PM, 7PM
const BLOCKING_HOUR = 20; // 8PM

function getReminderStage(): { stage: ReminderStage; label: string } {
  const hour = getHstHour();
  if (hour >= BLOCKING_HOUR) return { stage: 'blocking', label: '8:00 PM' };
  if (hour >= REMINDER_HOURS[2]) return { stage: 'final', label: '7:00 PM' };
  if (hour >= REMINDER_HOURS[1]) return { stage: 'second', label: '5:00 PM' };
  if (hour >= REMINDER_HOURS[0]) return { stage: 'first', label: '3:00 PM' };
  return { stage: 'none', label: '' };
}

// ─── Notification helpers ───────────────────────────────────────────────────

let notificationPermission: NotificationPermission = 'default';

function requestNotificationPermission(): void {
  if (!('Notification' in window)) return;
  if (notificationPermission === 'granted') return;
  Notification.requestPermission().then((perm) => {
    notificationPermission = perm;
  });
}

function showNotification(title: string, body: string): void {
  if (!('Notification' in window)) return;
  if (notificationPermission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      icon: '/icon-192.png',
      tag: 'frogo-captain-log-reminder',
    });
  } catch {
    // Ignore notification errors
  }
}

// ─── Hook ───────────────────────────────────────────────────────────────────

export function useCaptainLogReminders(): ReminderState {
  const [incompleteLogs, setIncompleteLogs] = useState<IncompleteLog[]>([]);
  const [stage, setStage] = useState<ReminderStage>('none');
  const [stageLabel, setStageLabel] = useState('');
  const [showBlockingAlert, setShowBlockingAlert] = useState(false);
  const [blockingDismissed, setBlockingDismissed] = useState(false);

  const notifiedRef = useRef<Set<string>>(new Set());
  const blockingShownRef = useRef(false);
  const checkingRef = useRef(false);

  const storeLogs = useLogbookStore((s) => s.logs);
  const setView = useLogbookStore((s) => s.setView);
  const selectBoat = useLogbookStore((s) => s.selectBoat);

  // ─── Check today's logs across all boats ──────────────────────────────

  const checkLogs = useCallback(async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;

    try {
      const today = todayStr();
      const results: IncompleteLog[] = [];

      for (const boat of BOATS) {
        try {
          const result = await loadLog(boat.name, today);
          if (result && result.data) {
            const logData = result.data as Record<string, unknown>;
            // Skip completed logs
            const status = String(logData.status || '');
            if (status === 'Complete' || status === 'Signed' || status === 'complete' || status === 'signed') {
              continue;
            }
            const validation = validateLogCompletion(logData, boat.id as BoatId);
            if (!validation.valid) {
              results.push({
                boatId: boat.id as BoatId,
                boatName: boat.name,
                percentage: validation.percentage,
                logDate: today,
              });
            }
          }
        } catch {
          // If we can't load the log, assume it might need attention
          // Only flag if we think the boat is operating today
        }
      }

      // Also check store logs for quick status
      for (const log of storeLogs) {
        if (
          log.date === today &&
          log.status !== 'complete' &&
          log.status !== 'Complete' &&
          log.status !== 'Signed' &&
          log.status !== 'no_trips'
        ) {
          const alreadyListed = results.some((r) => r.boatId === log.boatId);
          if (!alreadyListed) {
            results.push({
              boatId: log.boatId,
              boatName: BOATS.find((b) => b.id === log.boatId)?.name ?? log.boatId,
              percentage: 0,
              logDate: today,
            });
          }
        }
      }

      setIncompleteLogs(results);

      // Determine reminder stage
      const { stage: currentStage, label } = getReminderStage();

      if (currentStage !== stage) {
        setStage(currentStage);
        setStageLabel(label);
      }

      // Show notification at reminder hours if there are incomplete logs
      if (results.length > 0) {
        const stageKey = `${currentStage}-${today}`;
        if (
          currentStage !== 'none' &&
          currentStage !== 'blocking' &&
          !notifiedRef.current.has(stageKey)
        ) {
          notifiedRef.current.add(stageKey);
          showNotification(
            'Captain\'s Log Incomplete',
            `Your Captain's Log is incomplete. Please complete all required fields before the end of the day.`
          );
        }

        // 8PM blocking alert
        if (
          currentStage === 'blocking' &&
          !blockingShownRef.current &&
          !blockingDismissed
        ) {
          blockingShownRef.current = true;
          setShowBlockingAlert(true);
        }
      }
    } finally {
      checkingRef.current = false;
    }
  }, [stage, blockingDismissed, storeLogs]);

  // ─── Initialize on mount ──────────────────────────────────────────────

  useEffect(() => {
    requestNotificationPermission();
    checkLogs();
  }, []);

  // ─── Poll every 60 seconds ────────────────────────────────────────────

  useEffect(() => {
    const interval = setInterval(checkLogs, 60_000);
    return () => clearInterval(interval);
  }, [checkLogs]);

  // ─── Re-check when store logs change ──────────────────────────────────

  useEffect(() => {
    checkLogs();
  }, [storeLogs]);

  // ─── Actions ──────────────────────────────────────────────────────────

  const dismissBlockingAlert = useCallback(() => {
    setShowBlockingAlert(false);
    setBlockingDismissed(true);
  }, []);

  const navigateToLog = useCallback(
    (boatId: BoatId) => {
      dismissBlockingAlert();
      setView('boats');
      selectBoat(boatId);
    },
    [dismissBlockingAlert, setView, selectBoat],
  );

  return {
    stage,
    label: stageLabel,
    incompleteLogs,
    showBlockingAlert,
    dismissBlockingAlert,
    navigateToLog,
  };
}
