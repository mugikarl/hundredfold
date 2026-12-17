import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CLASS_LABELS, HERO_CLASSES, SLOT_LABELS, type HeroClass } from '@drop-planner/shared';
import {
  classCoverage,
  groupBySlot,
  itemFromVariant,
  itemsFromPicker,
  mergeItems,
  type FieldErrors,
  type FormItem,
} from '../lib/dropForm';
import { endpoints } from '../lib/endpoints';
import { appBridge } from '../lib/env';
import { notify } from '../lib/notify';
import { keys } from '../lib/queries';
import { useMediaQuery } from '../lib/useMediaQuery';

const valueOf = (event: { currentTarget: EventTarget | null }) =>
  (event.currentTarget as unknown as { value?: string } | null)?.value ?? '';
const checkedOf = (event: { currentTarget: EventTarget | null }) =>
  Boolean((event.currentTarget as unknown as { checked?: boolean } | null)?.checked);

const CLASS_MENU_ID = 'drop-class-set-menu';

/**
 * The drop's items, grouped by Armory slot (decision 4). Each class in the drop gets a
 * coverage line ("Vanguard: 6 of 6 slots"), because a drop that fills every slot lets
 * shoppers build a full loadout. Items come from Shopify's product picker or, in one
 * click, a whole class set from the synced catalog.
 */
