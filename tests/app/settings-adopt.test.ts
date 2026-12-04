import { describe, expect, it, vi } from "vitest";
import { createSettingsAdopter } from "../../src/app/settingsAdopt";

type S = { a: string; b: string; digest: { useAi: boolean; autoWrite: boolean; time: string }; list: string[] };
const base = (): S => ({ a: "1", b: "1", digest: { useAi: false, autoWrite: false, time: "07:00" }, list: ["x"] });

function setup(disk: unknown, over: { newer?: boolean } = {}) {
  let current = base();
  const save = vi.fn();
  const applied = vi.fn();
  const adopter = createSettingsAdopter<S>({
    read: async () => disk,
    migrate: (raw) => ({ settings: raw as S, fromNewerVersion: over.newer === true }),
    current: () => current,
    apply: (s) => { current = s; applied(s); },
    keepLocal: ["digest.useAi", "digest.autoWrite"],
  });
  adopter.remember();
  return { adopter, get: () => current, set: (s: S) => { current = s; }, save, applied };
}

describe("settings adoption (external data.json change)", () => {
  it("adopts a value changed on the other device", async () => {
    const t = setup({ ...base(), a: "2", list: ["x", "y"] });
    expect(await t.adopter.adopt()).toBe(true);
    expect(t.get().a).toBe("2");
    expect(t.get().list).toEqual(["x", "y"]);
    expect(t.save).not.toHaveBeenCalled();
  });
  it("keeps a local edit not yet on disk and adopts the rest", async () => {
    const t = setup({ ...base(), a: "remote", b: "remote" });
    t.set({ ...base(), a: "local" });
    await t.adopter.adopt();
    expect(t.get().a).toBe("local");
    expect(t.get().b).toBe("remote");
  });
  it("never adopts the paid-write switches", async () => {
    const t = setup({ ...base(), digest: { useAi: true, autoWrite: true, time: "09:00" } });
    await t.adopter.adopt();
    expect(t.get().digest).toEqual({ useAi: false, autoWrite: false, time: "09:00" });
  });
  it("does nothing when nothing differs, and not for a newer schema", async () => {
    const same = setup(base());
    expect(await same.adopter.adopt()).toBe(false);
    expect(same.applied).not.toHaveBeenCalled();
    const newer = setup({ ...base(), a: "2" }, { newer: true });
    expect(await newer.adopter.adopt()).toBe(false);
    expect(newer.get().a).toBe("1");
  });
  it("a failed read changes nothing", async () => {
    const adopter = createSettingsAdopter<S>({ read: async () => { throw new Error("x"); }, migrate: () => { throw new Error("no"); }, current: base, apply: () => { throw new Error("no"); }, keepLocal: [] });
    expect(await adopter.adopt()).toBe(false);
  });
});
