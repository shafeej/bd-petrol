import type { DailyEntry } from '../types';

function secureRandomIndex(length: number): number {
  if (length <= 1) return 0;
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    const maxValid = Math.floor(0xffffffff / length) * length;
    let val = 0;
    do {
      crypto.getRandomValues(arr);
      val = arr[0];
    } while (val >= maxValid);
    return val % length;
  }
  return Math.floor(Math.random() * length);
}

export function pickRandom<T>(items: T[]): T {
  return items[secureRandomIndex(items.length)];
}

export interface PreviousClosingInfo {
  date: string;
  closingKm: number;
  lastDigit: number;
}

export interface StartSuggestion {
  value: number;
  baseTen: number;
  lastDigit: number;
  forbiddenDigit: number | null;
  cooldownDigits: number[];
  ruleText: string;
  relaxedDays: number;
}

export interface CloseSuggestion {
  value: number;
  baseStart: number;
  distance: number;
  lastDigit: number;
  cooldownDigits: number[];
  usedFallbackFive: boolean;
  ruleText: string;
  relaxedDays: number;
}

export function getPreviousClosingInfo(
  entries: DailyEntry[],
  targetDate: string
): PreviousClosingInfo | null {
  const prior = entries
    .filter(
      (e) =>
        e.date < targetDate &&
        e.status === 'Working' &&
        typeof e.closingKm === 'number' &&
        Number.isFinite(e.closingKm) &&
        e.closingKm > 0
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  if (prior.length === 0) return null;
  const last = prior[prior.length - 1];
  const closingKm = Math.round(last.closingKm!);
  return {
    date: last.date,
    closingKm,
    lastDigit: ((closingKm % 10) + 10) % 10,
  };
}

function getRecentWorkingEntries(
  entries: DailyEntry[],
  targetDate: string,
  limit: number
): DailyEntry[] {
  return entries
    .filter(
      (e) =>
        e.date < targetDate &&
        e.status === 'Working' &&
        (e.startingKm !== null || e.closingKm !== null)
    )
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, limit);
}

/**
 * Compute Suggested Start KM strictly above previous closing KM:
 * - Next multiple of 10 strictly above prevClosingKm
 * - Allowed last digits: {0,1,2,3,4}
 * - Strictly forbids prevLastDigit + 1 when in {0..4}
 * - Enforces a 4-working-day last-digit cooldown (relaxing oldest days first if needed)
 * - Uses crypto.getRandomValues randomness
 * - On shuffle, unlocks all {0..4} excluding currentDigit
 */
export function generateSuggestedStartKm(
  entries: DailyEntry[],
  targetDate: string,
  prevInfo: PreviousClosingInfo | null,
  options?: { isShuffle?: boolean; currentValue?: number | null }
): StartSuggestion {
  const prevClosing = prevInfo ? prevInfo.closingKm : 0;
  const prevLastDigit = prevInfo ? prevInfo.lastDigit : null;
  const baseTen = Math.floor(prevClosing / 10) * 10 + 10;
  const allowedDigits = [0, 1, 2, 3, 4];

  if (options?.isShuffle && typeof options.currentValue === 'number') {
    const currentDigit = ((Math.round(options.currentValue) % 10) + 10) % 10;
    const pool = allowedDigits.filter((d) => d !== currentDigit);
    const chosen = pickRandom(pool.length > 0 ? pool : allowedDigits);
    return {
      value: baseTen + chosen,
      baseTen,
      lastDigit: chosen,
      forbiddenDigit: null,
      cooldownDigits: [],
      ruleText: `Shuffled from {0–4} excluding ${currentDigit}`,
      relaxedDays: 0,
    };
  }

  const forbiddenDigit =
    prevLastDigit !== null && prevLastDigit + 1 >= 0 && prevLastDigit + 1 <= 4
      ? prevLastDigit + 1
      : null;

  const recentWorking = getRecentWorkingEntries(entries, targetDate, 4);
  const recentStartDigits = recentWorking
    .filter((e) => typeof e.startingKm === 'number' && Number.isFinite(e.startingKm))
    .map((e) => ((Math.round(e.startingKm!) % 10) + 10) % 10);

  let pool: number[] = [];
  let windowSize = recentStartDigits.length;
  let relaxedDays = 0;

  while (windowSize >= 0) {
    const blocked = recentStartDigits.slice(0, windowSize);
    pool = allowedDigits.filter(
      (d) => d !== forbiddenDigit && !blocked.includes(d)
    );
    if (pool.length > 0) {
      break;
    }
    windowSize -= 1;
    relaxedDays += 1;
  }

  if (pool.length === 0) {
    pool = allowedDigits.filter((d) => d !== forbiddenDigit);
  }

  const chosenDigit = pickRandom(pool);
  const usedCooldown = recentStartDigits.slice(0, Math.max(0, windowSize));

  const ruleParts: string[] = ['Ends 0–4'];
  if (forbiddenDigit !== null) {
    ruleParts.push(`no ${forbiddenDigit}`);
  }
  if (usedCooldown.length > 0) {
    ruleParts.push(`${usedCooldown.length}d cooldown`);
  }
  if (relaxedDays > 0) {
    ruleParts.push(`relaxed -${relaxedDays}d`);
  }

  return {
    value: baseTen + chosenDigit,
    baseTen,
    lastDigit: chosenDigit,
    forbiddenDigit,
    cooldownDigits: usedCooldown,
    ruleText: ruleParts.join(' · '),
    relaxedDays,
  };
}

