import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Copy,
  MessageSquareShare,
  Pencil,
  Search,
  Sheet,
  Trash2,
} from 'lucide-react';
import type {
  AppSettings,
  ConfirmModalConfig,
  DailyEntry,
  SecurityReportFields,
} from '../types';
import {
  daysBetweenInclusive,
  formatMonthLabel,
  formatShortDate,
  getCurrentMonthRange,
  getCycleRangeForDate,
  getDayShort,
  getMonthKey,
  getTodayIso,
  shiftIsoDate,
} from '../utils/dateAndFormat';
import {
  copyTextToClipboard,
  formatEntrySheetsTSV,
  formatRangeSheetsTSV,
  formatWhatsAppReport,
  getPreviousDeliveryFallback,
} from '../utils/reportsAndExport';

interface RecordsViewProps {
  entries: DailyEntry[];
  securityReports: Record<string, SecurityReportFields>;
  settings: AppSettings;
  onEditDate: (iso: string) => void;
  onDeleteEntry: (iso: string) => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  onRequestConfirm: (config: ConfirmModalConfig) => void;
}

type StatusFilter = 'ALL' | 'WORKING' | 'OFF' | 'FLAGGED';

interface EntryWithAnomaly {
  entry: DailyEntry;
  anomaly: string | null;
}

