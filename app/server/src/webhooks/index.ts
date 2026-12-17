import { appUninstalled } from './appUninstalled';
import { customersDataRequest, customersRedact, shopRedact } from './compliance';
import { inventoryLevelsUpdate } from './inventoryLevelsUpdate';
import { ordersCreate } from './ordersCreate';
import { productsDelete } from './productsDelete';
import { productsUpdate } from './productsUpdate';
import type { AnyWebhookHandler } from './types';

/** X-Shopify-Topic → handler. Unknown topics are acknowledged and ignored. */
export const WEBHOOK_HANDLERS: Readonly<Record<string, AnyWebhookHandler>> = {
  'orders/create': ordersCreate,
  'inventory_levels/update': inventoryLevelsUpdate,
  // Same payload and same upsert: an unknown product is added.
  'products/create': productsUpdate,
  'products/update': productsUpdate,
  'products/delete': productsDelete,
  'app/uninstalled': appUninstalled,
  'customers/data_request': customersDataRequest,
  'customers/redact': customersRedact,
  'shop/redact': shopRedact,
};
