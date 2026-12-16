// #266: the versions of a post you read, and what changed between two of them. The Studio keeps every version of an imported post (`GET /imports/{sub}/{id}/history`,
// `GET /imports/{sub}/{id}/versions/{v}`, `owner:read`); nothing is written anywhere. Every dependency is injected (tests/app/postVersions.test.ts).
import { diffText, type TextDiff } from "../core/diff";
import type { ReadingPost } from "../studio/reading";
import type { ReaderStudio } from "./readerService";

export interface VersionRow {
  version: number;
  at: string;
  note: string | null;
  generated: boolean;
  current: boolean;
}

export type Got<T> = { ok: true; value: T } | { ok: false; message: string };

export interface PostVersions {
  /** The versions, newest first. */
  history(post: ReadingPost): Promise<Got<VersionRow[]>>;
  /** What version `version` changed: the diff against the one before it (the whole text as added for the first). */
  changes(post: ReadingPost, version: number): Promise<Got<{ diff: TextDiff; note: string | null; first: boolean }>>;
}

export interface PostVersionsHost {
  /** Null: no Studio to ask. */
  postVersions(): PostVersions | null;
}

/** The posts that have an earlier version to look at. */
export const hasVersions = (p: Pick<ReadingPost, "subscriptionId" | "version" | "own">): boolean => p.subscriptionId !== "" && p.own !== true && p.version > 1;

/** Both texts above this size are compared as one block each, never word by word (a phone must not stall). */
const MAX_DIFF = 60_000;

export function createPostVersions(deps: { build: () => ReaderStudio }): PostVersionsHost {
  return {
    postVersions: () => {
      const built = deps.build();
      if (!built.ok) return null;
      const { client } = built.studio;
      const say = (r: { kind: string; message?: string }): string => (r.kind === "forbidden" ? "Your token cannot read versions. It needs the permission “owner:read”." : r.kind === "not-found" ? "The Studio no longer holds this post." : (r.message ?? "The Studio did not answer."));
      const down = { ok: false, message: "The Studio could not be reached." } as const;
      return {
        history: async (post) => {
          try {
            const got = await client.importedHistory(post.subscriptionId, post.remoteId);
            if (got.kind !== "ok") return { ok: false, message: say(got) };
            return { ok: true, value: got.value.entries.map((e) => ({ ...e, current: e.version === got.value.current })) };
          } catch {
            return down;
          }
        },
        changes: async (post, version) => {
          try {
            const now = await client.importedVersion(post.subscriptionId, post.remoteId, version);
            if (now.kind !== "ok") return { ok: false, message: say(now) };
            const before = version > 1 ? await client.importedVersion(post.subscriptionId, post.remoteId, version - 1) : null;
            if (before !== null && before.kind !== "ok") return { ok: false, message: say(before) };
            const a = before?.kind === "ok" ? before.value.contentMd : "";
            const b = now.value.contentMd;
            const diff = a.length + b.length > MAX_DIFF ? { blocks: [{ kind: "change" as const, ops: [{ type: "del" as const, text: a }, { type: "add" as const, text: b }] }], addedWords: 0, removedWords: 0, identical: a === b } : diffText(a, b);
            return { ok: true, value: { diff, note: now.value.note, first: before === null } };
          } catch {
            return down;
          }
        },
      };
    },
  };
}
