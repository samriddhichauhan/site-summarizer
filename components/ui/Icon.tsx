import React from "react";

/** Line icons on a 24px grid. Each entry is the inside of one <svg>. */
const PATHS = {
  home: <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" />,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.4 3.7 5.2 3.7 8.5s-1.2 6.1-3.7 8.5c-2.5-2.4-3.7-5.2-3.7-8.5s1.2-6.1 3.7-8.5z" /></>,
  crawl: <><rect x="9" y="3.5" width="6" height="5" rx="1.2" /><rect x="3" y="15.5" width="6" height="5" rx="1.2" /><rect x="15" y="15.5" width="6" height="5" rx="1.2" /><path d="M12 8.5V12M6 15.5V13a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v2.5" /></>,
  activity: <path d="M3 12h4l3-7.5 4 15 3-7.5h4" />,
  article: <><path d="M6 3.5h8l4.5 4.5V19.5a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z" /><path d="M13.5 3.8V8.5h4.7M8.5 12.5h7M8.5 16h5" /></>,
  database: <><ellipse cx="12" cy="6" rx="7.5" ry="2.8" /><path d="M4.5 6v12c0 1.55 3.35 2.8 7.5 2.8s7.5-1.25 7.5-2.8V6M4.5 12c0 1.55 3.35 2.8 7.5 2.8s7.5-1.25 7.5-2.8" /></>,
  sparkles: <><path d="M11 4.5 12.7 9.3 17.5 11l-4.8 1.7L11 17.5l-1.7-4.8L4.5 11l4.8-1.7z" /><path d="M18.5 15.5v4M16.5 17.5h4M18.5 3.5v3M17 5h3" /></>,
  workflow: <><rect x="3.5" y="3.5" width="7" height="6" rx="1.4" /><rect x="13.5" y="14.5" width="7" height="6" rx="1.4" /><path d="M7 9.5v5a3 3 0 0 0 3 3h3.5" /></>,
  plug: <path d="M9 3.5v4.5M15 3.5v4.5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0zM12 17v3.5" />,
  key: <><circle cx="8" cy="15.5" r="4" /><path d="m11 12.5 8.5-8.5M16 7.5l2.5 2.5M13.5 10l1.8 1.8" /></>,
  terminal: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="m7.5 9.5 3 2.5-3 2.5M13 15h3.5" /></>,
  layers: <path d="m12 3.5 8.5 4.5L12 12.5 3.5 8zM3.5 12l8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5" />,
  folder: <path d="M3.5 6.5a1 1 0 0 1 1-1h5l2 2.5h8a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.3-4.3" /></>,
  sun: <><circle cx="12" cy="12" r="3.8" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" /></>,
  moon: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />,
  device: <><rect x="3.5" y="4.5" width="17" height="11.5" rx="1.8" /><path d="M9 20h6M12 16v4" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  panel: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M9.5 4.5v15" /></>,
  user: <><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20c.9-3.6 3.8-5.5 7.5-5.5s6.6 1.9 7.5 5.5" /></>,
  logout: <path d="M10 4.5H5.5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1H10M15 8l4 4-4 4M19 12H9.5" />,
  refresh: <path d="M20 11.5A8 8 0 0 0 5.8 7L4 9M4 4.5V9h4.5M4 12.5A8 8 0 0 0 18.2 17l1.8-2M20 19.5V15h-4.5" />,
  external: <path d="M14 4.5h5.5V10M19.5 4.5 11 13M18 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1H10" />,
  alert: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.8v5M12 16.2v.01" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.2 2" /></>,
  inbox: <path d="m3.5 13 3-7.5a1 1 0 0 1 1-.7h9a1 1 0 0 1 1 .7l3 7.5v5.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1zM3.5 13H9a3 3 0 0 0 6 0h5.5" />,
  chevronDown: <path d="m6.5 9.5 5.5 5.5 5.5-5.5" />,
  chevronRight: <path d="m9.5 6.5 5.5 5.5-5.5 5.5" />,
  arrowRight: <path d="M5 12h14M13 6l6 6-6 6" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  chevronLeft: <path d="m14.5 6.5-5.5 5.5 5.5 5.5" />,
  arrowUp: <path d="M12 19V5M6 11l6-6 6 6" />,
  arrowDown: <path d="M12 5v14M6 13l6 6 6-6" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  trash: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12a1 1 0 0 0 1 1h7.4a1 1 0 0 0 1-1l.8-12M10 11v5M14 11v5" />,
  edit: <path d="M4.5 19.5h4L19 9l-4-4L4.5 15.5zM12.5 7.5l4 4" />,
  download: <path d="M12 4v11M7 10.5l5 5 5-5M4.5 19.5h15" />,
  copy: <><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2" /><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" /></>,
  send: <path d="M4.5 12 20 4.5 15.5 20l-3.5-6.5zM12 13.5l8-9" />,
  play: <path d="M7.5 5v14l11.5-7z" />,
  pause: <path d="M8.5 5v14M15.5 5v14" />,
  star: <path d="m12 4 2.5 5.1 5.6.8-4 4 .9 5.6-5-2.7-5 2.7.9-5.6-4-4 5.6-.8z" />,
  starFilled: <path fill="currentColor" d="m12 4 2.5 5.1 5.6.8-4 4 .9 5.6-5-2.7-5 2.7.9-5.6-4-4 5.6-.8z" />,
  filter: <path d="M4 6.5h16M7 12h10M10 17.5h4" />,
  columns: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M9.2 4.5v15M14.8 4.5v15" /></>,
  share: <path d="M12 15V4M8 7.5 12 4l4 3.5M6 11.5H5v8h14v-8h-1" />,
  book: <path d="M12 6.5C10 5 7 4.5 4 5v13.5c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5zM12 6.5V20" />,
  broom: <path d="M14 4v6M9.5 10h9l1.5 9.5H8zM12 19.5V16M16 19.5V16M4 6.5h4M4 10h2.5M4 13.5h2" />,
  undo: <path d="M9 14 4.5 9.5 9 5M5 9.5h9a5 5 0 0 1 0 10h-3" />,
  save: <path d="M5.5 4.5h11l3 3v12h-14a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1zM8 4.5V9h7V4.5M8 19.5V14h8v5.5" />,
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "h-4 w-4" }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {PATHS[name]}
    </svg>
  );
}
