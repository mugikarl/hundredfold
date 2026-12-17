import { useRef, useState, type ReactNode } from 'react';
import {
  FACTOR_KEYS,
  FACTOR_LABELS,
  DEFAULT_SETTINGS,
  type FactorKey,
  type SettingsView,
} from '@drop-planner/shared';
import { PageActions } from '../components/PageActions';
import { QueryBoundary } from '../components/PageStates';
import { SetBonusPanel } from '../components/SetBonusPanel';
import { ApiError } from '../lib/api';
import { valueOf } from '../lib/fieldValue';
import { formatRelative } from '../lib/format';
import { notify } from '../lib/notify';
import { useResyncCatalog, useSaveSettings, useSession, useSettings } from '../lib/queries';
import {
  fromForm,
  isDirty,
  toForm,
  validateSettings,
  weightTotal,
  type SettingsForm,
  type ThresholdKey,
} from '../lib/settingsForm';

/**
 * Settings: how demand is scored, when alerts fire, how restocks are sized, and the set
 * bonus size. Saving rescores every item at once (server), so the effect is visible
 * immediately on the dashboard and drop pages.
 */
export function Settings() {
  const query = useSettings();
  return (
    <QueryBoundary query={query} loadingLabel="Loading settings" page="Settings">
      {(saved) => <SettingsPage key={saved.updatedAt} saved={saved} />}
    </QueryBoundary>
  );
}

const FACTOR_HELP: Record<FactorKey, string> = {
  sellThrough: 'Share of the stock already sold. The steadiest signal.',
  velocity: 'Sales in the last 3 days, against the drop’s median item.',
  preorder: 'Preorders taken against the preorder cap.',
  proximity: 'How close launch is, over the 14 days before it.',
  setPull: 'How often the item sells as part of a class set.',
};

