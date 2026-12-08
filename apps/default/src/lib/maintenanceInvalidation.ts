// The one place that knows a Fleet Maintenance write landed.
//
// Every save path (a work order, a maintenance record, the assistant, a completed
// maintenance form) ends by announcing the change. Every announcement also drops the
// shared project snapshot, so the next read - the card you just saved from, the library
// behind it, any other open screen - asks the server instead of answering from rows
// taken before the write. Nothing here writes data or changes ids; it only makes a stale
// snapshot impossible to serve after a save.
import { invalidateCachedNodes } from '@/lib/rowCache';

/** Work orders plus the calendar events that carry them. */
const WORKORDER_PROJECT_ID = '474wkz2BmbpiHfbW';
const CALENDAR_PROJECT_ID = 'QWeedX4hzWEZvuaT';

export function dropMaintenanceSnapshots(): void {
  invalidateCachedNodes(WORKORDER_PROJECT_ID, CALENDAR_PROJECT_ID);
}
