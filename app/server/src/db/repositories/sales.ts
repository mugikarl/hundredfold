import { eq, gte, lte } from 'drizzle-orm';
import { isDuplicateKeyError, schema, type DbOrTx } from '../client';
import { shopWhere } from '../scope';

const { salesEvents } = schema;

export interface SalesEventInput {
  variantId: number;
  orderId: string;
  quantity: number;
  unitPrice: number;
  wasSetPurchase: boolean;
  isPreorder: boolean;
  occurredAt: Date;
}

export function salesRepository(db: DbOrTx, shopId: number) {
  return {
    /**
     * Inserts sales events, ignoring any already recorded for the same (order, variant).
     * This is the second idempotency layer under processed_webhooks: the same order
     * delivered under a new webhook id still cannot double-count.
     * Returns how many rows were actually inserted.
     */
    async recordMany(events: readonly SalesEventInput[]): Promise<number> {
      let inserted = 0;
      for (const event of events) {
        try {
          await db.insert(salesEvents).values({ shopId, ...event });
          inserted++;
        } catch (error) {
          if (!isDuplicateKeyError(error)) throw error;
        }
      }
      return inserted;
    },

    /** One variant's sales in [from, to]; drop attribution is domain/dropMetrics.ts. */
    listForVariant(variantId: number, from: Date, to: Date) {
      return db
        .select({
          occurredAt: salesEvents.occurredAt,
          quantity: salesEvents.quantity,
          isPreorder: salesEvents.isPreorder,
        })
        .from(salesEvents)
        .where(
          shopWhere(
            salesEvents,
            shopId,
            eq(salesEvents.variantId, variantId),
            gte(salesEvents.occurredAt, from),
            lte(salesEvents.occurredAt, to),
          ),
        );
    },
  };
}
