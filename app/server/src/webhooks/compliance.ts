import { z } from 'zod';
import { defineHandler } from './types';

/**
 * Mandatory GDPR webhooks.
 *
 * Drop Planner stores no customer data: orders/create keeps only order id and number,
 * variant, quantity, price and time. So a data request has nothing to export and a customer
 * redact has nothing to erase; both are acknowledged and logged as evidence.
 * shop/redact (48 h after uninstall) deletes every row the shop owns via the
 * ON DELETE CASCADE foreign keys.
 */
const customerSchema = z.object({ shop_domain: z.string().optional() }).loose();

export const customersDataRequest = defineHandler({
  schema: customerSchema,
  allowUninstalled: true,
  async apply({ scope, meta }) {
    await scope.activity.record({
      actorType: 'webhook',
      actorId: meta.topic,
      entityType: 'shop',
      action: 'compliance.data_request',
      diff: { before: null, after: { customerRecordsHeld: 0 } },
    });
  },
});

export const customersRedact = defineHandler({
  schema: customerSchema,
  allowUninstalled: true,
  async apply({ scope, meta }) {
    await scope.activity.record({
      actorType: 'webhook',
      actorId: meta.topic,
      entityType: 'shop',
      action: 'compliance.customer_redact',
      diff: { before: null, after: { customerRecordsDeleted: 0 } },
    });
  },
});

export const shopRedact = defineHandler({
  schema: customerSchema,
  allowUninstalled: true,
  async apply({ ctx, shops, shop }) {
    ctx.logger.info({ shop: shop.shopDomain }, 'shop/redact: deleting all shop data');
    await shops.deleteWithAllData(shop.id);
  },
});
