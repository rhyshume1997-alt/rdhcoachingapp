import "server-only";
import { asUser, type Who } from "../db";
import { badges, levelOf, pointEvents, totalPoints, type Badge, type Level } from "@/domain/engagement/game";
import { gameFacts } from "./game";
import { monthlyWrapped, plateTalks, thenVsNowRecent, type PlateTalk, type ThenNow, type Wrapped } from "@/domain/engagement/hooks";

/**
 * Then vs now, plate talk and the monthly Wrapped for the signed-in client. Worked out from their own
 * rows each time (asUser, so RLS keeps it to them) and never stored.
 */

type Me = Who & { clientId: string };

export interface ProgressHooks { level: Level; badges: Badge[]; thenNow: ThenNow[]; plates: PlateTalk[]; wrapped: Wrapped | null }

export async function myProgressHooks(who: Me): Promise<ProgressHooks> {
  return asUser(who, async (c) => {
    const f = await gameFacts(who, c);
    return { level: levelOf(totalPoints(pointEvents(f))), badges: badges(f), thenNow: thenVsNowRecent(f.sets, f.refs, f.today), plates: plateTalks(f.sets, f.refs, f.today), wrapped: monthlyWrapped(f) };
  });
}

export async function myWrapped(who: Me): Promise<Wrapped | null> {
  return asUser(who, async (c) => monthlyWrapped(await gameFacts(who, c)));
}
