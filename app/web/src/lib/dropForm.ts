import {
  SLOTS,
  dropInputSchema,
  parseTags,
  type DropDetail,
  type DropInputDraft,
  type Floor,
  type HeroClass,
  type Slot,
  type VariantRef,
} from '@drop-planner/shared';

/**
 * The drop form's model, kept pure so it is tested without a DOM: the form state, the
 * conversion to the API's input, client-side validation with the same zod schema the
 * server uses, and the grouping by Armory slot (decision 4, "grouped by slot").
 *
 * Numbers stay strings while editing (an empty field is "", not 0), and dates are the
 * viewer's local day + time, converted to ISO only on submit.
 */
export interface FormItem {
  shopifyVariantId: string;
  productTitle: string;
  /** Null for single-variant products. */
  variantTitle: string | null;
  heroClass: HeroClass | null;
  slot: Slot | null;
  imageUrl: string | null;
  /** Current store stock, when known. */
  available: number | null;
  stockCap: string;
  preorderEnabled: boolean;
  preorderCap: string;
}

export interface DropFormState {
  name: string;
  eventName: string;
  floor: Floor | null;
  launchDate: string;
  launchTime: string;
  endDate: string;
  endTime: string;
  notes: string;
  items: FormItem[];
}

/** Field path ("name", "items.3.stockCap") → message, the same keys the API returns. */
export type FieldErrors = Record<string, string>;

/** The API sends every message per field; the form shows the first. */
export function fromApiFieldErrors(fields: Record<string, string[]>): FieldErrors {
  return Object.fromEntries(
    Object.entries(fields).flatMap(([key, messages]) => (messages[0] ? [[key, messages[0]]] : [])),
  );
}

const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeOf = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Local date + time ("2026-12-20", "18:00") → ISO, or "" when either part is missing. */
export function toIso(date: string, time: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return '';
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  return new Date(y, m - 1, d, hh, mm).toISOString();
}

/** A new drop defaults to launching tomorrow at 6 PM and running a week. */
export function emptyForm(now: Date): DropFormState {
  const launch = new Date(now);
  launch.setDate(launch.getDate() + 1);
  const end = new Date(launch);
  end.setDate(end.getDate() + 7);
  return {
    name: '',
    eventName: '',
    floor: null,
    launchDate: dayOf(launch),
    launchTime: '18:00',
    endDate: dayOf(end),
    endTime: '18:00',
    notes: '',
    items: [],
  };
}

export function itemFromVariant(variant: VariantRef): FormItem {
  return {
    shopifyVariantId: variant.shopifyVariantId,
    productTitle: variant.product.title,
    variantTitle: variant.title === 'Default Title' ? null : variant.title,
    heroClass: variant.product.heroClass,
    slot: variant.product.slot,
    imageUrl: variant.product.imageUrl,
    available: variant.available,
    stockCap: String(Math.max(0, variant.available)),
    preorderEnabled: false,
    preorderCap: '0',
  };
}

/** The parts of an App Bridge resource-picker product the form uses. */
export interface PickedProduct {
  title: string;
  tags?: string[];
  images?: { originalSrc?: string; url?: string }[];
  variants: {
    id?: string;
    title?: string;
    inventoryQuantity?: number | null;
  }[];
}

/** Picked products → one row per selected variant, reading class and slot from tags. */
export function itemsFromPicker(products: readonly PickedProduct[]): FormItem[] {
  return products.flatMap((product) => {
    const tags = parseTags(product.tags ?? []);
    const image = product.images?.[0];
    return product.variants.flatMap((variant) => {
      if (!variant.id) return [];
      const available = variant.inventoryQuantity ?? null;
      return [
        {
          shopifyVariantId: variant.id,
          productTitle: product.title,
          variantTitle: !variant.title || variant.title === 'Default Title' ? null : variant.title,
          heroClass: tags.heroClass,
          slot: tags.slot,
          imageUrl: image?.url ?? image?.originalSrc ?? null,
          available,
          stockCap: String(Math.max(0, available ?? 0)),
          preorderEnabled: false,
          preorderCap: '0',
        },
      ];
    });
  });
}

export function formFromDetail(drop: DropDetail): DropFormState {
  const launch = new Date(drop.launchAt);
  const end = new Date(drop.endAt);
  return {
    name: drop.name,
    eventName: drop.eventName,
    floor: drop.floor,
    launchDate: dayOf(launch),
    launchTime: timeOf(launch),
    endDate: dayOf(end),
    endTime: timeOf(end),
    notes: drop.notes,
    items: drop.items.map((item) => ({
      ...itemFromVariant(item.variant),
      stockCap: String(item.stockCap),
      preorderEnabled: item.preorderEnabled,
      preorderCap: String(item.preorderCap),
    })),
  };
}

