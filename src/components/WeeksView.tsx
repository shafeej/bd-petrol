import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileSpreadsheet,
  Lock,
  Unlock,
  Pencil,
  ArrowRight,
} from 'lucide-react';
import type {
  AppSettings,
  DailyEntry,
  WeeklyCycle,
  WeeklyCycleMeta,
} from '../types';
import {
  formatCurrency,
  formatIndianNumber,
  formatShortDate,
  getDayShort,
} from '../utils/dateAndFormat';
import {
  generateExcelSpreadsheetML,
  serializeEntriesToCSV,
  triggerFileDownload,
} from '../utils/reportsAndExport';

interface WeeksViewProps {
  cycles: WeeklyCycle[];
  entries: DailyEntry[];
  settings: AppSettings;
  onUpdateCycleMeta: (cycleKey: string, patch: Partial<WeeklyCycleMeta>) => void;
  onEditDate: (iso: string) => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const WeeksView: React.FC<WeeksViewProps> = ({
  cycles,
  entries,
  settings,
  onUpdateCycleMeta,
  onEditDate,
  onToast,
}) => {
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>(() => {
    const first = cycles[0]?.cycleKey;
    return first ? { [first]: true } : {};
  });

  const lifetime = useMemo(() => {
    const totalKm = cycles.reduce((sum, c) => sum + c.totalKm, 0);
    const totalCalc = cycles.reduce((sum, c) => sum + c.calculatedAllowance, 0);
    const totalClaimed = cycles.reduce(
      (sum, c) => sum + (c.claimedAmount !== null ? c.claimedAmount : 0),
      0
    );
    const pendingTotal = cycles
      .filter((c) => !c.paid)
      .reduce(
        (sum, c) => sum + (c.claimedAmount !== null ? c.claimedAmount : c.calculatedAllowance),
        0
      );
    const pendingCount = cycles.filter((c) => !c.paid).length;
    return { totalKm, totalCalc, totalClaimed, pendingTotal, pendingCount };
  }, [cycles]);

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleExportCSV = () => {
    const csv = serializeEntriesToCSV(entries);
    triggerFileDownload('routeledger_logs.csv', csv, 'text/csv;charset=utf-8');
    onToast('Exported CSV ledger', 'success');
  };

  const handleExportExcel = () => {
    const xml = generateExcelSpreadsheetML(cycles, entries, settings.currencySymbol);
    triggerFileDownload(
      'routeledger_allowance.xls',
      xml,
      'application/vnd.ms-excel;charset=utf-8'
    );
    onToast('Exported Excel (.xls) workbook', 'success');
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-1">
      {/* Lifetime Summary Strip */}
      <section className="rounded-lg bg-slate-900 border border-slate-800 p-2 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1 border-b border-slate-800 leading-none">
          <div>
            <h2 className="text-[11.5px] font-bold tracking-tight">
              Friday–Thursday Weekly Cycles
            </h2>
            <p className="text-[9.5px] text-slate-400 mt-0.5">
              {cycles.length} {cycles.length === 1 ? 'cycle' : 'cycles'} tracked · Lock rates per week
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 text-[10.5px] font-semibold text-slate-100 hover:bg-slate-700 transition-colors whitespace-nowrap"
            >
              <Download className="h-2.5 w-2.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex h-6 items-center gap-1 rounded-md bg-amber-500 px-2 text-[10.5px] font-bold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="h-2.5 w-2.5" />
              Excel (.xls)
            </button>
          </div>
        </div>

        <div className="mt-1.5 grid grid-cols-2 lg:grid-cols-4 gap-1.5 leading-none">
          <div>
            <div className="text-[9.5px] text-slate-400">Lifetime KM</div>
            <div className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-white">
              {formatIndianNumber(lifetime.totalKm)}
              <span className="ml-0.5 text-[9.5px] font-medium text-slate-400">km</span>
            </div>
          </div>
          <div>
            <div className="text-[9.5px] text-slate-400">Calculated Total</div>
            <div className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-slate-100">
              {formatCurrency(lifetime.totalCalc, settings.currencySymbol)}
            </div>
          </div>
          <div>
            <div className="text-[9.5px] text-slate-400">Claimed / ORG</div>
            <div className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-emerald-400">
              {formatCurrency(lifetime.totalClaimed, settings.currencySymbol)}
            </div>
          </div>
          <div>
            <div className="text-[9.5px] text-slate-400">
              Pending ({lifetime.pendingCount})
            </div>
            <div className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-amber-400">
              {formatCurrency(lifetime.pendingTotal, settings.currencySymbol)}
            </div>
          </div>
        </div>
      </section>

      {/* Weekly Cycle Cards */}
      {cycles.length === 0 ? (
        <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
          No weekly cycles yet. Log a day in Quick Log to begin tracking.
        </div>
      ) : (
        <div className="space-y-1">
          {cycles.map((cycle) => {
            const isExpanded = Boolean(expandedKeys[cycle.cycleKey]);
            return (
              <article
                key={cycle.cycleKey}
                className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden"
              >
                {/* Cycle Summary Header */}
                <div className="p-1.5 space-y-1">
                  <div className="flex flex-wrap items-start justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => toggleExpand(cycle.cycleKey)}
                      className="text-left group flex items-center gap-1.5 min-w-0 leading-none"
                    >
                      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 group-hover:bg-amber-100 dark:group-hover:bg-amber-900/40 transition-colors">
                        {isExpanded ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                      </div>
                      <div className="min-w-0 leading-tight">
                        <div className="font-mono text-[11px] font-bold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatShortDate(cycle.startDate)} – {formatShortDate(cycle.endDate)}
                        </div>
                        <div className="text-[9.5px] text-slate-500 dark:text-slate-400">
                          {cycle.workingDays} working · {cycle.offDays} off ·{' '}
                          <span className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                            {formatIndianNumber(cycle.totalKm)} km
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateCycleMeta(cycle.cycleKey, {
                            lockedRate: cycle.isRateLocked ? null : cycle.appliedRate,
                          })
                        }
                        title={
                          cycle.isRateLocked
                            ? 'Unlock rate so future rules recalculate this week'
                            : 'Lock this historical fuel rate permanently'
                        }
                        className={`inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                          cycle.isRateLocked
                            ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        {cycle.isRateLocked ? (
                          <Lock className="h-2.5 w-2.5" />
                        ) : (
                          <Unlock className="h-2.5 w-2.5" />
                        )}
                        <span className="font-mono tabular-nums">
                          {settings.currencySymbol}
                          {cycle.appliedRate}/km
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onUpdateCycleMeta(cycle.cycleKey, {
                            paid: !cycle.paid,
                          })
                        }
                        className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10px] font-bold transition-colors whitespace-nowrap ${
                          cycle.paid
                            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                            : 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 hover:opacity-90'
                        }`}
                      >
                        {cycle.paid ? (
                          <>
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            Paid
                          </>
                        ) : (
                          <>
                            <Clock className="h-2.5 w-2.5" />
                            Pending
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Payout & Claimed Controls */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-1 pt-1 border-t border-slate-100 dark:border-slate-800 leading-none">
                    <div>
                      <div className="text-[9.5px] font-medium text-slate-500 dark:text-slate-400">
                        Calculated Allowance
                      </div>
                      <div className="mt-0.5 font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatCurrency(cycle.calculatedAllowance, settings.currencySymbol)}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[9.5px] font-medium text-slate-500 dark:text-slate-400 mb-[2px]">
                        Claimed ({settings.currencySymbol})
                      </label>
                      <input
                        type="number"
                        step="any"
                        inputMode="decimal"
                        value={cycle.claimedAmount ?? ''}
                        placeholder={String(Math.round(cycle.calculatedAllowance))}
                        onChange={(e) => {
                          const raw = e.target.value;
                          onUpdateCycleMeta(cycle.cycleKey, {
                            claimedAmount: raw === '' ? null : Number(raw),
                          });
                        }}
                        className="h-7 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 font-mono text-[11px] font-semibold tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                      />
                    </div>

                    <div>
                      <label className="block text-[9.5px] font-medium text-slate-500 dark:text-slate-400 mb-[2px]">
                        Payout Date
                      </label>
                      <input
                        type="date"
                        value={cycle.paidDate}
                        onChange={(e) =>
                          onUpdateCycleMeta(cycle.cycleKey, { paidDate: e.target.value })
                        }
                        className="h-7 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1 font-mono text-[10.5px] tabular-nums text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                      />
                    </div>

                    <div>
                      <label className="block text-[9.5px] font-medium text-slate-500 dark:text-slate-400 mb-[2px]">
                        Cycle Note
                      </label>
                      <input
                        type="text"
                        value={cycle.note}
                        placeholder="Payment ref or note"
                        onChange={(e) =>
                          onUpdateCycleMeta(cycle.cycleKey, { note: e.target.value })
                        }
                        className="h-7 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 text-[10.5px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                      />
                    </div>
                  </div>
                </div>

                {/* Expandable Daily Rows */}
                {isExpanded && (
                  <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 divide-y divide-slate-100 dark:divide-slate-800/80">
                    {cycle.entries.map((e) => {
                      const isOff = e.status !== 'Working';
                      return (
                        <div
                          key={e.date}
                          className="flex items-center justify-between gap-1.5 px-2 py-[3px] text-[10.5px] leading-none"
                        >
                          <div className="min-w-0 flex-1 flex items-center gap-1.5">
                            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {formatShortDate(e.date)}
                            </span>
                            <span className="text-[9.5px] text-slate-500 dark:text-slate-400">
                              {getDayShort(e.date)}
                            </span>
                            <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 flex items-center gap-0.5 ml-auto sm:ml-2">
                              {isOff ? (
                                <span>{e.status}</span>
                              ) : (
                                <>
                                  <span>{formatIndianNumber(e.startingKm ?? 0)}</span>
                                  <ArrowRight className="h-2.5 w-2.5 text-amber-500" />
                                  <span>{formatIndianNumber(e.closingKm ?? 0)}</span>
                                </>
                              )}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`font-mono font-bold tabular-nums min-w-[38px] text-right ${
                                isOff
                                  ? 'text-slate-500 dark:text-slate-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {isOff ? '0 km' : `${e.dailyKm} km`}
                            </span>
                            <button
                              type="button"
                              onClick={() => onEditDate(e.date)}
                              aria-label={`Edit ${e.date}`}
                              className="flex h-5 w-5 items-center justify-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-amber-400 hover:text-amber-600 transition-colors"
                            >
                              <Pencil className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
