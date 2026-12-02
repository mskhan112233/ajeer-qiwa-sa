import Link from "next/link";
import { HEADER_LOGOS } from "@/data/headerData";

/**
 * Renders the top white brand header with Ajeer and MLSD/MHRSD logos.
 */
export function Header() {
  return (
    <header className="mainHeader">
      <div className="mainHeader__top">
        <div className="container-fluid">
          {HEADER_LOGOS.map((logo) => {
            const containerClass = logo.isRightModifier
              ? "mainHeader__logoContainer mainHeader__logoContainer--right"
              : "mainHeader__logoContainer";

            return (
              <div key={logo.id} className={containerClass}>
                {logo.openInNewTab ? (
                  <a href={logo.href} target="_blank" rel="noopener noreferrer">
                    <img src={logo.src} alt={logo.alt} />
                  </a>
                ) : (
                  <Link href={logo.href}>
                    <img src={logo.src} alt={logo.alt} />
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </header>
  );
}
