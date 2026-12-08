import * as React from 'react';
import { useState } from 'react';
import InventoryInvoiceCapture from './InventoryInvoiceCapture';
import InventoryReceivingHistory from './InventoryReceivingHistory';
import InventoryProductCatalog from './InventoryProductCatalog';
import InvoiceExtractionReview from './InvoiceExtractionReview';
import InventoryStockDashboard from './InventoryStockDashboard';
import InventoryReorderCenter from './InventoryReorderCenter';
import InventoryStockCounts from './InventoryStockCounts';
import InventoryStockUsage from './InventoryStockUsage';
import InventoryVerificationConsole from './InventoryVerificationConsole';
import LiquorComplianceReport from './LiquorComplianceReport';
import MauiLiquorModule from './MauiLiquorModule';
import InventoryLedgerReconcile from './InventoryLedgerReconcile';
import InventoryApprovalQueue from './InventoryApprovalQueue';
import InventoryReports from './InventoryReports';
import { useGenesisRole } from '@/lib/genesis-auth';
import type { InvoiceRecord, InvoiceSource } from '@/lib/inventoryInvoices';
import type { LocationId } from '@/lib/inventoryStock';

/* FROGos inventory shell — navigation only, no data layer yet.
   Mirrors the dashboard's warm-sand mobile palette and iPhone safe areas. */

const A = '#00A8C6';
const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';

type InventoryScreen =
  | { name: 'dashboard' }
  | { name: 'goods-receiving' }
  | { name: 'capture'; source: InvoiceSource }
  | { name: 'history' }
  | { name: 'reading'; record: InvoiceRecord }
  | { name: 'catalog' }
  | { name: 'stock-dashboard' }
  | { name: 'reorder-center' }
  | { name: 'counts'; locationId?: LocationId }
  | { name: 'usage'; locationId?: LocationId }
  | { name: 'liquor-compliance' }
  | { name: 'liquor-module' }
  | { name: 'ledger-reconcile' }
  | { name: 'approval-queue' }
  | { name: 'reports' }
  | { name: 'placeholder'; tileId: string };

type Tile = {
  id: string;
  title: string;
  description: string;
  accent: string;
  iconPath: string;
};

const TILES: Tile[] = [
  {
    id: 'goods-receiving',
    title: 'Goods Receiving',
    description: 'Scan or upload an invoice',
    accent: '#00a8c6',
    iconPath: 'M20 7l-8-4-8 4 8 4 8-4z M4 7v10l8 4 8-4V7 M12 11v10',
  },
  {
    id: 'product-catalog',
    title: 'Product Catalog',
    description: 'All stocked items',
    accent: '#0d9488',
    iconPath: 'M3 3h18v6H3z M3 13h8v8H3z M15 13h6v8h-6z',
  },
  {
    id: 'inventory-counts',
    title: 'Inventory Counts',
    description: 'Stock on hand by location',
    accent: '#2563eb',
    iconPath: 'M9 11l3 3 8-8 M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9',
  },
  {
    id: 'purchase-orders',
    title: 'Purchase Orders',
    description: 'Open and closed orders',
    accent: '#d97706',
    iconPath: 'M6 2h9l5 5v15a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z M14 2v6h6 M9 13h6 M9 17h6',
  },
  {
    id: 'receiving-history',
    title: 'Receiving History',
    description: 'Past deliveries and invoices',
    accent: '#7c3aed',
    iconPath: 'M3 3v18h18 M7 15l4-4 3 3 5-6',
  },
  {
    id: 'inventory-analytics',
    title: 'Inventory Analytics',
    description: 'Stock levels and activity',
    accent: '#0891b2',
    iconPath: 'M18 20V10 M12 20V4 M6 20v-6',
  },
  {
    id: 'reorder-center',
    title: 'Reorder Center',
    description: 'What to order, and seasonality',
    accent: '#0b8a5f',
    iconPath: 'M3 3v18h18 M7 14l3-4 3 3 4-6 M17 7h4v4',
  },
  {
    id: 'stock-usage',
    title: 'Stock Usage',
    description: 'Log what was used aboard',
    accent: '#b4531f',
    iconPath: 'M20 12V8H6a2 2 0 0 1 0-4h12v4 M4 6v12a2 2 0 0 0 2 2h14v-4 M18 12a2 2 0 0 0 0 4h4v-4z',
  },
];

