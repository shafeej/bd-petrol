import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { AppDataSnapshot, DriveBackupFile } from '../types';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const BACKUP_PREFIX = 'petrol_tracker_backup_';
const BACKUP_RETENTION_DAYS = 3;

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);

const provider = new GoogleAuthProvider();
provider.addScope(DRIVE_SCOPE);
provider.setCustomParameters({
  prompt: 'select_account',
});

// STRICTLY IN-MEMORY access token cache — never persisted to localStorage or sessionStorage
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearAccessToken(): void {
  cachedAccessToken = null;
}

export function subscribeToAuth(
  onChange: (user: User | null, hasToken: boolean) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedAccessToken = null;
      onChange(null, false);
      return;
    }
    if (isSigningIn) return;
    onChange(user, Boolean(cachedAccessToken));
  });
}

export async function signInWithGoogleDrive(): Promise<{
  user: User;
  accessToken: string;
}> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google sign-in completed, but no Drive access token was returned.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: credential.accessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function signOutGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
}

function getAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  if (!cachedAccessToken) {
    throw new Error('Session expired. Please sign in with Google again to access Drive.');
  }
  return {
    Authorization: `Bearer ${cachedAccessToken}`,
    ...extra,
  };
}

export async function listDriveBackups(): Promise<DriveBackupFile[]> {
  const q = encodeURIComponent(
    `name contains '${BACKUP_PREFIX}' and mimeType = 'application/json' and trashed = false`
  );
  const fields = encodeURIComponent('files(id,name,modifiedTime,size)');
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=name desc&pageSize=25&fields=${fields}`,
    {
      headers: getAuthHeaders(),
    }
  );
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('Google Drive authorization expired. Please sign in again.');
  }
  if (!res.ok) {
    const msg = await res.text().catch(() => '');
    throw new Error(`Could not list Drive backups (${res.status}). ${msg.slice(0, 120)}`);
  }
  const data = (await res.json()) as { files?: DriveBackupFile[] };
  return (data.files || []).filter((f) =>
    /^petrol_tracker_backup_\d{4}-\d{2}-\d{2}\.json$/.test(f.name)
  );
}

export async function uploadDailyDriveBackup(
  snapshot: AppDataSnapshot,
  dateIso: string
): Promise<{
  fileName: string;
  overwritten: boolean;
  deletedCount: number;
  backups: DriveBackupFile[];
}> {
  const fileName = `${BACKUP_PREFIX}${dateIso}.json`;
  const existing = await listDriveBackups();
  const sameDayFiles = existing.filter((f) => f.name === fileName);
  const payload = JSON.stringify(
    {
      ...snapshot,
      updatedAt: new Date().toISOString(),
    },
    null,
    2
  );

  let overwritten = false;
  if (sameDayFiles.length > 0) {
    const target = sameDayFiles[0];
    const res = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(target.id)}?uploadType=media`,
      {
        method: 'PATCH',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: payload,
      }
    );
    if (res.status === 401) {
      cachedAccessToken = null;
      throw new Error('Google Drive authorization expired. Please sign in again.');
    }
    if (!res.ok) {
      throw new Error(`Failed to overwrite today's Drive backup (${res.status}).`);
    }
    overwritten = true;

    // Remove duplicate same-day files if any
    for (let i = 1; i < sameDayFiles.length; i += 1) {
      await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(sameDayFiles[i].id)}`,
        {
          method: 'DELETE',
          headers: getAuthHeaders(),
        }
      ).catch(() => undefined);
    }
  } else {
    const metadata = JSON.stringify({
      name: fileName,
      mimeType: 'application/json',
    });
    const boundary = `-------routeledger_${Date.now()}`;
    const body =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadata}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/json\r\n\r\n` +
      `${payload}\r\n` +
      `--${boundary}--`;

    const res = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
      {
        method: 'POST',
        headers: getAuthHeaders({
          'Content-Type': `multipart/related; boundary=${boundary}`,
        }),
        body,
      }
    );
    if (res.status === 401) {
      cachedAccessToken = null;
      throw new Error('Google Drive authorization expired. Please sign in again.');
    }
    if (!res.ok) {
      throw new Error(`Failed to upload Drive backup (${res.status}).`);
    }
  }

  // Rolling 3-day retention: keep the 3 newest backup files by date name
  const refreshed = await listDriveBackups();
  const sorted = [...refreshed].sort((a, b) => b.name.localeCompare(a.name));
  const toDelete = sorted.slice(BACKUP_RETENTION_DAYS);
  let deletedCount = 0;

  for (const oldFile of toDelete) {
    const delRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(oldFile.id)}`,
      {
        method: 'DELETE',
        headers: getAuthHeaders(),
      }
    ).catch(() => null);
    if (delRes && delRes.ok) {
      deletedCount += 1;
    }
  }

  const finalList = sorted.slice(0, BACKUP_RETENTION_DAYS);
  return {
    fileName,
    overwritten,
    deletedCount,
    backups: finalList,
  };
}

export async function downloadDriveBackup(fileId: string): Promise<AppDataSnapshot> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: getAuthHeaders(),
    }
  );
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('Google Drive authorization expired. Please sign in again.');
  }
  if (!res.ok) {
    throw new Error(`Failed to download Drive backup (${res.status}).`);
  }
  const parsed = (await res.json()) as AppDataSnapshot;
  if (!parsed || !Array.isArray(parsed.entries)) {
    throw new Error('Selected Drive file is not a valid RouteLedger backup.');
  }
  return parsed;
}

export async function deleteDriveBackup(fileId: string): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      headers: getAuthHeaders(),
    }
  );
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('Google Drive authorization expired. Please sign in again.');
  }
  if (!res.ok) {
    throw new Error(`Failed to delete Drive backup (${res.status}).`);
  }
}

export async function syncToAppsScriptUrl(
  url: string,
  snapshot: AppDataSnapshot
): Promise<void> {
  const trimmed = url.trim();
  if (!/^https:\/\/script\.google\.com\//.test(trimmed)) {
    throw new Error('Enter a valid https://script.google.com/... Web App URL.');
  }
  await fetch(trimmed, {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      source: 'RouteLedger',
      syncedAt: new Date().toISOString(),
      entries: snapshot.entries,
      rateRules: snapshot.rateRules,
      weeklyMeta: snapshot.weeklyMeta,
    }),
  });
}
