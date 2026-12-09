import type * as Tables from "../drizzle/schema";

export const BACKUP_FORMAT = "devanomy-pkm" as const;
export const BACKUP_VERSION = 1 as const;
/** UTF-8 bytes, not JavaScript string length; below the server's 50 MB body cap. */
export const BACKUP_MAX_BYTES = 20 * 1024 * 1024;
export const MAX_BACKUP_BYTES = BACKUP_MAX_BYTES;
export const BACKUP_MAX_RECORDS = 25_000;
export const BACKUP_PAGE_SIZE = 500;
export const BACKUP_COLLECTIONS = [
  "taxonomyAreas",
  "taxonomyCategories",
  "notebookEntries",
  "lexiconEntries",
  "documents",
  "semanticLinks",
  "tags",
  "entryTags",
  "importHistory",
  "exportHistory",
  "goals",
  "projects",
  "tasks",
  "ideas",
  "books",
  "commonplaceBoards",
  "commonplaceColumns",
  "commonplaceEntries",
  "workspaceFeatureFlags",
  "dashboardLayoutPreferences",
] as const;
export type BackupCollection = (typeof BACKUP_COLLECTIONS)[number];
type ArchivedRow<T> = {
  [K in keyof T as K extends "userId" ? never : K]: T[K] extends Date
    ? string
    : T[K] extends Date | null
      ? string | null
      : T[K];
};
export type BackupCollections = {
  [K in BackupCollection]: ArchivedRow<(typeof Tables)[K]["$inferSelect"]>[];
};
export interface BackupArchive {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  collections: BackupCollections;
}
export type BackupCounts = Record<BackupCollection, number>;
export interface BackupPreview {
  counts: BackupCounts;
  totalRecords: number;
  warnings: string[];
  /** SHA-256 of the exact UTF-8 JSON payload; whitespace changes invalidate it. */
  checksum: string;
}
export interface BackupRestoreInput {
  json: string;
  checksum: string;
  confirmed: true;
}
export interface BackupRestoreResult {
  restoredRecords: number;
  /** Counts actually inserted, after preference/flag skips. */
  counts: BackupCounts;
  warnings: string[];
}
export const BACKUP_COPY_WARNING =
  "Restore creates new copies and never replaces existing records. Restoring the same file again creates more copies; it is not idempotent.";
export const BACKUP_ATTACHMENT_WARNING =
  "External attachment links and opaque metadata are preserved. External files are not downloaded or included; browser-local preferences are not backed up.";
