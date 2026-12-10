// "AI-generated blocks" in Live Preview (feature `tk`): a state field that draws every TK scope of the note, in every folder. The grammar is hidden and a label shown
// while the cursor is outside a scope; with the cursor in it the raw text shows (as for a link), still tinted. Source mode draws nothing. View-only: the note is not changed.
// The plan (what to hide, label, mark) is src/core/tkView.ts; a field and not a view plugin, because a replace decoration may span a line break only from a field.
// eslint-disable-next-line import/no-extraneous-dependencies -- provided by Obsidian at run time, typed through the obsidian package
import { StateField, type EditorState, type Extension, type Range } from "@codemirror/state";
// eslint-disable-next-line import/no-extraneous-dependencies -- provided by Obsidian at run time, typed through the obsidian package
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { editorLivePreviewField } from "obsidian";
import { tkLivePlan } from "../core/tkView";

class LabelWidget extends WidgetType {
  constructor(
    private readonly text: string,
    private readonly title: string,
    private readonly warn: boolean,
  ) {
    super();
  }
  override eq(other: LabelWidget): boolean {
    return other.text === this.text && other.title === this.title && other.warn === this.warn;
  }
  override toDOM(): HTMLElement {
    return createSpan({ cls: this.warn ? "blyg-tk-label is-warn" : "blyg-tk-label", text: this.text, attr: { title: this.title, "aria-label": this.title } });
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

export function tkDecorations(state: EditorState): DecorationSet {
  const live = state.field(editorLivePreviewField, false) === true;
  const sel = state.selection.main;
  const ranges: Range<Decoration>[] = [];
  for (const item of tkLivePlan(state.doc.toString(), sel.from, sel.to, live)) {
    if (item.type === "hide") ranges.push(Decoration.replace({}).range(item.from, item.to));
    else if (item.type === "label") ranges.push(Decoration.widget({ widget: new LabelWidget(item.text, item.title, item.warn), side: -1 }).range(item.at));
    else if (item.type === "mark") ranges.push(Decoration.mark({ class: item.block ? "blyg-tk-gen blyg-tk-block-text" : "blyg-tk-gen" }).range(item.from, item.to));
    else ranges.push(Decoration.line({ class: "blyg-tk-block-line" }).range(item.at));
  }
  return Decoration.set(ranges, true);
}

export function tkExtension(): Extension {
  const field = StateField.define<DecorationSet>({
    create: tkDecorations,
    update: (value, tr) => (tr.docChanged || tr.selection !== undefined || tr.reconfigured ? tkDecorations(tr.state) : value),
    provide: (f) => EditorView.decorations.from(f),
  });
  return field;
}
