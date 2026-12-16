// #264: put a post of a blyg you read into one of your hoppers (and take it out again), from the Reader. The Studio keeps hoppers for imported posts as it does for your own
// items (`PUT/DELETE /hoppers/{id}/items/{sub}/{remoteId}`, `owner:manage`); what a hopper holds is read from its memberships. Nothing is written until a switch is flipped. Every
// dependency is injected (tests/app/postHoppers.test.ts).
import type { ReadingPost } from "../studio/reading";
import type { StudioHopper } from "../studio/types";
import type { ReaderStudio } from "./readerService";

export type Answer<T> = { ok: true; value: T } | { ok: false; message: string };

export interface PostHopperHost {
  /** The owner's hoppers; null: the Reader cannot offer hoppers (no Studio). */
  postHoppers(): PostHoppers | null;
}

export interface PostHoppers {
  list(): Promise<Answer<StudioHopper[]>>;
  /** Whether the hopper holds this post. `known` is false when the walk of its memberships was cut short before the post was found. */
  holds(hopper: StudioHopper, post: ReadingPost): Promise<Answer<{ held: boolean; known: boolean }>>;
  set(hopper: StudioHopper, post: ReadingPost, on: boolean): Promise<Answer<null>>;
}

const FORBIDDEN = "Your token cannot do that. It needs the permissions “owner:read” and “owner:manage”: make a new token with every permission.";

export function createPostHoppers(deps: { build: () => ReaderStudio }): PostHopperHost {
  return {
    postHoppers: () => {
      const built = deps.build();
      if (!built.ok) return null;
      const { client } = built.studio;
      const say = (r: { kind: string; message?: string }): string => (r.kind === "forbidden" ? FORBIDDEN : (r.message ?? "The Studio did not answer."));
      return {
        list: async () => {
          try {
            const got = await client.listHoppers();
            return got.kind === "ok" ? { ok: true, value: got.value } : { ok: false, message: say(got) };
          } catch {
            return { ok: false, message: "The Studio could not be reached." };
          }
        },
        holds: async (hopper, post) => {
          try {
            const got = await client.hopperHolds(hopper.id, post.subscriptionId, post.remoteId);
            return got.kind === "ok" ? { ok: true, value: { held: got.value.held, known: got.value.held || got.value.complete } } : { ok: false, message: say(got) };
          } catch {
            return { ok: false, message: "The Studio could not be reached." };
          }
        },
        set: async (hopper, post, on) => {
          try {
            const got = on ? await client.addToHopper(hopper.id, post.remoteId, post.subscriptionId) : await client.removeFromHopper(hopper.id, post.remoteId, post.subscriptionId);
            return got.kind === "ok" ? { ok: true, value: null } : { ok: false, message: say(got) };
          } catch {
            return { ok: false, message: "The Studio could not be reached." };
          }
        },
      };
    },
  };
}

/** Whether the menu offers "Add to hopper": a post of a blyg you read, not yours, not withdrawn, that the Studio holds. */
export const hopperable = (p: Pick<ReadingPost, "subscriptionId" | "withdrawn" | "own">, fetched: boolean): boolean => p.subscriptionId !== "" && !p.withdrawn && p.own !== true && fetched;
