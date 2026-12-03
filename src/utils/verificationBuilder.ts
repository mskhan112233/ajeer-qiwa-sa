import {
  INVALID_VERIFICATION_CONTENT,
  VALID_VERIFICATION_CONTENT,
} from "@/data/verificationData";
import type {
  AdminNoticeFormData,
  DecodedNoticeTokenPreview,
  VerificationNoticeContent,
} from "@/types/verification";
import { noticeTokenToFormData } from "@/utils/noticeToken";

/**
 * Builds VerificationNoticeContent from editable AdminNoticeFormData so both the
 * main verification page and admin live preview share one identical rendering model.
 */
export function buildVerificationContentFromForm(
  form: AdminNoticeFormData
): VerificationNoticeContent {
  if (form.state === "invalid") {
    const lines = [form.copyLinePrimary, form.copyLineSecondary].filter(
      (line) => line.trim().length > 0
    );

    return {
      state: "invalid",
      title: form.documentTitle.trim() || INVALID_VERIFICATION_CONTENT.title,
      resultArabic:
        form.resultText.trim() || INVALID_VERIFICATION_CONTENT.resultArabic,
      resultEnglish: form.resultSubtext.trim() || undefined,
      copyLines:
        lines.length > 0 ? lines : INVALID_VERIFICATION_CONTENT.copyLines,
      logos: VALID_VERIFICATION_CONTENT.logos,
      tables: [],
    };
  }

  const lines = [form.copyLinePrimary, form.copyLineSecondary].filter(
    (line) => line.trim().length > 0
  );

  return {
    state: "valid",
    title: form.documentTitle.trim() || VALID_VERIFICATION_CONTENT.title,
    resultArabic:
      form.resultText.trim() || VALID_VERIFICATION_CONTENT.resultArabic,
    resultEnglish: form.resultSubtext.trim() || undefined,
    copyLines: lines.length > 0 ? lines : VALID_VERIFICATION_CONTENT.copyLines,
    logos: VALID_VERIFICATION_CONTENT.logos,
    tables: [
      {
        id: "permit-data",
        title: form.permitSectionTitle.trim() || "بيانات التصريح",
        rows: [
          [
            { label: "رقم التصريح", value: form.permitNumber || "-" },
            { label: "نوع التصريح", value: form.permitType || "-" },
          ],
          [
            { label: "تاريخ بداية التصريح", value: form.startDate || "-" },
            { label: "تاريخ نهاية التصريح", value: form.endDate || "-" },
          ],
        ],
      },
      {
        id: "worker-data",
        title: form.workerSectionTitle.trim() || "بيانات العامل",
        rows: [
          [
            { label: "اسم العامل", value: form.workerName || "-" },
            { label: "رقم الهوية / الإقامة", value: form.workerId || "-" },
          ],
          [
            { label: "الجنسية", value: form.nationality || "-" },
            { label: "المهنة", value: form.profession || "-" },
          ],
          [
            { label: "الجنس", value: form.gender || "-" },
            { label: "تاريخ الميلاد", value: form.birthDate || "-" },
          ],
        ],
      },
      {
        id: "facility-data",
        title: form.facilitySectionTitle.trim() || "بيانات المنشأة",
        rows: [
          [
            { label: "رقم المنشأة", value: form.facilityNumber || "-" },
            { label: "اسم المنشأة", value: form.facilityName || "-" },
          ],
        ],
      },
    ],
  };
}

/**
 * Resolves VerificationNoticeContent for a decoded token without changing default output.
 */
export function buildVerificationContentFromToken(
  tokenPreview: DecodedNoticeTokenPreview,
  maskUnresolvedDetails = false
): VerificationNoticeContent {
  if (tokenPreview.isDefaultToken) {
    return VALID_VERIFICATION_CONTENT;
  }

  if (!tokenPreview.isJwtFormat || tokenPreview.status !== "valid") {
    if (tokenPreview.overrides?.state === "invalid") {
      return buildVerificationContentFromForm(
        noticeTokenToFormData(tokenPreview.rawToken)
      );
    }
    return INVALID_VERIFICATION_CONTENT;
  }

  if (tokenPreview.overrides) {
    return buildVerificationContentFromForm(
      noticeTokenToFormData(tokenPreview.rawToken)
    );
  }

  const permitNumber = tokenPreview.id
    ? `TQ${tokenPreview.id}`
    : VALID_VERIFICATION_CONTENT.tables[0].rows[0][0].value;
  const startDate =
    tokenPreview.startAt ??
    VALID_VERIFICATION_CONTENT.tables[0].rows[1][0].value;
  const endDate =
    tokenPreview.endAt ??
    VALID_VERIFICATION_CONTENT.tables[0].rows[1][1].value;

  const tables = VALID_VERIFICATION_CONTENT.tables.map((section) => {
    if (section.id === "permit-data") {
      return {
        ...section,
        rows: [
          [
            { label: section.rows[0][0].label, value: permitNumber },
            section.rows[0][1],
          ],
          [
            { label: section.rows[1][0].label, value: startDate },
            { label: section.rows[1][1].label, value: endDate },
          ],
        ] as const,
      };
    }

    if (!maskUnresolvedDetails) {
      return section;
    }

    return {
      ...section,
      rows: section.rows.map(
        (pair) =>
          [
            { label: pair[0].label, value: "-" },
            { label: pair[1].label, value: "-" },
          ] as const
      ),
    };
  });

  return {
    ...VALID_VERIFICATION_CONTENT,
    tables,
  };
}
