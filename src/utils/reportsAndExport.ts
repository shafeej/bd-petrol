import type { DailyEntry, SecurityReportFields, WeeklyCycle } from '../types';
import { formatDDMMYYYY, getDayName, getDayUpper, isValidIsoDate } from './dateAndFormat';

/**
 * Formats user typing inside the Delivery input:
 * - Auto-inserts a single hyphen after typing 2 digits (42 -> 42-, 421 -> 42-1)
 * - Strips non-digits and extra hyphens
 * - Handles Backspace cleanly without re-inserting the hyphen immediately
 */
export function formatDeliveryTyping(raw: string, prevValue: string): string {
  const isDeleting = raw.length < prevValue.length;
  // Strip everything except digits and hyphen
  const sanitized = raw.replace(/[^\d-]/g, '');

  // Keep only the first hyphen if multiple exist
  const firstHyphen = sanitized.indexOf('-');
  let cleaned = sanitized;
  if (firstHyphen !== -1) {
    const before = sanitized.slice(0, firstHyphen).replace(/-/g, '').slice(0, 4);
    const after = sanitized.slice(firstHyphen + 1).replace(/-/g, '').slice(0, 4);
    cleaned = `${before}-${after}`;
    return cleaned;
  }

  const digits = sanitized.replace(/\D/g, '').slice(0, 6);

  // If user pressed backspace to delete the hyphen at "42-", leave "42"
  if (isDeleting && prevValue.endsWith('-') && digits === prevValue.slice(0, -1)) {
    return digits;
  }

  if (digits.length === 2 && !isDeleting) {
    return `${digits}-`;
  }
  if (digits.length > 2) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 6)}`;
  }

  return digits;
}

/**
 * Normalizes a Delivery value for WhatsApp report output:
 * - Empty -> fallback (previous saved number-number / settings default / '42-4')
 * - '6' -> '6-0', '42' -> '42-0', '6-' -> '6-0', '42-' -> '42-0'
 * - Keeps '42-4' or '6-2' as is
 */
export function normalizeDeliveryForReport(raw: string, fallback = '42-4'): string {
  const cleaned = (raw || '').trim().replace(/[^\d-]/g, '');
  if (!cleaned) {
    return normalizeDeliveryForReport(fallback, '42-4');
  }
  if (cleaned.includes('-')) {
    const [aRaw, bRaw] = cleaned.split('-');
    const a = (aRaw || '').replace(/\D/g, '');
    const b = (bRaw || '').replace(/\D/g, '');
    if (!a) {
      return fallback && /^\d+-\d+$/.test(fallback.trim()) ? fallback.trim() : '42-4';
    }
    return `${a}-${b || '0'}`;
  }
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return '42-4';
  return `${digits}-0`;
}

/**
 * Finds the most recent previous day's saved number-number Delivery value.
 */
export function getPreviousDeliveryFallback(
  reports: Record<string, SecurityReportFields>,
  targetDate: string,
  settingsDefault?: string
): string {
  const priorDates = Object.keys(reports)
    .filter((d) => d < targetDate)
    .sort((a, b) => b.localeCompare(a));

  for (const d of priorDates) {
    const val = (reports[d]?.delivery || '').trim();
    if (/^\d+-\d+$/.test(val)) {
      return val;
    }
  }

  const def = (settingsDefault || '').trim();
  if (/^\d+-\d+$/.test(def)) {
    return def;
  }
  if (def) {
    return normalizeDeliveryForReport(def, '42-4');
  }
  return '42-4';
}

export interface WhatsAppReportParams {
  date: string;
  delivery: string;
  deliveryFallback: string;
  rvp?: string;
  pickup?: string;
  startingKm: number | null;
  closingKm: number | null;
  totalKm: number | null;
  suggestedStartKm?: number;
  suggestedCloseKm?: number;
}

/**
 * Formats exact WhatsApp bold security report:
 * *DD-MM-YYYY DAY_UPPERCASE*
 * Delivery *{formattedDelivery}*
 * RVP *{rvp}*        (omit line completely if empty)
 * Pickup *{pickup}*  (omit line completely if empty)
 * Km Starting *{startingKm}*
 * Km Closing *{closingKm}*
 * Total KM *{totalKm}*
 */
export function formatWhatsAppReport(params: WhatsAppReportParams): string {
  const formattedDelivery = normalizeDeliveryForReport(
    params.delivery,
    params.deliveryFallback
  );
  const startVal =
    params.startingKm !== null && Number.isFinite(params.startingKm)
      ? Math.round(params.startingKm)
      : Math.round(params.suggestedStartKm ?? 0);
  const closeVal =
    params.closingKm !== null && Number.isFinite(params.closingKm)
      ? Math.round(params.closingKm)
      : Math.round(params.suggestedCloseKm ?? startVal);
  const totalVal =
    params.totalKm !== null && Number.isFinite(params.totalKm) && params.totalKm > 0
      ? Math.round(params.totalKm)
      : Math.max(0, closeVal - startVal);

  const lines: string[] = [
    `*${formatDDMMYYYY(params.date)} ${getDayUpper(params.date)}*`,
    `Delivery *${formattedDelivery}*`,
  ];

  const rvp = (params.rvp || '').trim();
  if (rvp) {
    lines.push(`RVP *${rvp}*`);
  }

  const pickup = (params.pickup || '').trim();
  if (pickup) {
    lines.push(`Pickup *${pickup}*`);
  }

  lines.push(`Km Starting *${startVal}*`);
  lines.push(`Km Closing *${closeVal}*`);
  lines.push(`Total KM *${totalVal}*`);

  return lines.join('\n');
}

/**
 * Formats a single DailyEntry as a headerless Google Sheets TSV row.
 * Working day: Starting_KM\tClosing_KM\tDaily_KM (plain integers)
 * Off/Leave day: \t\t0
 */
export function formatEntrySheetsTSV(entry: DailyEntry): string {
  if (
    entry.status !== 'Working' ||
    entry.startingKm === null ||
    entry.closingKm === null
  ) {
    return '\t\t0';
  }
  const s = Math.round(entry.startingKm);
  const c = Math.round(entry.closingKm);
  const d = Math.round(entry.dailyKm || c - s);
  return `${s}\t${c}\t${d}`;
}

export function formatRangeSheetsTSV(
  entries: DailyEntry[],
  fromDate: string,
  toDate: string
): string {
  const filtered = entries
    .filter((e) => e.date >= fromDate && e.date <= toDate)
    .sort((a, b) => a.date.localeCompare(b.date));
  return filtered.map(formatEntrySheetsTSV).join('\n');
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '-9999px';
    textarea.setAttribute('readonly', '');
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function escapeCsvCell(val: string | number | boolean | null | undefined): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeEntriesToCSV(entries: DailyEntry[]): string {
  const header = [
    'Date',
    'Day',
    'Starting_KM',
    'Closing_KM',
    'Daily_KM',
    'Status',
    'Note',
    'Week_Claimed_Amount',
    'Week_Paid_Date',
    'Week_Paid',
    'Week_Note',
  ].join(',');

  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  const rows = sorted.map((e) =>
    [
      e.date,
      e.day,
      e.status === 'Working' && e.startingKm !== null ? Math.round(e.startingKm) : '',
      e.status === 'Working' && e.closingKm !== null ? Math.round(e.closingKm) : '',
      Math.round(e.dailyKm || 0),
      e.status,
      e.note || '',
      e.weekClaimedAmount ?? '',
      e.weekPaidDate || '',
      e.weekPaid !== undefined ? String(e.weekPaid) : '',
      e.weekNote || '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [header, ...rows].join('\n');
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

function normalizeStatus(raw: string): DailyEntry['status'] {
  const upper = (raw || '').trim().toUpperCase();
  if (upper === 'SUNDAY' || upper === 'SUN') return 'SUNDAY';
  if (upper === 'BANDH' || upper === 'HOLIDAY' || upper === 'STRIKE') return 'BANDH';
  if (upper === 'LEAVE' || upper === 'OFF' || upper === 'ABSENT') return 'LEAVE';
  return 'Working';
}

function parseNumberOrNull(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function parseCSVToEntries(csvText: string): DailyEntry[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) return [];

  const headers = parseCsvLine(lines[0]).map((h) =>
    h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')
  );
  const colIdx = (...candidates: string[]) => {
    for (const c of candidates) {
      const idx = headers.indexOf(c);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const iDate = colIdx('date', 'log_date');
  const iDay = colIdx('day', 'weekday');
  const iStart = colIdx('starting_km', 'start_km', 'start', 'opening_km');
  const iClose = colIdx('closing_km', 'close_km', 'end_km', 'closing');
  const iDaily = colIdx('daily_km', 'total_km', 'km', 'distance');
  const iStatus = colIdx('status', 'day_status', 'type');
  const iNote = colIdx('note', 'notes', 'remarks');
  const iWeekClaimed = colIdx('week_claimed_amount', 'claimed_amount', 'org_amount');
  const iWeekPaidDate = colIdx('week_paid_date', 'paid_date', 'payout_date');
  const iWeekPaid = colIdx('week_paid', 'paid');
  const iWeekNote = colIdx('week_note', 'cycle_note');

  if (iDate === -1) return [];

  const map = new Map<string, DailyEntry>();
  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const rawDate = (cols[iDate] || '').trim();
    if (!isValidIsoDate(rawDate)) continue;

    const status = iStatus !== -1 ? normalizeStatus(cols[iStatus] || '') : 'Working';
    const startVal = iStart !== -1 ? parseNumberOrNull(cols[iStart]) : null;
    const closeVal = iClose !== -1 ? parseNumberOrNull(cols[iClose]) : null;
    const dailyRaw = iDaily !== -1 ? parseNumberOrNull(cols[iDaily]) : null;

    const isWorking = status === 'Working';
    const dailyKm = isWorking
      ? dailyRaw !== null
        ? Math.round(dailyRaw)
        : startVal !== null && closeVal !== null
          ? Math.round(closeVal - startVal)
          : 0
      : 0;

    const claimed = iWeekClaimed !== -1 ? parseNumberOrNull(cols[iWeekClaimed]) : null;
    const paidRaw = iWeekPaid !== -1 ? (cols[iWeekPaid] || '').trim().toLowerCase() : '';
    const weekPaid =
      paidRaw === 'true' || paidRaw === 'yes' || paidRaw === 'paid' || paidRaw === '1'
        ? true
        : paidRaw === 'false' || paidRaw === 'no' || paidRaw === 'pending' || paidRaw === '0'
          ? false
          : undefined;

    map.set(rawDate, {
      date: rawDate,
      day: (iDay !== -1 ? cols[iDay]?.trim() : '') || getDayName(rawDate),
      startingKm: isWorking && startVal !== null ? Math.round(startVal) : null,
      closingKm: isWorking && closeVal !== null ? Math.round(closeVal) : null,
      dailyKm,
      status,
      note: iNote !== -1 ? (cols[iNote] || '').trim() : '',
      weekClaimedAmount: claimed,
      weekPaidDate: iWeekPaidDate !== -1 ? (cols[iWeekPaidDate] || '').trim() : undefined,
      weekPaid,
      weekNote: iWeekNote !== -1 ? (cols[iWeekNote] || '').trim() : undefined,
    });
  }

  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function escapeXml(str: string | number | null | undefined): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlCell(val: string | number | null | undefined, type: 'String' | 'Number' = 'String'): string {
  if (val === null || val === undefined || val === '') {
    return '<Cell><Data ss:Type="String"></Data></Cell>';
  }
  if (type === 'Number' && Number.isFinite(Number(val))) {
    return `<Cell><Data ss:Type="Number">${Number(val)}</Data></Cell>`;
  }
  return `<Cell><Data ss:Type="String">${escapeXml(val)}</Data></Cell>`;
}

/**
 * Generates an Excel 2003 SpreadsheetML (.xls) workbook with Weekly Cycles and Daily Logs.
 */
export function generateExcelSpreadsheetML(
  cycles: WeeklyCycle[],
  entries: DailyEntry[],
  currencySymbol: string
): string {
  const totalKm = entries.reduce((sum, e) => sum + (e.dailyKm || 0), 0);
  const totalClaimed = cycles.reduce(
    (sum, c) => sum + (c.claimedAmount !== null ? c.claimedAmount : 0),
    0
  );
  const totalCalc = cycles.reduce((sum, c) => sum + c.calculatedAllowance, 0);

  const cycleRows = cycles
    .map(
      (c) => `
      <Row>
        ${xmlCell(`${c.startDate} to ${c.endDate}`)}
        ${xmlCell(c.workingDays, 'Number')}
        ${xmlCell(c.totalKm, 'Number')}
        ${xmlCell(c.appliedRate, 'Number')}
        ${xmlCell(c.isRateLocked ? 'Locked' : 'Dynamic')}
        ${xmlCell(Math.round(c.calculatedAllowance * 100) / 100, 'Number')}
        ${xmlCell(c.claimedAmount ?? '', c.claimedAmount !== null ? 'Number' : 'String')}
        ${xmlCell(c.paid ? 'Paid' : 'Pending')}
        ${xmlCell(c.paidDate)}
        ${xmlCell(c.note)}
      </Row>`
    )
    .join('');

  const dailyRows = [...entries]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(
      (e) => `
      <Row>
        ${xmlCell(e.date)}
        ${xmlCell(e.day)}
        ${xmlCell(e.status === 'Working' ? e.startingKm : '', e.status === 'Working' && e.startingKm !== null ? 'Number' : 'String')}
        ${xmlCell(e.status === 'Working' ? e.closingKm : '', e.status === 'Working' && e.closingKm !== null ? 'Number' : 'String')}
        ${xmlCell(e.dailyKm, 'Number')}
        ${xmlCell(e.status)}
        ${xmlCell(e.note)}
      </Row>`
    )
    .join('');

  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="Summary">
  <Table>
   <Row>${xmlCell('Metric')}${xmlCell('Value')}</Row>
   <Row>${xmlCell('Total Recorded Days')}${xmlCell(entries.length, 'Number')}</Row>
   <Row>${xmlCell('Total KM')}${xmlCell(totalKm, 'Number')}</Row>
   <Row>${xmlCell(`Total Calculated Allowance (${currencySymbol})`)}${xmlCell(Math.round(totalCalc * 100) / 100, 'Number')}</Row>
   <Row>${xmlCell(`Total Claimed Received (${currencySymbol})`)}${xmlCell(Math.round(totalClaimed * 100) / 100, 'Number')}</Row>
  </Table>
 </Worksheet>
 <Worksheet ss:Name="Weekly Cycles">
  <Table>
   <Row>
    ${xmlCell('Cycle (Fri-Thu)')}${xmlCell('Working Days')}${xmlCell('Total KM')}${xmlCell(`Rate/${currencySymbol}`)}${xmlCell('Rate Status')}${xmlCell('Calculated')}${xmlCell('Claimed')}${xmlCell('Payout Status')}${xmlCell('Payout Date')}${xmlCell('Note')}
   </Row>
   ${cycleRows}
  </Table>
 </Worksheet>
 <Worksheet ss:Name="Daily Logs">
  <Table>
   <Row>
    ${xmlCell('Date')}${xmlCell('Day')}${xmlCell('Starting KM')}${xmlCell('Closing KM')}${xmlCell('Daily KM')}${xmlCell('Status')}${xmlCell('Note')}
   </Row>
   ${dailyRows}
  </Table>
 </Worksheet>
</Workbook>`;
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
