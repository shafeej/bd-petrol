import starterCsvRaw from '../data/petrol_allowance_clean.csv?raw';
import type {
  AppDataSnapshot,
  AppSettings,
  DailyEntry,
  RateRule,
  SecurityReportFields,
  WeeklyCycle,
  WeeklyCycleMeta,
} from '../types';
import { getCycleEndThursday, getCycleStartFriday } from './dateAndFormat';
import { parseCSVToEntries } from './reportsAndExport';

export const STORAGE_KEYS = {
  working: 'routeledger_working_v1',
  baseline: 'routeledger_baseline_v1',
  revision: 'routeledger_revision_v1',
  settings: 'routeledger_settings_v1',
  reports: 'routeledger_reports_v1',
};

export const CURRENT_DATA_REVISION = '2026-12-26-r1';

export const DEFAULT_SETTINGS: AppSettings = {
  currencySymbol: '₹',
  vehicleLabel: 'Commuter Bike',
  darkMode: false,
  defaultDelivery: '42-4',
  defaultRvp: '',
  defaultPickup: '',
  appsScriptUrl: '',
  lastCloudSyncAt: '',
};

export const DEFAULT_RATE_RULES: RateRule[] = [
  {
    id: 'rate-base-2026',
    effectiveDate: '2026-01-01',
    ratePerKm: 2.5,
    note: 'Standard petrol allowance rate',
  },
];

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Silent fallback when localStorage quota is exceeded or blocked
  }
}

export function buildWeeklyMetaFromEntries(entries: DailyEntry[]): Record<string, WeeklyCycleMeta> {
  const meta: Record<string, WeeklyCycleMeta> = {};
  for (const e of entries) {
    const cycleKey = getCycleStartFriday(e.date);
    if (!meta[cycleKey]) {
      meta[cycleKey] = {
        cycleKey,
        lockedRate: null,
        claimedAmount: null,
        paidDate: '',
        paid: false,
        note: '',
      };
    }
    if (e.weekClaimedAmount !== undefined && e.weekClaimedAmount !== null) {
      meta[cycleKey].claimedAmount = e.weekClaimedAmount;
    }
    if (e.weekPaidDate) {
      meta[cycleKey].paidDate = e.weekPaidDate;
    }
    if (e.weekPaid !== undefined) {
      meta[cycleKey].paid = e.weekPaid;
    }
    if (e.weekNote) {
      meta[cycleKey].note = e.weekNote;
    }
  }
  return meta;
}

export function createStarterSnapshot(): AppDataSnapshot {
  const entries = parseCSVToEntries(starterCsvRaw);
  return {
    version: 1,
    revision: CURRENT_DATA_REVISION,
    updatedAt: new Date().toISOString(),
    entries,
    rateRules: [...DEFAULT_RATE_RULES],
    weeklyMeta: buildWeeklyMetaFromEntries(entries),
    securityReports: {},
    settings: { ...DEFAULT_SETTINGS },
  };
}

