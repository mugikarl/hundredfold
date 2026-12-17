import { AppError } from '../lib/errors';
import type { AppContext } from '../lib/context';

/**
 * Operational webhook topics, registered per shop with the Admin API during install.
 * (The three GDPR topics are declared in shopify.app.toml, the only place Shopify
 * accepts them.) Each points at /api/webhooks/<path>; the handler is chosen by the
 * X-Shopify-Topic header, the path just keeps logs readable.
 */
export const WEBHOOK_SUBSCRIPTIONS = [
  { topic: 'ORDERS_CREATE', path: 'orders-create' },
  { topic: 'INVENTORY_LEVELS_UPDATE', path: 'inventory-levels-update' },
  { topic: 'PRODUCTS_CREATE', path: 'products-create' },
  { topic: 'PRODUCTS_UPDATE', path: 'products-update' },
  { topic: 'PRODUCTS_DELETE', path: 'products-delete' },
  { topic: 'APP_UNINSTALLED', path: 'app-uninstalled' },
] as const;

const LIST_QUERY = /* GraphQL */ `
  query WebhookSubscriptions($topics: [WebhookSubscriptionTopic!]) {
    webhookSubscriptions(first: 50, topics: $topics) {
      nodes {
        id
        topic
        uri
      }
    }
  }
`;

const CREATE_MUTATION = /* GraphQL */ `
  mutation CreateWebhook(
    $topic: WebhookSubscriptionTopic!
    $webhookSubscription: WebhookSubscriptionInput!
  ) {
    webhookSubscriptionCreate(topic: $topic, webhookSubscription: $webhookSubscription) {
      webhookSubscription {
        id
      }
      userErrors {
        field
        message
      }
    }
  }
`;

const UPDATE_MUTATION = /* GraphQL */ `
  mutation UpdateWebhook($id: ID!, $webhookSubscription: WebhookSubscriptionInput!) {
    webhookSubscriptionUpdate(id: $id, webhookSubscription: $webhookSubscription) {
      webhookSubscription {
        id
      }
      userErrors {
        field
        message
      }
    }
  }
`;

interface ListResponse {
  webhookSubscriptions: { nodes: { id: string; topic: string; uri: string }[] };
}
interface MutationPayload {
  webhookSubscription: { id: string } | null;
  userErrors: { field: string[] | null; message: string }[];
}

function assertNoUserErrors(payload: MutationPayload, topic: string): void {
  if (payload.userErrors.length > 0) {
    throw new AppError(
      'SHOPIFY_UPSTREAM',
      `Webhook ${topic}: ${payload.userErrors.map((e) => e.message).join('; ')}`,
    );
  }
}

export interface WebhookReconcileResult {
  created: string[];
  updated: string[];
  unchanged: string[];
}

/** Some topics could not be subscribed; the rest were reconciled. */
export class WebhookRegistrationError extends AppError {
  constructor(
    readonly failures: { topic: string; message: string }[],
    readonly result: WebhookReconcileResult,
  ) {
    super('SHOPIFY_UPSTREAM', failures.map((f) => f.message).join(' '));
    this.name = 'WebhookRegistrationError';
  }
}

/**
 * Idempotent: creates missing subscriptions and repoints ones whose URI changed.
 * Runs on install and again at every server start, because in development the
 * `shopify app dev` tunnel gets a new URL each run and shop-scoped subscriptions would
 * otherwise keep posting to a dead tunnel.
 */
export async function ensureWebhooks(
  ctx: AppContext,
  shopDomain: string,
): Promise<WebhookReconcileResult> {
  const admin = await ctx.adminApi(shopDomain);
  const { webhookSubscriptions } = await admin.request<ListResponse>(LIST_QUERY, {
    topics: WEBHOOK_SUBSCRIPTIONS.map((s) => s.topic),
  });
  const result: WebhookReconcileResult = { created: [], updated: [], unchanged: [] };

  // Each topic on its own: Shopify can refuse one (orders/create needs protected
  // customer data access) without that blocking inventory, product and uninstall events.
  const failures: { topic: string; message: string }[] = [];
  for (const { topic, path } of WEBHOOK_SUBSCRIPTIONS) {
    const uri = `${ctx.config.appUrl}/api/webhooks/${path}`;
    const existing = webhookSubscriptions.nodes.find((n) => n.topic === topic);
    try {
      if (existing?.uri === uri) {
        result.unchanged.push(topic);
      } else if (existing) {
        const data = await admin.request<{ webhookSubscriptionUpdate: MutationPayload }>(
          UPDATE_MUTATION,
          {
            id: existing.id,
            webhookSubscription: { uri, format: 'JSON' },
          },
        );
        assertNoUserErrors(data.webhookSubscriptionUpdate, topic);
        result.updated.push(topic);
      } else {
        const data = await admin.request<{ webhookSubscriptionCreate: MutationPayload }>(
          CREATE_MUTATION,
          {
            topic,
            webhookSubscription: { uri, format: 'JSON' },
          },
        );
        assertNoUserErrors(data.webhookSubscriptionCreate, topic);
        result.created.push(topic);
      }
    } catch (error) {
      failures.push({ topic, message: (error as Error).message });
    }
  }
  if (failures.length > 0) {
    ctx.logger.warn({ shop: shopDomain, ...result, failures }, 'webhooks partly reconciled');
    throw new WebhookRegistrationError(failures, result);
  }
  ctx.logger.info({ shop: shopDomain, ...result }, 'webhooks reconciled');
  return result;
}
