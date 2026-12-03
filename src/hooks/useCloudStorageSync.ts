"use client";

import { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  AUTHORIZED_ADMIN_EMAIL,
  GOOGLE_DRIVE_API_ENABLE_URL,
} from "@/data/firebaseConfig";
import type {
  AdminNoticeFormData,
  CloudSyncStatus,
  DriveFolderConfig,
  SyncedNoticeRecord,
} from "@/types/verification";
import {
  clearDriveTokenSession,
  getFirebaseAuth,
  isAuthorizedAdminEmail,
  loadDriveTokenSession,
  signInAuthorizedAdminWithDrive,
  signOutAdmin,
} from "@/utils/firebase";
import {
  buildFirestoreNoticeId,
  deleteNoticeFromFirestore,
  fetchNoticesFromFirestore,
  loadDriveFolderSettings,
  saveDriveFolderSettings,
  saveNoticeToFirestore,
} from "@/utils/firestoreNotices";
import {
  DriveApiError,
  ensureDriveProjectFolder,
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

  return {
    phase: "error",
    message: rawMessage,
  };
}

/**
 * Manages authenticated administrator connection (`ajeerqiwaksa9102@gmail.com`),
 * Cloud Firestore synchronization, and Google Drive project folder uploads.
 */
export function useCloudStorageSync() {
  const [adminUser, setAdminUser] = useState<User | null>(null);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);
  const [driveFolder, setDriveFolder] = useState<DriveFolderConfig | null>(null);
  const [cloudNotices, setCloudNotices] = useState<SyncedNoticeRecord[]>([]);
  const [isAuthReady, setIsAuthReady] = useState<boolean>(false);
  const [status, setStatus] = useState<CloudSyncStatus>({
    phase: "idle",
    message: "",
  });

  const refreshCloudState = useCallback(
    async (user: User, activeToken: string | null) => {
      try {
        const [savedFolder, notices] = await Promise.all([
          loadDriveFolderSettings(),
          fetchNoticesFromFirestore(25),
        ]);
        setCloudNotices(notices);

        if (savedFolder) {
          setDriveFolder(savedFolder);
        }

        if (activeToken) {
          const verifiedFolder = await ensureDriveProjectFolder(
            activeToken,
            savedFolder?.folderId
          );
          setDriveFolder(verifiedFolder);
          await saveDriveFolderSettings(verifiedFolder);
        }
      } catch (error) {
        if (error instanceof DriveApiError && error.status === 401) {
          clearDriveTokenSession();
          setDriveAccessToken(null);
        }
        setStatus(toFriendlyErrorStatus(error));
      }
    },
    []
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
            message: `الحساب المصرّح له فقط هو ${AUTHORIZED_ADMIN_EMAIL}.`,
          });
        }
        setAdminUser(null);
        setDriveAccessToken(null);
        setDriveFolder(null);
        setCloudNotices([]);
        setIsAuthReady(true);
        return;
      }

      setAdminUser(nextUser);
      const cachedToken = loadDriveTokenSession(nextUser.email);
      setDriveAccessToken(cachedToken);
      setIsAuthReady(true);
      await refreshCloudState(nextUser, cachedToken);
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
      setDriveAccessToken(accessToken);

      const savedConfig = await loadDriveFolderSettings().catch(() => null);
      const verifiedFolder = await ensureDriveProjectFolder(
        accessToken,
        savedConfig?.folderId
      );
      setDriveFolder(verifiedFolder);
      await saveDriveFolderSettings(verifiedFolder);

      const notices = await fetchNoticesFromFirestore(25);
      setCloudNotices(notices);

      setStatus({
        phase: "success",
        message: `تم ربط ${AUTHORIZED_ADMIN_EMAIL} مع مجلد Google Drive «${verifiedFolder.folderName}» و Cloud Firestore بنجاح.`,
      });

      return { user, accessToken, folder: verifiedFolder };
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
  }, []);

  const disconnectAdmin = useCallback(async () => {
    await signOutAdmin();
    setAdminUser(null);
    setDriveAccessToken(null);
    setDriveFolder(null);
    setCloudNotices([]);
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
      requireInteractiveAuth?: boolean;
    }): Promise<SyncedNoticeRecord | null> => {
      let activeUser = adminUser;
      let activeToken =
        driveAccessToken ?? loadDriveTokenSession(adminUser?.email);
      let activeFolder = driveFolder;

      if (!activeUser) {
        if (!params.requireInteractiveAuth) {
          return null;
        }
        const connected = await connectGoogleDrive();
        if (!connected) {
          return null;
        }
        activeUser = connected.user;
        activeToken = connected.accessToken;
        activeFolder = connected.folder;
      }

      if (!activeToken && params.requireInteractiveAuth) {
        const connected = await connectGoogleDrive();
        if (!connected) {
          return null;
        }
        activeUser = connected.user;
        activeToken = connected.accessToken;
        activeFolder = connected.folder;
      }

      setStatus({
        phase: "syncing",
        message: "جاري حفظ البيانات في Firebase و Google Drive...",
      });

      try {
        const permitNumber = params.formData.permitNumber.trim() || "permit";
        const noticeId = buildFirestoreNoticeId(params.token, permitNumber);
        const existingRecord = cloudNotices.find((item) => item.id === noticeId);

        let driveUpload: {
          fileId: string;
          fileName: string;
          fileUrl: string;
          folderId: string;
          syncedAt: string;
        } | null = null;
        let driveWarningStatus: CloudSyncStatus | null = null;

        if (activeToken) {
          try {
            const verifiedFolder =
              activeFolder ??
              (await ensureDriveProjectFolder(activeToken, driveFolder?.folderId));
            if (!activeFolder || activeFolder.folderId !== verifiedFolder.folderId) {
              setDriveFolder(verifiedFolder);
              await saveDriveFolderSettings(verifiedFolder);
            }

            driveUpload = await upsertNoticeInGoogleDrive({
              accessToken: activeToken,
              folderId: verifiedFolder.folderId,
              formData: params.formData,
              token: params.token,
              shareUrl: params.shareUrl,
              existingFileId: existingRecord?.driveFileId,
            });
          } catch (driveError) {
            if (driveError instanceof DriveApiError && driveError.status === 401) {
              clearDriveTokenSession();
              setDriveAccessToken(null);
            }
            driveWarningStatus = {
              phase: "warning",
              message:
                driveError instanceof DriveApiError &&
                driveError.reason === "accessNotConfigured"
                  ? "تم الحفظ في Firebase بنجاح، ولكن يجب تفعيل Google Drive API لحفظ النسخة في Drive."
                  : `تم الحفظ في Firebase بنجاح، ولكن تعذر الرفع إلى Google Drive: ${
                      driveError instanceof Error ? driveError.message : "خطأ غير معروف"
                    }`,
              actionUrl:
                driveError instanceof DriveApiError &&
                driveError.reason === "accessNotConfigured"
                  ? GOOGLE_DRIVE_API_ENABLE_URL
                  : undefined,
              actionLabel:
                driveError instanceof DriveApiError &&
                driveError.reason === "accessNotConfigured"
                  ? "تفعيل Google Drive API"
                  : undefined,
            };
          }
        } else {
          driveWarningStatus = {
            phase: "warning",
            message:
              "تم الحفظ في Firebase بنجاح. اضغط «تجديد اتصال Google Drive» لحفظ نسخة داخل مجلد Drive أيضاً.",
          };
        }

        const savedRecord = await saveNoticeToFirestore({
          formData: params.formData,
          token: params.token,
          shareUrl: params.shareUrl,
          driveFileId: driveUpload?.fileId,
          driveFolderId: driveUpload?.folderId ?? activeFolder?.folderId,
          driveFileUrl: driveUpload?.fileUrl,
          driveFileName: driveUpload?.fileName,
          syncedAt: driveUpload?.syncedAt,
        });

        setCloudNotices((prev) => {
          const filtered = prev.filter((item) => item.id !== savedRecord.id);
          return [savedRecord, ...filtered].slice(0, 25);
        });

        if (driveWarningStatus) {
          setStatus(driveWarningStatus);
        } else {
          setStatus({
            phase: "success",
            message: `تم حفظ التصريح (${savedRecord.permitNumber}) في Firebase و Google Drive بنجاح.`,
            actionUrl: driveUpload?.fileUrl,
            actionLabel: driveUpload?.fileUrl ? "فتح الملف في Drive" : undefined,
          });
        }

        return savedRecord;
      } catch (error) {
        setStatus(toFriendlyErrorStatus(error));
        return null;
      }
    },
    [adminUser, cloudNotices, connectGoogleDrive, driveAccessToken, driveFolder]
  );

  const deleteCloudNotice = useCallback(async (noticeId: string) => {
    try {
      await deleteNoticeFromFirestore(noticeId);
      setCloudNotices((prev) => prev.filter((item) => item.id !== noticeId));
      setStatus({
        phase: "success",
        message: "تم حذف السجل من Cloud Firestore بنجاح.",
      });
    } catch (error) {
      setStatus(toFriendlyErrorStatus(error));
    }
  }, []);

  return {
    authorizedEmail: AUTHORIZED_ADMIN_EMAIL,
    isAuthReady,
    isConnected: Boolean(adminUser),
    hasDriveSession: Boolean(driveAccessToken),
    adminEmail: adminUser?.email ?? null,
    driveFolder,
    cloudNotices,
    syncStatus: status,
    connectGoogleDrive,
    disconnectAdmin,
    syncNoticeToCloud,
    deleteCloudNotice,
  };
}
