import { syncOfflineLogs } from '@/lib/captainLogDB';
import { loadAllReports, saveReport } from '@/lib/incidentReportDB';
import { loadAllCaptainLogsFresh, loadAllIncidentReports } from '@/lib/logLibraryCloud';
import { cloudToDailyLog, mergeCloudLogIntoStore } from '@/lib/captainLogRecord';
import { BOATS } from '@/stores/logbookStore';

export interface BoatLogLibrarySyncResult {
  logsUploaded: number;
  reportsUploaded: number;
  logsDownloaded: number;
  reportsDownloaded: number;
  errors: string[];
}

const SYNC_TIMEOUT_MS = 30000;

export async function syncBoatLogLibraryOnLogin(): Promise<BoatLogLibrarySyncResult> {
  const result: BoatLogLibrarySyncResult = {
    logsUploaded: 0,
    reportsUploaded: 0,
    logsDownloaded: 0,
    reportsDownloaded: 0,
    errors: [],
  };
  const startedAt = Date.now();
  const hasTimeRemaining = () => Date.now() - startedAt < SYNC_TIMEOUT_MS;

  try {
    if (hasTimeRemaining()) {
      try {
        const upload = await syncOfflineLogs();
        result.logsUploaded = upload.synced;
        if (upload.conflicts > 0) result.errors.push(`${upload.conflicts} captain log conflict(s) kept the newer cloud version.`);
      } catch {
        result.errors.push('Captain log upload could not be completed.');
      }
    }

    if (hasTimeRemaining()) {
      for (const boat of BOATS) {
        if (!hasTimeRemaining()) break;
        try {
          const localReports = await loadAllReports(boat.name);
          for (const report of localReports) {
            if (!hasTimeRemaining()) break;
            await saveReport(report);
            result.reportsUploaded += 1;
          }
        } catch {
          result.errors.push(`${boat.name} incident report upload could not be completed.`);
        }
      }
    }

    if (hasTimeRemaining()) {
      try {
        const cloudLogs = await loadAllCaptainLogsFresh();
        for (const cloudLog of cloudLogs) {
          const mapped = cloudToDailyLog(cloudLog);
          if (!mapped.ok) {
            result.errors.push(mapped.error);
            continue;
          }
          mergeCloudLogIntoStore(mapped.dailyLog);
          result.logsDownloaded += 1;
        }
      } catch {
        result.errors.push('Captain log download could not be completed.');
      }
    }

    if (hasTimeRemaining()) {
      for (const boat of BOATS) {
        try {
          const reports = await loadAllIncidentReports(boat.name);
          result.reportsDownloaded += reports.length;
        } catch {
          result.errors.push(`${boat.name} incident report download could not be completed.`);
        }
      }
    }
  } catch {
    result.errors.push('Boat Log Library sync did not finish.');
  }

  if (!hasTimeRemaining()) result.errors.push('Boat Log Library sync stopped after 30 seconds.');
  return result;
}