function Shell({ title, subtitle, onBack, children }: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-[9910] flex flex-col"
      style={{ background: 'linear-gradient(180deg, #faf5eb 0%, #fdf0e4 42%, #e2f2f6 100%)' }}
    >
      <header
        className="shrink-0 border-b px-4 pb-3"
        style={{
          paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)',
          borderColor: HAIRLINE,
          background: 'linear-gradient(180deg, rgba(255,255,255,0.96) 0%, rgba(253,250,243,0.92) 100%)',
        }}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-[15px] font-bold transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2"
            style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
            Back
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: A }}>Inventory</p>
            <h1 className="truncate text-[19px] font-bold leading-tight" style={{ color: INK }}>{title}</h1>
            {subtitle && <p className="mt-0.5 truncate text-[11px]" style={{ color: SUB }}>{subtitle}</p>}
          </div>
        </div>
      </header>
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 20px), 20px)' }}
      >
        {children}
      </div>
    </div>
  );
}

function TileCard({ tile, onOpen, wide }: { tile: Tile; onOpen: () => void; wide?: boolean }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`relative flex w-full overflow-hidden rounded-[18px] border text-left transition-transform duration-200 active:scale-[0.985] ${wide ? 'min-h-[104px] items-center gap-3.5 px-4 py-4' : 'min-h-[128px] flex-col justify-between px-3.5 py-3.5'}`}
      style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)', boxShadow: '0 2px 8px rgba(15,47,79,0.06)' }}
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: tile.accent }} />
      {wide ? (
        <>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: `${tile.accent}14` }}>
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke={tile.accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={tile.iconPath} /></svg>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-bold leading-tight" style={{ color: INK }}>{tile.title}</span>
            <span className="mt-0.5 block truncate text-[12px] leading-tight" style={{ color: SUB }}>{tile.description}</span>
          </span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8aa4b5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><polyline points="9 18 15 12 9 6" /></svg>
        </>
      ) : (
        <>
          <span className="flex w-full items-start justify-between">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl" style={{ background: `${tile.accent}14` }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={tile.accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={tile.iconPath} /></svg>
            </span>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#8aa4b5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-1 shrink-0"><polyline points="9 18 15 12 9 6" /></svg>
          </span>
          <span className="min-w-0">
            <span className="block text-[13.5px] font-bold leading-tight" style={{ color: INK }}>{tile.title}</span>
            <span className="mt-1 block text-[11px] leading-snug" style={{ color: SUB }}>{tile.description}</span>
          </span>
        </>
      )}
    </button>
  );
}

