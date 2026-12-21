export const backupLimit = 16 * 1024 * 1024;
export type BackupSelection = {name:string; size:number; uploaded_at:number};

export function validBackupSelection(row: BackupSelection) {
  if (typeof row?.name !== 'string' || !Number.isSafeInteger(row.size) || row.size < 128 || row.size > backupLimit
    || !Number.isSafeInteger(row.uploaded_at) || row.uploaded_at < 1 || row.uploaded_at > 8640000000000) return false;
  const match = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-[1-9]\d{0,5})?\.(sql(?:\.gz)?|dump|backup)$/u.exec(row.name);
  if (!match) return false;
  const stamp = match.slice(1,4).join('-') + 'T' + match.slice(4,7).join(':') + '.000Z';
  return Number.isFinite(Date.parse(stamp)) && new Date(stamp).toISOString() === stamp;
}

export function confirmBackup(row: BackupSelection) {
  return ['download-backup',row.name,row.size,row.uploaded_at].join(':');
}

export function confirmErase(row: BackupSelection) {
  return ['erase-backup',row.name,row.size,row.uploaded_at].join(':');
}
