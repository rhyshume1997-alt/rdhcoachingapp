import "server-only";
import { sha256 } from "../crypto";

/** The name of this person's offline store on the phone. Not their id, and different per person. */
export const ownerKeyFor = (userId: string) => `u-${sha256(`owner:${userId}`).toString("hex").slice(0, 20)}`;
