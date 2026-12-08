import type { CharterPassengerRead } from './manifestCharterRead';

export interface CharterRowAudit {
  passengers: CharterPassengerRead[];
  sourceRows: number;
  unmatchedRows: string[];
}

const CONTACT = /(?:\(\d{3}\)\s*\d{3}[.-]?\d{4}|\+?\d[\d\s().-]{6,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|#ERROR!)/i;

/** One dated row is one passenger, including repeated names. The PDF prints surname before given names. */
export function readDatedCharterRows(rawText: string): CharterRowAudit {
  const passengers: CharterPassengerRead[] = [];
  const unmatchedRows: string[] = [];
  let sourceRows = 0;
  let page: number | undefined;
  for (const line of rawText.split(/\r?\n/)) {
    const pageHeading = line.match(/(?:^|\s)(?:page\s*:?\s*)(\d+)(?:\s*\/\s*\d+)?\s*$/i);
    if (pageHeading) page = Number(pageHeading[1]);
    const row = line.trim();
    const prefix = row.match(/^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s+Catamaran\s+(.*)$/i);
    if (!prefix) continue;
    sourceRows += 1;
    const printed = prefix[1];
    const contact = CONTACT.exec(printed);
    const fullName = (contact ? printed.slice(0, contact.index) : printed).trim();
    const words = fullName.split(/\s+/).filter(Boolean);
    // A surname is only a grouping hint; a one-word name is not an invalid passenger.
    const lastName = words.length >= 2 ? words[0] : '';
    let issue: string | undefined;
    if (!fullName) issue = 'The passenger name is blank in the extracted source row.';
    else if (/#(?:ERROR|REF|N\/A)!|�|\uFFFD/.test(fullName)) issue = 'The extracted name contains visibly corrupted text.';
    if (issue) unmatchedRows.push(row);
    passengers.push({ passengerId: crypto.randomUUID(), fullName, lastName, sourceLine: row, sourceRow: sourceRows, sourcePage: page, issue });
  }
  return { passengers, sourceRows, unmatchedRows };
}
