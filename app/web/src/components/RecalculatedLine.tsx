import { formatRelative } from '../lib/format';

/** How fresh the job's numbers are; said the same way wherever it can be refreshed. */
export function RecalculatedLine({ at, now }: { at: string | null; now: number }) {
  return (
    <s-text color="subdued">
      {at
        ? `Recalculated ${formatRelative(at, now)} · updates every 15 minutes`
        : 'Not calculated yet · the first run starts within 15 minutes'}
    </s-text>
  );
}
