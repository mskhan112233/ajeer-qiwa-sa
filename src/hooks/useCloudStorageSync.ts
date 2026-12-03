"use client";

import { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  AUTHORIZED_ADMIN_EMAIL,
  GOOGLE_DRIVE_API_ENABLE_URL,
  GOOGLE_DRIVE_FOLDER_NAME,
  GOOGLE_OAUTH_AUDIENCE_URL,
} from "@/data/firebaseConfig";
import type {
  AdminNoticeFormData,
  CloudSyncStatus,
  DriveAccountEntry,
  DriveFolderConfig,
  NoticeEditTarget,
  SyncedNoticeRecord,
} from "@/types/verification";
import {
  clearDriveTokenSession,
  connectBackupDriveAccountPopup,
  getFirebaseAuth,
  isAuthorizedAdminEmail,
  loadDriveTokenSession,
  signInAuthorizedAdminWithDrive,
  signOutAdmin,
} from "@/utils/firebase";
import {
  buildDriveAccountId,
  buildFirestoreNoticeId,
  deleteDriveAccountFromFirestore,
  deleteNoticeFromFirestore,
  fetchDriveAccountsFromFirestore,
  fetchNoticesFromFirestore,
  loadDriveFolderSettings,
  saveDriveAccountToFirestore,
  saveDriveFolderSettings,
  saveNoticeToFirestore,
} from "@/utils/firestoreNotices";
import {
  deleteNoticeInGoogleDrive,
  downloadDriveNoticeBackup,
  DriveApiError,
  ensureDriveProjectFolder,
  fetchDriveStorageQuota,
  isDriveQuotaExhausted,
  listDriveNoticeBackups,
  upsertNoticeInGoogleDrive,
} from "@/utils/googleDriveSync";

function toFriendlyErrorStatus(error: unknown): CloudSyncStatus {
  if (error instanceof DriveApiError) {
    return {
      phase: "error",
      message: error.message,
      actionUrl: error.enableApiUrl,
      actionLabel:
        error.reason === "accessNotConfigured"
          ? "تفعيل Google Drive API"
          : undefined,
    };
  }

  if (error && typeof error === "object" && "code" in error) {
    const code = String((error as { code?: unknown }).code ?? "");
    if (code === "auth/popup-closed-by-user") {
      return {
        phase: "warning",
        message: "تم إغلاق نافذة تسجيل الدخول قبل إكمال الربط.",
      };
    }
    if (code === "auth/popup-blocked") {
      return {
        phase: "error",
        message:
          "المتصفح منع نافذة تسجيل الدخول المنبثقة. يرجى السماح بالنوافذ المنبثقة والمحاولة مرة أخرى.",
      };
    }
    if (code === "auth/unauthorized-domain") {
      return {
        phase: "error",
        message:
          "هذا النطاق غير مضاف في Authorized domains داخل Firebase Authentication.",
      };
    }
  }

  const rawMessage =
    error instanceof Error && error.message
      ? error.message
      : "حدث خطأ غير متوقع أثناء المزامنة السحابية.";

  const needsTestUserHelp =
    rawMessage.toLowerCase().includes("access_denied") ||
    rawMessage.toLowerCase().includes("testing");

  return {
    phase: "error",
    message: rawMessage,
    actionUrl: needsTestUserHelp ? GOOGLE_OAUTH_AUDIENCE_URL : undefined,
    actionLabel: needsTestUserHelp
      ? "إضافة البريد إلى Test Users"
      : undefined,
  };
}

function estimatePayloadBytes(
  formData: AdminNoticeFormData,
  token: string
): number {
  try {
    return new Blob([JSON.stringify(formData), token]).size + 512;
  } catch {
    return JSON.stringify(formData).length * 2 + token.length + 512;
  }
}

/**
 * Manages primary Firebase administrator auth (`ajeerqiwaksa9102@gmail.com`),
 * multi-account Google Drive pool (`driveAccounts`), live storage quota checks,
 * automatic quota failover across Gmail accounts, and Cloud Firestore notice sync.
 */
