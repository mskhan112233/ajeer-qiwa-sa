import type { FooterNavColumnData } from "@/types/layout";

interface FooterNavColumnProps {
  column: FooterNavColumnData;
}

/**
 * Renders a single navigation column in the footer link grid.
 */
export function FooterNavColumn({ column }: FooterNavColumnProps) {
  return (
    <div className="col-md-3">
      <div className="mainFooter__topNavTitle mt-5 mt-sm-5 mt-md-0 mt-lg-0 mt-xl-0">
        {column.title}
      </div>
      {column.links.map((link) => (
        <p key={link.id}>
          <a
            href={link.href}
            className="mainFooter__topNavLink"
            target={link.openInNewTab ? "_blank" : undefined}
            rel={link.openInNewTab ? "noopener noreferrer" : undefined}
          >
            {link.label}
          </a>
        </p>
      ))}
    </div>
  );
}
