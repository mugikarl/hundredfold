import type { ActorType } from '@drop-planner/shared';
import type { AuthContext } from '../middleware/locals';

/** The activity-log actor for a request made by a staff member. */
export function staffActor(auth: Pick<AuthContext, 'userId'>): {
  actorType: ActorType;
  actorId: string | null;
} {
  return { actorType: 'staff', actorId: auth.userId };
}