function GoodsReceiving({ onBack, onOpen }: { onBack: () => void; onOpen: (tileId: string) => void }) {
  const actions = [
    {
      key: 'scan',
      title: 'Scan Invoice',
      description: 'Point the camera at a supplier invoice',
      accent: A,
      iconPath: 'M3 7V5a2 2 0 0 1 2-2h2 M17 3h2a2 2 0 0 1 2 2v2 M21 17v2a2 2 0 0 1-2 2h-2 M7 21H5a2 2 0 0 1-2-2v-2 M3 12h18',
    },
    {
      key: 'upload',
      title: 'Upload Invoice',
      description: 'Choose a photo or PDF from this device',
      accent: '#0d9488',
      iconPath: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M17 8l-5-5-5 5 M12 3v12',
    },
  ];

  return (
    <Shell title="Goods Receiving" subtitle="Bring in a supplier invoice" onBack={onBack}>
      <div className="space-y-3">
        {actions.map((a) => (
          <button
            key={a.key}
            type="button"
            onClick={() => onOpen(a.key === 'scan' ? 'scan-invoice' : 'upload-invoice')}
            className="relative flex min-h-[104px] w-full items-center gap-3.5 overflow-hidden rounded-[18px] border px-4 py-4 text-left transition-transform duration-200 active:scale-[0.985]"
            style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)', boxShadow: '0 2px 8px rgba(15,47,79,0.06)' }}
          >
            <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: a.accent }} />
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: `${a.accent}14` }}>
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke={a.accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={a.iconPath} /></svg>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold leading-tight" style={{ color: INK }}>{a.title}</span>
              <span className="mt-0.5 block text-[12px] leading-snug" style={{ color: SUB }}>{a.description}</span>
            </span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8aa4b5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><polyline points="9 18 15 12 9 6" /></svg>
          </button>
        ))}
      </div>

      <p className="mt-4 rounded-xl border px-3.5 py-3 text-[11px] leading-relaxed" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.7)', color: SUB }}>
        Photos and files you add here are saved to Receiving History. Open any invoice from there to read it, check the lines, match them to stock, and approve the quantities you actually received.
      </p>
    </Shell>
  );
}

const PLACEHOLDER_COPY: Record<string, string> = {
  'product-catalog': 'The master list of items you stock, with suppliers, units and par levels.',
  'inventory-counts': 'Count stock on hand per vessel and location, and flag what is running low.',
  'purchase-orders': 'Raise orders, track what is on the way, and close them out when they land.',
  'receiving-history': 'Every past delivery with its invoice, so you can check back on a supplier.',
  'inventory-analytics': 'Stock levels, deliveries and adjustments across the fleet.',
  'scan-invoice': 'Camera capture of a supplier invoice opens from Goods Receiving.',
  'upload-invoice': 'Uploading a photo or PDF of an invoice opens from Goods Receiving.',
};

function Placeholder({ tileId, onBack }: { tileId: string; onBack: () => void }) {
  const tile = TILES.find(t => t.id === tileId);
  const title = tile?.title
    ?? (tileId === 'scan-invoice' ? 'Scan Invoice' : tileId === 'upload-invoice' ? 'Upload Invoice' : 'Coming soon');
  const copy = PLACEHOLDER_COPY[tileId] ?? 'This part of inventory is not built yet.';

  return (
    <Shell title={title} onBack={onBack}>
      <div className="flex flex-col items-center rounded-[18px] border px-5 py-10 text-center" style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' }}>
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl" style={{ background: `${A}12` }}>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={A} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v4 M12 16h.01" />
          </svg>
        </span>
        <p className="mt-4 text-[15px] font-bold" style={{ color: INK }}>Not built yet</p>
        <p className="mt-1.5 max-w-[28ch] text-[12px] leading-relaxed" style={{ color: SUB }}>{copy}</p>
      </div>
      <button
        type="button"
        onClick={onBack}
        className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border text-[14px] font-bold transition-transform active:scale-[0.98]"
        style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
      >
        Back
      </button>
    </Shell>
  );
}

