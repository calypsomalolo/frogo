import { PrimaryButton } from './CommissionUi';

export function SquareReportImportButton({ importing, disabled, onImport }: { importing: boolean; disabled: boolean; onImport: () => void }) {
  return (
    <PrimaryButton variant="outline" onClick={onImport} busy={importing} disabled={disabled || importing}>
      {importing ? 'Syncing Square Data…' : 'Sync Square Data'}
    </PrimaryButton>
  );
}
