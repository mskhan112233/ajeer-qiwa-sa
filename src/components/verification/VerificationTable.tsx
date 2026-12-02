import type { VerificationTableSectionData } from "@/types/verification";

interface VerificationTableProps {
  section: VerificationTableSectionData;
}

/**
 * Renders a bordered bilingual/RTL verification section table with 2 label/value pairs per row.
 */
export function VerificationTable({ section }: VerificationTableProps) {
  return (
    <table className="verification-table" dir="rtl">
      <tbody>
        <tr className="verification-table__section">
          <th colSpan={4}>{section.title}</th>
        </tr>
        {section.rows.map((row, rowIndex) => (
          <tr key={`${section.id}-row-${rowIndex}`}>
            <th className="verification-table__label">{row[0].label}</th>
            <td className="verification-table__value">{row[0].value}</td>
            <th className="verification-table__label">{row[1].label}</th>
            <td className="verification-table__value">{row[1].value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
