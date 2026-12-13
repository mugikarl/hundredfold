import { z } from 'zod';
import { DROP_STATUSES, FLOORS, HERO_CLASSES } from './catalog';

/** Shopify Admin GraphQL global ID, e.g. gid://shopify/ProductVariant/123. */
export const variantGidSchema = z
  .string()
  .regex(/^gid:\/\/shopify\/ProductVariant\/\d+$/, 'Must be a Shopify variant ID');

const isoDateTime = z.iso.datetime({ offset: true });

export const dropItemInputSchema = z
  .object({
    shopifyVariantId: variantGidSchema,
    stockCap: z.int('Stock cap must be a whole number').min(0, 'Stock cap cannot be negative'),
    preorderEnabled: z.boolean(),
    preorderCap: z
      .int('Preorder cap must be a whole number')
      .min(0, 'Preorder cap cannot be negative'),
  })
  .superRefine((item, ctx) => {
    if (item.preorderEnabled && item.preorderCap === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['preorderCap'],
        message: 'Set a preorder cap above 0, or turn preorders off',
      });
    }
  });
export type DropItemInput = z.infer<typeof dropItemInputSchema>;

/**
 * Create and update share one shape: the form always submits the full drop, including
 * every item (PATCH replaces the item list). Rules that need the database, such as
 * "this variant is already in an overlapping drop", run on the server only.
 */
export const dropInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(120),
    eventName: z.string().trim().min(1, 'Link an in-game event').max(120),
    floor: z.enum(FLOORS).nullable(),
    launchAt: isoDateTime,
    endAt: isoDateTime,
    notes: z.string().trim().max(2000).default(''),
    items: z.array(dropItemInputSchema).max(200),
  })
  .superRefine((drop, ctx) => {
    if (Date.parse(drop.endAt) <= Date.parse(drop.launchAt)) {
      ctx.addIssue({ code: 'custom', path: ['endAt'], message: 'End must be after launch' });
    }
    const seen = new Map<string, number>();
    drop.items.forEach((item, index) => {
      const first = seen.get(item.shopifyVariantId);
      if (first !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', index, 'shopifyVariantId'],
          message: `Duplicate of row ${first + 1}`,
        });
      } else {
        seen.set(item.shopifyVariantId, index);
      }
    });
  });
export type DropInput = z.infer<typeof dropInputSchema>;
export type DropInputDraft = z.input<typeof dropInputSchema>;

export const dropTransitionSchema = z.object({ to: z.enum(DROP_STATUSES) });
export type DropTransitionInput = z.infer<typeof dropTransitionSchema>;

export const DROP_PAGE_SIZE = 25;

export const dropListQuerySchema = z.object({
  status: z.enum(DROP_STATUSES).optional(),
  event: z.string().trim().max(120).optional(),
  floor: z.enum(FLOORS).optional(),
  /** Drops whose window touches [from, to]. */
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(DROP_PAGE_SIZE),
});
export type DropListQuery = z.infer<typeof dropListQuerySchema>;

export const classParamSchema = z.object({ class: z.enum(HERO_CLASSES) });

export const idParamSchema = z.object({ id: z.coerce.number().int().positive() });
