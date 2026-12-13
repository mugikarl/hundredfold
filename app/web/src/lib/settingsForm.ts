import {
  FACTOR_KEYS,
  settingsSchema,
  sumWeights,
  type FactorKey,
  type Settings,
} from '@drop-planner/shared';

/**
 * Settings as the form holds them: every number as the text in its field, so a
 * half-typed value ("" or "1.") is kept as typed and reported, not coerced.
 */
export type ThresholdKey = Exclude<keyof Settings, 'weights'>;
export type SettingsForm = { weights: Record<FactorKey, string> } & Record<ThresholdKey, string>;
export type SettingsErrors = Record<string, string>;

const THRESHOLD_KEYS: ThresholdKey[] = [
  'lowStockPct',
  'underperformSellThroughPct',
  'preorderNearPct',
  'setLowStockThreshold',
  'safetyBufferPct',
  'setSize',
];

export function toForm(settings: Settings): SettingsForm {
  const weights = Object.fromEntries(
    FACTOR_KEYS.map((key) => [key, String(settings.weights[key])]),
  ) as Record<FactorKey, string>;
  const rest = Object.fromEntries(THRESHOLD_KEYS.map((k) => [k, String(settings[k])])) as Record<
    ThresholdKey,
    string
  >;
  return { weights, ...rest };
}

/** "" and anything not a plain number become NaN, which the schema rejects. */
const toNumber = (text: string) => (/^-?\d+(\.\d+)?$/.test(text.trim()) ? Number(text) : NaN);

export function fromForm(form: SettingsForm): Settings {
  const weights = Object.fromEntries(
    FACTOR_KEYS.map((key) => [key, toNumber(form.weights[key])]),
  ) as Record<FactorKey, number>;
  const rest = Object.fromEntries(THRESHOLD_KEYS.map((k) => [k, toNumber(form[k])])) as Record<
    ThresholdKey,
    number
  >;
  return { weights, ...rest };
}

/** The weight total as typed so far; blank or invalid fields count as 0. */
export function weightTotal(form: SettingsForm): number {
  const weights = fromForm(form).weights;
  return sumWeights(
    Object.fromEntries(
      FACTOR_KEYS.map((k) => [k, Number.isFinite(weights[k]) ? weights[k] : 0]),
    ) as Record<FactorKey, number>,
  );
}

const MESSAGES: Record<string, string> = {
  invalid_type: 'Enter a whole number',
};

/** Field errors keyed by path ("weights.velocity", "weights.total", "setSize"). */
export function validateSettings(form: SettingsForm): SettingsErrors {
  const result = settingsSchema.safeParse(fromForm(form));
  if (result.success) return {};
  const errors: SettingsErrors = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.');
    if (errors[key]) continue;
    if (issue.code === 'invalid_type') errors[key] = MESSAGES.invalid_type!;
    else if (issue.code === 'too_small') errors[key] = `Use ${String(issue.minimum)} or more`;
    else if (issue.code === 'too_big') errors[key] = `Use ${String(issue.maximum)} or less`;
    else
      errors[key] = issue.message.startsWith('Invalid input')
        ? 'Enter a whole number'
        : issue.message;
  }
  return errors;
}

export function isDirty(form: SettingsForm, saved: Settings): boolean {
  return JSON.stringify(form) !== JSON.stringify(toForm(saved));
}