export function useCloudStorageSync() {
  const [adminUser, setAdminUser] = useState<User | null>(null);
  const [driveAccounts, setDriveAccounts] = useState<DriveAccountEntry[]>([]);
  const [driveFolder, setDriveFolder] = useState<DriveFolderConfig | null>(null);
  const [cloudNotices, setCloudNotices] = useState<SyncedNoticeRecord[]>([]);
  const [isAuthReady, setIsAuthReady] = useState<boolean>(false);
  const [isLoadingNotices, setIsLoadingNotices] = useState<boolean>(false);
  const [sessionTokensVersion, setSessionTokensVersion] = useState<number>(0);
  const [status, setStatus] = useState<CloudSyncStatus>({
    phase: "idle",
    message: "",
  });

  const hasLiveSessionForEmail = useCallback(
    (email: string): boolean => {
      void sessionTokensVersion;
      return Boolean(loadDriveTokenSession(email));
    },
    [sessionTokensVersion]
  );

  const registerOrUpdateDriveAccount = useCallback(
    async (params: {
      email: string;
      accessToken: string;
      existingAccounts: readonly DriveAccountEntry[];
      forcePriority?: number;
      isPrimary?: boolean;
    }): Promise<DriveAccountEntry> => {
      const normalizedEmail = params.email.trim().toLowerCase();
      const accountId = buildDriveAccountId(normalizedEmail);
      const existing = params.existingAccounts.find(
        (acc) => acc.id === accountId || acc.email.toLowerCase() === normalizedEmail
      );

      const maxPriority = params.existingAccounts.reduce(
        (max, acc) => Math.max(max, acc.priority),
        -1
      );
      const assignedPriority =
        params.forcePriority ?? existing?.priority ?? maxPriority + 1;

      const [quota, folder] = await Promise.all([
        fetchDriveStorageQuota(params.accessToken),
        ensureDriveProjectFolder(
          params.accessToken,
          existing?.folderId,
          normalizedEmail
        ),
      ]);

      const nextStatus =
        existing?.status === "disabled"
          ? "disabled"
          : isDriveQuotaExhausted(quota)
            ? "full"
            : "active";

      const savedAccount = await saveDriveAccountToFirestore({
        id: accountId,
        email: normalizedEmail,
        priority: assignedPriority,
        folderId: folder.folderId,
        folderName: folder.folderName,
        folderUrl: folder.folderUrl,
        storageLimitBytes: quota.limitBytes,
        storageUsageBytes: quota.usageBytes,
        status: nextStatus,
        isPrimary:
          params.isPrimary ??
          (existing?.isPrimary ??
            isAuthorizedAdminEmail(normalizedEmail)),
        ownerEmail: AUTHORIZED_ADMIN_EMAIL,
        createdAt: existing?.createdAt,
      });

      if (savedAccount.isPrimary || params.existingAccounts.length === 0) {
        const primaryFolder: DriveFolderConfig = {
          folderId: folder.folderId,
          folderName: folder.folderName,
          folderUrl: folder.folderUrl,
          ownerEmail: AUTHORIZED_ADMIN_EMAIL,
          updatedAt: new Date().toISOString(),
        };
        setDriveFolder(primaryFolder);
        await saveDriveFolderSettings(primaryFolder);
      }

      setSessionTokensVersion((v) => v + 1);
      return savedAccount;
    },
    []
  );

  const refreshCloudState = useCallback(
    async (user: User) => {
      try {
        const [savedFolder, accounts, notices] = await Promise.all([
          loadDriveFolderSettings(),
          fetchDriveAccountsFromFirestore(),
          fetchNoticesFromFirestore(25),
        ]);
        setCloudNotices(notices);

        if (savedFolder) {
          setDriveFolder(savedFolder);
        }

        let currentAccounts = accounts;
        const primaryToken = loadDriveTokenSession(
          user.email ?? AUTHORIZED_ADMIN_EMAIL
        );

        // Migrate seamlessly if user connected before `driveAccounts` collection existed.
        if (currentAccounts.length === 0 && primaryToken) {
          const seeded = await registerOrUpdateDriveAccount({
            email: user.email ?? AUTHORIZED_ADMIN_EMAIL,
            accessToken: primaryToken,
            existingAccounts: [],
            forcePriority: 0,
            isPrimary: true,
          });
          currentAccounts = [seeded];
        } else {
          // Refresh live quota cleanly for any accounts with active OAuth tokens.
          const refreshed: DriveAccountEntry[] = [];
          for (const account of currentAccounts) {
            const cachedToken = loadDriveTokenSession(account.email);
            if (!cachedToken) {
              refreshed.push(account);
              continue;
            }
            try {
              const updated = await registerOrUpdateDriveAccount({
                email: account.email,
                accessToken: cachedToken,
                existingAccounts: currentAccounts,
                forcePriority: account.priority,
                isPrimary: account.isPrimary,
              });
              refreshed.push(updated);
            } catch (accErr) {
              if (accErr instanceof DriveApiError && accErr.status === 401) {
                clearDriveTokenSession(account.email);
                setSessionTokensVersion((v) => v + 1);
              }
              refreshed.push(account);
            }
          }
          currentAccounts = refreshed;
        }

        currentAccounts.sort((a, b) => a.priority - b.priority);
        setDriveAccounts(currentAccounts);
      } catch (error) {
        setStatus(toFriendlyErrorStatus(error));
      }
    },
    [registerOrUpdateDriveAccount]
  );

  useEffect(() => {
    const auth = getFirebaseAuth();
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (
        !nextUser ||
        !nextUser.emailVerified ||
        !isAuthorizedAdminEmail(nextUser.email)
      ) {
        if (nextUser) {
          await signOutAdmin().catch(() => undefined);
          setStatus({
            phase: "error",
            message: `الحساب الرئيسي المصرّح له لقاعدة Firebase هو ${AUTHORIZED_ADMIN_EMAIL}.`,
          });
        }
        setAdminUser(null);
        setDriveAccounts([]);
        setDriveFolder(null);
        setCloudNotices([]);
        setIsAuthReady(true);
        return;
      }

      setAdminUser(nextUser);
      setIsAuthReady(true);
      await refreshCloudState(nextUser);
    });

    return () => unsubscribe();
  }, [refreshCloudState]);

  const connectGoogleDrive = useCallback(async () => {
    setStatus({
      phase: "connecting",
      message: `جاري فتح تسجيل الدخول لحساب ${AUTHORIZED_ADMIN_EMAIL}...`,
    });

    try {
      const { user, accessToken } = await signInAuthorizedAdminWithDrive();
      setAdminUser(user);

      const [existingAccounts, notices] = await Promise.all([
        fetchDriveAccountsFromFirestore(),
        fetchNoticesFromFirestore(25),
      ]);
      setCloudNotices(notices);

      const primaryEntry = await registerOrUpdateDriveAccount({
        email: user.email ?? AUTHORIZED_ADMIN_EMAIL,
        accessToken,
        existingAccounts,
        forcePriority: 0,
        isPrimary: true,
      });

      const merged = [
        primaryEntry,
        ...existingAccounts.filter((item) => item.id !== primaryEntry.id),
      ].sort((a, b) => a.priority - b.priority);
      setDriveAccounts(merged);

      setStatus({
        phase: "success",
        message:
          primaryEntry.status === "full"
            ? `تم ربط ${primaryEntry.email} مع Firebase، ولكن مساحة Drive ممتلئة. أضف حساب Gmail احتياطياً للمتابعة.`
            : `تم ربط ${primaryEntry.email} مع مجلد Google Drive «${primaryEntry.folderName}» و Cloud Firestore بنجاح.`,
      });

      return { user, accessToken, account: primaryEntry };
    } catch (error) {
      if (
        error instanceof DriveApiError &&
        error.reason === "accessNotConfigured"
      ) {
        const notices = await fetchNoticesFromFirestore(25).catch(() => []);
        setCloudNotices(notices);
      }
      setStatus(toFriendlyErrorStatus(error));
      return null;
    }
  }, [registerOrUpdateDriveAccount]);

  const addBackupDriveAccount = useCallback(
    async (emailHint?: string) => {
      if (!adminUser) {
        return connectGoogleDrive();
      }

      setStatus({
        phase: "connecting",
        message: emailHint?.trim()
          ? `جاري ربط حساب Google Drive (${emailHint.trim()})...`
          : "جاري فتح نافذة اختيار بريد Google Drive إضافي...",
      });

      try {
        const { email, accessToken } =
          await connectBackupDriveAccountPopup(emailHint);

        const existingAccounts = await fetchDriveAccountsFromFirestore();
        const savedEntry = await registerOrUpdateDriveAccount({
          email,
          accessToken,
          existingAccounts,
        });

        const merged = [
          savedEntry,
          ...existingAccounts.filter((item) => item.id !== savedEntry.id),
        ].sort((a, b) => a.priority - b.priority);
        setDriveAccounts(merged);

        setStatus({
          phase:
            savedEntry.status === "full" ? "warning" : "success",
          message:
            savedEntry.status === "full"
              ? `تمت إضافة (${savedEntry.email})، لكن مساحة هذا الحساب ممتلئة أيضاً!`
              : `تمت إضافة وتفعيل حساب Google Drive (${savedEntry.email}) مع مجلد «${savedEntry.folderName}» بنجاح.`,
        });

        return savedEntry;
      } catch (error) {
        setStatus(toFriendlyErrorStatus(error));
        return null;
      }
    },
    [adminUser, connectGoogleDrive, registerOrUpdateDriveAccount]
  );

  const refreshAccountQuota = useCallback(
    async (account: DriveAccountEntry) => {
      const existingToken = loadDriveTokenSession(account.email);
      if (!existingToken) {
        await addBackupDriveAccount(account.email);
        return;
      }

      setStatus({
        phase: "connecting",
        message: `جاري تحديث مساحة Google Drive للحساب ${account.email}...`,
      });

      try {
        const updated = await registerOrUpdateDriveAccount({
          email: account.email,
          accessToken: existingToken,
          existingAccounts: driveAccounts,
          forcePriority: account.priority,
          isPrimary: account.isPrimary,
        });

        setDriveAccounts((prev) =>
          prev
            .map((item) => (item.id === updated.id ? updated : item))
            .sort((a, b) => a.priority - b.priority)
        );

        setStatus({
          phase: updated.status === "full" ? "warning" : "success",
          message:
            updated.status === "full"
              ? `مساحة (${updated.email}) ممتلئة؛ سيُستخدم الحساب التالي تلقائياً.`
              : `تم تحديث حالة المساحة للحساب (${updated.email}) بنجاح.`,
        });
      } catch (error) {
        if (error instanceof DriveApiError && error.status === 401) {
          clearDriveTokenSession(account.email);
          setSessionTokensVersion((v) => v + 1);
          await addBackupDriveAccount(account.email);
          return;
        }
        setStatus(toFriendlyErrorStatus(error));
      }
    },
    [addBackupDriveAccount, driveAccounts, registerOrUpdateDriveAccount]
  );

  const makeAccountPriorityFirst = useCallback(
    async (targetId: string) => {
      const ordered = [
        ...driveAccounts.filter((item) => item.id === targetId),
        ...driveAccounts
          .filter((item) => item.id !== targetId)
          .sort((a, b) => a.priority - b.priority),
      ];

      try {
        const savedList: DriveAccountEntry[] = [];
        for (let idx = 0; idx < ordered.length; idx += 1) {
          const item = ordered[idx];
          const saved = await saveDriveAccountToFirestore({
            ...item,
            priority: idx,
            status: item.status === "disabled" && item.id === targetId ? "active" : item.status,
          });
          savedList.push(saved);
        }
        setDriveAccounts(savedList);
        const top = savedList[0];
        if (top && top.folderId) {
          const topFolder: DriveFolderConfig = {
            folderId: top.folderId,
            folderName: top.folderName,
            folderUrl: top.folderUrl,
            ownerEmail: AUTHORIZED_ADMIN_EMAIL,
            updatedAt: new Date().toISOString(),
          };
          setDriveFolder(topFolder);
          await saveDriveFolderSettings(topFolder);
        }
        setStatus({
          phase: "success",
          message: top
            ? `تم تعيين (${top.email}) كالحساب النشط رقم 1 للحفظ.`
            : "تم تحديث أولوية الحسابات.",
        });
      } catch (error) {
        setStatus(toFriendlyErrorStatus(error));
      }
    },
    [driveAccounts]
  );

  const removeBackupDriveAccount = useCallback(
    async (account: DriveAccountEntry) => {
      try {
        await deleteDriveAccountFromFirestore(account.id);
        clearDriveTokenSession(account.email);
        setSessionTokensVersion((v) => v + 1);
        setDriveAccounts((prev) =>
          prev.filter((item) => item.id !== account.id)
        );
        setStatus({
          phase: "success",
          message: `تمت إزالة حساب (${account.email}) من قائمة المزامنة.`,
        });
      } catch (error) {
        setStatus(toFriendlyErrorStatus(error));
      }
    },
    []
  );

  const disconnectAdmin = useCallback(async () => {
    await signOutAdmin();
    setAdminUser(null);
    setDriveAccounts([]);
    setDriveFolder(null);
    setCloudNotices([]);
    setSessionTokensVersion((v) => v + 1);
    setStatus({
      phase: "idle",
      message: "",
    });
  }, []);

  const syncNoticeToCloud = useCallback(
    async (params: {
      formData: AdminNoticeFormData;
      token: string;
      shareUrl: string;
      existingTarget?: NoticeEditTarget | null;
      requireInteractiveAuth?: boolean;
    }): Promise<SyncedNoticeRecord | null> => {
      let currentUser = adminUser;
      let candidateAccounts = [...driveAccounts].sort(
        (a, b) => a.priority - b.priority
      );

      if (!currentUser) {
        if (!params.requireInteractiveAuth) {
          return null;
        }
        const connected = await connectGoogleDrive();
        if (!connected) {
          return null;
        }
        currentUser = connected.user;
        candidateAccounts = await fetchDriveAccountsFromFirestore();
      }

      if (candidateAccounts.length === 0 && params.requireInteractiveAuth) {
        const connected = await connectGoogleDrive();
        if (connected) {
          candidateAccounts = await fetchDriveAccountsFromFirestore();
        }
      }

      setStatus({
        phase: "syncing",
        message: "جاري فحص السعة والحفظ في Google Drive و Firebase...",
      });

      try {
        const permitNumber = params.formData.permitNumber.trim() || "permit";
        const matchedByToken = cloudNotices.find(
          (item) =>
            item.token === params.token ||
            (params.existingTarget?.originalToken &&
              item.token === params.existingTarget.originalToken)
        );
        const noticeId =
          params.existingTarget?.cloudNoticeId ||
          matchedByToken?.id ||
          buildFirestoreNoticeId(params.token, permitNumber);
        const existingRecord =
          cloudNotices.find((item) => item.id === noticeId) ?? matchedByToken;
        const estimatedBytes = estimatePayloadBytes(
          params.formData,
          params.token
        );

        const failoverFromEmails: string[] = [];
        const skippedReauthEmails: string[] = [];
        let driveUpload: {
          fileId: string;
          fileName: string;
          fileUrl: string;
          folderId: string;
          syncedAt: string;
        } | null = null;
        let uploadedAccountEmail = "";
        let lastDriveError: unknown = null;

        const preferredAccountEmail = (
          params.existingTarget?.driveAccountEmail ||
          existingRecord?.driveAccountEmail ||
          ""
        ).toLowerCase();

        const eligibleAccounts = candidateAccounts
          .filter((acc) => acc.status !== "disabled" && acc.status !== "full")
          .sort((a, b) => {
            if (preferredAccountEmail) {
              if (a.email.toLowerCase() === preferredAccountEmail) return -1;
              if (b.email.toLowerCase() === preferredAccountEmail) return 1;
            }
            return a.priority - b.priority;
          });

        const updatedAccountsMap = new Map<string, DriveAccountEntry>(
          candidateAccounts.map((acc) => [acc.id, acc])
        );

        for (const candidate of eligibleAccounts) {
          const accToken = loadDriveTokenSession(candidate.email);
          if (!accToken) {
            skippedReauthEmails.push(candidate.email);
            continue;
          }

          try {
            const quota = await fetchDriveStorageQuota(accToken);
            if (isDriveQuotaExhausted(quota, estimatedBytes)) {
              const markedFull = await saveDriveAccountToFirestore({
                ...candidate,
                storageLimitBytes: quota.limitBytes,
                storageUsageBytes: quota.usageBytes,
                status: "full",
              });
              updatedAccountsMap.set(markedFull.id, markedFull);
              failoverFromEmails.push(candidate.email);
              continue;
            }

            const folder = await ensureDriveProjectFolder(
              accToken,
              candidate.folderId,
              candidate.email
            );

            const targetDriveFileId =
              params.existingTarget?.driveFileId || existingRecord?.driveFileId;
            const targetDriveAccount =
              params.existingTarget?.driveAccountEmail ||
              existingRecord?.driveAccountEmail;

            const canReuseFileId =
              targetDriveFileId &&
              (!targetDriveAccount ||
                targetDriveAccount.toLowerCase() ===
                  candidate.email.toLowerCase())
                ? targetDriveFileId
                : undefined;

            const result = await upsertNoticeInGoogleDrive({
              accessToken: accToken,
              folderId: folder.folderId,
              accountEmail: candidate.email,
              formData: params.formData,
              token: params.token,
              shareUrl: params.shareUrl,
              existingFileId: canReuseFileId,
            });

            const refreshedAccount = await saveDriveAccountToFirestore({
              ...candidate,
              folderId: folder.folderId,
              folderName: folder.folderName || GOOGLE_DRIVE_FOLDER_NAME,
              folderUrl: folder.folderUrl,
              storageLimitBytes: quota.limitBytes,
              storageUsageBytes: quota.usageBytes + estimatedBytes,
              status: "active",
            });
            updatedAccountsMap.set(refreshedAccount.id, refreshedAccount);

            const activeFolder: DriveFolderConfig = {
              folderId: folder.folderId,
              folderName: folder.folderName,
              folderUrl: folder.folderUrl,
              ownerEmail: AUTHORIZED_ADMIN_EMAIL,
              updatedAt: new Date().toISOString(),
            };
            setDriveFolder(activeFolder);
            await saveDriveFolderSettings(activeFolder);

            driveUpload = result;
            uploadedAccountEmail = candidate.email;
            break;
          } catch (accErr) {
            lastDriveError = accErr;

            if (accErr instanceof DriveApiError) {
              if (accErr.reason === "storageQuotaExceeded") {
                const markedFull = await saveDriveAccountToFirestore({
                  ...candidate,
                  status: "full",
                });
                updatedAccountsMap.set(markedFull.id, markedFull);
                failoverFromEmails.push(candidate.email);
                continue;
              }
              if (accErr.status === 401) {
                clearDriveTokenSession(candidate.email);
                setSessionTokensVersion((v) => v + 1);
                skippedReauthEmails.push(candidate.email);
                continue;
              }
            }
            break;
          }
        }

        const nextAccountsList = Array.from(updatedAccountsMap.values()).sort(
          (a, b) => a.priority - b.priority
        );
        setDriveAccounts(nextAccountsList);

        const savedRecord = await saveNoticeToFirestore({
          existingNoticeId: noticeId,
          formData: params.formData,
          token: params.token,
          shareUrl: params.shareUrl,
          driveFileId: driveUpload?.fileId,
          driveFolderId: driveUpload?.folderId,
          driveFileUrl: driveUpload?.fileUrl,
          driveFileName: driveUpload?.fileName,
          driveAccountEmail: uploadedAccountEmail || undefined,
          syncedAt: driveUpload?.syncedAt,
        });

        setCloudNotices((prev) => {
          const filtered = prev.filter((item) => item.id !== savedRecord.id);
          return [savedRecord, ...filtered].slice(0, 50);
        });

        if (driveUpload) {
          const baseSuccess =
            failoverFromEmails.length > 0
              ? `امتلأت سعة (${failoverFromEmails.join("، ")}) — تم التحويل تلقائياً وحفظ التصريح (${savedRecord.permitNumber}) في Google Drive (${uploadedAccountEmail}) و Firebase!`
              : `تم حفظ التصريح (${savedRecord.permitNumber}) في Google Drive (${uploadedAccountEmail}) و Firebase بنجاح.`;

          setStatus({
            phase: "success",
            message: baseSuccess,
            actionUrl: driveUpload.fileUrl,
            actionLabel: "فتح الملف في Drive",
          });
        } else if (
          lastDriveError instanceof DriveApiError &&
          lastDriveError.reason === "accessNotConfigured"
        ) {
          setStatus({
            phase: "warning",
            message:
              "تم الحفظ في Firebase بنجاح، ولكن يجب تفعيل Google Drive API لحفظ النسخة في Drive.",
            actionUrl: GOOGLE_DRIVE_API_ENABLE_URL,
            actionLabel: "تفعيل Google Drive API",
          });
        } else if (failoverFromEmails.length > 0 && skippedReauthEmails.length === 0) {
          setStatus({
            phase: "warning",
            message:
              "تم الحفظ في Firebase، ولكن جميع حسابات Google Drive المضافة ممتلئة السعة. أضف حساب Gmail جديداً ليتم التحويل إليه تلقائياً.",
          });
        } else if (skippedReauthEmails.length > 0) {
          setStatus({
            phase: "warning",
            message: `تم الحفظ في Firebase. يرجى تجديد اتصال Drive للحساب (${skippedReauthEmails[0]}) أو إضافة بريد نشط.`,
          });
        } else if (lastDriveError) {
          setStatus({
            phase: "warning",
            message: `تم الحفظ في Firebase، ولكن تعذر الحفظ في Google Drive: ${
              lastDriveError instanceof Error
                ? lastDriveError.message
                : "خطأ غير معروف"
            }`,
          });
        } else {
          setStatus({
            phase: "warning",
            message:
              "تم الحفظ في Firebase. أضف حساب Google Drive نشطاً بمساحة متاحة للمزامنة مع Drive.",
          });
        }

        return savedRecord;
      } catch (error) {
        setStatus(toFriendlyErrorStatus(error));
        return null;
      }
    },
    [adminUser, cloudNotices, connectGoogleDrive, driveAccounts]
  );

  const deleteCloudNotice = useCallback(
    async (target: SyncedNoticeRecord | string): Promise<boolean> => {
      const noticeId = typeof target === "string" ? target : target.id;
      const record =
        typeof target === "string"
          ? cloudNotices.find((item) => item.id === target)
          : target;

      try {
        if (record?.driveFileId) {
          const driveEmail = record.driveAccountEmail || AUTHORIZED_ADMIN_EMAIL;
          let accToken = loadDriveTokenSession(driveEmail);
          if (!accToken) {
            const refreshed = await connectBackupDriveAccountPopup(driveEmail);
            accToken = refreshed.accessToken;
            setSessionTokensVersion((v) => v + 1);
          }
          await deleteNoticeInGoogleDrive(accToken, record.driveFileId);
        }

        await deleteNoticeFromFirestore(noticeId);
        setCloudNotices((prev) => prev.filter((item) => item.id !== noticeId));
        setStatus({
          phase: "success",
          message: record?.driveFileId
            ? "تم حذف الملف من Google Drive و Firebase بنجاح."
            : "تم حذف السجل من Cloud Firestore بنجاح.",
        });
        return true;
      } catch (error) {
        setStatus(toFriendlyErrorStatus(error));
        return false;
      }
    },
    [cloudNotices]
  );

  const quickLoadCloudLinks = useCallback(async (): Promise<
    SyncedNoticeRecord[]
  > => {
    if (!adminUser) {
      return [];
    }

    setIsLoadingNotices(true);
    try {
      const [firestoreNotices, accounts] = await Promise.all([
        fetchNoticesFromFirestore(50),
        fetchDriveAccountsFromFirestore(),
      ]);

      const merged = [...firestoreNotices];
      const knownDriveIds = new Set(
        merged.map((n) => n.driveFileId).filter(Boolean)
      );
      const knownTokens = new Set(merged.map((n) => n.token));

      for (const account of accounts) {
        if (!account.folderId) {
          continue;
        }
        const accToken = loadDriveTokenSession(account.email);
        if (!accToken) {
          continue;
        }
        try {
          const driveFiles = await listDriveNoticeBackups(
            accToken,
            account.folderId
          );
          for (const file of driveFiles) {
            if (knownDriveIds.has(file.fileId)) {
              continue;
            }
            const parsed = await downloadDriveNoticeBackup(
              accToken,
              file.fileId
            );
            if (!parsed?.token || !parsed.noticeData) {
              continue;
            }
            if (knownTokens.has(parsed.token)) {
              continue;
            }
            const restored = await saveNoticeToFirestore({
              existingNoticeId: parsed.id,
              formData: parsed.noticeData,
              token: parsed.token,
              shareUrl:
                parsed.shareUrl || `/notice-verification/${parsed.token}`,
              driveFileId: file.fileId,
              driveFolderId: parsed.driveFolderId || account.folderId,
              driveFileUrl: file.fileUrl,
              driveFileName: file.fileName,
              driveAccountEmail: parsed.driveAccountEmail || account.email,
              syncedAt: parsed.syncedAt || new Date().toISOString(),
            });
            merged.push(restored);
            knownDriveIds.add(file.fileId);
            knownTokens.add(parsed.token);
          }
        } catch {
          // Skip Drive folder backfill errors cleanly when a single token expired.
        }
      }

      merged.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      setCloudNotices(merged);
      return merged;
    } catch (error) {
      setStatus(toFriendlyErrorStatus(error));
      return [];
    } finally {
      setIsLoadingNotices(false);
    }
  }, [adminUser]);

  const activeAccount =
    driveAccounts.find(
      (acc) => acc.status !== "full" && acc.status !== "disabled"
    ) ?? driveAccounts[0] ?? null;

  return {
    authorizedEmail: AUTHORIZED_ADMIN_EMAIL,
    isAuthReady,
    isLoadingNotices,
    isConnected: Boolean(adminUser),
    hasActiveDriveAccount: Boolean(
      activeAccount && hasLiveSessionForEmail(activeAccount.email)
    ),
    adminEmail: adminUser?.email ?? null,
    driveFolder,
    driveAccounts,
    activeAccount,
    cloudNotices,
    syncStatus: status,
    hasLiveSessionForEmail,
    connectGoogleDrive,
    addBackupDriveAccount,
    refreshAccountQuota,
    makeAccountPriorityFirst,
    removeBackupDriveAccount,
    disconnectAdmin,
    syncNoticeToCloud,
    deleteCloudNotice,
    quickLoadCloudLinks,
  };
}
