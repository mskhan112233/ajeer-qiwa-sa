import { Fragment } from "react";
import { FooterNavColumn } from "@/components/layout/FooterNavColumn";
import { FooterPartnerLogos } from "@/components/layout/FooterPartnerLogos";
import {
  FOOTER_NAV_COLUMNS,
  FOOTER_SOCIAL_COLUMN_TITLE,
  FOOTER_SOCIAL_LINKS,
} from "@/data/footerData";

/**
 * Renders the Ajeer footer with navigation links, social channels, and partner logos.
 */
export function Footer() {
  return (
    <footer className="mainFooter">
      <div className="mainFooter__top">
        <div className="container-fluid">
          <div className="row">
            <div className="col-12 col-md-12 col-lg-6 px-5 px-lg-0 mainFooter__navWrapper">
              <div className="row mainFooter__navRow">
                {FOOTER_NAV_COLUMNS.map((column) => (
                  <FooterNavColumn key={column.id} column={column} />
                ))}

                <div className="col-md-3">
                  <div className="mainFooter__topNavTitle mt-5 mt-sm-5 mt-md-0 mt-lg-0 mt-xl-0">
                    {FOOTER_SOCIAL_COLUMN_TITLE}
                  </div>
                  <p>
                    {FOOTER_SOCIAL_LINKS.map((social, index) => (
                      <Fragment key={social.id}>
                        {index > 0 ? " " : null}
                        <a
                          href={social.href}
                          aria-label={social.ariaLabel}
                          target={social.openInNewTab ? "_blank" : undefined}
                          rel={
                            social.openInNewTab
                              ? "noopener noreferrer"
                              : undefined
                          }
                          className="mainFooter__socialsLink d-inline-block px-2"
                        >
                          {social.kind === "image" && social.imageSrc ? (
                            <img
                              src={social.imageSrc}
                              alt={social.imageAlt ?? ""}
                              style={social.mediaStyle}
                            />
                          ) : (
                            <i
                              className={social.iconClassName}
                              style={social.mediaStyle}
                            />
                          )}
                        </a>
                      </Fragment>
                    ))}
                  </p>
                </div>

                <hr className="hr d-block d-md-none mt-5" />
              </div>
            </div>

            <FooterPartnerLogos />
          </div>
        </div>
      </div>
    </footer>
  );
}
