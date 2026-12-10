export type VerificationResultState = "valid" | "invalid";

export interface VerificationLogoItem {
  id: string;
  src: string;
  alt: string;
  modifierClassName: string;
}

export interface VerificationFieldPair {
  label: string;
  value: string;
}

export type VerificationTableRow = readonly [
  VerificationFieldPair,
  VerificationFieldPair,
];

export interface VerificationTableSectionData {
  id: string;
  title: string;
  rows: readonly VerificationTableRow[];
}

export interface VerificationNoticeContent {
  state: VerificationResultState;
  title: string;
  resultArabic: string;
  resultEnglish?: string;
  copyLines: readonly string[];
  logos: readonly VerificationLogoItem[];
  tables: readonly VerificationTableSectionData[];
}

export interface AdminNoticeFormData {
  state: VerificationResultState;
  documentTitle: string;
  resultText: string;
  resultSubtext: string;
  copyLinePrimary: string;
  copyLineSecondary: string;
  permitSectionTitle: string;
  permitNumber: string;
  permitType: string;
  startDate: string;
  endDate: string;
  workerSectionTitle: string;
  workerName: string;
  workerId: string;
  nationality: string;
  profession: string;
  gender: string;
  birthDate: string;
  facilitySectionTitle: string;
  facilityNumber: string;
  facilityName: string;
}

export interface DecodedNoticeTokenPreview {
  rawToken: string;
  isJwtFormat: boolean;
  isDefaultToken?: boolean;
  nid?: string;
  iat?: number;
  service?: string;
  id?: string;
  status?: string;
  startAt?: string;
  endAt?: string;
  overrides?: Partial<AdminNoticeFormData>;
}

export interface AdminRecentLinkItem {
  id: string;
  token: string;
  permitNumber: string;
  workerName: string;
  state: VerificationResultState;
  createdAtIso: string;
}

export interface DriveFolderConfig {
  folderId: string;
  folderName: string;
  folderUrl: string;
  ownerEmail: string;
  updatedAt: string;
}

export interface SyncedNoticeRecord {
  id: string;
  status: VerificationResultState;
  permitNumber: string;
  token: string;
  shareUrl: string;
  ownerEmail: string;
  form: AdminNoticeFormData;
  driveFileId?: string;
  driveFolderId?: string;
  driveFileUrl?: string;
  driveFileName?: string;
  driveAccountEmail?: string;
  syncedAt?: string;
  storageSource?: "both" | "firebase" | "drive" | "local";
  tursoSaved?: boolean;
  d1Saved?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type DriveAccountStatus = "active" | "full" | "needs_reauth" | "disabled";

export interface DriveStorageQuota {
  limitBytes: number;
  usageBytes: number;
  remainingBytes: number;
  isUnlimited: boolean;
}

export interface DriveAccountEntry {
  id: string;
  email: string;
  priority: number;
  folderId: string;
  folderName: string;
  folderUrl: string;
  storageLimitBytes: number;
  storageUsageBytes: number;
  status: DriveAccountStatus;
  isPrimary: boolean;
  ownerEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface CloudSyncStatus {
  phase: "idle" | "connecting" | "syncing" | "success" | "warning" | "error";
  message: string;
  actionUrl?: string;
  actionLabel?: string;
}

export interface NoticeEditTarget {
  cloudNoticeId?: string;
  driveFileId?: string;
  driveFolderId?: string;
  driveAccountEmail?: string;
  localItemId?: string;
  originalToken?: string;
  formData?: AdminNoticeFormData;
}