function SettingsPage({ saved }: { saved: SettingsView }) {
  const [form, setForm] = useState(() => toForm(saved));
  const [submitted, setSubmitted] = useState(false);
  const save = useSaveSettings();

  const errors = submitted ? validateSettings(form) : {};
  const dirty = isDirty(form, saved);
  const total = weightTotal(form);

  const setWeight = (key: FactorKey, value: string) =>
    setForm((current) => ({ ...current, weights: { ...current.weights, [key]: value } }));
  const setThreshold = (key: ThresholdKey, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = () => {
    setSubmitted(true);
    if (Object.keys(validateSettings(form)).length > 0) return;
    save.mutate(fromForm(form), {
      onSuccess: () => notify('Settings saved · scores recalculated'),
      onError: (error) =>
        notify(error instanceof ApiError ? error.message : 'Couldn’t save settings', {
          isError: true,
        }),
    });
  };

  const errorCount = Object.keys(errors).length;

  return (
    <s-page heading="Settings">
      <PageActions>
        <s-button
          slot="primary-action"
          variant="primary"
          disabled={!dirty || undefined}
          loading={save.isPending || undefined}
          onClick={submit}
        >
          Save
        </s-button>
        <s-button
          slot="secondary-actions"
          disabled={!dirty || undefined}
          onClick={() => {
            setForm(toForm(saved));
            setSubmitted(false);
          }}
        >
          Discard
        </s-button>
      </PageActions>

      <s-stack gap="base">
        {errorCount > 0 ? (
          <s-banner tone="critical" heading="These settings can’t be saved yet">
            {`Fix the ${errorCount === 1 ? 'highlighted field' : `${errorCount} highlighted fields`} and save again.`}
          </s-banner>
        ) : null}

        <Group
          heading="Demand score"
          description="Each item scores 0 to 100. Split the 100 points between five factors; the drop page shows how many each item earned."
        >
          <div className="dp-weights">
            {FACTOR_KEYS.map((key) => (
              <div key={key} className="dp-weights__row">
                <div className="dp-weights__label">
                  <s-text type="strong">{FACTOR_LABELS[key]}</s-text>
                  <s-text color="subdued">{FACTOR_HELP[key]}</s-text>
                </div>
                <div className="dp-weights__field">
                  <s-number-field
                    label={`${FACTOR_LABELS[key]} weight`}
                    labelAccessibilityVisibility="exclusive"
                    value={form.weights[key]}
                    min={0}
                    max={100}
                    step={1}
                    suffix="pts"
                    error={errors[`weights.${key}`]}
                    onInput={(event) => setWeight(key, valueOf(event))}
                  />
                </div>
              </div>
            ))}
            <WeightTotal total={total} error={errors['weights.total']} />
          </div>
          <div>
            <s-button
              variant="tertiary"
              onClick={() =>
                setForm((current) => ({ ...current, weights: toForm(DEFAULT_SETTINGS).weights }))
              }
            >
              Use the default weights
            </s-button>
          </div>
        </Group>

        <Group
          heading="Alerts"
          description="When Drop Planner flags an item or a class set. Alerts clear on their own once the condition passes."
        >
          <div className="dp-form-grid">
            <Threshold
              label="Low stock below"
              suffix="% of stock cap"
              details="Flags an item when what’s left drops under this share of its cap."
              field="lowStockPct"
              form={form}
              errors={errors}
              onChange={setThreshold}
            />
            <Threshold
              label="Underperforming below"
              suffix="% sold"
              details="Checked once half of the drop window has passed."
              field="underperformSellThroughPct"
              form={form}
              errors={errors}
              onChange={setThreshold}
            />
            <Threshold
              label="Preorder cap warning at"
              suffix="% of cap"
              details="Warns before preorders run out."
              field="preorderNearPct"
              form={form}
              errors={errors}
              onChange={setThreshold}
            />
            <Threshold
              label="A set slot is stocked above"
              suffix="units"
              details="Slots at or under this count as running low in set health."
              field="setLowStockThreshold"
              form={form}
              errors={errors}
              onChange={setThreshold}
            />
          </div>
        </Group>

        <Group heading="Restock" description="How restock suggestions are sized.">
          <div className="dp-form-grid">
            <Threshold
              label="Safety buffer"
              suffix="%"
              details="Added on top of projected demand. Class items round up to whole sets."
              field="safetyBufferPct"
              form={form}
              errors={errors}
              onChange={setThreshold}
            />
          </div>
        </Group>

        <Group
          heading="Set bonus"
          description={`The Set Builder and cart promise a discount for ${Number(form.setSize) > 0 ? form.setSize : 4}+ items of one class; four automatic discounts in Shopify admin apply it at checkout. Set health uses the same size.`}
        >
          <div className="dp-form-grid">
            <Threshold
              label="Set bonus size"
              suffix="units of one class"
              details="Keep it the same as Theme settings → Set bonus and the four discounts."
              field="setSize"
              form={form}
              errors={errors}
              onChange={setThreshold}
            />
          </div>
          <SetBonusPanel
            formSetSize={form.setSize}
            onUseThemeSize={(pieces) => setThreshold('setSize', String(pieces))}
          />
        </Group>

        <CatalogGroup />
      </s-stack>
    </s-page>
  );
}

function Group({
  heading,
  description,
  children,
}: {
  heading: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <s-section accessibilityLabel={heading}>
      <s-stack gap="base">
        <s-stack gap="small-200">
          <s-heading>{heading}</s-heading>
          <s-text color="subdued">{description}</s-text>
        </s-stack>
        {children}
      </s-stack>
    </s-section>
  );
}

/** The live total, so the merchant sees how far off 100 they are while typing. */
function WeightTotal({ total, error }: { total: number; error: string | undefined }) {
  const off = total - 100;
  return (
    <div className="dp-weights__row dp-weights__total" data-error={off !== 0 || undefined}>
      <div className="dp-weights__label">
        <s-text type="strong">Total</s-text>
        <s-text
          tone={off !== 0 && error ? 'critical' : 'auto'}
          color={off === 0 ? 'subdued' : 'base'}
        >
          {off === 0
            ? 'Adds up to 100.'
            : off > 0
              ? `${off} point${off === 1 ? '' : 's'} over. Take them from any factor.`
              : `${-off} point${off === -1 ? '' : 's'} short. Give them to any factor.`}
        </s-text>
      </div>
      <p className="dp-weights__sum" aria-live="polite">
        {total}
        <span> of 100</span>
      </p>
    </div>
  );
}

function Threshold({
  label,
  suffix,
  details,
  field,
  form,
  errors,
  onChange,
}: {
  label: string;
  suffix: string;
  details: string;
  field: ThresholdKey;
  form: SettingsForm;
  errors: Record<string, string>;
  onChange: (key: ThresholdKey, value: string) => void;
}) {
  return (
    <s-number-field
      label={label}
      suffix={suffix}
      details={details}
      value={form[field]}
      step={1}
      error={errors[field]}
      onInput={(event) => onChange(field, valueOf(event))}
    />
  );
}

/** "Updated 1 minute ago · last full resync 3 days ago". */
function catalogStatus(resyncedAt: string | null, updatedAt: string | null): string {
  const resync = resyncedAt ? `last full resync ${formatRelative(resyncedAt)}` : null;
  // ISO strings from the same server compare as times. A resync writes both at once.
  if (updatedAt && (!resyncedAt || updatedAt > resyncedAt)) {
    const updated = `Updated ${formatRelative(updatedAt)}`;
    return resync ? `${updated} · ${resync}` : updated;
  }
  return resync ? `L${resync.slice(1)}` : 'Not synced yet';
}

/**
 * Resync pulls products, tags and stock from Shopify again. It replaces any synthetic
 * seed stock with the store's real numbers, so it is confirmed first.
 */
function CatalogGroup() {
  const session = useSession({ live: true });
  const resync = useResyncCatalog();
  const modal = useRef<HTMLElementTagNameMap['s-modal']>(null);
  const { lastSyncedAt = null, catalogUpdatedAt = null } = session.data ?? {};

  const run = () =>
    resync.mutate(undefined, {
      onSuccess: (result) => {
        modal.current?.hideOverlay();
        notify(`Synced ${result.products} products and ${result.variants} variants`);
      },
      onError: (error) => {
        modal.current?.hideOverlay();
        notify(error instanceof ApiError ? error.message : 'Couldn’t sync the catalog', {
          isError: true,
        });
      },
    });

  return (
    <Group
      heading="Catalog"
      description="Products, class and slot tags, and stock come from Shopify. Webhooks keep them current; resync if something looks out of date."
    >
      <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
        <s-text color="subdued">{catalogStatus(lastSyncedAt, catalogUpdatedAt)}</s-text>
        <s-button commandFor="resync-modal" command="--show">
          Resync catalog
        </s-button>
      </s-stack>
      <s-modal ref={modal} id="resync-modal" heading="Resync the catalog from Shopify?">
        <s-paragraph>
          Products, tags and stock are read again from your store. Stock numbers everywhere in Drop
          Planner switch to the store’s real counts, including any synthetic demo stock.
        </s-paragraph>
        <s-button
          slot="primary-action"
          variant="primary"
          loading={resync.isPending || undefined}
          onClick={run}
        >
          Resync catalog
        </s-button>
        <s-button slot="secondary-actions" commandFor="resync-modal" command="--hide">
          Cancel
        </s-button>
      </s-modal>
    </Group>
  );
}
