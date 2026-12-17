import {
  QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import type {
  AlertView,
  DropInputDraft,
  DropStatus,
  HeroClass,
  Settings,
} from '@drop-planner/shared';
import { ApiError } from './api';
import { endpoints, type ActivityParams, type DropListParams } from './endpoints';

/**
 * Server state lives in TanStack Query: one cache, one key scheme, and every mutation
 * says which views it makes stale. Keys are hierarchical, so invalidating ['drops']
 * refreshes every filtered list at once.
 */
export const keys = {
  session: ['session'] as const,
  /** Prefix of the dashboard's section reads, so one invalidation covers them all. */
  dashboard: ['dashboard'] as const,
  overview: ['dashboard', 'overview'] as const,
  alerts: ['dashboard', 'alerts'] as const,
  setHealth: ['dashboard', 'sets'] as const,
  demand: ['dashboard', 'demand'] as const,
  drops: (params?: DropListParams) =>
    params ? (['drops', params] as const) : (['drops'] as const),
  drop: (id: number) => ['drop', id] as const,
  itemHistory: (dropId: number, itemId: number) => ['drop', dropId, 'history', itemId] as const,
  classVariants: (heroClass: HeroClass) => ['catalog', 'class', heroClass] as const,
  activity: (params?: ActivityParams) =>
    params ? (['activity', params] as const) : (['activity'] as const),
  settings: ['settings'] as const,
  /** Under settings, so saving settings (set size) re-runs the comparison. */
  setBonus: ['settings', 'set-bonus'] as const,
};

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Retry what might succeed next time; a 4xx will not.
        retry: (count, error) => error instanceof ApiError && error.transient && count < 2,
      },
      mutations: { retry: false },
    },
  });
}

/** Everything derived from drops, scores and alerts. */
const DERIVED: QueryKey[] = [keys.dashboard, keys.drops(), ['drop'], keys.activity()];

function useInvalidate() {
  const client = useQueryClient();
  return (queryKeys: QueryKey[]) =>
    Promise.all(queryKeys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

/* ── Reads ── */

/** `live` for screens showing timestamps webhooks move: refetch on open and every minute. */
export const useSession = ({ live = false } = {}) =>
  useQuery({
    queryKey: keys.session,
    queryFn: endpoints.session,
    staleTime: live ? 0 : Infinity,
    refetchInterval: live ? 60_000 : false,
  });

/** Every dashboard section refreshes each minute. */
const useLive = <T>(queryKey: QueryKey, queryFn: () => Promise<T>) =>
  useQuery({ queryKey, queryFn, refetchInterval: 60_000 });

export const useOverview = () => useLive(keys.overview, endpoints.dashboardOverview);
export const useActiveAlerts = () => useLive(keys.alerts, () => endpoints.alerts());
export const useSetHealth = () => useLive(keys.setHealth, endpoints.setHealth);
export const useDemand = () => useLive(keys.demand, endpoints.dashboardDemand);

export const useDrops = (params: DropListParams) =>
  useQuery({
    queryKey: keys.drops(params),
    queryFn: () => endpoints.drops(params),
    placeholderData: (prev) => prev,
  });

export const useDrop = (id: number) =>
  useQuery({
    queryKey: keys.drop(id),
    queryFn: () => endpoints.drop(id),
    enabled: Number.isInteger(id) && id > 0,
  });

export const useItemHistory = (dropId: number, itemId: number | null) =>
  useQuery({
    queryKey: keys.itemHistory(dropId, itemId ?? 0),
    queryFn: () => endpoints.itemHistory(dropId, itemId ?? 0),
    enabled: itemId !== null,
  });

export const useClassVariants = (heroClass: HeroClass | null) =>
  useQuery({
    queryKey: keys.classVariants(heroClass ?? 'vanguard'),
    queryFn: () => endpoints.classVariants(heroClass ?? 'vanguard'),
    enabled: heroClass !== null,
  });

export const useActivity = (params: Omit<ActivityParams, 'cursor'>) =>
  useInfiniteQuery({
    queryKey: keys.activity(params),
    queryFn: ({ pageParam }) =>
      endpoints.activity({ ...params, ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

export const useSettings = () => useQuery({ queryKey: keys.settings, queryFn: endpoints.settings });

/** A live Admin API comparison; not refetched on focus, only on demand or after saving. */
export const useSetBonusCheck = () =>
  useQuery({
    queryKey: keys.setBonus,
    queryFn: endpoints.setBonusCheck,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

/* ── Writes ── */

export function useCreateDrop() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: DropInputDraft) => endpoints.createDrop(input),
    onSuccess: () => invalidate(DERIVED),
  });
}

export function useUpdateDrop(id: number) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: DropInputDraft) => endpoints.updateDrop(id, input),
    onSuccess: () => invalidate(DERIVED),
  });
}

/**
 * Refetches after a refusal too: a 409 usually means this screen was stale (someone
 * else ended or cancelled the drop), so it should show the real status and actions.
 */
export function useTransitionDrop(id: number) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (to: DropStatus) => endpoints.transitionDrop(id, to),
    onSettled: () => invalidate(DERIVED),
  });
}

/**
 * Alert actions update the dashboard immediately and roll back if the server refuses,
 * so acknowledging a list of alerts feels instant. The refetch afterwards reconciles
 * counts the optimistic patch does not touch.
 */
function useAlertAction(
  mutationFn: (id: number) => Promise<AlertView>,
  patch: (alert: AlertView, at: string) => AlertView | null,
) {
  const client = useQueryClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn,
    onMutate: async (id: number) => {
      await client.cancelQueries({ queryKey: keys.alerts });
      const previous = client.getQueryData<AlertView[]>(keys.alerts);
      if (previous) {
        const at = new Date().toISOString();
        client.setQueryData<AlertView[]>(
          keys.alerts,
          previous.flatMap((a) => (a.id === id ? (patch(a, at) ?? []) : [a])),
        );
      }
      return { previous };
    },
    onError: (_error, _id, context) => {
      if (context?.previous) client.setQueryData(keys.alerts, context.previous);
    },
    onSettled: () => invalidate(DERIVED),
  });
}

export const useAcknowledgeAlert = () =>
  useAlertAction(endpoints.acknowledgeAlert, (alert, at) => ({
    ...alert,
    status: 'acknowledged',
    acknowledgedAt: at,
  }));

/** A resolved alert leaves the active list. */
export const useResolveAlert = () => useAlertAction(endpoints.resolveAlert, () => null);

export function useRecompute() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: endpoints.recompute, onSuccess: () => invalidate(DERIVED) });
}

export function useResyncCatalog() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: endpoints.resyncCatalog,
    onSuccess: () => invalidate([...DERIVED, ['catalog'], keys.session]),
  });
}

export function useSaveSettings() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (settings: Settings) => endpoints.saveSettings(settings),
    // Saving rescored everything on the server.
    onSuccess: () => invalidate([keys.settings, ...DERIVED]),
  });
}
