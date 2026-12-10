"use client";

import { useEffect, useState } from "react";
import { DEFAULT_VERIFICATION_TOKEN } from "@/data/verificationData";
import type {
  AdminNoticeFormData,
  DecodedNoticeTokenPreview,
  VerificationNoticeContent,
} from "@/types/verification";
import {
  buildFirestoreNoticeId,
  fetchSingleNoticeBatchFromFirestoreRest,
  fetchSingleNoticeByTokenFromFirestoreRest,
} from "@/utils/firestoreRest";
import {
  fetchNoticeFromTursoViaAppsScript,
  fetchNoticeViaAppsScript,
  hasAppsScriptDriveBridge,
} from "@/utils/appsScriptDriveSync";
import {
  fetchNoticeFromCloudflareD1Candidates,
  hasCloudflareD1Sync,
} from "@/utils/cloudflareD1Sync";
import { parseNoticeToken } from "@/utils/noticeToken";
import {
  buildVerificationContentFromForm,
  buildVerificationContentFromToken,
} from "@/utils/verificationBuilder";

interface LiveFormOverride {
  token: string;
  form: AdminNoticeFormData;
}

/**
 * Resolves notice verification presentation data for the given token.
 * Renders synchronously from the URL token on initial paint, then races
 * Firebase Firestore and authenticated Google Drive fastest-first to apply
 * any saved edits seamlessly with automatic failover and zero UI errors.
 */
