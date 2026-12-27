import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Copy,
  Minus,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  MessageSquareShare,
  ArrowRight,
  Sparkles,
} from 'lucide-react';
import type {
  AppSettings,
  ConfirmModalConfig,
  DailyEntry,
  DayStatus,
  RateRule,
  SecurityReportFields,
} from '../types';
import {
  formatCurrency,
  formatIndianNumber,
  formatShortDate,
  getCycleStartFriday,
  getDayName,
  getDayShort,
  getTodayIso,
  shiftIsoDate,
} from '../utils/dateAndFormat';
import {
  generateSuggestedCloseKm,
  generateSuggestedStartKm,
  getPreviousClosingInfo,
  type CloseSuggestion,
  type StartSuggestion,
} from '../utils/odometerSuggestions';
import {
  copyTextToClipboard,
  formatDeliveryTyping,
  formatEntrySheetsTSV,
  formatWhatsAppReport,
  getPreviousDeliveryFallback,
} from '../utils/reportsAndExport';
import { getRateForDate } from '../utils/storage';

interface DailyLogViewProps {
  entries: DailyEntry[];
  rateRules: RateRule[];
  lockedRatesByCycle: Record<string, number | null>;
  securityReports: Record<string, SecurityReportFields>;
  settings: AppSettings;
  selectedDate: string;
  onSelectDate: (iso: string) => void;
  onSaveEntry: (entry: DailyEntry) => void;
  onDeleteEntry: (iso: string) => void;
  onSaveReportFields: (iso: string, fields: SecurityReportFields) => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  onRequestConfirm: (config: ConfirmModalConfig) => void;
}

const STATUS_OPTIONS: { value: DayStatus; label: string }[] = [
  { value: 'Working', label: 'Working' },
  { value: 'SUNDAY', label: 'Sunday' },
  { value: 'BANDH', label: 'Bandh' },
  { value: 'LEAVE', label: 'Leave' },
];

