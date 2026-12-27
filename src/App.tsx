import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CalendarRange,
  ClipboardList,
  Cloud,
  CloudOff,
  Gauge,
  Moon,
  Settings,
  Sun,
} from 'lucide-react';
import type {
  ActiveTab,
  AppDataSnapshot,
  AppSettings,
  ConfirmModalConfig,
  DailyEntry,
  DriveBackupFile,
  RateRule,
  SecurityReportFields,
  ToastMessage,
  WeeklyCycleMeta,
} from './types';
import { getCycleStartFriday, getTodayIso } from './utils/dateAndFormat';
import {
  buildWeeklyCycles,
  buildWeeklyMetaFromEntries,
  createStarterSnapshot,
  CURRENT_DATA_REVISION,
  DEFAULT_RATE_RULES,
  DEFAULT_SETTINGS,
  loadInitialData,
  saveBaselineSnapshot,
  saveWorkingSnapshot,
} from './utils/storage';
import {
  deleteDriveBackup,
  downloadDriveBackup,
  listDriveBackups,
  signInWithGoogleDrive,
  signOutGoogleDrive,
  subscribeToAuth,
  syncToAppsScriptUrl,
  uploadDailyDriveBackup,
} from './services/googleAuthDrive';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { DailyLogView } from './components/DailyLogView';
import { WeeksView } from './components/WeeksView';
import { RecordsView } from './components/RecordsView';
import { SettingsView } from './components/SettingsView';
import { ToastContainer } from './components/ToastContainer';
import { ConfirmModal } from './components/ConfirmModal';
import { PWAInstallButton } from './components/PWAInstallButton';

