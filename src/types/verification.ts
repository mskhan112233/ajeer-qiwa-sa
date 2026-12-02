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

export interface DecodedNoticeTokenPreview {
  rawToken: string;
  isJwtFormat: boolean;
  service?: string;
  id?: string;
  status?: string;
  startAt?: string;
  endAt?: string;
}
