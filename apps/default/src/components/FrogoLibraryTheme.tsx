import type { ReactNode } from 'react';

const LIBRARY_THEME_CSS = `
.frogo-library-theme {
  background: #FBF7EF !important;
  color: #111111 !important;
  color-scheme: light;
}
.frogo-library-theme button,
.frogo-library-theme a,
.frogo-library-theme input,
.frogo-library-theme select,
.frogo-library-theme textarea {
  color-scheme: light;
}
.frogo-library-theme button[class*="bg-black"],
.frogo-library-theme button[class*="bg-gray-7"],
.frogo-library-theme button[class*="bg-gray-8"],
.frogo-library-theme button[class*="bg-gray-9"],
.frogo-library-theme button[class*="bg-slate-7"],
.frogo-library-theme button[class*="bg-slate-8"],
.frogo-library-theme button[class*="bg-slate-9"],
.frogo-library-theme button[class*="bg-zinc-7"],
.frogo-library-theme button[class*="bg-zinc-8"],
.frogo-library-theme button[class*="bg-zinc-9"],
.frogo-library-theme button[class*="bg-amber-7"],
.frogo-library-theme button[class*="bg-emerald-7"],
.frogo-library-theme button[class*="bg-red-7"],
.frogo-library-theme button[class*="bg-[#"],
.frogo-library-theme button[class*="bg-["],
.frogo-library-theme button[class*="bg-sky-"],
.frogo-library-theme button[class*="bg-cyan-"],
.frogo-library-theme button[class*="bg-emerald-"],
.frogo-library-theme button[class*="bg-amber-"],
.frogo-library-theme button[class*="bg-red-"],
.frogo-library-theme button[class*="bg-indigo-"],
.frogo-library-theme button[style*="background"] {
  background: #FFFDF9 !important;
  color: #111111 !important;
  border: 1px solid #222222 !important;
}
.frogo-library-theme [class*="bg-black"],
.frogo-library-theme [class*="bg-gray-8"],
.frogo-library-theme [class*="bg-gray-9"],
.frogo-library-theme [class*="bg-slate-8"],
.frogo-library-theme [class*="bg-slate-9"],
.frogo-library-theme [class*="bg-zinc-8"],
.frogo-library-theme [class*="bg-zinc-9"],
.frogo-library-theme [class*="bg-[#0"],
.frogo-library-theme [class*="bg-[#1"] {
  background: #FFFDF9 !important;
  color: #111111 !important;
}
.frogo-library-theme [class*="text-white"],
.frogo-library-theme [class*="text-slate-"],
.frogo-library-theme [class*="text-zinc-"],
.frogo-library-theme [class*="text-gray-8"],
.frogo-library-theme [class*="text-gray-9"] {
  color: #111111 !important;
}
.frogo-library-theme [class*="border-white"],
.frogo-library-theme [class*="border-slate-"],
.frogo-library-theme [class*="border-zinc-"],
.frogo-library-theme [class*="border-gray-7"],
.frogo-library-theme [class*="border-gray-8"],
.frogo-library-theme [class*="border-gray-9"] {
  border-color: #D6D1C8 !important;
}
.frogo-library-theme [style*="rgba(8"],
.frogo-library-theme [style*="rgba(15"],
.frogo-library-theme [style*="rgba(20"],
.frogo-library-theme [style*="linear-gradient(180deg"],
.frogo-library-theme [style*="linear-gradient(145deg"] {
  background: #FFFDF9 !important;
  color: #111111 !important;
}
.frogo-library-theme [style*="#D4C5A0"],
.frogo-library-theme [style*="#8B7355"],
.frogo-library-theme [style*="#FCA5A5"] {
  color: #111111 !important;
}
.frogo-library-theme input,
.frogo-library-theme select,
.frogo-library-theme textarea {
  background: #FFFFFF !important;
  color: #111111 !important;
  border-color: #BDB8AF !important;
}
.frogo-library-theme button:hover,
.frogo-library-theme a:hover {
  background-color: #F2EEE6 !important;
  color: #111111 !important;
}
`;

function installGlobalLibraryTheme() {
  if (typeof document === 'undefined' || document.getElementById('frogo-library-theme-style')) return;
  const style = document.createElement('style');
  style.id = 'frogo-library-theme-style';
  style.textContent = LIBRARY_THEME_CSS;
  document.head.appendChild(style);

  const libraryTitles = [
    'Captain\'s Library',
    'Manifest Library',
    'Compliance Library',
    'Commission Reports',
    'Completed Maintenance History',
    'Maintenance Briefing',
    'Documents',
    'Permit Documents',
    'Incident Reports',
    'Safety Inspection',
    'Quarterly Drills',
    'All Reports',
    'Export Monthly Book',
    'Delete Document?',
    'All Documents',
  ];
  const markLibraries = () => {
    document.querySelectorAll<HTMLElement>('.fixed').forEach((element) => {
      const text = element.textContent ?? '';
      if (libraryTitles.some((title) => text.includes(title))) element.classList.add('frogo-library-theme');
    });
  };
  markLibraries();
  new MutationObserver(markLibraries).observe(document.body, { childList: true, subtree: true });
}

installGlobalLibraryTheme();

export function FrogoLibraryTheme({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`frogo-library-theme ${className}`.trim()}>
      <style>{LIBRARY_THEME_CSS}</style>
      {children}
    </div>
  );
}
