import { appUninstalled } from './appUninstalled';
import { customersDataRequest, customersRedact, shopRedact } from './compliance';
import { inventoryLevelsUpdate } from './inventoryLevelsUpdate';
import { ordersCreate } from './ordersCreate';
import { productsUpdate } from './productsUpdate';
import type { AnyWebhookHandler } from './types';

/** X-Shopify-Topic → handler. Unknown topics are acknowledged and ignored. */
export const WEBHOOK_HANDLERS: Readonly<Record<string, AnyWebhookHandler>> = {
  'orders/create': ordersCreate,
  'inventory_levels/update': inventoryLevelsUpdate,
  'products/update': productsUpdate,
  'app/uninstalled': appUninstalled,
  'customers/data_request': customersDataRequest,
  'customers/redact': customersRedact,
  'shop/redact': shopRedact,
};
