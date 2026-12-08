// Manufacturer reference for Calypso's main engines: the engine photograph, the
// ratings-sheet specifications, the fold-out technical detail from page two, and
// the original document itself.
//
// Read-only. Nothing here writes to the library row, the Captain's Log, the
// maintenance schedule or a work order, so the manufacturer facts can never
// overwrite the vessel's own records.
import { useState } from 'react';
import { ChevronDown, ExternalLink, FileText } from 'lucide-react';
import {
  QSK19_DIMENSIONS,
  QSK19_MANUAL,
  QSK19_OPTIONAL_EQUIPMENT,
  QSK19_PHOTO,
  QSK19_SPECS,
  QSK19_SYSTEM_DETAILS,
} from '@/lib/cumminsQsk19';

const gold = '#C6A86A';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2">
      <dt className="text-[10px] font-black uppercase tracking-[0.12em] text-gray-500">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-extrabold text-black">{value}</dd>
    </div>
  );
}

/** The manufacturer engine image, shown at the top of the card. */
export function CumminsEnginePhoto() {
  return (
    <figure className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div className="aspect-[16/10] w-full bg-white">
        <img
          src={QSK19_PHOTO.src}
          alt={QSK19_PHOTO.alt}
          loading="lazy"
          className="h-full w-full object-contain"
        />
      </div>
      <figcaption className="border-t border-gray-200 px-3 py-2 text-[11px] font-semibold text-gray-600">
        {QSK19_PHOTO.caption}
      </figcaption>
    </figure>
  );
}

/** Ratings-sheet specifications and manufacturer reference dimensions. */
export function CumminsSpecifications() {
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {QSK19_SPECS.map((spec) => <Row key={spec.label} label={spec.label} value={spec.value} />)}
      </dl>

      <div className="rounded-xl border border-gray-200 bg-[#FDF8EC] p-3">
        <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[#8A6B2E]">
          Manufacturer reference dimensions
        </p>
        <dl className="mt-2 grid grid-cols-2 gap-2">
          {QSK19_DIMENSIONS.map((spec) => <Row key={spec.label} label={spec.label} value={spec.value} />)}
        </dl>
        <p className="mt-2 text-[11px] font-semibold text-gray-700">
          Manufacturer reference only. Fitted dimensions and weight vary with the selected engine configuration and installation.
        </p>
      </div>
    </div>
  );
}

/** Page two, folded away until the operator asks for it. */
export function CumminsTechnicalDetails() {
  const [open, setOpen] = useState(false);
  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex min-h-12 w-full items-center justify-between gap-3 px-3 text-left active:bg-gray-50"
      >
        <span className="min-w-0">
          <span className="block text-sm font-black text-black">Manufacturer Technical Details</span>
          <span className="mt-0.5 block text-[11px] font-semibold text-gray-500">From page two of the ratings sheet</span>
        </span>
        <ChevronDown
          size={18}
          aria-hidden="true"
          className={`shrink-0 text-gray-500 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div className="border-t border-gray-200 px-3 pb-3 pt-2">
          <p className="text-[10px] font-black uppercase tracking-[0.14em] text-gray-500">Features and benefits</p>
          <dl className="mt-2 divide-y divide-gray-100">
            {QSK19_SYSTEM_DETAILS.map((item) => (
              <div key={item.title} className="py-2">
                <dt className="text-sm font-extrabold text-black">{item.title}</dt>
                <dd className="mt-0.5 text-xs font-semibold leading-5 text-gray-700">{item.detail}</dd>
              </div>
            ))}
          </dl>

          <div className="mt-3 rounded-lg border border-gray-200 bg-[#F7F8FA] p-3">
            <p className="text-[10px] font-black uppercase tracking-[0.14em] text-gray-500">Optional equipment available</p>
            <p className="mt-1 text-[11px] font-semibold text-gray-600">
              Listed by Cummins as available for this engine. The sheet does not confirm which of these are fitted to Calypso, so treat them as options to verify against the engine, not as fitted equipment.
            </p>
            <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
              {QSK19_OPTIONAL_EQUIPMENT.map((item) => (
                <li key={item} className="flex gap-2 text-xs font-semibold text-gray-800">
                  <span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-gray-500" />
                  <span className="min-w-0 break-words">{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

/** The original manufacturer document: one file, opened from either engine card. */
export function CumminsManufacturerDocument() {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3">
      <div className="flex min-w-0 gap-2">
        <FileText size={18} className="mt-0.5 shrink-0 text-gray-500" aria-hidden="true" />
        <div className="min-w-0">
          <p className="break-words text-sm font-extrabold text-black">{QSK19_MANUAL.title}</p>
          <p className="mt-0.5 text-[11px] font-semibold text-gray-600">{QSK19_MANUAL.subtitle}</p>
          <p className="mt-1 break-all text-[11px] font-semibold text-gray-500">{QSK19_MANUAL.fileName}</p>
          <p className="mt-0.5 break-all text-[11px] font-semibold text-gray-500">Source: Dropbox {QSK19_MANUAL.dropboxPath}</p>
        </div>
      </div>
      <a
        href={QSK19_MANUAL.url}
        target="_blank"
        rel="noreferrer"
        className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border text-sm font-black text-[#17212B] active:opacity-80"
        style={{ borderColor: gold, backgroundColor: '#FDF8EC' }}
      >
        <ExternalLink size={16} aria-hidden="true" />Open Manual
      </a>
      <p className="mt-2 text-[11px] font-semibold text-gray-600">
        Opens the complete two-page manufacturer document. The same file serves both main engine cards; it is stored once.
      </p>
    </div>
  );
}