export const DailyLogView: React.FC<DailyLogViewProps> = ({
  entries,
  rateRules,
  lockedRatesByCycle,
  securityReports,
  settings,
  selectedDate,
  onSelectDate,
  onSaveEntry,
  onDeleteEntry,
  onSaveReportFields,
  onToast,
  onRequestConfirm,
}) => {
  const existingEntry = useMemo(
    () => entries.find((e) => e.date === selectedDate) || null,
    [entries, selectedDate]
  );

  // Up to 3 prior recorded days in ascending chronological order (oldest top, latest bottom)
  const lastThreeDays = useMemo(() => {
    return entries
      .filter((e) => e.date < selectedDate)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 3)
      .reverse();
  }, [entries, selectedDate]);

  const prevInfo = useMemo(
    () => getPreviousClosingInfo(entries, selectedDate),
    [entries, selectedDate]
  );

  const [status, setStatus] = useState<DayStatus>('Working');
  const [startInput, setStartInput] = useState('');
  const [closeInput, setCloseInput] = useState('');
  const [noteInput, setNoteInput] = useState('');

  // Security report local state (synced to localStorage per date)
  const [delivery, setDelivery] = useState('');
  const [rvp, setRvp] = useState('');
  const [pickup, setPickup] = useState('');
  const [showReportPreview, setShowReportPreview] = useState(false);

  // Suggestion state
  const [startSuggestion, setStartSuggestion] = useState<StartSuggestion>(() =>
    generateSuggestedStartKm(entries, selectedDate, prevInfo)
  );
  const [closeSuggestion, setCloseSuggestion] = useState<CloseSuggestion>(() =>
    generateSuggestedCloseKm(entries, selectedDate, startSuggestion.value)
  );

  // Sync form fields when selected date or existing entry changes
  useEffect(() => {
    if (existingEntry) {
      setStatus(existingEntry.status);
      setStartInput(
        existingEntry.status === 'Working' && existingEntry.startingKm !== null
          ? String(Math.round(existingEntry.startingKm))
          : ''
      );
      setCloseInput(
        existingEntry.status === 'Working' && existingEntry.closingKm !== null
          ? String(Math.round(existingEntry.closingKm))
          : ''
      );
      setNoteInput(existingEntry.note || '');
    } else {
      const dow = getDayName(selectedDate);
      setStatus(dow === 'Sunday' ? 'SUNDAY' : 'Working');
      setStartInput('');
      setCloseInput('');
      setNoteInput('');
    }
  }, [selectedDate, existingEntry]);

  // Sync security report fields for selected date
  useEffect(() => {
    const saved = securityReports[selectedDate];
    if (saved) {
      setDelivery(saved.delivery || '');
      setRvp(saved.rvp || '');
      setPickup(saved.pickup || '');
    } else {
      setDelivery('');
      setRvp('');
      setPickup('');
    }
  }, [selectedDate, securityReports]);

  // Regenerate suggested start & close when date or prior history changes
  useEffect(() => {
    const nextStart = generateSuggestedStartKm(entries, selectedDate, prevInfo);
    setStartSuggestion(nextStart);
    const nextClose = generateSuggestedCloseKm(entries, selectedDate, nextStart.value);
    setCloseSuggestion(nextClose);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, prevInfo?.closingKm, entries.length]);

  const parsedStart = useMemo(() => {
    const cleaned = startInput.replace(/\D/g, '');
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }, [startInput]);

  const parsedClose = useMemo(() => {
    const cleaned = closeInput.replace(/\D/g, '');
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }, [closeInput]);

  // Keep Suggested Close KM aligned when user types a Starting KM
  const effectiveBaseStart =
    parsedStart !== null && parsedStart > 0 ? parsedStart : startSuggestion.value;

  useEffect(() => {
    if (
      closeSuggestion.baseStart !== effectiveBaseStart &&
      Number.isFinite(effectiveBaseStart) &&
      effectiveBaseStart > 0
    ) {
      setCloseSuggestion(
        generateSuggestedCloseKm(entries, selectedDate, effectiveBaseStart)
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveBaseStart]);

  const dailyKm = useMemo(() => {
    if (status !== 'Working') return 0;
    if (parsedStart === null || parsedClose === null) return 0;
    return parsedClose - parsedStart;
  }, [status, parsedStart, parsedClose]);

  const cycleKey = getCycleStartFriday(selectedDate);
  const appliedRate = useMemo(() => {
    const locked = lockedRatesByCycle[cycleKey];
    if (locked !== null && locked !== undefined && Number.isFinite(locked)) {
      return locked;
    }
    return getRateForDate(rateRules, cycleKey);
  }, [cycleKey, lockedRatesByCycle, rateRules]);

  const estimatedAllowance = status === 'Working' && dailyKm > 0 ? dailyKm * appliedRate : 0;

  const gapFromPrevious =
    status === 'Working' && prevInfo && parsedStart !== null
      ? parsedStart - prevInfo.closingKm
      : null;

  const deliveryFallback = useMemo(
    () =>
      getPreviousDeliveryFallback(
        securityReports,
        selectedDate,
        settings.defaultDelivery
      ),
    [securityReports, selectedDate, settings.defaultDelivery]
  );

  const reportPreview = useMemo(() => {
    return formatWhatsAppReport({
      date: selectedDate,
      delivery,
      deliveryFallback,
      rvp: rvp.trim() || settings.defaultRvp,
      pickup: pickup.trim() || settings.defaultPickup,
      startingKm: status === 'Working' ? parsedStart : 0,
      closingKm: status === 'Working' ? parsedClose : 0,
      totalKm: status === 'Working' ? (dailyKm > 0 ? dailyKm : null) : 0,
      suggestedStartKm: startSuggestion.value,
      suggestedCloseKm: closeSuggestion.value,
    });
  }, [
    selectedDate,
    delivery,
    deliveryFallback,
    rvp,
    pickup,
    settings.defaultRvp,
    settings.defaultPickup,
    status,
    parsedStart,
    parsedClose,
    dailyKm,
    startSuggestion.value,
    closeSuggestion.value,
  ]);

  const handleShuffleStart = () => {
    const nextStart = generateSuggestedStartKm(entries, selectedDate, prevInfo, {
      isShuffle: true,
      currentValue: startSuggestion.value,
    });
    setStartSuggestion(nextStart);
    const base = parsedStart !== null && parsedStart > 0 ? parsedStart : nextStart.value;
    setCloseSuggestion(generateSuggestedCloseKm(entries, selectedDate, base));
  };

  const handleShuffleClose = () => {
    const nextClose = generateSuggestedCloseKm(
      entries,
      selectedDate,
      effectiveBaseStart,
      {
        isShuffle: true,
        currentValue: closeSuggestion.value,
      }
    );
    setCloseSuggestion(nextClose);
  };

  const handleFillBothSuggestions = () => {
    setStatus('Working');
    setStartInput(String(startSuggestion.value));
    const closeForStart =
      closeSuggestion.baseStart === startSuggestion.value
        ? closeSuggestion
        : generateSuggestedCloseKm(entries, selectedDate, startSuggestion.value);
    setCloseSuggestion(closeForStart);
    setCloseInput(String(closeForStart.value));
    onToast('Filled suggested Starting & Closing KM', 'info');
  };

  const handleFillCloseSuggestion = () => {
    setStatus('Working');
    if (parsedStart === null) {
      setStartInput(String(startSuggestion.value));
    }
    setCloseInput(String(closeSuggestion.value));
    onToast('Filled suggested Closing KM', 'info');
  };

  const handleStep = (field: 'start' | 'close', delta: number) => {
    if (field === 'start') {
      const base = parsedStart !== null ? parsedStart : startSuggestion.value;
      const next = Math.max(0, base + delta);
      setStartInput(String(next));
    } else {
      const base = parsedClose !== null ? parsedClose : closeSuggestion.value;
      const next = Math.max(0, base + delta);
      setCloseInput(String(next));
    }
  };

  const handleDeliveryChange = (val: string) => {
    const formatted = formatDeliveryTyping(val, delivery);
    setDelivery(formatted);
    onSaveReportFields(selectedDate, { delivery: formatted, rvp, pickup });
  };

  const handleRvpChange = (val: string) => {
    setRvp(val);
    onSaveReportFields(selectedDate, { delivery, rvp: val, pickup });
  };

  const handlePickupChange = (val: string) => {
    setPickup(val);
    onSaveReportFields(selectedDate, { delivery, rvp, pickup: val });
  };

  const handleCopyRowTSV = async (entry: DailyEntry, e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await copyTextToClipboard(formatEntrySheetsTSV(entry));
    if (ok) {
      onToast('Copied KM for Google Sheets!', 'success');
    } else {
      onToast('Clipboard blocked — copy manually from Records.', 'error');
    }
  };

  const handleCopyWhatsAppReport = async () => {
    const ok = await copyTextToClipboard(reportPreview);
    if (ok) {
      onToast('Report copied for WhatsApp!', 'success');
    } else {
      onToast('Could not access clipboard.', 'error');
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (status === 'Working') {
      if (parsedStart === null || parsedClose === null) {
        onToast('Enter both Starting KM and Closing KM for a Working day.', 'error');
        return;
      }
      if (parsedClose < parsedStart) {
        onToast('Closing KM cannot be less than Starting KM.', 'error');
        return;
      }
    }

    const entry: DailyEntry = {
      date: selectedDate,
      day: getDayName(selectedDate),
      startingKm: status === 'Working' ? Math.round(parsedStart!) : null,
      closingKm: status === 'Working' ? Math.round(parsedClose!) : null,
      dailyKm: status === 'Working' ? Math.round(parsedClose! - parsedStart!) : 0,
      status,
      note: noteInput.trim(),
    };
    onSaveEntry(entry);
    onToast(existingEntry ? `Updated ${formatShortDate(selectedDate)}` : `Saved ${formatShortDate(selectedDate)}`, 'success');
  };

  const handleDelete = () => {
    if (!existingEntry) return;
    onRequestConfirm({
      title: 'Delete daily entry?',
      message: `Remove the odometer record for ${formatShortDate(selectedDate)} (${existingEntry.day})? This updates your local ledger immediately.`,
      confirmLabel: 'Delete Entry',
      tone: 'danger',
      onConfirm: () => {
        onDeleteEntry(selectedDate);
        onToast(`Deleted entry for ${formatShortDate(selectedDate)}`, 'info');
      },
    });
  };

  const isToday = selectedDate === getTodayIso();

  return (
    <div className="mx-auto w-full max-w-6xl space-y-1">
      {/* Last 3 Recorded Days Strip */}
      <section className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-2 py-0.5 border-b border-slate-100 dark:border-slate-800 leading-none">
          <h2 className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
            Last 3 Recorded Days
          </h2>
          <span className="text-[9px] font-medium text-amber-600 dark:text-amber-400">
            Tap to edit · Copy TSV
          </span>
        </div>
        {lastThreeDays.length === 0 ? (
          <div className="px-2 py-1 text-[10.5px] leading-none text-slate-500 dark:text-slate-400">
            No earlier entries before {formatShortDate(selectedDate)}.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {lastThreeDays.map((entry) => {
              const isOff = entry.status !== 'Working';
              return (
                <div
                  key={entry.date}
                  onClick={() => onSelectDate(entry.date)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter' || ev.key === ' ') {
                      ev.preventDefault();
                      onSelectDate(entry.date);
                    }
                  }}
                  className="flex items-center justify-between gap-1 px-2 py-[3px] leading-none hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1 flex items-center gap-1.5 text-[10.5px]">
                    <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatShortDate(entry.date)}
                    </span>
                    <span className="text-[9px] font-medium text-slate-400 dark:text-slate-500 whitespace-nowrap">
                      {getDayShort(entry.date)}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-slate-600 dark:text-slate-300 flex items-center gap-0.5 truncate ml-auto sm:ml-2">
                      {isOff ? (
                        <span className="text-slate-500 dark:text-slate-400">
                          {entry.status}
                        </span>
                      ) : (
                        <>
                          <span>{formatIndianNumber(entry.startingKm ?? 0)}</span>
                          <ArrowRight className="h-2.5 w-2.5 text-amber-500 shrink-0" />
                          <span className="font-semibold text-amber-700 dark:text-amber-400">
                            {formatIndianNumber(entry.closingKm ?? 0)}
                          </span>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span
                      className={`font-mono text-[10px] font-bold tabular-nums min-w-[38px] text-right ${
                        isOff
                          ? 'text-slate-500 dark:text-slate-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {isOff ? entry.status : `${entry.dailyKm} km`}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => handleCopyRowTSV(entry, e)}
                      aria-label={`Copy ${entry.date} KM for Google Sheets`}
                      title="Copy KM row for Google Sheets"
                      className="flex h-5 w-5 items-center justify-center rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white active:scale-95 transition-all"
                    >
                      <Copy className="h-2.5 w-2.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Main 2-column desktop / tight single-hand mobile layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-1 lg:gap-2 items-start">
        {/* Left Column: Date + Suggestions + Odometer Form */}
        <form onSubmit={handleSave} className="lg:col-span-7 space-y-1">
          {/* Date Selector Card */}
          <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm px-1.5 py-1">
            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={() => onSelectDate(shiftIsoDate(selectedDate, -1))}
                aria-label="Previous day"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-95 transition-all"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>

              <div className="flex-1 min-w-0 flex flex-col items-center leading-none">
                <div className="relative flex items-center gap-1">
                  <Calendar className="h-2.5 w-2.5 text-amber-500 shrink-0" />
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => e.target.value && onSelectDate(e.target.value)}
                    className="font-mono text-[11.5px] font-bold leading-none tabular-nums bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500 rounded px-0.5 py-0"
                    aria-label="Select date"
                  />
                </div>
                <div className="mt-0.5 flex items-center gap-1 text-[9.5px] leading-none text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                    {getDayName(selectedDate)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{existingEntry ? 'Saved' : 'New'}</span>
                  {!isToday && (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => onSelectDate(getTodayIso())}
                        className="font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                      >
                        Today
                      </button>
                    </>
                  )}
                  {existingEntry && (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={handleDelete}
                        className="inline-flex items-center gap-0.5 font-semibold text-red-600 dark:text-red-400 hover:underline"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectDate(shiftIsoDate(selectedDate, 1))}
                aria-label="Next day"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-95 transition-all"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Consolidated Yellow Suggestion Card (always visible on working days) */}
          {status === 'Working' && (
            <section className="rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/70 px-2 py-1 shadow-sm space-y-0.5">
              <div className="flex items-center justify-between gap-1.5 pb-0.5 border-b border-amber-200 dark:border-amber-800/60 leading-none">
                <div className="flex items-center gap-1 min-w-0">
                  <Sparkles className="h-2.5 w-2.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <h3 className="text-[10px] font-bold text-amber-950 dark:text-amber-100 whitespace-nowrap">
                    Previous Closing KM
                  </h3>
                  {prevInfo && (
                    <span className="text-[9px] text-amber-700 dark:text-amber-300 truncate">
                      {formatShortDate(prevInfo.date)} ({getDayShort(prevInfo.date)})
                    </span>
                  )}
                </div>
                <span className="font-mono text-[11.5px] font-extrabold tabular-nums text-amber-950 dark:text-amber-100 shrink-0">
                  {prevInfo ? formatIndianNumber(prevInfo.closingKm) : 'None'}
                </span>
              </div>

              {/* Compact inline suggestion rows */}
              <div className="space-y-0.5">
                {/* Suggested Start KM */}
                <div className="flex items-center justify-between gap-1 leading-none py-[1px]">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-1">
                      <span className="text-[10px] font-semibold text-amber-900 dark:text-amber-300 whitespace-nowrap">
                        Start:
                      </span>
                      <span className="font-mono text-[11.5px] font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatIndianNumber(startSuggestion.value)}
                      </span>
                    </div>
                    <div className="text-[8.5px] text-amber-800/80 dark:text-slate-400 truncate leading-none mt-[1px]">
                      {startSuggestion.ruleText}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={handleShuffleStart}
                      aria-label="Shuffle suggested start KM"
                      title="Shuffle"
                      className="flex h-6 w-6 items-center justify-center rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-amber-900/40 text-amber-900 dark:text-amber-100 hover:bg-amber-100 active:scale-95 transition-all"
                    >
                      <RefreshCw className="h-2.5 w-2.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleFillBothSuggestions}
                      className="h-6 rounded bg-amber-500 px-1.5 text-[10px] font-bold text-slate-950 hover:bg-amber-400 active:scale-95 transition-all whitespace-nowrap"
                    >
                      Tap to fill
                    </button>
                  </div>
                </div>

                {/* Suggested Close KM */}
                <div className="flex items-center justify-between gap-1 leading-none py-[1px]">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-1">
                      <span className="text-[10px] font-semibold text-amber-900 dark:text-amber-300 whitespace-nowrap">
                        Close:
                      </span>
                      <span className="font-mono text-[11.5px] font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatIndianNumber(closeSuggestion.value)}
                      </span>
                      <span className="font-mono text-[9px] font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        (+{closeSuggestion.distance} km)
                      </span>
                    </div>
                    <div className="text-[8.5px] text-amber-800/80 dark:text-slate-400 truncate leading-none mt-[1px]">
                      {closeSuggestion.ruleText}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={handleShuffleClose}
                      aria-label="Shuffle suggested close KM"
                      title="Shuffle"
                      className="flex h-6 w-6 items-center justify-center rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-amber-900/40 text-amber-900 dark:text-amber-100 hover:bg-amber-100 active:scale-95 transition-all"
                    >
                      <RefreshCw className="h-2.5 w-2.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleFillCloseSuggestion}
                      className="h-6 rounded bg-amber-500 px-1.5 text-[10px] font-bold text-slate-950 hover:bg-amber-400 active:scale-95 transition-all whitespace-nowrap"
                    >
                      Tap to fill
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Day Status Chips */}
          <div className="grid grid-cols-4 gap-1">
            {STATUS_OPTIONS.map((opt) => {
              const active = status === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStatus(opt.value)}
                  className={`h-7 rounded-md border text-[10.5px] font-bold leading-none transition-all whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 border-slate-900 text-amber-400 dark:bg-amber-500 dark:border-amber-500 dark:text-slate-950 shadow-sm'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Odometer Form */}
          <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm p-1.5 space-y-1">
            {status === 'Working' ? (
              <div className="space-y-1">
                <div className="grid grid-cols-2 gap-1">
                  {/* Starting KM */}
                  <div>
                    <label
                      htmlFor="starting-km-input"
                      className="block text-[9px] font-semibold text-slate-500 dark:text-slate-400 mb-[2px] leading-none"
                    >
                      Starting KM
                    </label>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => handleStep('start', -1)}
                        aria-label="Decrease starting KM"
                        className="flex h-7 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 active:scale-95 transition-all"
                      >
                        <Minus className="h-2.5 w-2.5" />
                      </button>
                      <input
                        id="starting-km-input"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder={String(startSuggestion.value)}
                        value={startInput}
                        onChange={(e) => setStartInput(e.target.value.replace(/\D/g, ''))}
                        className="h-7 w-full min-w-0 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1 text-center font-mono text-[11.5px] font-bold tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                      />
                      <button
                        type="button"
                        onClick={() => handleStep('start', 1)}
                        aria-label="Increase starting KM"
                        className="flex h-7 w-6 shrink-0 items-center justify-center rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 hover:bg-amber-100 active:scale-95 transition-all"
                      >
                        <Plus className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  </div>

                  {/* Closing KM */}
                  <div>
                    <label
                      htmlFor="closing-km-input"
                      className="block text-[9px] font-semibold text-slate-500 dark:text-slate-400 mb-[2px] leading-none"
                    >
                      Closing KM
                    </label>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => handleStep('close', -1)}
                        aria-label="Decrease closing KM"
                        className="flex h-7 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 active:scale-95 transition-all"
                      >
                        <Minus className="h-2.5 w-2.5" />
                      </button>
                      <input
                        id="closing-km-input"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder={String(closeSuggestion.value)}
                        value={closeInput}
                        onChange={(e) => setCloseInput(e.target.value.replace(/\D/g, ''))}
                        className="h-7 w-full min-w-0 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1 text-center font-mono text-[11.5px] font-bold tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                      />
                      <button
                        type="button"
                        onClick={() => handleStep('close', 1)}
                        aria-label="Increase closing KM"
                        className="flex h-7 w-6 shrink-0 items-center justify-center rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 hover:bg-amber-100 active:scale-95 transition-all"
                      >
                        <Plus className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Gap-from-previous warning */}
                {gapFromPrevious !== null && (gapFromPrevious <= 0 || gapFromPrevious > 40) && (
                  <div className="flex items-start gap-1 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 px-1.5 py-0.5 text-[9.5px] leading-tight text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="h-2.5 w-2.5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                    <span>
                      {gapFromPrevious < 0
                        ? `Start is ${Math.abs(gapFromPrevious)} km below prev close (${prevInfo?.closingKm}).`
                        : gapFromPrevious === 0
                          ? `Start matches prev close (${prevInfo?.closingKm}).`
                          : `Gap from prev close (${prevInfo?.closingKm}) is +${gapFromPrevious} km.`}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-md bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-2 py-1 text-[10.5px] leading-none text-slate-600 dark:text-slate-300">
                Marked as <strong className="font-bold">{status}</strong> — Daily KM: <span className="font-mono font-bold tabular-nums">0</span> · TSV: <span className="font-mono">{'\\t\\t0'}</span>
              </div>
            )}

            {/* Compact Dark slate-900 Daily Total KM Callout */}
            <div className="rounded-md bg-slate-900 dark:bg-slate-950 border border-slate-800 px-2 py-1 text-white">
              <div className="flex items-center justify-between gap-2 leading-none">
                <div>
                  <div className="text-[10px] font-semibold text-slate-300 leading-none">
                    Daily Total KM
                  </div>
                  <div className="mt-0.5 font-mono text-[9px] leading-none tabular-nums text-amber-400">
                    Est: {formatCurrency(estimatedAllowance, settings.currencySymbol)} @ {settings.currencySymbol}{appliedRate}/km
                    {lockedRatesByCycle[cycleKey] !== null && lockedRatesByCycle[cycleKey] !== undefined
                      ? ' (locked)'
                      : ''}
                  </div>
                </div>
                <div
                  className={`font-mono text-lg leading-none font-extrabold tabular-nums tracking-tight ${
                    dailyKm < 0
                      ? 'text-red-400'
                      : dailyKm > 250
                        ? 'text-amber-300'
                        : 'text-amber-400'
                  }`}
                >
                  {formatIndianNumber(dailyKm)}
                </div>
              </div>

              {status === 'Working' && dailyKm < 0 && (
                <div className="mt-1 flex items-center gap-1 rounded bg-red-950/70 border border-red-800 px-1.5 py-0.5 text-[9.5px] leading-none text-red-200">
                  <AlertTriangle className="h-2.5 w-2.5 shrink-0 text-red-400" />
                  <span>Closing KM is lower than Starting KM ({dailyKm} km).</span>
                </div>
              )}
              {status === 'Working' && dailyKm > 250 && (
                <div className="mt-1 flex items-center gap-1 rounded bg-amber-950/70 border border-amber-700 px-1.5 py-0.5 text-[9.5px] leading-none text-amber-200">
                  <AlertTriangle className="h-2.5 w-2.5 shrink-0 text-amber-400" />
                  <span>Large daily distance ({dailyKm} km). Verify odometer.</span>
                </div>
              )}
            </div>

            {/* Compact Note Input */}
            <input
              id="day-note-input"
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Route note (optional)"
              aria-label="Route Note (optional)"
              className="h-7 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-[10.5px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            />

            {/* Primary Thumb-Friendly Save / Update Button */}
            <button
              type="submit"
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-amber-500 px-3 text-[11.5px] font-extrabold text-slate-950 shadow-sm hover:bg-amber-400 active:scale-[0.99] transition-all"
            >
              <Save className="h-3.5 w-3.5" />
              {existingEntry ? 'Update Entry' : 'Save Entry'}
            </button>
          </div>
        </form>

        {/* Right Column: Optional Security Report (WhatsApp) */}
        <div className="lg:col-span-5">
          <section className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm p-1.5 space-y-1">
            <div className="flex items-center justify-between gap-1.5 leading-none">
              <div className="flex items-center gap-1 min-w-0">
                <MessageSquareShare className="h-2.5 w-2.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h3 className="text-[10px] font-bold text-slate-900 dark:text-slate-100 truncate">
                  Security Report (WhatsApp)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowReportPreview((v) => !v)}
                className="lg:hidden text-[9.5px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
              >
                {showReportPreview ? 'Hide preview' : 'Preview'}
              </button>
              <span className="hidden lg:inline text-[9px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                Auto-saved
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1">
              <div>
                <label
                  htmlFor="sr-delivery"
                  className="block text-[9px] font-semibold text-slate-500 dark:text-slate-400 mb-[2px] leading-none"
                >
                  Delivery
                </label>
                <input
                  id="sr-delivery"
                  type="text"
                  inputMode="numeric"
                  value={delivery}
                  onChange={(e) => handleDeliveryChange(e.target.value)}
                  placeholder={deliveryFallback}
                  className="h-7 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1 text-center font-mono text-[10.5px] font-bold tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>

              <div>
                <label
                  htmlFor="sr-rvp"
                  className="block text-[9px] font-semibold text-slate-500 dark:text-slate-400 mb-[2px] leading-none"
                >
                  RVP
                </label>
                <input
                  id="sr-rvp"
                  type="text"
                  value={rvp}
                  onChange={(e) => handleRvpChange(e.target.value)}
                  placeholder={settings.defaultRvp || 'Opt.'}
                  className="h-7 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1 text-center font-mono text-[10.5px] font-semibold tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>

              <div>
                <label
                  htmlFor="sr-pickup"
                  className="block text-[9px] font-semibold text-slate-500 dark:text-slate-400 mb-[2px] leading-none"
                >
                  Pickup
                </label>
                <input
                  id="sr-pickup"
                  type="text"
                  value={pickup}
                  onChange={(e) => handlePickupChange(e.target.value)}
                  placeholder={settings.defaultPickup || 'Opt.'}
                  className="h-7 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1 text-center font-mono text-[10.5px] font-semibold tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleCopyWhatsAppReport}
              className="flex h-7 w-full items-center justify-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white active:scale-[0.99] transition-all"
            >
              <Copy className="h-3 w-3" />
              Copy Report
            </button>

            {/* Live formatted WhatsApp preview (always visible on desktop, toggleable on mobile) */}
            <pre
              className={`${
                showReportPreview ? 'block' : 'hidden lg:block'
              } whitespace-pre-wrap rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-1.5 py-1 font-mono text-[9.5px] leading-tight text-slate-700 dark:text-slate-300 tabular-nums`}
            >
              {reportPreview}
            </pre>
          </section>
        </div>
      </div>
    </div>
  );
};
