import type { z } from 'zod';
import type { EntityType } from './activity';
import type {
  ActorType,
  AlertSeverity,
  AlertStatus,
  AlertType,
  DropStatus,
  FactorKey,
  Floor,
  HeroClass,
  Rarity,
  SetHealthStatus,
  Slot,
  SlotState,
  Tier,
} from './catalog';
import type { Settings } from './settings';

/* ───────────────────────── Envelopes & errors ───────────────────────── */

export const ERROR_CODES = {
  VALIDATION_FAILED: 422,
  VARIANT_OVERLAP: 422,
  INVALID_TRANSITION: 409,
  DROP_LOCKED: 409,
  RECOMPUTE_IN_PROGRESS: 409,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  SHOPIFY_UPSTREAM: 502,
  INTERNAL: 500,
} as const;
export type ErrorCode = keyof typeof ERROR_CODES;

/** Field errors keyed by dotted path, e.g. `items.2.stockCap`, matching the form's field names. */
export type FieldErrors = Record<string, string[]>;

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    fields?: FieldErrors;
    requestId?: string;
  };
}

export interface ApiSuccess<T> {
  data: T;
}

export type ApiResponse<T> = ApiSuccess<T> | ApiErrorBody;

/** Flattens a ZodError into dotted-path field errors, identically on client and server. */
export function toFieldErrors(error: z.ZodError): FieldErrors {
  const fields: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join('.') : '_root';
    (fields[key] ??= []).push(issue.message);
  }
  return fields;
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

/* ───────────────────────── Catalog ───────────────────────── */

export interface ProductRef {
  id: number;
  shopifyProductId: string;
  title: string;
  handle: string;
  heroClass: HeroClass | null;
  slot: Slot | null;
  rarity: Rarity | null;
  floor: Floor | null;
  imageUrl: string | null;
}

export interface VariantRef {
  id: number;
  shopifyVariantId: string;
  title: string;
  sku: string | null;
  available: number;
  product: ProductRef;
}

/* ───────────────────────── Scoring ───────────────────────── */

/** One row of "Why this score?". contribution = weight × normalized (score points). */
export interface DemandFactor {
  key: FactorKey;
  raw: number;
  normalized: number;
  weight: number;
  contribution: number;
}

export interface ScoreSnapshot {
  score: number;
  tier: Tier;
  factors: DemandFactor[];
  velocityPerHour: number;
  projectedSelloutAt: string | null;
  recommendedRestock: number;
  computedAt: string;
}

export type Trend = 'up' | 'down' | 'flat';

/* ───────────────────────── Drops ───────────────────────── */

export interface DropSummary {
  id: number;
  name: string;
  eventName: string;
  floor: Floor | null;
  status: DropStatus;
  launchAt: string;
  endAt: string;
  itemCount: number;
  unitsSold: number;
  openAlerts: number;
  topTier: Tier | null;
}

export interface DropItemView {
  id: number;
  variant: VariantRef;
  stockCap: number;
  preorderEnabled: boolean;
  preorderCap: number;
  unitsSold: number;
  preorders: number;
  latestScore: ScoreSnapshot | null;
  trend: Trend | null;
}

export interface DropDetail extends DropSummary {
  notes: string;
  createdAt: string;
  updatedAt: string;
  items: DropItemView[];
  allowedTransitions: DropStatus[];
  activity: ActivityEntry[];
}

export interface ItemHistory {
  scores: { computedAt: string; score: number; tier: Tier }[];
  /** Units sold per bucket from the drop's sales window start until now (or the end). */
  velocity: { bucketStart: string; units: number }[];
  /** Bucket width: 1 h for short windows, 6 h up to two weeks, else 24 h. */
  bucketHours: number;
}

/* ───────────────────────── Alerts & set health ───────────────────────── */

export interface AlertView {
  id: number;
  type: AlertType;
  severity: AlertSeverity;
  status: AlertStatus;
  message: string;
  dropId: number | null;
  dropName: string | null;
  variantId: number | null;
  heroClass: HeroClass | null;
  createdAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  resolvedBy: ActorType | null;
}

export interface SetSlotView {
  slot: Slot;
  state: SlotState;
  available: number;
  products: { id: number; title: string; handle: string; available: number }[];
}

export interface SetHealthView {
  heroClass: HeroClass;
  status: SetHealthStatus;
  slots: SetSlotView[];
  /** Slots that keep the class below `setSize` stocked pieces. */
  blockingSlots: Slot[];
  stockedSlots: number;
  anyStockSlots: number;
  setSize: number;
  computedAt: string | null;
}

/* ───────────────────────── Dashboard ───────────────────────── */

export interface LeaderboardRow {
  dropItemId: number;
  dropId: number;
  dropName: string;
  variant: VariantRef;
  score: number;
  tier: Tier;
  trend: Trend | null;
}

/**
 * The dashboard is several small reads so each section renders when its own data
 * arrives: these two, set health (SetHealthView[]) and alerts (AlertView[]).
 */
export interface DashboardOverview {
  upcomingDrops: DropSummary[];
  lastRecalculatedAt: string | null;
}

export interface DashboardDemand {
  leaderboard: LeaderboardRow[];
  unitsSold7d: number;
}

/* ───────────────────────── Activity, settings, jobs ───────────────────────── */

export interface ActivityDiff {
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

export interface ActivityEntry {
  id: number;
  actorType: ActorType;
  actorId: string | null;
  entityType: EntityType;
  entityId: string | null;
  action: string;
  /** What the entry is about (product title, drop name, order number), as named then. */
  subject: string | null;
  diff: ActivityDiff | null;
  createdAt: string;
}

export interface SettingsView extends Settings {
  updatedAt: string;
}

export interface RecomputeResult {
  runId: number;
  startedAt: string;
  finishedAt: string;
  scoredItems: number;
  alertsOpened: number;
  alertsResolved: number;
  transitions: number;
}

/* ───────────────────────── Set bonus check ───────────────────────── */

/** One automatic discount recognised as a class set bonus. percent is 0–100. */
export interface SetBonusDiscount {
  title: string;
  minQuantity: number;
  percent: number;
  /** The class it targets or names, or null for a generic "Set bonus". */
  heroClass: HeroClass | null;
  /** Handles of the collections it applies to; empty when it targets none. */
  collectionHandles: string[];
}

export interface SetBonusIssue {
  severity: 'critical' | 'warning';
  message: string;
}

/**
 * Theme settings, admin discounts and Drop Planner's set size, compared. "unavailable"
 * means the check couldn't run (no access, no live theme setting), not that it failed.
 */
export interface SetBonusCheck {
  state: 'in_sync' | 'drift' | 'unavailable';
  checkedAt: string;
  reason: string | null;
  theme: {
    name: string;
    pieces: number;
    percent: number;
    collectionPrefix: string;
    fromDefaults: boolean;
  } | null;
  discounts: SetBonusDiscount[];
  appSetSize: number;
  issues: SetBonusIssue[];
}

export interface SessionInfo {
  shopDomain: string;
  staffUserId: string | null;
  scopes: string[];
  installedAt: string;
  /** Last full catalog resync. */
  lastSyncedAt: string | null;
  /** Last time a webhook or sync wrote products or stock. */
  catalogUpdatedAt: string | null;
  /** True only in the local, development-only preview (no Shopify session). */
  devPreview: boolean;
}
