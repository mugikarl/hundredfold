import type {
  ActivityEntry,
  SetBonusCheck,
  AlertStatus,
  AlertView,
  CursorPage,
  DashboardDemand,
  DashboardOverview,
  DropDetail,
  DropInputDraft,
  DropStatus,
  DropSummary,
  EntityType,
  ActorType,
  Floor,
  HeroClass,
  ItemHistory,
  Page,
  RecomputeResult,
  SessionInfo,
  SetHealthView,
  Settings,
  SettingsView,
  VariantRef,
} from '@drop-planner/shared';
import { api, toQueryString } from './api';

/** One typed function per API route; the only place URLs are written. */

export interface DropListParams {
  status?: DropStatus;
  floor?: Floor;
  event?: string;
  q?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export interface ActivityParams {
  actor?: ActorType;
  entityType?: EntityType;
  entityId?: string;
  action?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
}

export interface SyncResult {
  products: number;
  variants: number;
  inventoryChanges: number;
  removed: number;
}

export const endpoints = {
  session: () => api<SessionInfo>('/session'),
  dashboardOverview: () => api<DashboardOverview>('/dashboard/overview'),
  dashboardDemand: () => api<DashboardDemand>('/dashboard/demand'),
  setHealth: () => api<SetHealthView[]>('/dashboard/sets'),

  drops: (params: DropListParams = {}) =>
    api<Page<DropSummary>>(`/drops${toQueryString({ ...params })}`),
  drop: (id: number) => api<DropDetail>(`/drops/${id}`),
  createDrop: (input: DropInputDraft) => api<DropDetail>('/drops', { method: 'POST', body: input }),
  updateDrop: (id: number, input: DropInputDraft) =>
    api<DropDetail>(`/drops/${id}`, { method: 'PATCH', body: input }),
  transitionDrop: (id: number, to: DropStatus) =>
    api<DropDetail>(`/drops/${id}/transition`, { method: 'POST', body: { to } }),
  itemHistory: (dropId: number, itemId: number) =>
    api<ItemHistory>(`/drops/${dropId}/items/${itemId}/history`),

  classVariants: (heroClass: HeroClass) => api<VariantRef[]>(`/catalog/class/${heroClass}`),
  resyncCatalog: () => api<SyncResult>('/catalog/resync', { method: 'POST' }),

  alerts: (status?: AlertStatus) => api<AlertView[]>(`/alerts${toQueryString({ status })}`),
  acknowledgeAlert: (id: number) => api<AlertView>(`/alerts/${id}/acknowledge`, { method: 'POST' }),
  resolveAlert: (id: number) => api<AlertView>(`/alerts/${id}/resolve`, { method: 'POST' }),

  activity: (params: ActivityParams = {}) =>
    api<CursorPage<ActivityEntry>>(`/activity${toQueryString({ ...params })}`),

  settings: () => api<SettingsView>('/settings'),
  setBonusCheck: () => api<SetBonusCheck>('/settings/set-bonus'),
  saveSettings: (settings: Settings) =>
    api<SettingsView>('/settings', { method: 'PUT', body: settings }),

  recompute: () => api<RecomputeResult>('/jobs/recompute', { method: 'POST' }),
};
