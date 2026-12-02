import { ADMIN_STATUS_OPTIONS } from "@/data/adminData";
import type { VerificationResultState } from "@/types/verification";

interface AdminStatusSelectorProps {
  value: VerificationResultState;
  onSelect: (next: VerificationResultState) => void;
}

/**
 * Renders interactive cards to switch between Valid/Active and Invalid QR states.
 */
export function AdminStatusSelector({
  value,
  onSelect,
}: AdminStatusSelectorProps) {
  return (
    <div className="adminStatusGrid" role="radiogroup" aria-label="حالة التصريح">
      {ADMIN_STATUS_OPTIONS.map((option) => {
        const isActive = value === option.value;
        const activeClass = isActive
          ? option.value === "valid"
            ? " adminStatusOption--activeValid"
            : " adminStatusOption--activeInvalid"
          : "";

        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            className={`adminStatusOption${activeClass}`}
            onClick={() => onSelect(option.value)}
          >
            <span className="adminStatusOption__title">{option.title}</span>
            <span className="adminStatusOption__subtitle">
              {option.subtitle}
            </span>
          </button>
        );
      })}
    </div>
  );
}
