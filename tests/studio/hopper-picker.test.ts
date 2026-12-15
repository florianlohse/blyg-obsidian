// #216: the publish window offers "Choose hoppers…". Choosing writes the note's property (not the Studio), then the window is drawn again with the new choice; Cancel sends nothing.
import { describe, expect, it } from "vitest";
import { frontmatterOf } from "../world";
import { makeStudioWorld, tapStudio } from "./world";

const NOTE = "studio/Note.md";

describe("hopper picker in the publish window", () => {
  it("has no hopper row where there is no picker", async () => {
    const w = makeStudioWorld({ vault: { [NOTE]: "Hello.\n" } });
    await tapStudio(w, NOTE);
    expect(w.previews[0]?.studio?.hoppers).toBeUndefined();
  });

  it("shows the row, writes the choice into the note, opens the window again, and publishes with it", async () => {
    const w = makeStudioWorld({ vault: { [NOTE]: "Hello.\n" } });
    const salon = w.studio.addHopper("Salon");
    w.deps.chooseHoppers = (note) => {
      w.local.set(note.path, `---\nblyg_hoppers: ["Salon"]\n---\nHello.\n`);
      return Promise.resolve();
    };
    let asked = 0;
    w.answerFor = (preview) => {
      asked += 1;
      return asked === 1 ? { note: "", hoppers: true } : (preview.studio?.hoppers?.names.includes("Salon") ?? false);
    };
    const out = await tapStudio(w, NOTE);
    expect(out.status).toBe("published");
    expect(w.previews).toHaveLength(2);
    expect(w.previews[0]?.studio?.hoppers?.names).toEqual([]);
    expect(w.previews[1]?.studio?.hoppers?.names).toEqual(["Salon"]);
    expect([...salon.members]).toEqual([out.id]);
    expect(frontmatterOf(w.local.get(NOTE) ?? "")).toMatchObject({ blyg_hoppers: ["Salon"] });
  });

  it("choosing and then cancelling sends nothing to the Studio", async () => {
    const w = makeStudioWorld({ vault: { [NOTE]: "Hello.\n" } });
    const salon = w.studio.addHopper("Salon");
    w.deps.chooseHoppers = (note) => {
      w.local.set(note.path, `---\nblyg_hoppers: ["Salon"]\n---\nHello.\n`);
      return Promise.resolve();
    };
    let asked = 0;
    w.answerFor = () => ((asked += 1) === 1 ? { note: "", hoppers: true } : false);
    const out = await tapStudio(w, NOTE);
    expect(out.status).toBe("cancelled");
    expect(w.studio.writes()).toEqual([]);
    expect([...salon.members]).toEqual([]);
  });
});
