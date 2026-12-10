"use client";

import { type MouseEvent, useRef, useState } from "react";
import Link from "next/link";
import { AdminFieldInput } from "@/components/admin/AdminFieldInput";
import { AdminGeneratedLinkCard } from "@/components/admin/AdminGeneratedLinkCard";
import { AdminLivePreview } from "@/components/admin/AdminLivePreview";
import {
  AdminSaveSuccessModal,
  type SavePopupData,
} from "@/components/admin/AdminSaveSuccessModal";
import { AdminStatusSelector } from "@/components/admin/AdminStatusSelector";
import { ADMIN_COPY, ADMIN_GENDER_SUGGESTIONS } from "@/data/adminData";
import {
  savePendingEditTarget,
  useAdminNoticeBuilder,
} from "@/hooks/useAdminNoticeBuilder";
import { useCloudStorageSync } from "@/hooks/useCloudStorageSync";
import { useRouteToken } from "@/hooks/useRouteToken";

interface AdminPanelPageProps {
  initialToken?: string;
}

function AdminPanelContent({ initialToken }: AdminPanelPageProps) {
  const {
    formData,
    token,
    fullShareUrl,
    shareLinks,
    previewContent,
    showAdvanced,
    setShowAdvanced,
    copiedId,
    generatedNotice,
    editingTarget,
    setEditingTarget,
    clearEditingTarget,
    updateField,
    switchStatus,
    resetDefaults,
    saveCurrentToHistory,
    copyShareUrl,
  } = useAdminNoticeBuilder(initialToken);

  const { syncNoticeToCloud, syncStatus } = useCloudStorageSync({
    autoLoadMode: "editor",
  });
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const syncedFingerprintRef = useRef<string>("");
  const [savePopup, setSavePopup] = useState<SavePopupData>({
    isOpen: false,
    token: "",
    shareUrl: "",
    hasFirestore: false,
    hasDrive: false,
    hasTurso: false,
  });

  const savedPageHref = initialToken
    ? `/notice-verification/${initialToken}/next/saved`
    : "/next/saved";

  const currentFingerprint = `${token}::${JSON.stringify(formData)}`;

  const runCloudSave = async () => {
    const targetSnapshot = editingTarget;
    const tokenSnapshot = token;
    const shareUrlSnapshot = fullShareUrl;
    const fingerprintSnapshot = `${tokenSnapshot}::${JSON.stringify(formData)}`;

    const savedRecord = await syncNoticeToCloud({
      formData,
      token: tokenSnapshot,
      shareUrl: shareUrlSnapshot,
      existingTarget: targetSnapshot,
      requireInteractiveAuth: false,
    });

    saveCurrentToHistory(savedRecord);

    const hasFirestore = Boolean(
      savedRecord &&
        (savedRecord.storageSource === "both" ||
          savedRecord.storageSource === "firebase")
    );
    const hasDrive = Boolean(
      savedRecord &&
        (savedRecord.storageSource === "both" ||
          savedRecord.storageSource === "drive")
    );
    const hasTurso = Boolean(savedRecord?.tursoSaved);

    if (savedRecord && (hasFirestore || hasDrive || hasTurso)) {
      syncedFingerprintRef.current = fingerprintSnapshot;
    }

    if (savedRecord && targetSnapshot) {
      const nextTarget = {
        cloudNoticeId: savedRecord.id,
        driveFileId: savedRecord.driveFileId,
        driveFolderId: savedRecord.driveFolderId,
        driveAccountEmail: savedRecord.driveAccountEmail,
        localItemId: targetSnapshot.localItemId,
        originalToken: savedRecord.token,
        formData: savedRecord.form,
      };
      setEditingTarget(nextTarget);
      savePendingEditTarget(nextTarget);
    }

    return {
      tokenSnapshot,
      shareUrlSnapshot,
      hasFirestore,
      hasDrive,
      hasTurso,
    };
  };

  const handleSaveAndSync = async () => {
    if (isSubmitting) {
      return;
    }

    const tokenSnapshot = token;
    const shareUrlSnapshot = fullShareUrl;

    setIsSubmitting(true);

    try {
      const outcome = await runCloudSave();
      setSavePopup({
        isOpen: true,
        token: outcome.tokenSnapshot,
        shareUrl: outcome.shareUrlSnapshot,
        hasFirestore: outcome.hasFirestore,
        hasDrive: outcome.hasDrive,
        hasTurso: outcome.hasTurso,
      });
    } catch {
      saveCurrentToHistory(null);
      setSavePopup({
        isOpen: true,
        token: tokenSnapshot,
        shareUrl: shareUrlSnapshot,
        hasFirestore: false,
        hasDrive: false,
        hasTurso: false,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSidebarCopy = (targetOrigin: string, feedbackKey: string) => {
    void copyShareUrl(undefined, feedbackKey, targetOrigin);
    if (syncedFingerprintRef.current !== currentFingerprint && !isSubmitting) {
      setIsSubmitting(true);
      void runCloudSave()
        .catch(() => undefined)
        .finally(() => setIsSubmitting(false));
    }
  };

  const handleSidebarOpen = async (
    event: MouseEvent<HTMLAnchorElement>,
    targetUrl: string
  ) => {
    if (syncedFingerprintRef.current === currentFingerprint || isSubmitting) {
      return;
    }
    event.preventDefault();
    setIsSubmitting(true);
    try {
      await runCloudSave();
    } catch {
      saveCurrentToHistory(null);
    } finally {
      setIsSubmitting(false);
      window.location.assign(targetUrl);
    }
  };

  return (
    <div className="adminPage" dir="rtl">
      <header className="adminHeader">
        <div className="adminHeader__inner">
          <div className="adminHeader__brand">
            <img
              src="/images/ajeer-logo.png"
              alt="أجير"
              className="adminHeader__logo"
            />
            <span className="adminHeader__divider" aria-hidden="true" />
            <h1 className="adminHeader__title">{ADMIN_COPY.headerTitle}</h1>
            <span className="adminHeader__badge">لوحة الإدارة</span>
          </div>

          <div className="adminHeader__actions">
            <a
              href={savedPageHref}
              className="adminBtn adminBtn--primary adminBtn--savedTrigger"
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
              <span>الروابط المحفوظة</span>
            </a>
            <button
              type="button"
              className="adminBtn adminBtn--outline"
              onClick={resetDefaults}
            >
              {ADMIN_COPY.resetDefaultLabel}
            </button>
            <Link href="/" className="adminBtn adminBtn--navy">
              {ADMIN_COPY.viewMainPageLabel}
            </Link>
          </div>
        </div>
      </header>

      <main className="adminContainer">
        <section className="adminIntroBanner">
          <div>
            <h2 className="adminIntroBanner__title">
              إنشاء وتخصيص رابط التحقق من تصريح أجير
            </h2>
            <p className="adminIntroBanner__subtitle">
              {ADMIN_COPY.headerSubtitle}
            </p>
          </div>
        </section>

        <div className="adminGrid">
          <form
            className="adminFormColumn"
            onSubmit={(event) => {
              event.preventDefault();
              void handleSaveAndSync();
            }}
          >
            {/* Card 1: Status & Message */}
            <section className="adminCard">
              <div className="adminCard__header">
                <div className="adminCard__titleWrap">
                  <span className="adminCard__step">1</span>
                  <h2 className="adminCard__title">حالة التصريح ورسالة التحقق</h2>
                </div>
              </div>

              <AdminStatusSelector
                value={formData.state}
                onSelect={switchStatus}
              />

              <div className="adminFieldsGrid">
                <AdminFieldInput
                  id="admin-result-text"
                  label="نص حالة التصريح"
                  value={formData.resultText}
                  onChange={(val) => updateField("resultText", val)}
                />
                <AdminFieldInput
                  id="admin-copy-primary"
                  label="رسالة التحقق الرئيسية"
                  value={formData.copyLinePrimary}
                  onChange={(val) => updateField("copyLinePrimary", val)}
                />
              </div>

              <button
                type="button"
                className="adminAdvancedToggle"
                aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced((prev) => !prev)}
              >
                {showAdvanced ? "▾" : "▸"} {ADMIN_COPY.advancedToggleLabel}
              </button>

              {showAdvanced ? (
                <div className="adminAdvancedBox">
                  <div className="adminFieldsGrid">
                    <AdminFieldInput
                      id="admin-doc-title"
                      label="عنوان الوثيقة الرئيسي"
                      value={formData.documentTitle}
                      onChange={(val) => updateField("documentTitle", val)}
                    />
                    <AdminFieldInput
                      id="admin-result-subtext"
                      label="النص الفرعي للحالة (اختياري)"
                      value={formData.resultSubtext}
                      dir="ltr"
                      onChange={(val) => updateField("resultSubtext", val)}
                    />
                    <AdminFieldInput
                      id="admin-copy-secondary"
                      label="سطر الرسالة الثاني (اختياري)"
                      value={formData.copyLineSecondary}
                      dir="ltr"
                      fullWidth
                      onChange={(val) => updateField("copyLineSecondary", val)}
                    />
                    <AdminFieldInput
                      id="admin-permit-sec-title"
                      label="عنوان جدول بيانات التصريح"
                      value={formData.permitSectionTitle}
                      onChange={(val) =>
                        updateField("permitSectionTitle", val)
                      }
                    />
                    <AdminFieldInput
                      id="admin-worker-sec-title"
                      label="عنوان جدول بيانات العامل"
                      value={formData.workerSectionTitle}
                      onChange={(val) =>
                        updateField("workerSectionTitle", val)
                      }
                    />
                    <AdminFieldInput
                      id="admin-facility-sec-title"
                      label="عنوان جدول بيانات المنشأة"
                      value={formData.facilitySectionTitle}
                      fullWidth
                      onChange={(val) =>
                        updateField("facilitySectionTitle", val)
                      }
                    />
                  </div>
                </div>
              ) : null}
            </section>

            {/* Card 2: Permit Data */}
            <section className="adminCard">
              <div className="adminCard__header">
                <div className="adminCard__titleWrap">
                  <span className="adminCard__step">2</span>
                  <h2 className="adminCard__title">بيانات التصريح</h2>
                </div>
              </div>

              <div className="adminFieldsGrid">
                <AdminFieldInput
                  id="admin-permit-number"
                  label="رقم التصريح"
                  value={formData.permitNumber}
                  dir="ltr"
                  placeholder="TQ6332223"
                  onChange={(val) => updateField("permitNumber", val)}
                />
                <AdminFieldInput
                  id="admin-permit-type"
                  label="نوع التصريح"
                  value={formData.permitType}
                  placeholder="تصريح تعاقد أجير"
                  onChange={(val) => updateField("permitType", val)}
                />
                <AdminFieldInput
                  id="admin-start-date"
                  label="تاريخ بداية التصريح"
                  value={formData.startDate}
                  dir="ltr"
                  placeholder="YYYY-MM-DD"
                  onChange={(val) => updateField("startDate", val)}
                />
                <AdminFieldInput
                  id="admin-end-date"
                  label="تاريخ نهاية التصريح"
                  value={formData.endDate}
                  dir="ltr"
                  placeholder="YYYY-MM-DD"
                  onChange={(val) => updateField("endDate", val)}
                />
              </div>
            </section>

            {/* Card 3: Employee Data */}
            <section className="adminCard">
              <div className="adminCard__header">
                <div className="adminCard__titleWrap">
                  <span className="adminCard__step">3</span>
                  <h2 className="adminCard__title">بيانات العامل</h2>
                </div>
              </div>

              <div className="adminFieldsGrid">
                <AdminFieldInput
                  id="admin-worker-name"
                  label="اسم العامل"
                  value={formData.workerName}
                  dir="ltr"
                  placeholder="MOHAMMAD MOBIN MUKHTAR"
                  onChange={(val) => updateField("workerName", val)}
                />
                <AdminFieldInput
                  id="admin-worker-id"
                  label="رقم الهوية / الإقامة"
                  value={formData.workerId}
                  dir="ltr"
                  placeholder="2298338431"
                  onChange={(val) => updateField("workerId", val)}
                />
                <AdminFieldInput
                  id="admin-nationality"
                  label="الجنسية"
                  value={formData.nationality}
                  placeholder="هندي"
                  onChange={(val) => updateField("nationality", val)}
                />
                <AdminFieldInput
                  id="admin-profession"
                  label="المهنة"
                  value={formData.profession}
                  placeholder="مبلط"
                  onChange={(val) => updateField("profession", val)}
                />
                <AdminFieldInput
                  id="admin-gender"
                  label="الجنس"
                  value={formData.gender}
                  placeholder="ذكر"
                  suggestions={ADMIN_GENDER_SUGGESTIONS}
                  onChange={(val) => updateField("gender", val)}
                />
                <AdminFieldInput
                  id="admin-birth-date"
                  label="تاريخ الميلاد"
                  value={formData.birthDate}
                  dir="ltr"
                  placeholder="-"
                  onChange={(val) => updateField("birthDate", val)}
                />
              </div>
            </section>

            {/* Card 4: Facility Data */}
            <section className="adminCard">
              <div className="adminCard__header">
                <div className="adminCard__titleWrap">
                  <span className="adminCard__step">4</span>
                  <h2 className="adminCard__title">بيانات المنشأة</h2>
                </div>
              </div>

              <div className="adminFieldsGrid adminFieldsGrid--facility">
                <AdminFieldInput
                  id="admin-facility-number"
                  label="رقم المنشأة"
                  value={formData.facilityNumber}
                  dir="ltr"
                  placeholder="14-1962038"
                  onChange={(val) => updateField("facilityNumber", val)}
                />
                <AdminFieldInput
                  id="admin-facility-name"
                  label="اسم المنشأة"
                  value={formData.facilityName}
                  placeholder="اسم المنشأة"
                  onChange={(val) => updateField("facilityName", val)}
                />
              </div>
            </section>

            {/* Form Actions */}
            <section className="adminCard">
              {editingTarget ? (
                <div className="adminEditModeBanner" role="status">
                  <span>
                    وضع التعديل نشط — الحفظ سيحدّث نفس الملف في Firebase و Google
                    Drive
                  </span>
                  <button
                    type="button"
                    className="adminMiniBtn"
                    onClick={clearEditingTarget}
                  >
                    إنشاء جديد
                  </button>
                </div>
              ) : null}

              <div className="adminFormActions">
                <button
                  type="submit"
                  className="adminBtn adminBtn--primary"
                  disabled={isSubmitting}
                >
                  {isSubmitting
                    ? "جاري الحفظ..."
                    : editingTarget
                      ? "حفظ التعديلات"
                      : ADMIN_COPY.generateLinkLabel}
                </button>

                <button
                  type="button"
                  className="adminBtn adminBtn--outline"
                  onClick={resetDefaults}
                >
                  {ADMIN_COPY.resetDefaultLabel}
                </button>
              </div>

              {generatedNotice ? (
                <div className="adminSavedBanner" role="status">
                  {syncStatus.phase === "success" && syncStatus.message
                    ? syncStatus.message
                    : editingTarget
                      ? "تم تحديث التصريح وتحديث الرابط وحفظ التعديل بنجاح!"
                      : "تم إنشاء الرابط وحفظه في السجل بنجاح! يمكنك الآن نسخه أو فتحه مباشرة."}
                </div>
              ) : null}
            </section>
          </form>

          <aside className="adminSidebarColumn">
            <AdminGeneratedLinkCard
              shareLinks={shareLinks}
              copiedId={copiedId}
              onCopy={handleSidebarCopy}
              onOpen={(event, targetUrl) =>
                void handleSidebarOpen(event, targetUrl)
              }
            />

            <AdminLivePreview content={previewContent} />
          </aside>
        </div>
      </main>

      <AdminSaveSuccessModal
        popup={savePopup}
        savedPageHref={savedPageHref}
        copiedId={copiedId}
        onCopy={(origin, feedbackKey) =>
          void copyShareUrl(savePopup.token, feedbackKey, origin)
        }
        onClose={() => setSavePopup((prev) => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
}

/**
 * Interactive Admin Panel mounted at /next routes for customizing verification page
 * fields, generating shareable notice links, copying URLs, and previewing live changes.
 */
export function AdminPanelPage({ initialToken }: AdminPanelPageProps) {
  const resolvedToken = useRouteToken(initialToken);

  return (
    <AdminPanelContent
      key={resolvedToken ?? "default"}
      initialToken={resolvedToken}
    />
  );
}
