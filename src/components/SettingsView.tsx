import React, { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CloudUpload,
  Download,
  FileSpreadsheet,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AppDataSnapshot,
  AppSettings,
  ConfirmModalConfig,
  DailyEntry,
  DriveBackupFile,
  RateRule,
  WeeklyCycle,
} from '../types';
import {
  formatTimestampCompact,
  getTodayIso,
} from '../utils/dateAndFormat';
import {
  formatDeliveryTyping,
  generateExcelSpreadsheetML,
  parseCSVToEntries,
  serializeEntriesToCSV,
  triggerFileDownload,
} from '../utils/reportsAndExport';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  snapshot: AppDataSnapshot;
  cycles: WeeklyCycle[];
  user: User | null;
  hasDriveToken: boolean;
  driveBackups: DriveBackupFile[];
  isDriveBusy: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAddRateRule: (rule: RateRule, lockPriorCycles: boolean) => void;
  onDeleteRateRule: (id: string) => void;
  onImportEntriesCSV: (entries: DailyEntry[], promoteAsBaseline: boolean) => void;
  onImportSnapshotJSON: (snap: AppDataSnapshot, promoteAsBaseline: boolean) => void;
  onPromoteCurrentAsBaseline: () => void;
  onResetToBaseline: () => void;
  onRestoreStarterCSV: () => void;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onRefreshDriveBackups: () => Promise<void>;
  onBackupToDrive: () => Promise<void>;
  onRestoreFromDrive: (file: DriveBackupFile) => Promise<void>;
  onDeleteDriveBackup: (file: DriveBackupFile) => Promise<void>;
  onSyncAppsScript: () => Promise<void>;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  onRequestConfirm: (config: ConfirmModalConfig) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  snapshot,
  cycles,
  user,
  hasDriveToken,
  driveBackups,
  isDriveBusy,
  onUpdateSettings,
  onAddRateRule,
  onDeleteRateRule,
  onImportEntriesCSV,
  onImportSnapshotJSON,
  onPromoteCurrentAsBaseline,
  onResetToBaseline,
  onRestoreStarterCSV,
  onGoogleSignIn,
  onGoogleSignOut,
  onRefreshDriveBackups,
  onBackupToDrive,
  onRestoreFromDrive,
  onDeleteDriveBackup,
  onSyncAppsScript,
  onToast,
  onRequestConfirm,
}) => {
  const { settings, rateRules, entries } = snapshot;

  const [newRateDate, setNewRateDate] = useState(getTodayIso());
  const [newRateValue, setNewRateValue] = useState('');
  const [newRateNote, setNewRateNote] = useState('');
  const [lockPriorCycles, setLockPriorCycles] = useState(true);
  const [promoteOnImport, setPromoteOnImport] = useState(true);

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  const sortedRules = [...rateRules].sort((a, b) =>
    b.effectiveDate.localeCompare(a.effectiveDate)
  );

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const rate = Number(newRateValue);
    if (!newRateDate || !Number.isFinite(rate) || rate <= 0) {
      onToast('Enter a valid effective date and positive fuel rate.', 'error');
      return;
    }
    onAddRateRule(
      {
        id: `rate-${Date.now()}`,
        effectiveDate: newRateDate,
        ratePerKm: Math.round(rate * 100) / 100,
        note: newRateNote.trim(),
      },
      lockPriorCycles
    );
    setNewRateValue('');
    setNewRateNote('');
    onToast(
      lockPriorCycles
        ? `Added ${settings.currencySymbol}${rate}/km & locked prior cycles`
        : `Added ${settings.currencySymbol}${rate}/km rate rule`,
      'success'
    );
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const parsed = parseCSVToEntries(text);
      if (parsed.length === 0) {
        onToast('No valid rows found in CSV file.', 'error');
        return;
      }
      onRequestConfirm({
        title: 'Import CSV dataset?',
        message: `Replace working logs with ${parsed.length} rows from "${file.name}"${promoteOnImport ? ' and promote it as the new default baseline' : ''}?`,
        confirmLabel: 'Import CSV',
        onConfirm: () => {
          onImportEntriesCSV(parsed, promoteOnImport);
          onToast(`Imported ${parsed.length} daily records`, 'success');
        },
      });
    };
    reader.readAsText(file);
  };

  const handleJsonFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '')) as AppDataSnapshot;
        if (!parsed || !Array.isArray(parsed.entries)) {
          throw new Error('Invalid JSON structure');
        }
        onRequestConfirm({
          title: 'Restore JSON backup?',
          message: `Load ${parsed.entries.length} records from "${file.name}"${promoteOnImport ? ' and promote it as the new default baseline' : ''}?`,
          confirmLabel: 'Restore Backup',
          onConfirm: () => {
            onImportSnapshotJSON(parsed, promoteOnImport);
            onToast(`Restored ${parsed.entries.length} records from JSON`, 'success');
          },
        });
      } catch {
        onToast('Invalid RouteLedger JSON backup file.', 'error');
      }
    };
    reader.readAsText(file);
  };

  const handleExportCSV = () => {
    triggerFileDownload(
      `routeledger_export_${getTodayIso()}.csv`,
      serializeEntriesToCSV(entries),
      'text/csv;charset=utf-8'
    );
    onToast('Downloaded CSV export', 'success');
  };

  const handleExportJSON = () => {
    triggerFileDownload(
      `petrol_tracker_backup_${getTodayIso()}.json`,
      JSON.stringify(snapshot, null, 2),
      'application/json'
    );
    onToast('Downloaded JSON backup', 'success');
  };

  const handleExportExcel = () => {
    triggerFileDownload(
      `routeledger_allowance_${getTodayIso()}.xls`,
      generateExcelSpreadsheetML(cycles, entries, settings.currencySymbol),
      'application/vnd.ms-excel;charset=utf-8'
    );
    onToast('Downloaded Excel (.xls) workbook', 'success');
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-1.5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5 items-start">
        {/* Left Column: General + Security Report Defaults + Fuel Rate Rules */}
        <div className="space-y-1.5">
          {/* General Preferences */}
          <section className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm p-2 space-y-1.5">
            <h2 className="text-[11.5px] font-bold leading-none text-slate-900 dark:text-slate-100">
              App Preferences
            </h2>

            <div className="grid grid-cols-3 gap-1.5">
              <div className="col-span-1">
                <label className="block text-[9.5px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5 leading-none">
                  Currency
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={settings.currencySymbol}
                  onChange={(e) =>
                    onUpdateSettings({ currencySymbol: e.target.value || '₹' })
                  }
                  className="h-7 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-center font-mono text-[11px] font-bold text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[9.5px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5 leading-none">
                  Vehicle Label
                </label>
                <input
                  type="text"
                  value={settings.vehicleLabel}
                  onChange={(e) => onUpdateSettings({ vehicleLabel: e.target.value })}
                  placeholder="e.g. Splendor Plus / Activa"
                  className="h-7 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-[11px] text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
              <div>
                <div className="text-[11px] font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                  Appearance
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  High-contrast Light or Dark mode
                </div>
              </div>
              <button
                type="button"
                onClick={() => onUpdateSettings({ darkMode: !settings.darkMode })}
                className="inline-flex min-h-[32px] items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                {settings.darkMode ? (
                  <>
                    <Moon className="h-4 w-4 text-amber-400" />
                    Dark
                  </>
                ) : (
                  <>
                    <Sun className="h-4 w-4 text-amber-500" />
                    Light
                  </>
                )}
              </button>
            </div>

            <PWAInstallButton variant="settings" />
          </section>

          {/* Security Report Default Fallbacks */}
          <section className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm p-2 space-y-1.5">
            <div>
              <h2 className="text-[11.5px] font-bold leading-none text-slate-900 dark:text-slate-100">
                Security Report Defaults
              </h2>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                Used as fallback placeholders when a day has no saved value.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Delivery
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={settings.defaultDelivery}
                  onChange={(e) =>
                    onUpdateSettings({
                      defaultDelivery: formatDeliveryTyping(
                        e.target.value,
                        settings.defaultDelivery
                      ),
                    })
                  }
                  placeholder="42-4"
                  className="h-8 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-center font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  RVP
                </label>
                <input
                  type="text"
                  value={settings.defaultRvp}
                  onChange={(e) => onUpdateSettings({ defaultRvp: e.target.value })}
                  placeholder="Optional"
                  className="h-8 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-center font-mono text-xs text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Pickup
                </label>
                <input
                  type="text"
                  value={settings.defaultPickup}
                  onChange={(e) => onUpdateSettings({ defaultPickup: e.target.value })}
                  placeholder="Optional"
                  className="h-8 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-center font-mono text-xs text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>
            </div>
          </section>

          {/* Fuel Rate History Manager */}
          <section className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm p-2 space-y-1.5">
            <div>
              <h2 className="text-[11.5px] font-bold leading-none text-slate-900 dark:text-slate-100">
                Fuel Rate History
              </h2>
              <p className="text-[9.5px] text-slate-500 dark:text-slate-400 mt-0.5 leading-tight">
                Effective-date rate rules. Locking prior cycles prevents retroactive recalculation.
              </p>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
              {sortedRules.map((rule) => (
                <div
                  key={rule.id}
                  className="flex items-center justify-between gap-2 px-2 py-1 bg-slate-50/70 dark:bg-slate-950/40"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {settings.currencySymbol}
                        {rule.ratePerKm}/km
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-600 dark:text-slate-300">
                        from {rule.effectiveDate}
                      </span>
                    </div>
                    {rule.note && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {rule.note}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={rateRules.length <= 1}
                    onClick={() => onDeleteRateRule(rule.id)}
                    aria-label="Delete rate rule"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-30 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddRule} className="space-y-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800">
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="block text-[9.5px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5 leading-none">
                    Effective Date
                  </label>
                  <input
                    type="date"
                    value={newRateDate}
                    onChange={(e) => setNewRateDate(e.target.value)}
                    className="h-7 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 font-mono text-[11px] tabular-nums text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  />
                </div>
                <div>
                  <label className="block text-[9.5px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5 leading-none">
                    Rate ({settings.currencySymbol}/km)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={newRateValue}
                    onChange={(e) => setNewRateValue(e.target.value)}
                    placeholder="2.75"
                    className="h-7 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  />
                </div>
              </div>
              <input
                type="text"
                value={newRateNote}
                onChange={(e) => setNewRateNote(e.target.value)}
                placeholder="Reason / note (optional)"
                className="h-7 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-[11px] text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              />
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={lockPriorCycles}
                  onChange={(e) => setLockPriorCycles(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-amber-500 focus:ring-amber-500"
                />
                <span>Lock all prior weekly cycles at their current historical rate</span>
              </label>
              <button
                type="submit"
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 dark:bg-amber-500 px-4 text-xs font-bold text-white dark:text-slate-950 hover:opacity-90 transition-opacity"
              >
                <Plus className="h-4 w-4" />
                Add Rate Rule
              </button>
            </form>
          </section>
        </div>

        {/* Right Column: Google Account & Drive Backups + Data Import/Export */}
        <div className="space-y-1.5">
          {/* Google Account & Drive Backup */}
          <section className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm p-2 space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-[11.5px] font-bold leading-none text-slate-900 dark:text-slate-100">
                  Google Drive Backups
                </h2>
                <p className="text-[9.5px] text-slate-500 dark:text-slate-400 mt-0.5 leading-tight">
                  Optional daily JSON backups with same-day overwrite and rolling 3-day retention.
                </p>
              </div>
              <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            </div>

            {!user ? (
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={onGoogleSignIn}
                  disabled={isDriveBusy}
                  className="flex h-9 w-full items-center justify-center gap-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-4 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-sm transition-colors disabled:opacity-60"
                >
                  <svg viewBox="0 0 48 48" className="h-5 w-5 shrink-0">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                  <span>Sign in with Google</span>
                </button>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Access tokens stay strictly in memory and are never saved to local storage.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {user.displayName || user.email}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {user.email} · Last sync: {formatTimestampCompact(settings.lastCloudSyncAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onGoogleSignOut}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
                </div>

                {!hasDriveToken ? (
                  <button
                    type="button"
                    onClick={onGoogleSignIn}
                    disabled={isDriveBusy}
                    className="flex h-8 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Reconnect Drive Session
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isDriveBusy}
                      onClick={() =>
                        onRequestConfirm({
                          title: 'Upload daily Drive backup?',
                          message: `Save petrol_tracker_backup_${getTodayIso()}.json to Google Drive. If today's backup exists it will be overwritten, and only the 3 most recent backup dates are retained.`,
                          confirmLabel: 'Back Up Now',
                          onConfirm: onBackupToDrive,
                        })
                      }
                      className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors"
                    >
                      <CloudUpload className="h-4 w-4" />
                      {isDriveBusy ? 'Working...' : 'Back Up Now'}
                    </button>
                    <button
                      type="button"
                      disabled={isDriveBusy}
                      onClick={onRefreshDriveBackups}
                      aria-label="Refresh Drive backups"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-60"
                    >
                      <RefreshCw className={`h-4 w-4 ${isDriveBusy ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                )}

                {hasDriveToken && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                    {driveBackups.length === 0 ? (
                      <div className="px-3 py-3 text-[10px] text-slate-500 dark:text-slate-400">
                        No RouteLedger backups found in Drive yet.
                      </div>
                    ) : (
                      driveBackups.map((file) => (
                        <div
                          key={file.id}
                          className="flex items-center justify-between gap-2 px-3 py-2.5 bg-slate-50/70 dark:bg-slate-950/40"
                        >
                          <div className="min-w-0">
                            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {file.name}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Updated {formatTimestampCompact(file.modifiedTime)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isDriveBusy}
                              onClick={() =>
                                onRequestConfirm({
                                  title: 'Restore Drive backup?',
                                  message: `Restore "${file.name}" and replace your current local entries? It will also be saved as your active default baseline.`,
                                  confirmLabel: 'Restore',
                                  onConfirm: () => onRestoreFromDrive(file),
                                })
                              }
                              className="h-8 rounded-lg bg-slate-900 dark:bg-amber-500 px-2.5 text-[11px] font-bold text-white dark:text-slate-950 hover:opacity-90"
                            >
                              Restore
                            </button>
                            <button
                              type="button"
                              disabled={isDriveBusy}
                              onClick={() =>
                                onRequestConfirm({
                                  title: 'Delete Drive backup?',
                                  message: `Permanently delete "${file.name}" from Google Drive?`,
                                  confirmLabel: 'Delete',
                                  tone: 'danger',
                                  onConfirm: () => onDeleteDriveBackup(file),
                                })
                              }
                              aria-label={`Delete ${file.name}`}
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Optional Google Apps Script Sync URL */}
            <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 space-y-1">
              <label className="block text-[9.5px] font-semibold text-slate-600 dark:text-slate-400 leading-none">
                Google Apps Script Sync URL (optional)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="url"
                  value={settings.appsScriptUrl}
                  onChange={(e) => onUpdateSettings({ appsScriptUrl: e.target.value })}
                  placeholder="https://script.google.com/macros/s/..."
                  className="h-7 min-w-0 flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-[11px] text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
                <button
                  type="button"
                  disabled={!settings.appsScriptUrl.trim() || isDriveBusy}
                  onClick={onSyncAppsScript}
                  className="h-7 shrink-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 text-[11px] font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50"
                >
                  Sync
                </button>
              </div>
            </div>
          </section>

          {/* Data Import / Export & Baseline Controls */}
          <section className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm p-2 space-y-1.5">
            <div>
              <h2 className="text-[11.5px] font-bold leading-none text-slate-900 dark:text-slate-100">
                Data Import, Export & Baseline
              </h2>
              <p className="text-[9.5px] text-slate-500 dark:text-slate-400 mt-0.5 leading-tight">
                {entries.length} daily logs stored offline on this device.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleExportCSV}
                className="flex min-h-[34px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={handleExportJSON}
                className="flex min-h-[34px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                <Download className="h-3.5 w-3.5" />
                JSON
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                className="flex min-h-[34px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Excel
              </button>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={promoteOnImport}
                  onChange={(e) => setPromoteOnImport(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-amber-500 focus:ring-amber-500"
                />
                <span>Promote imported CSV / JSON as the active default baseline</span>
              </label>

              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvFile}
                className="hidden"
              />
              <input
                ref={jsonInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleJsonFile}
                className="hidden"
              />

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => csvInputRef.current?.click()}
                  className="flex min-h-[34px] items-center justify-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3 text-xs font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import CSV
                </button>
                <button
                  type="button"
                  onClick={() => jsonInputRef.current?.click()}
                  className="flex min-h-[34px] items-center justify-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3 text-xs font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import JSON
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <button
                type="button"
                onClick={() =>
                  onRequestConfirm({
                    title: 'Set current data as baseline?',
                    message:
                      'Save your current working records, rate rules, and cycle metadata as the new default baseline snapshot.',
                    confirmLabel: 'Promote Baseline',
                    onConfirm: () => {
                      onPromoteCurrentAsBaseline();
                      onToast('Current data promoted as default baseline', 'success');
                    },
                  })
                }
                className="flex min-h-[32px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700"
              >
                Promote Current Data as Baseline
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onRequestConfirm({
                      title: 'Reset to default baseline?',
                      message:
                        'Discard working edits and reload your saved default baseline snapshot.',
                      confirmLabel: 'Reset Baseline',
                      tone: 'danger',
                      onConfirm: () => {
                        onResetToBaseline();
                        onToast('Reset to default baseline', 'info');
                      },
                    })
                  }
                  className="flex min-h-[32px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Baseline
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onRequestConfirm({
                      title: 'Restore factory starter CSV?',
                      message:
                        'Replace all working entries and the default baseline with the original bundled starter CSV.',
                      confirmLabel: 'Restore Starter',
                      tone: 'danger',
                      onConfirm: () => {
                        onRestoreStarterCSV();
                        onToast('Restored bundled starter CSV', 'info');
                      },
                    })
                  }
                  className="flex min-h-[32px] items-center justify-center gap-1.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/60"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Starter CSV
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
