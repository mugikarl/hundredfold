import { z } from 'zod';
import { ACTOR_TYPES } from './catalog';

export const ENTITY_TYPES = [
  'shop',
  'drop',
  'drop_item',
  'alert',
  'settings',
  'product',
  'variant',
  'order',
  'job',
] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const ACTIVITY_PAGE_SIZE = 50;

export const activityQuerySchema = z.object({
  actor: z.enum(ACTOR_TYPES).optional(),
  entityType: z.enum(ENTITY_TYPES).optional(),
  entityId: z.string().max(64).optional(),
  action: z.string().trim().max(64).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  /** Opaque keyset cursor returned as `nextCursor`. */
  cursor: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(ACTIVITY_PAGE_SIZE),
});
export type ActivityQuery = z.infer<typeof activityQuerySchema>;
