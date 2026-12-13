import { TIER_LABELS, type Tier } from '@drop-planner/shared';

type Tone = 'neutral' | 'info' | 'caution' | 'warning' | 'critical';

/**
 * Demand reads as temperature: hot items need stock decisions soonest, so they carry
 * the strongest tone. Color is never the only signal: the label is always present.
 */
const TONES: Record<Tier, Tone> = {
  hot: 'critical',
  watch: 'warning',
  steady: 'info',
  cold: 'neutral',
};

export function TierBadge({ tier, score }: { tier: Tier; score?: number }) {
  return (
    <s-badge tone={TONES[tier]}>
      {TIER_LABELS[tier]}
      {score !== undefined ? ` · ${score}` : ''}
    </s-badge>
  );
}
