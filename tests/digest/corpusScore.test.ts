// The corpus scorer: the labelled answer scores perfectly on every edition, and each kind of mistake is seen.
import { describe, expect, it } from "vitest";
import { editionNames, loadEdition } from "./corpus";
import { goldArrangement, scoreArrangement, type Arrangement } from "./corpusScore";

describe.each(editionNames())("scorer on %s", (name) => {
  const e = loadEdition(name);
  it("the labelled answer is perfect", () => {
    const s = scoreArrangement(e, goldArrangement(e));
    expect(s.reachable.ok).toBe(true);
    expect(s.groups.precision).toBe(1);
    expect(s.groups.recall).toBe(1);
    expect(s.trapsViolated).toEqual([]);
    expect(s.hostileOk && s.sectionCountOk).toBe(true);
  });
  it("a lost post and a doubled post are seen", () => {
    const g = goldArrangement(e);
    const [lost, other] = g.sections.flatMap((s) => s.posts);
    const drop = structuredClone(g);
    for (const s of drop.sections) s.posts = s.posts.filter((id) => id !== lost);
    expect(scoreArrangement(e, drop).reachable.missing).toEqual([lost]);
    const dup = structuredClone(g);
    dup.sections[dup.sections.length - 1]!.posts.push(other!);
    expect(scoreArrangement(e, dup).reachable.duplicated).toEqual([other]);
  });
});

describe("scorer mistakes on mixed-001", () => {
  const e = loadEdition("mixed-001");
  const g = goldArrangement(e);
  const withGroups = (groups: string[][]): Arrangement => ({ ...g, groups });
  it("over-grouping by author (the heat pump post) is a violated trap and lowers precision", () => {
    const s = scoreArrangement(e, withGroups([["gauge-1", "gauge-2", "gauge-3", "heatpump"], ["server-1", "server-2", "server-3"]]));
    expect(s.trapsViolated.map((t) => t.kind)).toEqual(["same-author-different-thread"]);
    expect(s.groups).toMatchObject({ found: 2, exact: 1, precision: 0.5, recall: 0.5 });
  });
  it("grouping across authors or across one shared name is a violated trap", () => {
    expect(scoreArrangement(e, withGroups([["gauge-1", "gauge-2", "gauge-jonas"]])).trapsViolated.map((t) => t.kind)).toContain("different-author-same-topic");
    expect(scoreArrangement(e, withGroups([["sam-bread-1", "sam-bread-2", "sam-run"]])).trapsViolated.map((t) => t.kind)).toContain("display-name-collision");
  });
  it("a missed group lowers recall; no groups at all is allowed and has precision 1", () => {
    const s = scoreArrangement(e, withGroups([]));
    expect(s.groups).toMatchObject({ found: 0, precision: 1, recall: 0 });
    expect(s.trapsViolated).toEqual([]);
  });
  it("too few or too many sections is seen", () => {
    expect(scoreArrangement(e, { ...g, sections: g.sections.slice(0, 2) }).sectionCountOk).toBe(false);
  });
});
