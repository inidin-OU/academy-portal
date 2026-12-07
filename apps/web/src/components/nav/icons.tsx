/** The menu's outline icons: one per page (by its address) and one per main point. */
import type { ReactNode } from "react";
import type { SectionKey } from "@/lib/nav/routes";

export const icon = (d: ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    className="size-5 shrink-0"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    {d}
  </svg>
);

/** One outline icon per menu entry. */
export const navIcons: Record<string, ReactNode> = {
  "/creative": icon(
    <>
      <path d="M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 0-4h-1a1 1 0 0 1 0-2h3a5 5 0 0 0 5-5c0-4-4-7-9-7z" />
      <path d="M7 10h.01M10 6h.01M15 7h.01" />
    </>,
  ),
  "/home": icon(<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />),
  "/community": icon(
    <>
      <path d="M21 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z" />
      <path d="M8 9h8M8 13h5" />
    </>,
  ),
  "/learning": icon(
    <>
      <path d="M2 9l10-5 10 5-10 5z" />
      <path d="M6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5" />
    </>,
  ),
  "/purchases": icon(
    <>
      <path d="M6 2h12v20l-3-2-3 2-3-2-3 2z" />
      <path d="M9 7h6M9 11h6M9 15h4" />
    </>,
  ),
  "/planner": icon(
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 11h18M9 16l2 2 4-4" />
    </>,
  ),
  "/flashcards": icon(
    <>
      <rect x="3" y="7" width="14" height="12" rx="2" />
      <path d="M7 3h12a2 2 0 0 1 2 2v10" />
    </>,
  ),
  "/my-documents": icon(
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 3v6h6M8 13h8M8 17h5" />
    </>,
  ),
  "/insights": icon(
    <>
      <path d="M3 3v18h18" />
      <path d="M8 17V11M13 17V7M18 17v-4" />
    </>,
  ),
  "/premium": icon(<path d="M12 2l3 6.5 7 1-5 4.8 1.2 7L12 18l-6.2 3.3L7 14.3 2 9.5l7-1z" />),
  "/my-courses": icon(
    <>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" />
      <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5M9 8h7M9 12h5" />
    </>,
  ),
  "/inbox": icon(
    <>
      <path d="M22 12h-6l-2 3h-4l-2-3H2" />
      <path d="M5.5 5.1L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z" />
    </>,
  ),
  "/live": icon(
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 11h18" />
    </>,
  ),
  "/mentor": icon(<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />),
  "/mentoring": icon(
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>,
  ),
  "/admin/mentoring": icon(
    <>
      <path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" />
      <path d="M7.5 7.5h.01" />
    </>,
  ),
  "/my-classes": icon(
    <>
      <path d="M3 21h18M5 21V10l7-5 7 5v11" />
      <path d="M10 21v-5h4v5M12 10.5h.01" />
    </>,
  ),
  "/lab": icon(
    <>
      <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3" />
      <path d="M7.5 14h9" />
    </>,
  ),
  "/downloads": icon(<path d="M12 3v12M7 10l5 5 5-5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />),
  "/trash": icon(
    <>
      <path d="M4 7h16M10 11v6M14 11v6" />
      <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
      <path d="M9 7V4h6v3" />
    </>,
  ),
  "/admin/reported-content": icon(
    <>
      <path d="M4 21V4" />
      <path d="M4 4h12l-2 4 2 4H4" />
    </>,
  ),
  "/help/reports": icon(
    <>
      <path d="M4 21V4" />
      <path d="M4 4h12l-2 4 2 4H4" />
    </>,
  ),
  "/admin/trash": icon(
    <>
      <path d="M4 7h16M10 11v6M14 11v6" />
      <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
      <path d="M9 7V4h6v3" />
    </>,
  ),
  "/notes": icon(
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 3v6h6M8 13h8M8 17h5" />
    </>,
  ),
  "/hubs": icon(
    <>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6.3" />
    </>,
  ),
  "/search": icon(
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </>,
  ),
  "/author": icon(
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </>,
  ),
  "/course-studio": icon(
    <>
      <path d="M12 3l9 4-9 4-9-4z" />
      <path d="M7 9.5V15c0 1.5 2.2 3 5 3s5-1.5 5-3V9.5" />
      <path d="M21 7v6" />
    </>,
  ),
  "/studio": icon(
    <>
      <rect x="2" y="6" width="14" height="12" rx="2" />
      <path d="M16 10l6-3v10l-6-3" />
      <circle cx="9" cy="12" r="2.5" />
    </>,
  ),
  "/presentations": icon(
    <>
      <rect x="2" y="3" width="20" height="13" rx="1.5" />
      <path d="M12 16v3M8 21h8M7 12l3-3 2 2 5-5" />
    </>,
  ),
  "/translate": icon(<path d="M4 5h8M8 3v2M10 5c0 4-3 7-6 8M6 8c1 2 3 4 6 5M13 21l4-9 4 9M14.5 18h5" />),
  "/whiteboard": icon(
    <>
      <rect x="3" y="3" width="18" height="13" rx="2" />
      <path d="M12 16v5M8 21h8M8 12l5.5-5.5 2 2L10 14H8z" />
    </>,
  ),
  "/diagrams": icon(
    <>
      <circle cx="5" cy="12" r="2.5" />
      <circle cx="19" cy="5" r="2.5" />
      <circle cx="19" cy="19" r="2.5" />
      <path d="M7.3 11L16.7 6M7.3 13l9.4 5" />
    </>,
  ),
  "/classes": icon(
    <>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" />
      <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
    </>,
  ),
  "/material-kits": icon(
    <>
      <path d="M21 8l-9-5-9 5 9 5z" />
      <path d="M3 8v8l9 5 9-5V8M12 13v8M7.5 5.5l9 5" />
    </>,
  ),
  "/knowledge-uploads": icon(
    <>
      <path d="M12 15V4M7 9l5-5 5 5" />
      <path d="M4 15v4a1 1 0 001 1h14a1 1 0 001-1v-4" />
    </>,
  ),
  "/admin/materials": icon(
    <>
      <path d="M8 6h13M8 12h13M8 18h13" />
      <path d="M3 6h.01M3 12h.01M3 18h.01" />
    </>,
  ),
  "/analytics": icon(<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />),
  "/compliance": icon(
    <>
      <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
      <path d="M8.5 12l2.5 2.5 4.5-5" />
    </>,
  ),
  "/admin/teams": icon(
    <>
      <circle cx="8" cy="9" r="3" />
      <circle cx="16" cy="9" r="3" />
      <path d="M2 20a6 6 0 0 1 12 0M10 20a6 6 0 0 1 12 0" />
    </>,
  ),
  "/admin/sign-in": icon(
    <>
      <circle cx="8" cy="15" r="4" />
      <path d="M11 12l9-9M17 6l3 3M15 8l2 2" />
    </>,
  ),
  "/tickets": icon(
    <>
      <path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 0 0-4z" />
      <path d="M14 5v14" strokeDasharray="2 2" />
    </>,
  ),
  "/admin": icon(
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" />
    </>,
  ),
  "/admin/people": icon(
    <>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6.3" />
    </>,
  ),
  "/admin/organisation": icon(
    <>
      <path d="M3 21h18M5 21V7l7-4 7 4v14" />
      <path d="M9 21v-6h6v6M9 10h.01M15 10h.01" />
    </>,
  ),
  "/admin/learners": icon(
    <>
      <path d="M2 9l10-5 10 5-10 5z" />
      <path d="M6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5" />
      <circle cx="19" cy="17" r="3" />
    </>,
  ),
  "/admin/plan": icon(
    <>
      <path d="M3 3v18h18" />
      <path d="M7 14l4-4 3 3 5-6" />
    </>,
  ),
  "/admin/sales": icon(
    <>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M2 10h20M6 15h4" />
    </>,
  ),
  "/admin/integrations": icon(<path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4" />),
  "/knowledge": icon(
    <>
      <ellipse cx="12" cy="5" rx="8" ry="3" />
      <path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
    </>,
  ),
  "/help": icon(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01" />
    </>,
  ),
  "/admin/security": icon(<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />),
  "/my-team": icon(
    <>
      <circle cx="12" cy="5.5" r="2.5" />
      <circle cx="5.5" cy="18.5" r="2.5" />
      <circle cx="18.5" cy="18.5" r="2.5" />
      <path d="M12 8v4M5.5 16v-4h13v4" />
    </>,
  ),
  "/evidence": icon(
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 3v6h6M9 15l2 2 4-4" />
    </>,
  ),
  "/development": icon(<path d="M3 17l6-6 4 4 8-8M15 7h6v6" />),
  "/people/skills": icon(
    <>
      <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />
      <path d="M3 21h18" />
    </>,
  ),
  "/people/evidence": icon(
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 3v6h6M9 15l2 2 4-4" />
    </>,
  ),
  "/admin/teams#rules": icon(
    <>
      <path d="M9 4h10M9 12h10M9 20h10" />
      <path d="M3 4l1.5 1.5L7 3M3 12l1.5 1.5L7 11M3 20l1.5 1.5L7 19" />
    </>,
  ),
  "/admin/people#employment": icon(
    <>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" />
    </>,
  ),
  "/": icon(
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5M8 11h6M11 8v6" />
    </>,
  ),
  "/evaluations": icon(<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z" />),
  "/reports": icon(
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V2.5h6V4M9 17v-3M12 17v-6M15 17v-4" />
    </>,
  ),
  "/retention": icon(
    <>
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <path d="M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8" />
      <circle cx="12" cy="14.5" r="3" />
      <path d="M12 13.2v1.3l.9.9" />
    </>,
  ),
  "/help/tickets": icon(
    <>
      <path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 0 0-4z" />
      <path d="M14 5v14" strokeDasharray="2 2" />
    </>,
  ),
};

/** One icon per main point of the menu. */
export const sectionIcons: Record<SectionKey, ReactNode> = {
  start: icon(<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />),
  learn: icon(
    <>
      <path d="M2 9l10-5 10 5-10 5z" />
      <path d="M6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5M22 9v6" />
    </>,
  ),
  teach: icon(
    <>
      <rect x="3" y="3" width="18" height="12" rx="1.5" />
      <path d="M12 15v3M8 21l4-3 4 3M7 11l3-3 2 2 4-4" />
    </>,
  ),
  exchange: icon(
    <>
      <path d="M21 11.5a7.5 7.5 0 0 1-10.9 6.7L5 19.5l1.3-4.4A7.5 7.5 0 1 1 21 11.5z" />
      <path d="M9 11.5h.01M13 11.5h.01M17 11.5h.01" />
    </>,
  ),
  people: icon(
    <>
      <circle cx="9" cy="7" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 11.6-4M17 21v-7M14 17l3-3 3 3" />
    </>,
  ),
  manage: icon(
    <>
      <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
      <circle cx="15" cy="6" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="17" cy="18" r="2" />
    </>,
  ),
  finance: icon(
    <>
      <rect x="2" y="6" width="20" height="13" rx="2" />
      <path d="M16 12.5h2M2 10h20M6 3.5h12" />
    </>,
  ),
};

/** A page's icon: by its address, its tab's page, or the same page outside the administration. */
export const iconOf = (href: string) => {
  const path = href.split("#")[0]!;
  return navIcons[href] ?? navIcons[path] ?? navIcons[path.replace(/^\/admin(?=\/)/, "")];
};
