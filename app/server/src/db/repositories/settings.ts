import { DEFAULT_SETTINGS, type Settings, type SettingsView } from '@drop-planner/shared';
import { schema, type DbOrTx } from '../client';
import { shopWhere } from '../scope';

const { shopSettings } = schema;
type Row = typeof shopSettings.$inferSelect;

function toSettings(row: Row): SettingsView {
  return {
    weights: {
      sellThrough: row.weightSellThrough,
      velocity: row.weightVelocity,
      preorder: row.weightPreorder,
      proximity: row.weightProximity,
      setPull: row.weightSetPull,
    },
    lowStockPct: row.lowStockPct,
    underperformSellThroughPct: row.underperformSellThroughPct,
    preorderNearPct: row.preorderNearPct,
    setLowStockThreshold: row.setLowStockThreshold,
    safetyBufferPct: row.safetyBufferPct,
    setSize: row.setSize,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toColumns(settings: Settings) {
  return {
    weightSellThrough: settings.weights.sellThrough,
    weightVelocity: settings.weights.velocity,
    weightPreorder: settings.weights.preorder,
    weightProximity: settings.weights.proximity,
    weightSetPull: settings.weights.setPull,
    lowStockPct: settings.lowStockPct,
    underperformSellThroughPct: settings.underperformSellThroughPct,
    preorderNearPct: settings.preorderNearPct,
    setLowStockThreshold: settings.setLowStockThreshold,
    safetyBufferPct: settings.safetyBufferPct,
    setSize: settings.setSize,
  };
}

export function settingsRepository(db: DbOrTx, shopId: number) {
  return {
    async find(): Promise<SettingsView | null> {
      const [row] = await db.select().from(shopSettings).where(shopWhere(shopSettings, shopId));
      return row ? toSettings(row) : null;
    },

    /** Settings for scoring: the stored row, or the defaults if none exists yet. */
    async get(): Promise<Settings> {
      return (await this.find()) ?? DEFAULT_SETTINGS;
    },

    /** Creates the defaults on install; leaves existing settings untouched. */
    async ensureDefaults(): Promise<void> {
      await db
        .insert(shopSettings)
        .ignore()
        .values({ shopId, ...toColumns(DEFAULT_SETTINGS) });
    },

    async save(settings: Settings): Promise<SettingsView> {
      const values = toColumns(settings);
      await db
        .insert(shopSettings)
        .values({ shopId, ...values })
        .onDuplicateKeyUpdate({ set: values });
      const saved = await this.find();
      if (!saved) throw new Error('settings row missing after save');
      return saved;
    },
  };
}