export function loadInitialData(): {
  snapshot: AppDataSnapshot;
  baseline: AppDataSnapshot;
} {
  const starter = createStarterSnapshot();
  const storedRevision = safeGet(STORAGE_KEYS.revision);
  const rawWorking = safeGet(STORAGE_KEYS.working);
  const rawBaseline = safeGet(STORAGE_KEYS.baseline);
  const rawSettings = safeGet(STORAGE_KEYS.settings);
  const rawReports = safeGet(STORAGE_KEYS.reports);

  let baseline = starter;
  if (rawBaseline) {
    try {
      const parsed = JSON.parse(rawBaseline) as AppDataSnapshot;
      if (parsed && Array.isArray(parsed.entries)) {
        baseline = parsed;
      }
    } catch {
      baseline = starter;
    }
  } else {
    safeSet(STORAGE_KEYS.baseline, JSON.stringify(starter));
  }

  let savedSettings: AppSettings = { ...DEFAULT_SETTINGS };
  if (rawSettings) {
    try {
      savedSettings = { ...DEFAULT_SETTINGS, ...(JSON.parse(rawSettings) as Partial<AppSettings>) };
    } catch {
      savedSettings = { ...DEFAULT_SETTINGS };
    }
  }

  let savedReports: Record<string, SecurityReportFields> = {};
  if (rawReports) {
    try {
      savedReports = JSON.parse(rawReports) as Record<string, SecurityReportFields>;
    } catch {
      savedReports = {};
    }
  }

  if (rawWorking && storedRevision === CURRENT_DATA_REVISION) {
    try {
      const parsed = JSON.parse(rawWorking) as AppDataSnapshot;
      if (parsed && Array.isArray(parsed.entries) && parsed.entries.length > 0) {
        return {
          snapshot: {
            ...starter,
            ...parsed,
            rateRules:
              Array.isArray(parsed.rateRules) && parsed.rateRules.length > 0
                ? parsed.rateRules
                : [...DEFAULT_RATE_RULES],
            weeklyMeta: parsed.weeklyMeta || buildWeeklyMetaFromEntries(parsed.entries),
            securityReports: Object.keys(savedReports).length > 0
              ? savedReports
              : parsed.securityReports || {},
            settings: savedSettings,
          },
          baseline,
        };
      }
    } catch {
      // Fall through to starter
    }
  }

  // First load or revision update: keep user's settings/reports if any, seed entries from starter
  const seeded: AppDataSnapshot = {
    ...starter,
    settings: savedSettings,
    securityReports: savedReports,
  };
  saveWorkingSnapshot(seeded);
  saveBaselineSnapshot(starter);
  safeSet(STORAGE_KEYS.revision, CURRENT_DATA_REVISION);
  return { snapshot: seeded, baseline: starter };
}

export function saveWorkingSnapshot(snapshot: AppDataSnapshot): void {
  safeSet(STORAGE_KEYS.working, JSON.stringify(snapshot));
  safeSet(STORAGE_KEYS.settings, JSON.stringify(snapshot.settings));
  safeSet(STORAGE_KEYS.reports, JSON.stringify(snapshot.securityReports));
  safeSet(STORAGE_KEYS.revision, snapshot.revision || CURRENT_DATA_REVISION);
}

export function saveBaselineSnapshot(snapshot: AppDataSnapshot): void {
  safeSet(STORAGE_KEYS.baseline, JSON.stringify(snapshot));
}

export function getRateForDate(rateRules: RateRule[], dateIso: string): number {
  const sorted = [...rateRules].sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
  let matched = sorted.length > 0 ? sorted[0].ratePerKm : 2.5;
  for (const rule of sorted) {
    if (rule.effectiveDate <= dateIso) {
      matched = rule.ratePerKm;
    }
  }
  return matched;
}

export function buildWeeklyCycles(
  entries: DailyEntry[],
  rateRules: RateRule[],
  weeklyMeta: Record<string, WeeklyCycleMeta>
): WeeklyCycle[] {
  const groups = new Map<string, DailyEntry[]>();
  for (const e of entries) {
    const key = getCycleStartFriday(e.date);
    const list = groups.get(key) || [];
    list.push(e);
    groups.set(key, list);
  }

  const cycles: WeeklyCycle[] = [];
  for (const [cycleKey, list] of groups.entries()) {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const workingDays = sorted.filter((e) => e.status === 'Working').length;
    const offDays = sorted.length - workingDays;
    const totalKm = sorted.reduce((sum, e) => sum + (e.status === 'Working' ? Math.max(0, e.dailyKm || 0) : 0), 0);

    const meta = weeklyMeta[cycleKey] || {
      cycleKey,
      lockedRate: null,
      claimedAmount: null,
      paidDate: '',
      paid: false,
      note: '',
    };

    const isRateLocked = meta.lockedRate !== null && Number.isFinite(meta.lockedRate);
    const appliedRate = isRateLocked
      ? meta.lockedRate!
      : getRateForDate(rateRules, cycleKey);

    const calculatedAllowance = Math.round(totalKm * appliedRate * 100) / 100;

    cycles.push({
      cycleKey,
      startDate: cycleKey,
      endDate: getCycleEndThursday(cycleKey),
      entries: sorted,
      workingDays,
      offDays,
      totalKm,
      appliedRate,
      isRateLocked,
      calculatedAllowance,
      claimedAmount: meta.claimedAmount,
      paidDate: meta.paidDate || '',
      paid: !!meta.paid,
      note: meta.note || '',
    });
  }

  return cycles.sort((a, b) => b.startDate.localeCompare(a.startDate));
}