export function useNoticeVerification(token?: string): {
  content: VerificationNoticeContent;
  tokenPreview: DecodedNoticeTokenPreview;
} {
  const effectiveToken = token?.trim() || DEFAULT_VERIFICATION_TOKEN;
  const tokenPreview = parseNoticeToken(effectiveToken);
  const shouldRaceCloudProviders =
    !tokenPreview.isDefaultToken && Boolean(tokenPreview.isJwtFormat);
  const fallbackContent = buildVerificationContentFromToken(
    tokenPreview,
    shouldRaceCloudProviders && !tokenPreview.overrides
  );
  const [liveFormOverride, setLiveFormOverride] =
    useState<LiveFormOverride | null>(null);

  const permitHint =
    tokenPreview.id?.trim() ||
    tokenPreview.overrides?.permitNumber?.trim() ||
    "permit";
  const targetNoticeId =
    tokenPreview.nid || buildFirestoreNoticeId(effectiveToken, permitHint);

  useEffect(() => {
    if (!shouldRaceCloudProviders) {
      return;
    }

    let cancelled = false;
    let hasRemoteResult = false;
    let latestRemoteTimestamp = "";
    let driveFallbackTimer: number | null = null;

    const clearDriveFallbackTimer = () => {
      if (driveFallbackTimer !== null && typeof window !== "undefined") {
        window.clearTimeout(driveFallbackTimer);
        driveFallbackTimer = null;
      }
    };

    const applyRemoteForm = (
      form: AdminNoticeFormData | null | undefined,
      recordTimestamp = ""
    ) => {
      if (cancelled || !form) {
        return;
      }

      if (
        hasRemoteResult &&
        (!recordTimestamp ||
          !latestRemoteTimestamp ||
          recordTimestamp <= latestRemoteTimestamp)
      ) {
        return;
      }

      hasRemoteResult = true;
      clearDriveFallbackTimer();
      if (recordTimestamp > latestRemoteTimestamp) {
        latestRemoteTimestamp = recordTimestamp;
      }
      setLiveFormOverride({ token: effectiveToken, form });
    };

    const candidateIds = [targetNoticeId];
    if (!tokenPreview.nid && tokenPreview.id?.trim()) {
      const stripped = tokenPreview.id.trim();
      for (const fallbackHint of [`TQ${stripped}`, "permit"]) {
        const altId = buildFirestoreNoticeId(effectiveToken, fallbackHint);
        if (altId.length >= 16 && !candidateIds.includes(altId)) {
          candidateIds.push(altId);
        }
      }
    }

    if (hasCloudflareD1Sync()) {
      void (async () => {
        const d1Record = await fetchNoticeFromCloudflareD1Candidates(
          candidateIds,
          effectiveToken
        );
        if (d1Record?.form) {
          applyRemoteForm(
            d1Record.form,
            d1Record.updatedAt || d1Record.syncedAt || ""
          );
        }
      })().catch(() => undefined);
    }

    void (async () => {
      const restByIds =
        await fetchSingleNoticeBatchFromFirestoreRest(candidateIds);
      if (restByIds?.form) {
        applyRemoteForm(
          restByIds.form,
          restByIds.updatedAt || restByIds.syncedAt || ""
        );
        return;
      }

      const restByToken =
        await fetchSingleNoticeByTokenFromFirestoreRest(effectiveToken);
      if (restByToken?.form) {
        applyRemoteForm(
          restByToken.form,
          restByToken.updatedAt || restByToken.syncedAt || ""
        );
        return;
      }

      const {
        fetchSingleNoticeByIdFromFirestore,
        fetchSingleNoticeByTokenFromFirestore,
      } = await import("@/utils/firestoreNotices");

      for (const candidateId of candidateIds) {
        const record = await fetchSingleNoticeByIdFromFirestore(candidateId);
        if (record?.form) {
          applyRemoteForm(
            record.form,
            record.updatedAt || record.syncedAt || ""
          );
          return;
        }
      }
      const byToken =
        await fetchSingleNoticeByTokenFromFirestore(effectiveToken);
      if (byToken?.form) {
        applyRemoteForm(
          byToken.form,
          byToken.updatedAt || byToken.syncedAt || ""
        );
      }
    })().catch(() => undefined);

    if (hasAppsScriptDriveBridge()) {
      void (async () => {
        const tursoRecord = await fetchNoticeFromTursoViaAppsScript(
          targetNoticeId,
          effectiveToken
        );
        if (tursoRecord?.noticeData) {
          applyRemoteForm(
            tursoRecord.noticeData,
            tursoRecord.updatedAt || tursoRecord.syncedAt || ""
          );
        }
      })().catch(() => undefined);

      if (targetNoticeId.length >= 16 && typeof window !== "undefined") {
        driveFallbackTimer = window.setTimeout(() => {
          if (cancelled || hasRemoteResult) {
            return;
          }
          void (async () => {
            for (const candidateId of candidateIds) {
              const backup = await fetchNoticeViaAppsScript(candidateId);
              if (backup?.noticeData) {
                applyRemoteForm(
                  backup.noticeData,
                  backup.updatedAt || backup.syncedAt || ""
                );
                return;
              }
            }
          })().catch(() => undefined);
        }, 650);
      }
    }

    void (async () => {
      const { listActiveDriveSessionEntries } = await import("@/utils/firebase");
      const activeSessions = listActiveDriveSessionEntries();
      if (activeSessions.length === 0) {
        return;
      }
      const [{ loadCachedDriveAccounts }, { ensureDriveProjectFolder, findNoticeBackupByNoticeIdInDrive }] =
        await Promise.all([
          import("@/utils/cloudCache"),
          import("@/utils/googleDriveSync"),
        ]);
      const cachedAccounts = loadCachedDriveAccounts();
      for (const session of activeSessions) {
        void (async () => {
          const cachedAccount = cachedAccounts.find(
            (acc) => acc.email.toLowerCase() === session.email.toLowerCase()
          );
          const folderId = cachedAccount?.folderId
            ? cachedAccount.folderId
            : (
                await ensureDriveProjectFolder(
                  session.accessToken,
                  undefined,
                  session.email
                )
              ).folderId;

          for (const candidateId of candidateIds) {
            const backup = await findNoticeBackupByNoticeIdInDrive(
              session.accessToken,
              folderId,
              candidateId
            );
            if (backup?.noticeData) {
              applyRemoteForm(backup.noticeData, backup.syncedAt || "");
              return;
            }
          }
        })().catch(() => undefined);
      }
    })().catch(() => undefined);

    return () => {
      cancelled = true;
      clearDriveFallbackTimer();
    };
  }, [
    effectiveToken,
    shouldRaceCloudProviders,
    targetNoticeId,
    tokenPreview.id,
    tokenPreview.nid,
  ]);

  const content =
    liveFormOverride && liveFormOverride.token === effectiveToken
      ? buildVerificationContentFromForm(liveFormOverride.form)
      : fallbackContent;

  return {
    content,
    tokenPreview,
  };
}
