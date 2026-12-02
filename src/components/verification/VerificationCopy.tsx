interface VerificationCopyProps {
  lines: readonly string[];
}

/**
 * Renders the centered verification status confirmation message.
 */
export function VerificationCopy({ lines }: VerificationCopyProps) {
  return (
    <div className="verification-copy">
      {lines.map((line, index) => (
        <p key={index}>{line}</p>
      ))}
    </div>
  );
}