export const RecordsView: React.FC<RecordsViewProps> = ({
  entries,
  securityReports,
  settings,
  onEditDate,
  onDeleteEntry,
  onToast,
  onRequestConfirm,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [monthFilter, setMonthFilter] = useState('ALL');

  const latestDate = useMemo(() => {
    if (entries.length === 0) return getTodayIso();
    return [...entries].sort((a, b) => b.date.localeCompare(a.date))[0].date;
  }, [entries]);

  const [fromDate, setFromDate] = useState(() => shiftIsoDate(latestDate, -2));
  const [toDate, setToDate] = useState(() => latestDate);
  const [showTsvPreview, setShowTsvPreview] = useState(false);

  const months = useMemo(() => {
    const set = new Set(entries.map((e) => getMonthKey(e.date)));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [entries]);

  // Compute odometer anomalies in ascending chronological order
  const annotatedDesc = useMemo<EntryWithAnomaly[]>(() => {
    const asc = [...entries].sort((a, b) => a.date.localeCompare(b.date));
    let prevClosing: number | null = null;
    const out: EntryWithAnomaly[] = [];

    for (const e of asc) {
      let anomaly: string | null = null;
      if (e.status === 'Working') {
        if (e.startingKm === null || e.closingKm === null) {
          anomaly = 'Missing odometer reading';
        } else {
          if (e.closingKm < e.startingKm) {
            anomaly = `Negative daily KM (${e.closingKm - e.startingKm})`;
          } else if (e.dailyKm > 250) {
            anomaly = `Large daily run (${e.dailyKm} km)`;
          } else if (prevClosing !== null) {
            const gap = e.startingKm - prevClosing;
            if (gap < 0) {
              anomaly = `Start overlaps previous close (${gap} km)`;
            } else if (gap > 40) {
              anomaly = `Large gap from prev close (+${gap} km)`;
            }
          }
          prevClosing = e.closingKm;
        }
      }
      out.push({ entry: e, anomaly });
    }
    return out.reverse();
  }, [entries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return annotatedDesc.filter(({ entry, anomaly }) => {
      if (statusFilter === 'WORKING' && entry.status !== 'Working') return false;
      if (statusFilter === 'OFF' && entry.status === 'Working') return false;
      if (statusFilter === 'FLAGGED' && !anomaly) return false;
      if (monthFilter !== 'ALL' && getMonthKey(entry.date) !== monthFilter) return false;
      if (q) {
        const hay = `${entry.date} ${entry.day} ${entry.status} ${entry.note} ${entry.startingKm ?? ''} ${entry.closingKm ?? ''} ${entry.dailyKm}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [annotatedDesc, statusFilter, monthFilter, search]);

  const daySpan = useMemo(() => {
    if (!fromDate || !toDate) return 0;
    return daysBetweenInclusive(fromDate, toDate);
  }, [fromDate, toDate]);

  const rangeEntriesCount = useMemo(
    () => entries.filter((e) => e.date >= fromDate && e.date <= toDate).length,
    [entries, fromDate, toDate]
  );

  const rangeTSV = useMemo(() => {
    if (daySpan < 1 || daySpan > 31) return '';
    return formatRangeSheetsTSV(entries, fromDate, toDate);
  }, [entries, fromDate, toDate, daySpan]);

  const applyPreset = (preset: 'today' | 'last3' | 'week' | 'month') => {
    const today = getTodayIso();
    if (preset === 'today') {
      setFromDate(today);
      setToDate(today);
    } else if (preset === 'last3') {
      const targetEnd = entries.some((e) => e.date === today) ? today : latestDate;
      setFromDate(shiftIsoDate(targetEnd, -2));
      setToDate(targetEnd);
    } else if (preset === 'week') {
      const targetRef = entries.some((e) => e.date === today) ? today : latestDate;
      const range = getCycleRangeForDate(targetRef);
      setFromDate(range.start);
      setToDate(range.end);
    } else if (preset === 'month') {
      const targetRef = entries.some((e) => e.date === today) ? today : latestDate;
      const range = getCurrentMonthRange(targetRef);
      setFromDate(range.start);
      setToDate(range.end);
    }
  };

  const handleCopyRangeSheets = async () => {
    if (daySpan < 1 || daySpan > 31) {
      onToast('Choose a date range between 1 and 31 days.', 'error');
      return;
    }
    if (!rangeTSV) {
      onToast('No recorded entries in the selected range.', 'info');
      return;
    }
    const ok = await copyTextToClipboard(rangeTSV);
    if (ok) {
      onToast(`Copied ${rangeEntriesCount} row(s) for Google Sheets!`, 'success');
    } else {
      onToast('Clipboard access failed.', 'error');
    }
  };

  const handleCopySingleTSV = async (entry: DailyEntry) => {
    const ok = await copyTextToClipboard(formatEntrySheetsTSV(entry));
    if (ok) {
      onToast('Copied KM for Google Sheets!', 'success');
    } else {
      onToast('Clipboard access failed.', 'error');
    }
  };

  const handleCopyWhatsAppRow = async (entry: DailyEntry) => {
    const savedReport = securityReports[entry.date];
    const fallbackDelivery = getPreviousDeliveryFallback(
      securityReports,
      entry.date,
      settings.defaultDelivery
    );
    const text = formatWhatsAppReport({
      date: entry.date,
      delivery: savedReport?.delivery || '',
      deliveryFallback: fallbackDelivery,
      rvp: savedReport?.rvp || settings.defaultRvp,
      pickup: savedReport?.pickup || settings.defaultPickup,
      startingKm: entry.status === 'Working' ? entry.startingKm : 0,
      closingKm: entry.status === 'Working' ? entry.closingKm : 0,
      totalKm: entry.status === 'Working' ? entry.dailyKm : 0,
    });
    const ok = await copyTextToClipboard(text);
    if (ok) {
      onToast('Report copied for WhatsApp!', 'success');
    } else {
      onToast('Clipboard access failed.', 'error');
    }
  };

  const confirmDelete = (entry: DailyEntry) => {
    onRequestConfirm({
      title: 'Delete record?',
      message: `Remove ${formatShortDate(entry.date)} (${entry.day}) from your odometer records?`,
      confirmLabel: 'Delete',
      tone: 'danger',
      onConfirm: () => {
        onDeleteEntry(entry.date);
        onToast(`Deleted ${formatShortDate(entry.date)}`, 'info');
      },
    });
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-1">
      {/* Copy for Google Sheets Utility */}
      <section className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm p-1.5 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Sheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <h2 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Copy for Google Sheets (TSV)
            </h2>
          </div>
          <span className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
            {daySpan >= 1 && daySpan <= 31
              ? `${daySpan}d span · ${rangeEntriesCount} row(s)`
              : 'Range must be 1–31 days'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {[
            { id: 'today' as const, label: 'Today' },
            { id: 'last3' as const, label: 'Last 3 Days' },
            { id: 'week' as const, label: 'This Week' },
            { id: 'month' as const, label: 'This Month' },
          ].map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.id)}
              className="h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 hover:border-amber-300 dark:hover:border-amber-700 transition-colors whitespace-nowrap"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-1 items-end">
          <div className="sm:col-span-4">
            <label className="block text-[9px] font-semibold text-slate-500 dark:text-slate-400 mb-[1px] leading-none">
              From
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-7 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 font-mono text-[10.5px] tabular-nums text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-[9px] font-semibold text-slate-500 dark:text-slate-400 mb-[1px] leading-none">
              To
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-7 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 font-mono text-[10.5px] tabular-nums text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
            />
          </div>
          <div className="sm:col-span-4 flex items-center gap-1">
            <button
              type="button"
              onClick={handleCopyRangeSheets}
              disabled={daySpan < 1 || daySpan > 31}
              className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-emerald-600 px-2.5 text-[10.5px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <Copy className="h-3 w-3" />
              Copy to Sheets
            </button>
            <button
              type="button"
              onClick={() => setShowTsvPreview((v) => !v)}
              aria-label="Toggle TSV preview"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            >
              {showTsvPreview ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        {(daySpan < 1 || daySpan > 31) && (
          <div className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            <span>Select a valid chronological range between 1 and 31 days.</span>
          </div>
        )}

        {showTsvPreview && (
          <pre className="overflow-x-auto rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2 font-mono text-[10px] tabular-nums text-slate-800 dark:text-slate-200">
            {rangeTSV || '(No rows in selected range)'}
          </pre>
        )}
      </section>

      {/* Search & Filters */}
      <section className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm p-1.5 space-y-1">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-1">
          <div className="sm:col-span-7 relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search date, note, KM, or status..."
              className="h-7 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-7 pr-2 text-[11px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            />
          </div>
          <div className="sm:col-span-5">
            <select
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              aria-label="Filter by month"
              className="h-7 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-[11px] text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            >
              <option value="ALL">All Months</option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {formatMonthLabel(m)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'WORKING', label: 'Working' },
              { id: 'OFF', label: 'Off' },
              { id: 'FLAGGED', label: 'Flagged' },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`h-7 rounded-md text-[11px] font-bold transition-all whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-amber-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* History List */}
      <section className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-2 py-1 border-b border-slate-100 dark:border-slate-800 leading-none">
          <h3 className="text-[10.5px] font-bold tracking-wide text-slate-500 dark:text-slate-400">
            Daily Log History
          </h3>
          <span className="font-mono text-[9.5px] tabular-nums text-slate-500 dark:text-slate-400">
            {filtered.length} record{filtered.length === 1 ? '' : 's'}
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="p-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
            No logs match your current search or filters.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map(({ entry, anomaly }) => {
              const isOff = entry.status !== 'Working';
              return (
                <div
                  key={entry.date}
                  className="px-2 py-1 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors leading-tight"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-1 gap-y-0 text-[10.5px]">
                        <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                          {entry.date}
                        </span>
                        <span className="text-[9.5px] font-medium text-slate-500 dark:text-slate-400">
                          {getDayShort(entry.date)}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <span
                          className={`text-[9.5px] font-semibold ${
                            isOff
                              ? 'text-slate-500 dark:text-slate-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {entry.status}
                        </span>
                      </div>

                      <div className="mt-0 flex flex-wrap items-center gap-x-2 gap-y-0 font-mono text-[10.5px] tabular-nums leading-tight">
                        {isOff ? (
                          <span className="text-slate-500 dark:text-slate-400">
                            Off day · 0 km
                          </span>
                        ) : (
                          <>
                            <span className="inline-flex items-center gap-0.5 text-slate-600 dark:text-slate-300">
                              <span>{entry.startingKm}</span>
                              <ArrowRight className="h-2.5 w-2.5 text-amber-500" />
                              <span>{entry.closingKm}</span>
                            </span>
                            <span className="font-bold text-emerald-600 dark:text-emerald-400">
                              {entry.dailyKm} km
                            </span>
                          </>
                        )}
                      </div>

                      {entry.note && (
                        <div className="mt-0 text-[9.5px] text-slate-500 dark:text-slate-400 truncate leading-tight">
                          {entry.note}
                        </div>
                      )}

                      {anomaly && (
                        <div className="mt-0.5 inline-flex items-center gap-1 text-[9.5px] font-medium text-amber-700 dark:text-amber-400 leading-none">
                          <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                          <span>{anomaly}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyWhatsAppRow(entry)}
                        title="Copy WhatsApp report"
                        aria-label={`Copy WhatsApp report for ${entry.date}`}
                        className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
                      >
                        <MessageSquareShare className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopySingleTSV(entry)}
                        title="Copy Sheets TSV row"
                        aria-label={`Copy Sheets TSV for ${entry.date}`}
                        className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditDate(entry.date)}
                        title="Edit entry"
                        aria-label={`Edit ${entry.date}`}
                        className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-amber-400 hover:text-amber-600 transition-colors"
                      >
                        <Pencil className="h-2.5 w-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => confirmDelete(entry)}
                        title="Delete entry"
                        aria-label={`Delete ${entry.date}`}
                        className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