const NAV_ITEMS: { id: ActiveTab; label: string; icon: typeof Gauge }[] = [
  { id: 'quick', label: 'Quick Log', icon: Gauge },
  { id: 'weekly', label: 'Weekly', icon: CalendarRange },
  { id: 'records', label: 'Records', icon: ClipboardList },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const initialRef = useRef<{ snapshot: AppDataSnapshot; baseline: AppDataSnapshot } | null>(
    null
  );
  if (!initialRef.current) {
    initialRef.current = loadInitialData();
  }

  const [snapshot, setSnapshot] = useState<AppDataSnapshot>(initialRef.current.snapshot);
  const [baseline, setBaseline] = useState<AppDataSnapshot>(initialRef.current.baseline);
  const [activeTab, setActiveTab] = useState<ActiveTab>('quick');
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const today = getTodayIso();
    return today;
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastCounter = useRef(0);
  const [confirmConfig, setConfirmConfig] = useState<ConfirmModalConfig | null>(null);

  // Google Auth & Drive state (access token is kept strictly in memory inside googleAuthDrive.ts)
  const [user, setUser] = useState<User | null>(null);
  const [hasDriveToken, setHasDriveToken] = useState(false);
  const [driveBackups, setDriveBackups] = useState<DriveBackupFile[]>([]);
  const [isDriveBusy, setIsDriveBusy] = useState(false);

  const isOnline = useOnlineStatus();

  const showToast = useCallback(
    (message: string, type: ToastMessage['type'] = 'success') => {
      toastCounter.current += 1;
      const id = toastCounter.current;
      setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3000);
    },
    []
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Persist snapshot to localStorage on changes
  useEffect(() => {
    saveWorkingSnapshot(snapshot);
  }, [snapshot]);

  // Apply Dark Mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', Boolean(snapshot.settings.darkMode));
  }, [snapshot.settings.darkMode]);

  // Subscribe to Firebase Auth state changes
  useEffect(() => {
    return subscribeToAuth((nextUser, tokenActive) => {
      setUser(nextUser);
      setHasDriveToken(tokenActive);
      if (!nextUser || !tokenActive) {
        setDriveBackups([]);
      }
    });
  }, []);

  const cycles = useMemo(
    () => buildWeeklyCycles(snapshot.entries, snapshot.rateRules, snapshot.weeklyMeta),
    [snapshot.entries, snapshot.rateRules, snapshot.weeklyMeta]
  );

  const lockedRatesByCycle = useMemo(() => {
    const map: Record<string, number | null> = {};
    for (const [key, meta] of Object.entries(snapshot.weeklyMeta)) {
      map[key] = meta.lockedRate;
    }
    return map;
  }, [snapshot.weeklyMeta]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSnapshot((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      settings: { ...prev.settings, ...patch },
    }));
  }, []);

  const handleSaveEntry = useCallback((entry: DailyEntry) => {
    setSnapshot((prev) => {
      const exists = prev.entries.some((e) => e.date === entry.date);
      const nextEntries = exists
        ? prev.entries.map((e) => (e.date === entry.date ? entry : e))
        : [...prev.entries, entry];
      nextEntries.sort((a, b) => a.date.localeCompare(b.date));
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        entries: nextEntries,
      };
    });
  }, []);

  const handleDeleteEntry = useCallback((iso: string) => {
    setSnapshot((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      entries: prev.entries.filter((e) => e.date !== iso),
    }));
  }, []);

  const handleSaveReportFields = useCallback(
    (iso: string, fields: SecurityReportFields) => {
      setSnapshot((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        securityReports: {
          ...prev.securityReports,
          [iso]: fields,
        },
      }));
    },
    []
  );

  const handleUpdateCycleMeta = useCallback(
    (cycleKey: string, patch: Partial<WeeklyCycleMeta>) => {
      setSnapshot((prev) => {
        const current: WeeklyCycleMeta = prev.weeklyMeta[cycleKey] || {
          cycleKey,
          lockedRate: null,
          claimedAmount: null,
          paidDate: '',
          paid: false,
          note: '',
        };
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          weeklyMeta: {
            ...prev.weeklyMeta,
            [cycleKey]: {
              ...current,
              ...patch,
              cycleKey,
            },
          },
        };
      });
    },
    []
  );

  const handleAddRateRule = useCallback(
    (rule: RateRule, lockPriorCycles: boolean) => {
      setSnapshot((prev) => {
        const nextWeeklyMeta = { ...prev.weeklyMeta };
        if (lockPriorCycles) {
          const currentCycles = buildWeeklyCycles(
            prev.entries,
            prev.rateRules,
            prev.weeklyMeta
          );
          for (const cycle of currentCycles) {
            if (cycle.endDate < rule.effectiveDate || cycle.startDate < rule.effectiveDate) {
              const existing = nextWeeklyMeta[cycle.cycleKey] || {
                cycleKey: cycle.cycleKey,
                lockedRate: null,
                claimedAmount: null,
                paidDate: '',
                paid: false,
                note: '',
              };
              if (existing.lockedRate === null) {
                nextWeeklyMeta[cycle.cycleKey] = {
                  ...existing,
                  lockedRate: cycle.appliedRate,
                };
              }
            }
          }
        }
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          rateRules: [...prev.rateRules, rule],
          weeklyMeta: nextWeeklyMeta,
        };
      });
    },
    []
  );

  const handleDeleteRateRule = useCallback((id: string) => {
    setSnapshot((prev) => {
      if (prev.rateRules.length <= 1) return prev;
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        rateRules: prev.rateRules.filter((r) => r.id !== id),
      };
    });
  }, []);

  const handleImportEntriesCSV = useCallback(
    (entries: DailyEntry[], promoteAsBaseline: boolean) => {
      setSnapshot((prev) => {
        const next: AppDataSnapshot = {
          ...prev,
          revision: CURRENT_DATA_REVISION,
          updatedAt: new Date().toISOString(),
          entries,
          weeklyMeta: buildWeeklyMetaFromEntries(entries),
        };
        if (promoteAsBaseline) {
          setBaseline(next);
          saveBaselineSnapshot(next);
        }
        return next;
      });
    },
    []
  );

  const handleImportSnapshotJSON = useCallback(
    (imported: AppDataSnapshot, promoteAsBaseline: boolean) => {
      setSnapshot((prev) => {
        const merged: AppDataSnapshot = {
          version: 1,
          revision: CURRENT_DATA_REVISION,
          updatedAt: new Date().toISOString(),
          entries: imported.entries || [],
          rateRules:
            Array.isArray(imported.rateRules) && imported.rateRules.length > 0
              ? imported.rateRules
              : [...DEFAULT_RATE_RULES],
          weeklyMeta: imported.weeklyMeta || buildWeeklyMetaFromEntries(imported.entries || []),
          securityReports: imported.securityReports || prev.securityReports,
          settings: {
            ...DEFAULT_SETTINGS,
            ...prev.settings,
            ...(imported.settings || {}),
          },
        };
        if (promoteAsBaseline) {
          setBaseline(merged);
          saveBaselineSnapshot(merged);
        }
        return merged;
      });
    },
    []
  );

  const handlePromoteCurrentAsBaseline = useCallback(() => {
    const copy: AppDataSnapshot = {
      ...snapshot,
      updatedAt: new Date().toISOString(),
    };
    setBaseline(copy);
    saveBaselineSnapshot(copy);
  }, [snapshot]);

  const handleResetToBaseline = useCallback(() => {
    setSnapshot((prev) => ({
      ...baseline,
      updatedAt: new Date().toISOString(),
      settings: { ...baseline.settings, darkMode: prev.settings.darkMode },
    }));
  }, [baseline]);

  const handleRestoreStarterCSV = useCallback(() => {
    const starter = createStarterSnapshot();
    setBaseline(starter);
    saveBaselineSnapshot(starter);
    setSnapshot((prev) => ({
      ...starter,
      settings: { ...starter.settings, darkMode: prev.settings.darkMode },
    }));
  }, []);

  const refreshDriveBackups = useCallback(async () => {
    setIsDriveBusy(true);
    try {
      const files = await listDriveBackups();
      setDriveBackups(files);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load Drive backups.';
      if (msg.toLowerCase().includes('expired')) {
        setHasDriveToken(false);
      }
      showToast(msg, 'error');
    } finally {
      setIsDriveBusy(false);
    }
  }, [showToast]);

  const handleGoogleSignIn = useCallback(async () => {
    setIsDriveBusy(true);
    try {
      const res = await signInWithGoogleDrive();
      setUser(res.user);
      setHasDriveToken(true);
      showToast(`Connected ${res.user.email || 'Google account'}`, 'success');
      const files = await listDriveBackups();
      setDriveBackups(files);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or blocked.';
      showToast(msg, 'error');
    } finally {
      setIsDriveBusy(false);
    }
  }, [showToast]);

  const handleGoogleSignOut = useCallback(async () => {
    try {
      await signOutGoogleDrive();
      setUser(null);
      setHasDriveToken(false);
      setDriveBackups([]);
      showToast('Signed out of Google Drive', 'info');
    } catch {
      showToast('Could not sign out cleanly.', 'error');
    }
  }, [showToast]);

  const handleBackupToDrive = useCallback(async () => {
    setIsDriveBusy(true);
    try {
      const result = await uploadDailyDriveBackup(snapshot, getTodayIso());
      setDriveBackups(result.backups);
      updateSettings({ lastCloudSyncAt: new Date().toISOString() });
      const parts = [
        result.overwritten ? `Updated ${result.fileName}` : `Uploaded ${result.fileName}`,
      ];
      if (result.deletedCount > 0) {
        parts.push(`pruned ${result.deletedCount} old backup(s)`);
      }
      showToast(parts.join(' · '), 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Drive backup failed.';
      if (msg.toLowerCase().includes('expired')) {
        setHasDriveToken(false);
      }
      showToast(msg, 'error');
    } finally {
      setIsDriveBusy(false);
    }
  }, [snapshot, updateSettings, showToast]);

  const handleRestoreFromDrive = useCallback(
    async (file: DriveBackupFile) => {
      setIsDriveBusy(true);
      try {
        const downloaded = await downloadDriveBackup(file.id);
        handleImportSnapshotJSON(downloaded, true);
        showToast(`Restored ${file.name} & set as baseline`, 'success');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to restore Drive backup.';
        if (msg.toLowerCase().includes('expired')) {
          setHasDriveToken(false);
        }
        showToast(msg, 'error');
      } finally {
        setIsDriveBusy(false);
      }
    },
    [handleImportSnapshotJSON, showToast]
  );

  const handleDeleteDriveBackup = useCallback(
    async (file: DriveBackupFile) => {
      setIsDriveBusy(true);
      try {
        await deleteDriveBackup(file.id);
        setDriveBackups((prev) => prev.filter((f) => f.id !== file.id));
        showToast(`Deleted ${file.name} from Drive`, 'info');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to delete Drive backup.';
        if (msg.toLowerCase().includes('expired')) {
          setHasDriveToken(false);
        }
        showToast(msg, 'error');
      } finally {
        setIsDriveBusy(false);
      }
    },
    [showToast]
  );

  const handleSyncAppsScript = useCallback(async () => {
    setIsDriveBusy(true);
    try {
      await syncToAppsScriptUrl(snapshot.settings.appsScriptUrl, snapshot);
      updateSettings({ lastCloudSyncAt: new Date().toISOString() });
      showToast('Sent sync payload to Google Apps Script', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Apps Script sync failed.';
      showToast(msg, 'error');
    } finally {
      setIsDriveBusy(false);
    }
  }, [snapshot, updateSettings, showToast]);

  const handleJumpToDate = useCallback((iso: string) => {
    setSelectedDate(iso);
    setActiveTab('quick');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Quick sync status label
  const syncLabel = !isOnline
    ? 'Offline'
    : user && hasDriveToken
      ? 'Drive ready'
      : 'Local';

  const currentCycleKey = getCycleStartFriday(selectedDate);
  void currentCycleKey;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Sleek single-row sticky dark header */}
      <header className="sticky top-0 z-40 h-10 bg-slate-900 border-b border-slate-800 text-white pt-safe">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-2 px-2.5">
          {/* Zone 1: Brand mark */}
          <button
            type="button"
            onClick={() => setActiveTab('quick')}
            className="flex items-center gap-2 text-left whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-lg"
          >
            <img
              src="./icon.svg"
              alt=""
              className="h-6 w-6 rounded-md shrink-0"
              aria-hidden="true"
            />
            <span className="text-sm font-extrabold tracking-tight text-white">
              RouteLedger
            </span>
          </button>

          {/* Zone 2: Desktop Tab Navigation */}
          <nav
            className="hidden md:flex items-center gap-1"
            aria-label="Primary navigation"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-800 text-amber-400'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Compact controls (cloud status, theme toggle, install) */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              title={`Storage status: ${syncLabel} (click to open Settings)`}
              aria-label={`Storage status: ${syncLabel}`}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-slate-300 hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              {isOnline ? (
                <Cloud
                  className={`h-3.5 w-3.5 ${
                    user && hasDriveToken ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                />
              ) : (
                <CloudOff className="h-3.5 w-3.5 text-amber-400" />
              )}
              <span className="hidden sm:inline">{syncLabel}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                updateSettings({ darkMode: !snapshot.settings.darkMode })
              }
              aria-label={
                snapshot.settings.darkMode
                  ? 'Switch to light mode'
                  : 'Switch to dark mode'
              }
              title={snapshot.settings.darkMode ? 'Light mode' : 'Dark mode'}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-amber-400 transition-colors shrink-0"
            >
              {snapshot.settings.darkMode ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
            </button>

            <PWAInstallButton variant="header" />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 px-1.5 sm:px-3 pt-1 pb-[calc(3rem+env(safe-area-inset-bottom,0px))] md:pb-6">
        {activeTab === 'quick' && (
          <DailyLogView
            entries={snapshot.entries}
            rateRules={snapshot.rateRules}
            lockedRatesByCycle={lockedRatesByCycle}
            securityReports={snapshot.securityReports}
            settings={snapshot.settings}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            onSaveEntry={handleSaveEntry}
            onDeleteEntry={handleDeleteEntry}
            onSaveReportFields={handleSaveReportFields}
            onToast={showToast}
            onRequestConfirm={setConfirmConfig}
          />
        )}

        {activeTab === 'weekly' && (
          <WeeksView
            cycles={cycles}
            entries={snapshot.entries}
            settings={snapshot.settings}
            onUpdateCycleMeta={handleUpdateCycleMeta}
            onEditDate={handleJumpToDate}
            onToast={showToast}
          />
        )}

        {activeTab === 'records' && (
          <RecordsView
            entries={snapshot.entries}
            securityReports={snapshot.securityReports}
            settings={snapshot.settings}
            onEditDate={handleJumpToDate}
            onDeleteEntry={handleDeleteEntry}
            onToast={showToast}
            onRequestConfirm={setConfirmConfig}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            snapshot={snapshot}
            cycles={cycles}
            user={user}
            hasDriveToken={hasDriveToken}
            driveBackups={driveBackups}
            isDriveBusy={isDriveBusy}
            onUpdateSettings={updateSettings}
            onAddRateRule={handleAddRateRule}
            onDeleteRateRule={handleDeleteRateRule}
            onImportEntriesCSV={handleImportEntriesCSV}
            onImportSnapshotJSON={handleImportSnapshotJSON}
            onPromoteCurrentAsBaseline={handlePromoteCurrentAsBaseline}
            onResetToBaseline={handleResetToBaseline}
            onRestoreStarterCSV={handleRestoreStarterCSV}
            onGoogleSignIn={handleGoogleSignIn}
            onGoogleSignOut={handleGoogleSignOut}
            onRefreshDriveBackups={refreshDriveBackups}
            onBackupToDrive={handleBackupToDrive}
            onRestoreFromDrive={handleRestoreFromDrive}
            onDeleteDriveBackup={handleDeleteDriveBackup}
            onSyncAppsScript={handleSyncAppsScript}
            onToast={showToast}
            onRequestConfirm={setConfirmConfig}
          />
        )}
      </main>

      {/* Mobile Frosted-Glass Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 dark:border-slate-800 bg-white/88 dark:bg-slate-900/88 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-4 h-11 items-center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex h-full flex-col items-center justify-center gap-0 transition-colors ${
                  active
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'stroke-[2.5]' : 'stroke-2'}`} />
                <span className="text-[9.5px] font-semibold tracking-tight leading-none mt-0.5">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Floating Toasts & Custom Confirmation Modal */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      <ConfirmModal config={confirmConfig} onClose={() => setConfirmConfig(null)} />
    </div>
  );
}
