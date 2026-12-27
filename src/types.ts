export type DayStatus = 'Working' | 'SUNDAY' | 'BANDH' | 'LEAVE';

export type ActiveTab = 'quick' | 'weekly' | 'records' | 'settings';

export interface DailyEntry {
  date: string; // YYYY-MM-DD
  day: string; // Monday..Sunday
  startingKm: number | null;
  closingKm: number | null;
  dailyKm: number;
  status: DayStatus;
  note: string;
  // Optional imported weekly metadata
  weekClaimedAmount?: number | null;
  weekPaidDate?: string;
  weekPaid?: boolean;
  weekNote?: string;
}

export interface RateRule {
  id: string;
  effectiveDate: string; // YYYY-MM-DD
  ratePerKm: number;
  note: string;
}

export interface WeeklyCycleMeta {
  cycleKey: string; // Friday YYYY-MM-DD
  lockedRate: number | null; // null means dynamic/unlocked
  claimedAmount: number | null;
  paidDate: string;
  paid: boolean;
  note: string;
}

export interface WeeklyCycle {
  cycleKey: string; // Friday YYYY-MM-DD
  startDate: string; // Friday
  endDate: string; // Thursday
  entries: DailyEntry[];
  workingDays: number;
  offDays: number;
  totalKm: number;
  appliedRate: number;
  isRateLocked: boolean;
  calculatedAllowance: number;
  claimedAmount: number | null;
  paidDate: string;
  paid: boolean;
  note: string;
}

export interface SecurityReportFields {
  delivery: string;
  rvp: string;
  pickup: string;
}

export interface AppSettings {
  currencySymbol: string;
  vehicleLabel: string;
  darkMode: boolean;
  defaultDelivery: string;
  defaultRvp: string;
  defaultPickup: string;
  appsScriptUrl: string;
  lastCloudSyncAt: string;
}

export interface AppDataSnapshot {
  version: number;
  revision: string;
  updatedAt: string;
  entries: DailyEntry[];
  rateRules: RateRule[];
  weeklyMeta: Record<string, WeeklyCycleMeta>;
  securityReports: Record<string, SecurityReportFields>;
  settings: AppSettings;
}

export interface ToastMessage {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

export interface ConfirmModalConfig {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => void | Promise<void>;
}

export interface DriveBackupFile {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
}
