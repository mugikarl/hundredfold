import { and, desc, eq, gte, lt, lte, or } from 'drizzle-orm';
import type {
  ActivityDiff,
  ActivityEntry,
  ActivityQuery,
  ActorType,
  CursorPage,
  EntityType,
} from '@drop-planner/shared';
import { schema, type DbOrTx } from '../client';
import { shopWhere } from '../scope';

const { activityLog } = schema;

export interface ActivityInput {
  actorType: ActorType;
  actorId?: string | null;
  entityType: EntityType;
  entityId?: string | number | null;
  action: string;
  /** The entity's name as of this event (ActivityEntry.subject). */
  subject?: string | null;
  diff?: ActivityDiff | null;
}

/**
 * Keyset cursor "<createdAt ms>.<id>": entries are ordered by time (backdated imports
 * such as the seed can arrive out of id order), with id breaking ties within a second.
 */
function parseCursor(cursor: string | undefined): { at: Date; id: number } | null {
  const match = cursor ? /^(\d{1,15})\.(\d{1,15})$/.exec(cursor) : null;
  if (!match) return null;
  return { at: new Date(Number(match[1])), id: Number(match[2]) };
}

function toEntry(row: typeof activityLog.$inferSelect): ActivityEntry {
  return {
    id: row.id,
    actorType: row.actorType,
    actorId: row.actorId,
    entityType: row.entityType as EntityType,
    entityId: row.entityId,
    action: row.action,
    subject: row.subject,
    diff: row.diff,
    createdAt: row.createdAt.toISOString(),
  };
}

export function activityRepository(db: DbOrTx, shopId: number) {
  return {
    async record(entry: ActivityInput): Promise<void> {
      await this.recordMany([entry]);
    },

    async recordMany(entries: readonly ActivityInput[]): Promise<void> {
      if (entries.length === 0) return;
      await db.insert(activityLog).values(
        entries.map((e) => ({
          shopId,
          actorType: e.actorType,
          actorId: e.actorId ?? null,
          entityType: e.entityType,
          entityId: e.entityId == null ? null : String(e.entityId),
          action: e.action,
          subject: e.subject?.slice(0, 255) ?? null,
          diff: e.diff ?? null,
        })),
      );
    },

    /**
     * Newest first, keyset-paginated on (created_at, id), so pages stay stable while new
     * entries arrive and deep pages cost the same as the first.
     */
    async list(query: ActivityQuery): Promise<CursorPage<ActivityEntry>> {
      const cursor = parseCursor(query.cursor);
      const rows = await db
        .select()
        .from(activityLog)
        .where(
          shopWhere(
            activityLog,
            shopId,
            query.actor ? eq(activityLog.actorType, query.actor) : undefined,
            query.entityType ? eq(activityLog.entityType, query.entityType) : undefined,
            query.entityId ? eq(activityLog.entityId, query.entityId) : undefined,
            query.action ? eq(activityLog.action, query.action) : undefined,
            query.from ? gte(activityLog.createdAt, new Date(query.from)) : undefined,
            query.to ? lte(activityLog.createdAt, new Date(query.to)) : undefined,
            cursor
              ? or(
                  lt(activityLog.createdAt, cursor.at),
                  and(eq(activityLog.createdAt, cursor.at), lt(activityLog.id, cursor.id)),
                )
              : undefined,
          ),
        )
        .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
        .limit(query.limit + 1);

      const hasMore = rows.length > query.limit;
      const items = rows.slice(0, query.limit).map(toEntry);
      const last = items.at(-1);
      return {
        items,
        nextCursor: hasMore && last ? `${Date.parse(last.createdAt)}.${last.id}` : null,
      };
    },
  };
}