/**
 * Compute Suggested Close KM:
 * - Range [baseStart + 120, baseStart + 130]
 * - Primary last digits {6,7,8,9} with rare fallback {5}
 * - Enforces a 5–6 working day anti-repeat cooldown
 * - On shuffle, unlocks all {5..9} excluding currentValue
 */
export function generateSuggestedCloseKm(
  entries: DailyEntry[],
  targetDate: string,
  baseStart: number,
  options?: { isShuffle?: boolean; currentValue?: number | null }
): CloseSuggestion {
  const cleanStart = Math.round(baseStart);
  const minClose = cleanStart + 120;
  const maxClose = cleanStart + 130;

  const allInRange: number[] = [];
  for (let v = minClose; v <= maxClose; v += 1) {
    allInRange.push(v);
  }

  const primaryDigits = [6, 7, 8, 9];
  const shuffleDigits = [5, 6, 7, 8, 9];

  if (options?.isShuffle && typeof options.currentValue === 'number') {
    const cur = Math.round(options.currentValue);
    const pool = allInRange.filter(
      (v) => shuffleDigits.includes(v % 10) && v !== cur
    );
    const chosen = pickRandom(pool.length > 0 ? pool : allInRange.filter((v) => v !== cur));
    return {
      value: chosen,
      baseStart: cleanStart,
      distance: chosen - cleanStart,
      lastDigit: chosen % 10,
      cooldownDigits: [],
      usedFallbackFive: chosen % 10 === 5,
      ruleText: `Shuffled {5–9} within +120 to +130 km`,
      relaxedDays: 0,
    };
  }

  const recentWorking = getRecentWorkingEntries(entries, targetDate, 6);
  const recentCloseDigits = recentWorking
    .filter((e) => typeof e.closingKm === 'number' && Number.isFinite(e.closingKm))
    .map((e) => ((Math.round(e.closingKm!) % 10) + 10) % 10);

  let pool: number[] = [];
  let usedFallbackFive = false;
  let windowSize = Math.min(6, recentCloseDigits.length);
  let relaxedDays = 0;

  // Enforce 6 -> 5 -> relax oldest for primary {6,7,8,9}
  while (windowSize >= 0) {
    const blocked = recentCloseDigits.slice(0, windowSize);
    pool = allInRange.filter(
      (v) => primaryDigits.includes(v % 10) && !blocked.includes(v % 10)
    );
    if (pool.length > 0) {
      break;
    }
    if (windowSize === 5) {
      // Check rare fallback {5} before relaxing below 5 days
      const fivePool = allInRange.filter((v) => v % 10 === 5 && !blocked.includes(5));
      if (fivePool.length > 0) {
        pool = fivePool;
        usedFallbackFive = true;
        break;
      }
    }
    windowSize -= 1;
    relaxedDays += 1;
  }

  if (pool.length === 0) {
    const fallbackPool = allInRange.filter((v) => shuffleDigits.includes(v % 10));
    pool = fallbackPool.length > 0 ? fallbackPool : allInRange;
    usedFallbackFive = pool.every((v) => v % 10 === 5);
  }

  const chosen = pickRandom(pool);
  const activeCooldown = recentCloseDigits.slice(0, Math.max(0, windowSize));

  const ruleParts: string[] = [
    usedFallbackFive ? 'Fallback digit 5' : 'Ends 6–9',
    '120–130 km',
  ];
  if (activeCooldown.length > 0) {
    ruleParts.push(`${activeCooldown.length}d anti-repeat`);
  }
  if (relaxedDays > 0 && !usedFallbackFive) {
    ruleParts.push(`relaxed -${relaxedDays}d`);
  }

  return {
    value: chosen,
    baseStart: cleanStart,
    distance: chosen - cleanStart,
    lastDigit: chosen % 10,
    cooldownDigits: activeCooldown,
    usedFallbackFive,
    ruleText: ruleParts.join(' · '),
    relaxedDays,
  };
}
