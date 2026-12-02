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
