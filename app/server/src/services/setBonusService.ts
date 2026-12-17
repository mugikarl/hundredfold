import type { SetBonusCheck } from '@drop-planner/shared';
import {
  compareSetBonus,
  readThemeSetBonus,
  recogniseSetBonusDiscounts,
  type AutomaticDiscountInput,
} from '../domain/setBonus';
import type { AppContext } from '../lib/context';

/**
 * Reads the live theme's set-bonus setting and the store's active automatic discounts
 * in one Admin API request, then compares them with Drop Planner's set size.
 * Needs read_themes and read_discounts (APP_DECISIONS.md: read-only, advisory).
 */
export const SET_BONUS_QUERY = /* GraphQL */ `
  query SetBonusCheck {
    themes(first: 1, roles: [MAIN]) {
      nodes {
        name
        files(filenames: ["config/settings_data.json", "config/settings_schema.json"]) {
          nodes {
            filename
            body {
              ... on OnlineStoreThemeFileBodyText {
                content
              }
            }
          }
        }
      }
    }
    discountNodes(first: 50, query: "method:automatic AND status:active") {
      nodes {
        discount {
          __typename
          ... on DiscountAutomaticBasic {
            title
            minimumRequirement {
              __typename
              ... on DiscountMinimumQuantity {
                greaterThanOrEqualToQuantity
              }
            }
            customerGets {
              value {
                __typename
                ... on DiscountPercentage {
                  percentage
                }
              }
              items {
                __typename
                ... on DiscountCollections {
                  collections(first: 10) {
                    nodes {
                      title
                      handle
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`;

export interface SetBonusQueryResult {
  themes: {
    nodes: {
      name: string;
      files: { nodes: { filename: string; body: { content?: string } }[] };
    }[];
  };
  discountNodes: {
    nodes: {
      discount: {
        __typename: string;
        title?: string;
        minimumRequirement?: { __typename: string; greaterThanOrEqualToQuantity?: string } | null;
        customerGets?: {
          value: { __typename: string; percentage?: number };
          items: {
            __typename: string;
            collections?: { nodes: { title: string; handle: string }[] };
          };
        };
      };
    }[];
  };
}

function toDiscountInputs(result: SetBonusQueryResult): AutomaticDiscountInput[] {
  return result.discountNodes.nodes.flatMap(({ discount: d }): AutomaticDiscountInput[] => {
    if (d.__typename !== 'DiscountAutomaticBasic' || !d.title || !d.customerGets) return [];
    const quantity = d.minimumRequirement?.greaterThanOrEqualToQuantity;
    return [
      {
        title: d.title,
        // UnsignedInt64 arrives as a string.
        minQuantity: quantity === undefined ? null : Number(quantity),
        percentage: d.customerGets.value.percentage ?? null,
        collectionTitles: d.customerGets.items.collections?.nodes.map((c) => c.title) ?? [],
        collectionHandles: d.customerGets.items.collections?.nodes.map((c) => c.handle) ?? [],
      },
    ];
  });
}

function unavailable(reason: string, appSetSize: number, now: Date): SetBonusCheck {
  return {
    state: 'unavailable',
    checkedAt: now.toISOString(),
    reason,
    theme: null,
    discounts: [],
    appSetSize,
    issues: [],
  };
}

export async function checkSetBonus(
  ctx: Pick<AppContext, 'adminApi' | 'logger' | 'now'>,
  shopDomain: string,
  appSetSize: number,
): Promise<SetBonusCheck> {
  const now = ctx.now();
  let result: SetBonusQueryResult;
  try {
    const admin = await ctx.adminApi(shopDomain);
    result = await admin.request<SetBonusQueryResult>(SET_BONUS_QUERY);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    ctx.logger.warn({ shopDomain, err: message }, 'set bonus check unavailable');
    const reason = /access denied|scope|permission/i.test(message)
      ? 'Drop Planner needs access to read themes and discounts. Approve the updated access for the app in Shopify admin.'
      : 'Shopify couldn’t be reached to compare the set bonus. It will be checked again on the next recalculation.';
    return unavailable(reason, appSetSize, now);
  }

  const theme = result.themes.nodes[0];
  const file = (name: string) =>
    theme?.files.nodes.find((f) => f.filename === name)?.body.content ?? null;
  const data = file('config/settings_data.json');
  const schema = file('config/settings_schema.json');

  let themeBonus = null;
  if (theme && data && schema) {
    try {
      const parsed = readThemeSetBonus(data, schema);
      themeBonus = parsed ? { ...parsed, name: theme.name } : null;
    } catch {
      return unavailable('The live theme’s settings couldn’t be read.', appSetSize, now);
    }
  }
  return compareSetBonus({
    theme: themeBonus,
    discounts: recogniseSetBonusDiscounts(toDiscountInputs(result), themeBonus?.collectionPrefix),
    appSetSize,
    now,
  });
}
