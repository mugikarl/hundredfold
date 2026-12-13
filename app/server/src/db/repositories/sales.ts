import { sql } from 'drizzle-orm';
import { isDuplicateKeyError, schema, type DbOrTx } from '../client';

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

    unitsByBucket(input: { variantId: number; from: Date; to: Date; bucketHours: number }) {
      return unitsByBucket(db, shopId, input);
    },
  };
}

/** Units per time bucket for one variant (velocity chart). Keys are bucket-start epoch ms. */
export async function unitsByBucket(
  db: DbOrTx,
  shopId: number,
  input: { variantId: number; from: Date; to: Date; bucketHours: number },
): Promise<Map<number, number>> {
  const bucketSeconds = input.bucketHours * 3600;
  const [rows] = await db.execute(sql`
    SELECT FLOOR(UNIX_TIMESTAMP(occurred_at) / ${bucketSeconds}) * ${bucketSeconds} AS bucket,
           SUM(quantity) AS units
    FROM sales_events
    WHERE shop_id = ${shopId} AND variant_id = ${input.variantId}
      AND occurred_at >= ${input.from} AND occurred_at <= ${input.to}
    GROUP BY bucket`);
  return new Map(
    (rows as unknown as { bucket: number | string; units: number | string }[]).map((r) => [
      Number(r.bucket) * 1000,
      Number(r.units),
    ]),
  );
}