export function InventoryDashboard({ onClose, capturedBy = '' }: { onClose: () => void; capturedBy?: string }) {
  const [screen, setScreen] = useState<InventoryScreen>({ name: 'dashboard' });
  const role = useGenesisRole();
  const [resume, setResume] = useState<InvoiceRecord | null>(null);
  const [historyNotice, setHistoryNotice] = useState('');

  const goHome = () => setScreen({ name: 'dashboard' });
  const openTile = (tileId: string) => {
    if (tileId === 'goods-receiving') setScreen({ name: 'goods-receiving' });
    else if (tileId === 'receiving-history') setScreen({ name: 'history' });
    else if (tileId === 'product-catalog') setScreen({ name: 'catalog' });
    else if (tileId === 'inventory-counts') setScreen({ name: 'counts' });
    else if (tileId === 'stock-usage') setScreen({ name: 'usage' });
    else if (tileId === 'inventory-analytics') setScreen({ name: 'stock-dashboard' });
    else if (tileId === 'reorder-center') setScreen({ name: 'reorder-center' });
    else setScreen({ name: 'placeholder', tileId });
  };

  if (screen.name === 'goods-receiving') {
    return (
      <GoodsReceiving
        onBack={onClose}
        onOpen={(tileId) => {
          setResume(null);
          if (tileId === 'scan-invoice') setScreen({ name: 'capture', source: 'scan' });
          else if (tileId === 'upload-invoice') setScreen({ name: 'capture', source: 'upload' });
          else setScreen({ name: 'placeholder', tileId });
        }}
      />
    );
  }

  if (screen.name === 'capture') {
    return (
      <InventoryInvoiceCapture
        mode={screen.source}
        capturedBy={capturedBy || 'Crew member'}
        resume={resume}
        onBack={() => setScreen({ name: 'goods-receiving' })}
        onSaved={() => setScreen({ name: 'history' })}
        onRead={(record) => setScreen({ name: 'reading', record })}
        onDeleted={(notice) => {
          setResume(null);
          setHistoryNotice(notice);
          setScreen({ name: 'history' });
        }}
      />
    );
  }

  if (screen.name === 'history') {
    return (
      <InventoryReceivingHistory
        onBack={goHome}
        initialNotice={historyNotice}
        onNoticeShown={() => setHistoryNotice('')}
        onResume={(record) => {
          setResume(record);
          setScreen({ name: 'capture', source: record.source });
        }}
        onRead={(record) => setScreen({ name: 'reading', record })}
      />
    );
  }

  if (screen.name === 'reading') {
    return (
      <InvoiceExtractionReview
        record={screen.record}
        capturedBy={capturedBy || 'Crew member'}
        onBack={() => setScreen({ name: 'history' })}
        onSaved={(notice) => {
          setResume(null);
          setHistoryNotice(notice);
        }}
      />
    );
  }

  if (screen.name === 'catalog') {
    return <InventoryProductCatalog onBack={goHome} />;
  }

  if (screen.name === 'liquor-compliance') {
    return (
      <Shell title="Liquor Compliance Reports" subtitle="Maui County DLC-028(h)" onBack={goHome}>
        <LiquorComplianceReport onBack={goHome} />
      </Shell>
    );
  }

  if (screen.name === 'liquor-module') {
    if (role !== 'admin') {
      return (
        <Shell title="Maui Liquor Commission" subtitle="Class 9 Annual Gross Liquor Sales Report" onBack={goHome}>
          <div className="rounded-[16px] border p-6 text-[13px]" style={{ borderColor: '#f1cfa4', background: '#fdf1e0', color: '#a45a06' }}>
            This report is restricted to authorized management personnel. Ask the app owner for access.
          </div>
        </Shell>
      );
    }
    return (
      <Shell title="Maui Liquor Commission" subtitle="Class 9 Annual Gross Liquor Sales Report" onBack={goHome}>
        <MauiLiquorModule onBack={goHome} />
      </Shell>
    );
  }

  if (screen.name === 'ledger-reconcile') {
    return (
      <Shell title="Ledger Reconciliation" subtitle="Goods received vs. perpetual ledger" onBack={goHome}>
        <InventoryLedgerReconcile onBack={goHome} />
      </Shell>
    );
  }

  if (screen.name === 'approval-queue') {
    return (
      <Shell title="Receiving Approval Queue" subtitle="Crew submissions waiting for manager approval" onBack={goHome}>
        <InventoryApprovalQueue onBack={goHome} />
      </Shell>
    );
  }

  if (screen.name === 'reports') {
    return (
      <Shell title="Inventory Reports" subtitle="Current, receiving, counts, movement and purchasing" onBack={goHome}>
        <InventoryReports onBack={goHome} />
      </Shell>
    );
  }

  if (screen.name === 'placeholder' && screen.tileId === 'verify-2b1') {
    return <InventoryVerificationConsole onBack={goHome} />;
  }

  if (screen.name === 'counts') {
    return (
      <InventoryStockCounts
        onBack={goHome}
        capturedBy={capturedBy || 'Crew member'}
        initialLocation={screen.locationId}
      />
    );
  }

  if (screen.name === 'usage') {
    return (
      <InventoryStockUsage
        onBack={goHome}
        capturedBy={capturedBy || 'Crew member'}
        initialLocation={screen.locationId}
      />
    );
  }

  if (screen.name === 'reorder-center') {
    return <InventoryReorderCenter onBack={goHome} />;
  }

  if (screen.name === 'stock-dashboard') {
    return (
      <InventoryStockDashboard
        onBack={goHome}
        onOpenCounts={(locationId) => setScreen({ name: 'counts', locationId })}
        onOpenUsage={(locationId) => setScreen({ name: 'usage', locationId })}
      />
    );
  }

  if (screen.name === 'placeholder') {
    return <Placeholder tileId={screen.tileId} onBack={goHome} />;
  }

  const primary = TILES[0];
  const rest = TILES.slice(1);

  return (
    <Shell title="Inventory" subtitle="Fleet stock and supplies" onBack={onClose}>
      <div className="space-y-3">
        <TileCard tile={primary} wide onOpen={() => openTile(primary.id)} />
        <section className="grid grid-cols-2 gap-3" aria-label="Inventory sections">
          {rest.map((tile) => (
            <TileCard key={tile.id} tile={tile} onOpen={() => openTile(tile.id)} />
          ))}
        </section>
      </div>

      <button
        type="button"
        onClick={() => setScreen({ name: 'reports' })}
        className="mt-5 flex min-h-11 w-full items-center justify-center rounded-xl border text-[12px] font-bold"
        style={{ borderColor: '#b8d8e2', background: '#eef7fa', color: '#0b6e86' }}
      >
        Inventory Reports
      </button>

      {role === 'admin' && (
        <>
          <button
            type="button"
            onClick={() => setScreen({ name: 'liquor-module' })}
            className="mt-5 flex min-h-11 w-full items-center justify-center rounded-xl border text-[12px] font-bold"
            style={{ borderColor: '#b8d8e2', background: '#eef7fa', color: '#0b6e86' }}
          >
            Maui Liquor Commission — DLC-028(h)
          </button>
          <button
            type="button"
            onClick={() => setScreen({ name: 'liquor-compliance' })}
            className="mt-3 flex min-h-11 w-full items-center justify-center rounded-xl border text-[12px] font-bold"
            style={{ borderColor: '#b8d8e2', background: '#eef7fa', color: '#0b6e86' }}
          >
            Liquor Compliance Reports (legacy calculator)
          </button>
          <button
            type="button"
            onClick={() => setScreen({ name: 'approval-queue' })}
            className="mt-3 flex min-h-11 w-full items-center justify-center rounded-xl border text-[12px] font-bold"
            style={{ borderColor: '#0b8a5f', background: '#eefaf4', color: '#0b6e4f' }}
          >
            Admin only — Receiving Approval Queue
          </button>
          <button
            type="button"
            onClick={() => setScreen({ name: 'ledger-reconcile' })}
            className="mt-3 flex min-h-11 w-full items-center justify-center rounded-xl border text-[12px] font-bold"
            style={{ borderColor: '#d9e2ec', background: '#f5f7fa', color: '#33415c' }}
          >
            Admin only — Ledger Reconciliation
          </button>
          <button
            type="button"
            onClick={() => setScreen({ name: 'placeholder', tileId: 'verify-2b1' })}
            className="mt-3 flex min-h-11 w-full items-center justify-center rounded-xl border text-[12px] font-bold"
            style={{ borderColor: '#e5a19a', background: '#fdf3f2', color: '#8a2c22' }}
          >
            Admin only — Run Phase 2B Verification
          </button>
        </>
      )}

      <p className="mt-5 text-center text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: '#8aa4b5' }}>
        Receiving, counts, usage and the stock dashboard are live
      </p>
    </Shell>
  );
}

export default InventoryDashboard;
