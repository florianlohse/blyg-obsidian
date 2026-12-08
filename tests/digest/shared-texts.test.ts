process.env.TZ = "Europe/Berlin";
import { describe, expect, it } from "vitest";
import { cachedStories } from "../../src/digest/editionHost";
import { T0, device, provider, ship, world, type Device } from "./sync-harness";

// Two devices that each paid for the same story before either one's file reached the other (a double write) hold two different texts under the SAME key.
// The shared files settle on one text (the join is deterministic); every device must then show that one, whatever its own file holds.
const heads = async (d: Device, items: ReturnType<typeof world>["items"]): Promise<string[]> => {
  const ed = await d.editions.open(items);
  const out = await cachedStories(d.llm, await d.editions.current(), ed.grouped.clusters);
  return out.map((w) => w?.headline ?? "-");
};

describe("the same story shows the same saved text on every device", () => {
  it("after a double write the devices converge on the text the shared files carry", async () => {
    const { items } = world();
    const pa = provider("Alpha");
    const pb = provider("Beta");
    const a = device("devAaaa", "one", pa, T0);
    const b = device("devBbbb", "two", pb, T0);
    const ed = await a.editions.open(items);
    ship(a, b);
    await b.editions.open(items);
    // Neither has seen the other's marker or texts: both write the same four stories.
    await a.write(ed.grouped.clusters, ed.grouped.mixed);
    const edB = await b.editions.open(items);
    await b.write(edB.grouped.clusters, edB.grouped.mixed);
    expect(pa.requests.length).toBeGreaterThan(0);
    expect(pb.requests.length).toBeGreaterThan(0);
    ship(a, b);
    ship(b, a);
    await a.sync.refresh();
    await b.sync.refresh();
    const ha = await heads(a, items);
    const hb = await heads(b, items);
    expect(ha.length).toBeGreaterThan(0);
    expect(ha).toEqual(hb);
  });
});
