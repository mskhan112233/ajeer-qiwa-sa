import {
  AUTHORIZED_ADMIN_EMAIL,
  CLOUDFLARE_D1_WORKER_URL,
} from "@/data/firebaseConfig";
import type {
  AdminNoticeFormData,
  SyncedNoticeRecord,
  VerificationResultState,
} from "@/types/verification";

export interface SyncNoticeToCloudflareD1Params {
  id: string;
  permitNumber: string;
  status: VerificationResultState;
  token: string;
  shareUrl: string;
  formData: AdminNoticeFormData;
  updatedAt?: string;
}

interface CloudflareD1NoticeRow {
  id?: unknown;
  permit_number?: unknown;
  status?: unknown;
  token?: unknown;
  share_url?: unknown;
  form_json?: unknown;
  form?: unknown;
  updated_at?: unknown;
}

interface CloudflareD1GetResponse {
  ok?: boolean;
  found?: boolean;
  notice?: CloudflareD1NoticeRow | null;
}

interface CloudflareD1ListResponse {
  ok?: boolean;
  items?: CloudflareD1NoticeRow[];
  hasMore?: boolean;
}

const REQUEST_TIMEOUT_MS = 7000;

function createTimeoutSignal(ms: number): AbortSignal | undefined {
  if (
    typeof AbortSignal !== "undefined" &&
    typeof AbortSignal.timeout === "function"
  ) {
    return AbortSignal.timeout(ms);
  }
  return undefined;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function normalizeD1FormData(
  rawFormJson: unknown,
  rawFormObj: unknown,
  fallbackStatus: VerificationResultState
): AdminNoticeFormData | null {
  let candidate: Record<string, unknown> | null = null;

  if (typeof rawFormJson === "string" && rawFormJson.trim()) {
    try {
      const parsed = JSON.parse(rawFormJson) as unknown;
      if (isPlainRecord(parsed)) {
        candidate = parsed;
      }
    } catch {
      candidate = null;
    }
  } else if (isPlainRecord(rawFormJson)) {
    candidate = rawFormJson;
  }

  if (!candidate && isPlainRecord(rawFormObj)) {
    candidate = rawFormObj;
  }

  if (!candidate) {
    return null;
  }

  const form: AdminNoticeFormData = {
    state:
      candidate.state === "invalid"
        ? "invalid"
        : candidate.state === "valid"
          ? "valid"
          : fallbackStatus,
    documentTitle: asString(candidate.documentTitle),
    resultText: asString(candidate.resultText),
    resultSubtext: asString(candidate.resultSubtext),
    copyLinePrimary: asString(candidate.copyLinePrimary),
    copyLineSecondary: asString(candidate.copyLineSecondary),
    permitSectionTitle: asString(candidate.permitSectionTitle),
    permitNumber: asString(candidate.permitNumber),
    permitType: asString(candidate.permitType),
    startDate: asString(candidate.startDate),
    endDate: asString(candidate.endDate),
    workerSectionTitle: asString(candidate.workerSectionTitle),
    workerName: asString(candidate.workerName),
    workerId: asString(candidate.workerId),
    nationality: asString(candidate.nationality),
    profession: asString(candidate.profession),
    gender: asString(candidate.gender),
    birthDate: asString(candidate.birthDate),
    facilitySectionTitle: asString(candidate.facilitySectionTitle),
    facilityNumber: asString(candidate.facilityNumber),
    facilityName: asString(candidate.facilityName),
  };

  const hasContent =
    Boolean(form.permitNumber.trim()) ||
    Boolean(form.workerName.trim()) ||
    Boolean(form.documentTitle.trim()) ||
    Boolean(form.resultText.trim()) ||
    Boolean(form.facilityName.trim());

  return hasContent ? form : null;
}

function rowToSyncedNoticeRecord(
  row: CloudflareD1NoticeRow | null | undefined,
  fallbackId = "",
  fallbackToken = ""
): SyncedNoticeRecord | null {
  if (!row || !isPlainRecord(row)) {
    return null;
  }

  const rowStatus: VerificationResultState =
    row.status === "invalid" ? "invalid" : "valid";
  const form = normalizeD1FormData(row.form_json, row.form, rowStatus);
  if (!form) {
    return null;
  }

  const id = asString(row.id).trim() || fallbackId;
  const token = asString(row.token).trim() || fallbackToken;
  if (!id && !token) {
    return null;
  }

  const updatedAt = asString(row.updated_at).trim() || new Date().toISOString();
  return {
    id,
    status: form.state,
    permitNumber:
      asString(row.permit_number).trim() || form.permitNumber || "-",
    token,
    shareUrl: asString(row.share_url).trim(),
    ownerEmail: AUTHORIZED_ADMIN_EMAIL,
    form,
    d1Saved: true,
    syncedAt: updatedAt,
    createdAt: updatedAt,
    updatedAt,
  };
}

function buildD1SyncBody(params: SyncNoticeToCloudflareD1Params) {
  const status: VerificationResultState =
    params.status === "invalid" || params.formData.state === "invalid"
      ? "invalid"
      : "valid";
  const permitNumber =
    (params.permitNumber || params.formData.permitNumber || "")
      .trim()
      .slice(0, 64) || "permit";
  const updatedAt = params.updatedAt?.trim() || new Date().toISOString();

  return {
    id: params.id.trim(),
    permit_number: permitNumber,
    status,
    token: params.token.trim(),
    share_url: params.shareUrl.trim(),
    form_json: JSON.stringify(params.formData),
    updated_at: updatedAt,
  };
}

/**
 * Returns the configured Cloudflare D1 Worker URL without trailing slash.
 */
export function getCloudflareD1Url(): string {
  return (
    process.env.NEXT_PUBLIC_CLOUDFLARE_D1_URL ?? CLOUDFLARE_D1_WORKER_URL
  )
    .trim()
    .replace(/\/+$/, "");
}

/**
 * Indicates whether a valid Cloudflare D1 Worker endpoint URL is configured.
 */
export function hasCloudflareD1Sync(): boolean {
  return /^https?:\/\/.+/.test(getCloudflareD1Url());
}

/**
 * Upserts a saved notice record into the Cloudflare D1 `notices` table via `POST /sync`.
 */
export async function syncNoticeToCloudflareD1(
  params: SyncNoticeToCloudflareD1Params
): Promise<boolean> {
  if (!hasCloudflareD1Sync()) {
    return false;
  }

  const payload = buildD1SyncBody(params);
  if (!payload.id || !payload.token) {
    return false;
  }

  try {
    const res = await fetch(`${getCloudflareD1Url()}/sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: createTimeoutSignal(REQUEST_TIMEOUT_MS),
    });

    if (!res.ok) {
      return false;
    }

    const json = (await res.json()) as { ok?: boolean };
    return Boolean(json?.ok);
  } catch {
    return false;
  }
}

/**
 * Upserts a batch of notice records into Cloudflare D1 via `POST /sync`.
 */
export async function syncBatchToCloudflareD1(
  records: readonly SyncedNoticeRecord[]
): Promise<number> {
  if (!hasCloudflareD1Sync() || records.length === 0) {
    return 0;
  }

  let totalSynced = 0;
  for (let i = 0; i < records.length; i += 40) {
    const chunk = records
      .slice(i, i + 40)
      .filter((rec) => Boolean(rec.id?.trim() && rec.token?.trim()))
      .map((rec) =>
        buildD1SyncBody({
          id: rec.id,
          permitNumber: rec.permitNumber,
          status: rec.status,
          token: rec.token,
          shareUrl: rec.shareUrl || `/notice-verification/${rec.token}`,
          formData: rec.form,
          updatedAt: rec.updatedAt || rec.syncedAt,
        })
      );

    if (chunk.length === 0) {
      continue;
    }

    try {
      const res = await fetch(`${getCloudflareD1Url()}/sync`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ records: chunk }),
        signal: createTimeoutSignal(REQUEST_TIMEOUT_MS),
      });

      if (!res.ok) {
        continue;
      }

      const json = (await res.json()) as {
        ok?: boolean;
        syncedCount?: number;
      };
      if (json?.ok && typeof json.syncedCount === "number") {
        totalSynced += json.syncedCount;
      }
    } catch {
      // Fail gracefully without surfacing errors when offline or temporarily unreachable.
    }
  }

  return totalSynced;
}

/**
 * Fetches a saved notice record by `id` or `token` from Cloudflare D1 via `GET /notice`.
 */
export async function fetchNoticeFromCloudflareD1(
  noticeId: string,
  token?: string
): Promise<SyncedNoticeRecord | null> {
  if (!hasCloudflareD1Sync()) {
    return null;
  }

  const cleanId = noticeId.trim();
  const cleanToken = token?.trim() || "";
  if (!cleanId && !cleanToken) {
    return null;
  }

  try {
    const qs = new URLSearchParams();
    if (cleanId) {
      qs.set("id", cleanId);
    }
    if (cleanToken) {
      qs.set("token", cleanToken);
    }

    const res = await fetch(`${getCloudflareD1Url()}/notice?${qs.toString()}`, {
      method: "GET",
      signal: createTimeoutSignal(REQUEST_TIMEOUT_MS),
    });

    if (!res.ok) {
      return null;
    }

    const json = (await res.json()) as CloudflareD1GetResponse;
    if (!json?.ok || !json.found) {
      return null;
    }

    return rowToSyncedNoticeRecord(json.notice, cleanId, cleanToken);
  } catch {
    return null;
  }
}

/**
 * Resolves the first matching notice from Cloudflare D1 across candidate notice IDs
 * and an optional fallback token on the primary lookup attempt.
 */
export async function fetchNoticeFromCloudflareD1Candidates(
  candidateIds: readonly string[],
  token?: string
): Promise<SyncedNoticeRecord | null> {
  if (!hasCloudflareD1Sync()) {
    return null;
  }

  for (let i = 0; i < candidateIds.length; i += 1) {
    const record = await fetchNoticeFromCloudflareD1(
      candidateIds[i],
      i === 0 ? token : undefined
    );
    if (record) {
      return record;
    }
  }

  if (candidateIds.length === 0 && token?.trim()) {
    return fetchNoticeFromCloudflareD1("", token);
  }

  return null;
}

/**
 * Lists one paginated slice of saved notices from Cloudflare D1 via `GET /notices`.
 */
export async function listCloudflareD1Page(
  offset = 0,
  pageSize = 25
): Promise<{ items: SyncedNoticeRecord[]; hasMore: boolean } | null> {
  if (!hasCloudflareD1Sync()) {
    return null;
  }

  try {
    const qs = new URLSearchParams({
      limit: String(Math.max(1, Math.min(100, Math.floor(pageSize) || 25))),
      offset: String(Math.max(0, Math.floor(offset) || 0)),
    });
    const res = await fetch(`${getCloudflareD1Url()}/notices?${qs.toString()}`, {
      method: "GET",
      signal: createTimeoutSignal(REQUEST_TIMEOUT_MS),
    });

    if (!res.ok) {
      return null;
    }

    const json = (await res.json()) as CloudflareD1ListResponse;
    if (!json?.ok || !Array.isArray(json.items)) {
      return null;
    }

    const items = json.items
      .map((row) => rowToSyncedNoticeRecord(row))
      .filter((item): item is SyncedNoticeRecord => item !== null);

    return {
      items,
      hasMore: Boolean(json.hasMore),
    };
  } catch {
    return null;
  }
}

/**
 * Deletes a notice record from Cloudflare D1 via `DELETE /notice?id=...`.
 */
export async function deleteNoticeFromCloudflareD1(
  noticeId: string
): Promise<boolean> {
  if (!hasCloudflareD1Sync()) {
    return false;
  }

  const cleanId = noticeId.trim();
  if (!cleanId) {
    return false;
  }

  try {
    const res = await fetch(
      `${getCloudflareD1Url()}/notice?id=${encodeURIComponent(cleanId)}`,
      {
        method: "DELETE",
        signal: createTimeoutSignal(REQUEST_TIMEOUT_MS),
      }
    );

    if (!res.ok) {
      return false;
    }

    const json = (await res.json()) as { ok?: boolean };
    return Boolean(json?.ok);
  } catch {
    return false;
  }
}
