import { createElement, useMemo, useState, type ReactNode } from 'react';
import { PdfViewer } from './PdfViewer';

type Props = { title: string; html: string; originalPdfUrl: string; onBack: () => void; onReportError: () => void };
const allowed = new Set(['H1', 'H2', 'H3', 'P', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'BLOCKQUOTE', 'BR', 'STRONG', 'EM', 'HR']);

function sanitize(html: string): Element[] {
  const parser = new DOMParser();
  const document = parser.parseFromString(html, 'text/html');
  document.querySelectorAll('*').forEach((element) => {
    if (!allowed.has(element.tagName)) { element.replaceWith(...Array.from(element.childNodes)); return; }
    Array.from(element.attributes).forEach((attribute) => element.removeAttribute(attribute.name));
  });
  return Array.from(document.body.children);
}

function renderNode(node: Node, key: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (!(node instanceof Element) || !allowed.has(node.tagName)) return null;
  const tag = node.tagName.toLowerCase();
  const children = Array.from(node.childNodes).map((child, index) => renderNode(child, `${key}-${index}`));
  return createElement(tag, { key }, children);
}

export function ComplianceRichHtmlViewer({ title, html, originalPdfUrl, onBack, onReportError }: Props) {
  const [query, setQuery] = useState('');
  const [original, setOriginal] = useState(false);
  const safeNodes = useMemo(() => sanitize(html), [html]);
  const print = () => window.print();
  const download = () => { const blob = new Blob([html], { type: 'text/html' }); const href = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = href; link.download = `${title || 'compliance-document'}.html`; link.click(); URL.revokeObjectURL(href); };
  const share = async () => { if (!navigator.share) return; try { await navigator.share({ title, text: 'Searchable compliance viewing copy' }); } catch { } };
  const hasQuery = query.trim().length > 0;
  return <div className="fixed inset-0 z-[120] flex flex-col bg-[#f8fafc] text-slate-900"><header className="flex min-h-16 items-center gap-2 border-b border-slate-200 bg-white px-3"><button onClick={onBack} className="min-h-11 rounded-xl px-3 text-xs font-bold">Back</button><div className="min-w-0 flex-1"><p className="truncate text-sm font-black">{title || 'OCR Viewing Copy'}</p><p className="text-[10px] font-bold uppercase tracking-wider text-sky-700">Searchable viewing copy</p></div><button onClick={() => setOriginal((value) => !value)} className="min-h-11 rounded-xl border border-slate-300 px-3 text-xs font-bold">{original ? 'Viewing Copy' : 'Original PDF'}</button></header>{original ? <div className="relative min-h-0 flex-1"><PdfViewer src={originalPdfUrl} title={title} /></div> : <><div className="border-b border-slate-200 bg-white p-3"><label className="sr-only" htmlFor="compliance-search">Search document</label><input id="compliance-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search document text" className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm" />{hasQuery && <p className="mt-2 text-xs text-slate-500">Use your browser’s in-page find for highlighted matches.</p>}</div><main className="min-h-0 flex-1 overflow-y-auto bg-slate-100 p-3 sm:p-6"><article className="mx-auto max-w-3xl rounded-2xl bg-white p-5 shadow-sm sm:p-10"><div className="compliance-rich-html text-[16px] leading-7 text-slate-800">{safeNodes.map((node, index) => renderNode(node, `node-${index}`))}</div></article></main></>}<footer className="grid grid-cols-4 gap-2 border-t border-slate-200 bg-white p-3"><button onClick={print} className="min-h-11 rounded-xl border border-slate-300 text-xs font-bold">Print</button><button onClick={() => void share()} className="min-h-11 rounded-xl border border-slate-300 text-xs font-bold">Share</button><button onClick={download} className="min-h-11 rounded-xl border border-slate-300 text-xs font-bold">Download</button><button onClick={onReportError} className="min-h-11 rounded-xl border border-red-200 text-xs font-bold text-red-700">Report OCR Error</button></footer></div>;
}
