// Small line icons for the website editor, so its chrome does not depend on emoji.

const PATHS: Record<string, string> = {
  plus: "M12 5v14M5 12h14",
  box: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9",
  eyeOff: "M3 3l18 18M10 5.2A9 9 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.8M6.5 6.5C3.7 8.4 2 12 2 12s3.5 7 10 7a10 10 0 0 0 4-.8M10 10a3 3 0 0 0 4 4",
  history: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2",
  compose: "M11 4H4v16h16v-7M18 3l3 3-9 9H9v-3z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  book: "M4 5c3-1 5-1 8 1 3-2 5-2 8-1v14c-3-1-5-1-8 1-3-2-5-2-8-1zM12 6v14",
  mic: "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M5 11a7 7 0 0 0 14 0M12 18v3",
  translate: "M3 5h10M8 3v2M11 5c-1 5-4 8-8 10M5 9c1 3 4 5 7 6M13 21l4-10 4 10M14.5 17h5",
  up: "M12 19V5M6 11l6-6 6 6",
  globe: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18",
  sections: "M3 4h18v6H3zM3 14h18v6H3z",
  popup: "M3 5h18v14H3zM3 9h18",
  wireframe: "M3 4h18v16H3zM3 10h18M10 10v10",
  columns: "M3 4h18v16H3zM9 4v16M15 4v16",
  text: "M5 6V4h14v2M12 4v16M9 20h6",
  pointer: "M9 9l11 4-5 2-2 5zM5 3v3M3 5h3M13 3l-1 3M3 13l3-1",
  image: "M3 4h18v16H3zM8 9.5a1.5 1.5 0 1 0 .01 0M21 15l-5-5L5 20",
  sparkle: "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 3v4M17 5h4",
  mail: "M3 5h18v14H3zM3 7l9 6 9-6",
  share: "M18 8a3 3 0 1 0-.01 0M6 15a3 3 0 1 0-.01 0M18 22a3 3 0 1 0-.01 0M8.6 13.5l6.8 4M15.4 6.5l-6.8 4",
  folder: "M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  file: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7",
  cart: "M3 4h2l2.5 12h11L21 8H6M9 20a1 1 0 1 0 .01 0M18 20a1 1 0 1 0 .01 0",
  search: "M11 4a7 7 0 1 0 .01 0M20 20l-4-4",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  pages: "M6 3h9l4 4v14H6zM14 3v5h5",
  elements: "M12 3a9 9 0 1 0 .01 0M12 8v8M8 12h8",
  layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5",
  styles: "M12 3a9 9 0 1 0 0 18c2 0 1-3 2-4s4 1 6-1 1-13-8-13M7.5 11a1 1 0 1 0 .01 0M11 7.5a1 1 0 1 0 .01 0M15.5 8.5a1 1 0 1 0 .01 0",
  agent: "M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z",
  desktop: "M3 4h18v12H3zM8 20h8M12 16v4",
  tablet: "M6 3h12v18H6zM11 18h2",
  mobile: "M8 3h8v18H8zM11 18h2",
  layout: "M3 4h18v16H3zM3 10h18M9 10v10",
  code: "M8 7l-5 5 5 5M16 7l5 5-5 5",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7M12 9a3 3 0 1 0 .01 0",
  undo: "M9 7L4 12l5 5M4 12h10a6 6 0 0 1 6 6",
  redo: "M15 7l5 5-5 5M20 12H10a6 6 0 0 0-6 6",
  save: "M4 4h13l3 3v13H4zM8 4v5h7M8 20v-6h8v6",
  panel: "M3 4h18v16H3zM15 4v16",
  open: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  copy: "M8 8h12v12H8zM16 8V4H4v12h4",
};

export function EditorIcon({ name, size = 15 }: { name: string; size?: number }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <path d={PATHS[name] ?? PATHS.plus} />
    </svg>
  );
}
