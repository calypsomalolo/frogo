import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function htmlToPlainText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // Remove script and style elements
  doc.querySelectorAll('script, style, noscript').forEach((el) => el.remove());
  // Replace block elements with newlines
  doc.querySelectorAll('br, hr').forEach((el) => el.replaceWith('\n'));
  doc.querySelectorAll('p, div, h1, h2, h3, h4, h5, h6, li, tr, section, article, header, footer, nav').forEach((el) => {
    el.insertBefore(document.createTextNode('\n'), el.firstChild);
    el.appendChild(document.createTextNode('\n'));
  });
  // Collapse whitespace and trim
  let text = doc.body.textContent || '';
  text = text.replace(/\n{3,}/g, '\n\n').trim();
  return text;
}
