interface AdminFieldInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  dir?: "rtl" | "ltr";
  fullWidth?: boolean;
  suggestions?: readonly string[];
}

/**
 * Renders a labeled admin form input with optional quick-fill suggestion chips.
 */
export function AdminFieldInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  dir = "rtl",
  fullWidth = false,
  suggestions,
}: AdminFieldInputProps) {
  return (
    <div className={fullWidth ? "adminField adminField--full" : "adminField"}>
      <label htmlFor={id} className="adminField__label">
        {label}
      </label>
      <input
        id={id}
        type="text"
        dir={dir}
        className="adminField__input"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
      {suggestions && suggestions.length > 0 ? (
        <div className="adminField__chips">
          {suggestions.map((option) => (
            <button
              key={option}
              type="button"
              className={
                value === option ? "adminChip adminChip--active" : "adminChip"
              }
              onClick={() => onChange(option)}
            >
              {option}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
