import { ApiError } from './api';
import { notify } from './notify';
import { useRecompute } from './queries';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "Recalculate now" with its toast, the same on every page that offers it. */
export function useRecalculate() {
  const recompute = useRecompute();
  const recalculate = () =>
    recompute.mutate(undefined, {
      onSuccess: (run) =>
        notify(
          `Recalculated ${plural(run.scoredItems, 'item')} · ${plural(run.alertsOpened, 'alert')} opened, ${run.alertsResolved} resolved`,
        ),
      onError: (error) =>
        notify(error instanceof ApiError ? error.message : 'Couldn’t recalculate', {
          isError: true,
        }),
    });
  return { recalculate, isPending: recompute.isPending };
}
