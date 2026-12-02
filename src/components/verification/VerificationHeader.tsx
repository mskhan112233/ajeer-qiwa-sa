import { Fragment } from "react";
import type {
  VerificationLogoItem,
  VerificationResultState,
} from "@/types/verification";

interface VerificationHeaderProps {
  logos: readonly VerificationLogoItem[];
  title: string;
  state: VerificationResultState;
  resultArabic: string;
  resultEnglish?: string;
}

/**
 * Renders the 3-column verification table header with logos, Arabic title, and status result.
 */
export function VerificationHeader({
  logos,
  title,
  state,
  resultArabic,
  resultEnglish,
}: VerificationHeaderProps) {
  const resultClassName =
    state === "valid"
      ? "verification-result verification-result--valid"
      : "verification-result verification-result--invalid";

  return (
    <table className="verification-header" dir="rtl">
      <tbody>
        <tr>
          <td className="verification-header__logos">
            {logos.map((logo, index) => (
              <Fragment key={logo.id}>
                {index > 0 ? " " : null}
                <img
                  className={`verification-logo ${logo.modifierClassName}`}
                  src={logo.src}
                  alt={logo.alt}
                />
              </Fragment>
            ))}
          </td>
          <td className="verification-header__title">
            <h1 className="verification-title">{title}</h1>
          </td>
          <td className="verification-header__result">
            <strong className={resultClassName}>
              {resultArabic}
              {resultEnglish ? <span>{resultEnglish}</span> : null}
            </strong>
          </td>
        </tr>
      </tbody>
    </table>
  );
}