/** Adds rows for variants not already in the drop; existing rows keep their edits. */
export function mergeItems(
  current: readonly FormItem[],
  added: readonly FormItem[],
): { items: FormItem[]; added: number } {
  const seen = new Set(current.map((i) => i.shopifyVariantId));
  const fresh = added.filter((i) => {
    if (seen.has(i.shopifyVariantId)) return false;
    seen.add(i.shopifyVariantId);
    return true;
  });
  return { items: [...current, ...fresh], added: fresh.length };
}

/** "" stays NaN so zod reports "must be a whole number" instead of silently sending 0. */
const toInt = (value: string) => (value.trim() === '' ? Number.NaN : Number(value));

export function toDraft(state: DropFormState): DropInputDraft {
  return {
    name: state.name,
    eventName: state.eventName,
    floor: state.floor,
    launchAt: toIso(state.launchDate, state.launchTime),
    endAt: toIso(state.endDate, state.endTime),
    notes: state.notes,
    items: state.items.map((item) => ({
      shopifyVariantId: item.shopifyVariantId,
      stockCap: toInt(item.stockCap),
      preorderEnabled: item.preorderEnabled,
      preorderCap: item.preorderEnabled ? toInt(item.preorderCap) : 0,
    })),
  };
}

const DATE_MESSAGES: Record<string, string> = {
  launchAt: 'Pick a launch date and time',
  endAt: 'Pick an end date and time',
};

/** Same schema as the server; errors keyed like the API's field errors. */
export function validate(state: DropFormState): FieldErrors {
  const result = dropInputSchema.safeParse(toDraft(state));
  if (result.success) return {};
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.');
    errors[key] ??=
      key in DATE_MESSAGES && issue.code !== 'custom' ? DATE_MESSAGES[key]! : issue.message;
  }
  // zod skips an item's own refinement while another of its fields is invalid; report
  // the preorder rule anyway so every problem in a row shows at once.
  state.items.forEach((item, index) => {
    const cap = toInt(item.preorderCap);
    if (item.preorderEnabled && (cap === 0 || Number.isNaN(cap))) {
      errors[`items.${index}.preorderCap`] ??= Number.isNaN(cap)
        ? 'Preorder cap must be a whole number'
        : 'Set a preorder cap above 0, or turn preorders off';
    }
  });
  return errors;
}

export interface SlotGroup {
  /** null = Guild-wide (no slot tag). */
  slot: Slot | null;
  /** Indexes into state.items, so field error keys stay "items.<index>.…". */
  rows: number[];
}

/** Items grouped by Armory slot in slot order, then Guild-wide items last. */
export function groupBySlot(items: readonly FormItem[]): SlotGroup[] {
  const groups: SlotGroup[] = SLOTS.map((slot) => ({ slot, rows: [] }));
  const guild: SlotGroup = { slot: null, rows: [] };
  items.forEach((item, index) => {
    const group = item.slot && item.heroClass ? groups.find((g) => g.slot === item.slot) : null;
    (group ?? guild).rows.push(index);
  });
  return guild.rows.length > 0 ? [...groups, guild] : groups;
}

export interface ClassCoverage {
  heroClass: HeroClass;
  covered: Slot[];
  missing: Slot[];
}

/**
 * For each class in the drop, which Armory slots it fills. A full loadout needs one
 * piece per slot; the set bonus needs `setSize` pieces, which a drop covering fewer
 * slots can still reach with several units, so missing slots are a note, not an error.
 */
export function classCoverage(items: readonly FormItem[]): ClassCoverage[] {
  const byClass = new Map<HeroClass, Set<Slot>>();
  for (const item of items) {
    if (!item.heroClass || !item.slot) continue;
    const slots = byClass.get(item.heroClass) ?? new Set<Slot>();
    slots.add(item.slot);
    byClass.set(item.heroClass, slots);
  }
  return [...byClass.entries()].map(([heroClass, slots]) => ({
    heroClass,
    covered: SLOTS.filter((s) => slots.has(s)),
    missing: SLOTS.filter((s) => !slots.has(s)),
  }));
}

/** Field errors that belong to one item row (any field of items.<index>). */
export function rowErrors(errors: FieldErrors, index: number): string[] {
  const prefix = `items.${index}.`;
  return Object.entries(errors)
    .filter(([key]) => key.startsWith(prefix))
    .map(([, message]) => message);
}

/** Every half hour, plus an existing off-grid time so editing never loses it. */
export function timeOptions(current: string): string[] {
  const times: string[] = [];
  for (let minutes = 0; minutes < 24 * 60; minutes += 30) {
    times.push(`${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`);
  }
  if (/^\d{2}:\d{2}$/.test(current) && !times.includes(current)) {
    times.push(current);
    times.sort();
  }
  return times;
}
