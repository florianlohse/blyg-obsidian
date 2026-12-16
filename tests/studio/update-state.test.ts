import { describe, expect, it } from "vitest";
import { updateHint, studioUpdateHintFor } from "../../src/studio/updateState";
import { BLYGGER_DIRECTORY_URL, studioHomeUrl } from "../../src/app/studioLinks";
import { OPERATION } from "../../src/studio/capabilities";

describe("updateHint (#277)", () => {
  const state = (latestSeen: string | null) => ({ latestSeen, checkedAt: null });
  it("says so only when the Studio has seen a newer release", () => {
    expect(updateHint("0.69.0", state("0.70.1"))).toMatch(/0\.70\.1.*0\.69\.0/);
    expect(updateHint("0.69.0", state("1.0.0"))).not.toBeNull();
    expect(updateHint("0.69.9", state("0.69.10"))).not.toBeNull();
  });
  it("stays silent when up to date, ahead, unreadable or unknown", () => {
    expect(updateHint("0.69.0", state("0.69.0"))).toBeNull();
    expect(updateHint("0.70.0", state("0.69.0"))).toBeNull();
    expect(updateHint("0.69.0", state("soon"))).toBeNull();
    expect(updateHint("0.69.0", state(null))).toBeNull();
    expect(updateHint("0.69.0", null)).toBeNull();
    expect(updateHint(null, state("0.70.0"))).toBeNull();
  });
  it("accepts a v prefix and a pre-release suffix", () => {
    expect(updateHint("0.69.0", state("v0.70.0"))).not.toBeNull();
    expect(updateHint("0.69.0", state("0.69.0-rc.1"))).toBeNull();
  });
});

describe("studioUpdateHintFor", () => {
  const manifest = (generator: string) => async () => ({ kind: "ok" as const, value: { generator, protocol: "1", site: "", title: "" } });
  it("combines the running version with the Studio's update state", async () => {
    const client = { manifest: manifest("blygger-studio/0.69.0"), updateState: async () => ({ kind: "ok" as const, value: { latestSeen: "0.70.0", checkedAt: null } }) };
    expect(await studioUpdateHintFor(client)).toMatch(/0\.70\.0/);
  });
  it("shows nothing for a Studio that does not offer update state, a fork or a failure", async () => {
    expect(await studioUpdateHintFor({ manifest: manifest("blygger-studio/0.69.0"), updateState: async () => ({ kind: "ok" as const, value: null }) })).toBeNull();
    expect(await studioUpdateHintFor({ manifest: manifest("something-else"), updateState: async () => ({ kind: "ok" as const, value: { latestSeen: "9.9.9", checkedAt: null } }) })).toBeNull();
    expect(await studioUpdateHintFor({ manifest: manifest("blygger-studio/0.69.0"), updateState: async () => ({ kind: "error" as const, status: 500, message: "x" }) })).toBeNull();
  });
  it("names the operation the plugin asks for", () => {
    expect(OPERATION.updateState).toBe("getUpdateState");
  });
});

describe("links to the Studio and the directory (#274, #276)", () => {
  it("points at the Studio's own front page, with its mount", () => {
    expect(studioHomeUrl({ baseUrl: "https://blyg.example.com", mount: "/blyg" })).toBe("https://blyg.example.com/blyg/");
    expect(studioHomeUrl({ baseUrl: "", mount: "" })).toBeNull();
  });
  it("links the public directory, not a data file", () => {
    expect(BLYGGER_DIRECTORY_URL).toBe("https://blygger.com/");
  });
});
