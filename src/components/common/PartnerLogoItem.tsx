import type { FooterPartnerLogoItem } from "@/types/layout";

interface PartnerLogoItemProps {
  item: FooterPartnerLogoItem;
  showDesktopDivider?: boolean;
}

/**
 * Renders a single partner organization logo link inside the footer.
 */
export function PartnerLogoItem({
  item,
  showDesktopDivider = false,
}: PartnerLogoItemProps) {
  const wrapperClass =
    showDesktopDivider && item.desktopDivider
      ? "p-2 mainFooter__partnerDividerDesktop"
      : "p-2";

  return (
    <div className={wrapperClass}>
      <div className={`mainFooter__topNavLogo ${item.wrapperPaddingClass}`}>
        <a href={item.href} target="_blank" rel="noopener noreferrer">
          <img
            src={item.src}
            alt={item.alt}
            height={item.height}
            style={
              item.maxWidthStyle ? { maxWidth: item.maxWidthStyle } : undefined
            }
          />
        </a>
      </div>
    </div>
  );
}