export function DropItemsEditor({
  items,
  errors,
  onChange,
}: {
  items: FormItem[];
  errors: FieldErrors;
  /** Updater form: adds finish asynchronously and must apply to the latest items. */
  onChange: (update: (items: FormItem[]) => FormItem[]) => void;
}) {
  const client = useQueryClient();
  const [loadingClass, setLoadingClass] = useState<HeroClass | null>(null);
  const bridge = appBridge();
  // Wide: one header row names the columns. Narrow: rows wrap, so each field shows its label.
  const narrow = useMediaQuery('(max-width: 640px)');

  const add = (added: FormItem[], source: string) => {
    const merged = mergeItems(items, added);
    onChange((current) => mergeItems(current, added).items);
    notify(
      merged.added > 0
        ? `Added ${merged.added} item${merged.added === 1 ? '' : 's'} from ${source}`
        : `Everything from ${source} is already in this drop`,
    );
  };

  const pickProducts = async () => {
    if (!bridge) return;
    const selection = await bridge.resourcePicker({
      type: 'product',
      action: 'add',
      multiple: true,
      filter: { variants: true, archived: false, draft: false },
    });
    if (selection && selection.length > 0) {
      add(itemsFromPicker(selection), 'the picker');
    }
  };

  const addClassSet = async (heroClass: HeroClass) => {
    setLoadingClass(heroClass);
    try {
      const variants = await client.fetchQuery({
        queryKey: keys.classVariants(heroClass),
        queryFn: () => endpoints.classVariants(heroClass),
      });
      add(variants.map(itemFromVariant), `the ${CLASS_LABELS[heroClass]} set`);
    } catch {
      notify(`Couldn’t load the ${CLASS_LABELS[heroClass]} set`, { isError: true });
    } finally {
      setLoadingClass(null);
    }
  };

  const update = (index: number, patch: Partial<FormItem>) =>
    onChange((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const remove = (index: number) => onChange((current) => current.filter((_, i) => i !== index));

  const coverage = classCoverage(items);
  const groups = groupBySlot(items).filter((g) => g.slot !== null || g.rows.length > 0);
  const classesInDrop = new Set(coverage.map((c) => c.heroClass));

  return (
    <s-stack gap="base">
      {coverage.map((c) => (
        <s-banner
          key={c.heroClass}
          tone={c.missing.length === 0 ? 'success' : 'info'}
          heading={`${CLASS_LABELS[c.heroClass]}: ${c.covered.length} of 6 slots in this drop`}
        >
          {c.missing.length === 0
            ? 'Shoppers can build a full set in the Set Builder from this drop.'
            : `Not in this drop: ${c.missing.map((s) => SLOT_LABELS[s]).join(', ')}. Shoppers can still reach the set bonus with several pieces, but not a full set.`}
        </s-banner>
      ))}

      <s-section accessibilityLabel="Items">
        <s-stack gap="base">
          <s-stack
            direction="inline"
            justifyContent="space-between"
            alignItems="center"
            gap="small-200"
          >
            <s-heading>{`Items by slot${items.length > 0 ? ` · ${items.length}` : ''}`}</s-heading>
            <s-stack direction="inline" gap="small-200">
              <s-button
                onClick={() => void pickProducts()}
                disabled={!bridge || undefined}
                accessibilityLabel={
                  bridge ? 'Add products' : 'Add products (needs the Shopify admin product picker)'
                }
              >
                Add products
              </s-button>
              <s-button commandFor={CLASS_MENU_ID} loading={loadingClass !== null || undefined}>
                Add whole class set
              </s-button>
              <s-menu id={CLASS_MENU_ID} accessibilityLabel="Choose a class">
                {HERO_CLASSES.map((heroClass) => (
                  <s-button key={heroClass} onClick={() => void addClassSet(heroClass)}>
                    {`${CLASS_LABELS[heroClass]}${classesInDrop.has(heroClass) ? ' (fill gaps)' : ''}`}
                  </s-button>
                ))}
              </s-menu>
            </s-stack>
          </s-stack>

          {!bridge ? (
            <s-text color="subdued">
              The product picker opens inside the Shopify admin. In this preview, add items with
              “Add whole class set”.
            </s-text>
          ) : null}

          {items.length === 0 ? (
            <s-text color="subdued">
              No items yet. Add products, or add a whole class set to cover every Set Builder slot
              at once.
            </s-text>
          ) : (
            <div className="dp-lanes">
              {!narrow ? (
                <div className="dp-lane dp-lane--head" aria-hidden="true">
                  <s-text color="subdued">Slot</s-text>
                  <div className="dp-item dp-item--head">
                    <s-text color="subdued">Item</s-text>
                    <s-text color="subdued">Stock cap</s-text>
                    <s-text color="subdued">Preorder</s-text>
                    <s-text color="subdued">Preorder cap</s-text>
                    <span />
                  </div>
                </div>
              ) : null}
              {groups.map((group) => (
                <div key={group.slot ?? 'guild'} className="dp-lane">
                  <div className="dp-lane__label">
                    <s-text type="strong">
                      {group.slot ? SLOT_LABELS[group.slot] : 'Guild-wide'}
                    </s-text>
                    <s-text color="subdued">
                      {group.slot === null
                        ? 'No class or slot'
                        : group.rows.length > 0
                          ? 'Filled'
                          : 'Empty'}
                    </s-text>
                  </div>
                  <div className="dp-lane__rows">
                    {group.rows.length === 0 ? (
                      <s-text color="subdued">Nothing in this slot.</s-text>
                    ) : (
                      group.rows.map((index) => {
                        const item = items[index]!;
                        return (
                          <ItemRow
                            key={item.shopifyVariantId}
                            item={item}
                            index={index}
                            errors={errors}
                            showClass={classesInDrop.size > 1}
                            narrow={narrow}
                            onUpdate={(patch) => update(index, patch)}
                            onRemove={() => remove(index)}
                          />
                        );
                      })
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </s-stack>
      </s-section>
    </s-stack>
  );
}

function ItemRow({
  item,
  index,
  errors,
  showClass,
  narrow,
  onUpdate,
  onRemove,
}: {
  item: FormItem;
  index: number;
  errors: FieldErrors;
  showClass: boolean;
  narrow: boolean;
  onUpdate: (patch: Partial<FormItem>) => void;
  onRemove: () => void;
}) {
  const name = item.variantTitle
    ? `${item.productTitle} · ${item.variantTitle}`
    : item.productTitle;
  const variantError = errors[`items.${index}.shopifyVariantId`];
  return (
    <div className="dp-item" data-error={variantError ? true : undefined}>
      <div className="dp-item__name">
        <s-text type="strong">{name}</s-text>
        <s-text color="subdued">
          {[
            showClass && item.heroClass ? CLASS_LABELS[item.heroClass] : null,
            item.available !== null ? `${item.available} in stock now` : null,
          ]
            .filter(Boolean)
            .join(' · ') || ' '}
        </s-text>
        {variantError ? <s-text tone="critical">{variantError}</s-text> : null}
      </div>
      <div className="dp-item__cap">
        <s-number-field
          label={narrow ? 'Stock cap' : `Stock cap for ${name}`}
          labelAccessibilityVisibility={narrow ? 'visible' : 'exclusive'}
          placeholder="0"
          min={0}
          step={1}
          value={item.stockCap}
          error={errors[`items.${index}.stockCap`]}
          onInput={(event) => onUpdate({ stockCap: valueOf(event) })}
        />
      </div>
      <div className="dp-item__preorder">
        <s-switch
          label={narrow ? 'Preorders' : `Preorders for ${name}`}
          labelAccessibilityVisibility={narrow ? 'visible' : 'exclusive'}
          checked={item.preorderEnabled}
          onChange={(event) => {
            const on = checkedOf(event);
            // Turning preorders on starts the cap empty, so it is a deliberate number.
            onUpdate({
              preorderEnabled: on,
              ...(on && item.preorderCap === '0' ? { preorderCap: '' } : {}),
            });
          }}
        />
      </div>
      <div className="dp-item__cap">
        <s-number-field
          label={narrow ? 'Preorder cap' : `Preorder cap for ${name}`}
          labelAccessibilityVisibility={narrow ? 'visible' : 'exclusive'}
          placeholder={item.preorderEnabled ? 'Cap' : 'Off'}
          min={0}
          step={1}
          value={item.preorderEnabled ? item.preorderCap : ''}
          disabled={!item.preorderEnabled || undefined}
          error={errors[`items.${index}.preorderCap`]}
          onInput={(event) => onUpdate({ preorderCap: valueOf(event) })}
        />
      </div>
      <s-button variant="tertiary" accessibilityLabel={`Remove ${name}`} onClick={onRemove}>
        Remove
      </s-button>
    </div>
  );
}
