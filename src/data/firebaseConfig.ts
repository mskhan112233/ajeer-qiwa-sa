import type { FirebaseOptions } from "firebase/app";

export const FIREBASE_CONFIG: FirebaseOptions = {
  apiKey:
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY ??
    "AIzaSyC88ycWLIjyYeXVmfOtq5ulbBgxEgBm_bc",
  authDomain:
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ??
    "ajeer-qiwa-sa-b4d2e.firebaseapp.com",
  projectId:
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "ajeer-qiwa-sa-b4d2e",
  storageBucket:
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ??
    "ajeer-qiwa-sa-b4d2e.firebasestorage.app",
  messagingSenderId:
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? "10521263466",
  appId:
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID ??
    "1:10521263466:web:2f4ec1c90920eadc6e7913",
  measurementId:
    process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID ?? "G-87ZET4KFN7",
};

export const AUTHORIZED_ADMIN_EMAIL = "ajeerqiwaksa9102@gmail.com";
export const GOOGLE_DRIVE_FOLDER_NAME = "ajeer-qiwa-sa";
export const GOOGLE_DRIVE_FILE_SCOPE =
  "https://www.googleapis.com/auth/drive.file";
export const GOOGLE_DRIVE_API_ENABLE_URL = `https://console.cloud.google.com/apis/library/drive.googleapis.com?project=${FIREBASE_CONFIG.projectId}`;
export const GOOGLE_OAUTH_AUDIENCE_URL = `https://console.cloud.google.com/auth/audience?project=${FIREBASE_CONFIG.projectId}`;
export const FIRESTORE_COLLECTION_NOTICES = "notices";
export const FIRESTORE_COLLECTION_SETTINGS = "settings";
export const FIRESTORE_COLLECTION_DRIVE_ACCOUNTS = "driveAccounts";
export const FIRESTORE_DOC_GOOGLE_DRIVE = "googleDrive";
export const DRIVE_QUOTA_MIN_FREE_BYTES = 1024 * 1024; // 1 MB safety threshold before failover
export const PRIMARY_SHARE_ORIGIN = "https://ajeer-qiwa-sa-b4d2e.web.app";
export const SECONDARY_SHARE_ORIGIN = "https://ajeer-qiwa-sa-c9w.pages.dev";

export const APPS_SCRIPT_DRIVE_BRIDGE_URL =
  process.env.NEXT_PUBLIC_APPS_SCRIPT_DRIVE_URL ??
  "https://script.google.com/macros/s/AKfycbxBdnvbzpocQeTNk-dDSIKB8RBjx8V5edwO08qn7uk_SZL_bk1q9GyUZuaiGV0o4gTi/exec";

export const CLOUDFLARE_D1_WORKER_URL =
  process.env.NEXT_PUBLIC_CLOUDFLARE_D1_URL ??
  "https://ajeer-d1-sync.saudisaquib9102.workers.dev";
