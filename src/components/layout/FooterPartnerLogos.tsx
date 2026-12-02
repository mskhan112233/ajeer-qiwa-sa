import { PartnerLogoItem } from "@/components/common/PartnerLogoItem";
import { FOOTER_PARTNER_LOGOS } from "@/data/footerData";

/**
 * Renders partner logos in a horizontal row on desktop/tablet and a 50/50 split on mobile.
 */
export function FooterPartnerLogos() {
  const stackableLogos = FOOTER_PARTNER_LOGOS.slice(0, 3);
  const authorityLogo = FOOTER_PARTNER_LOGOS[3];

  return (
    <div className="col-12 col-md-12 col-lg-6">
      <div>
        <div className="d-none d-md-block">
          <div className="d-flex flex-row align-items-center">
            {FOOTER_PARTNER_LOGOS.map((item) => (
              <PartnerLogoItem
                key={item.id}
                item={item}
                showDesktopDivider
              />
            ))}
          </div>
        </div>

        <div className="d-block d-md-none">
          <div className="d-flex flex-row justify-content-center align-items-center">
            <div className="w-50 mainFooter__partnerColumnMobile">
              {stackableLogos.map((item) => (
                <PartnerLogoItem key={item.id} item={item} />
              ))}
            </div>
            <div className="w-50">
              {authorityLogo && <PartnerLogoItem item={authorityLogo} />}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
