// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Editor } from "@tiptap/core";
import { renderWithI18n } from "../../../test/i18n";
import { FileSourceEditor } from "./file-source-editor";

afterEach(cleanup);

function Harness({ initial, name = "script.ts" }: { initial: string; name?: string }) {
  const [value, setValue] = useState(initial);
  return <FileSourceEditor name={name} value={value} onChange={setValue} />;
}

async function getEditor() {
  const element = await screen.findByRole("textbox", { name: "File editor" }) as HTMLElement & { editor: Editor };
  return { element, editor: element.editor };
}

describe("shared source file editor", () => {
  it("uses original lowlight highlighting without transforming raw source", async () => {
    const initial = "\nconst value = 1;\n\t\n";
    renderWithI18n(<Harness initial={initial} />);
    const { element, editor } = await getEditor();
    expect(editor.state.doc.firstChild?.textContent).toBe(initial);
    expect(element.querySelector(".hljs-keyword")).toHaveTextContent("const");
    act(() => { editor.view.dispatch(editor.state.tr.insertText("<script>literal</script>", 1)); });
    expect(editor.state.doc.firstChild?.textContent).toBe("<script>literal</script>" + initial);
    expect(element.querySelector("script")).toBeNull();
    fireEvent.keyDown(element, { key: "z", ctrlKey: true });
    expect(editor.state.doc.firstChild?.textContent).toBe(initial);
  });

  it("finds and replaces literal text without altering other source", async () => {
    renderWithI18n(<Harness initial={"alpha\nbeta alpha\n"} name="notes.txt" />);
    const { editor } = await getEditor();
    fireEvent.click(screen.getByRole("button", { name: "Find / Replace" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Find" }), { target: { value: "alpha" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Replace" }), { target: { value: "gamma" } });
    fireEvent.click(screen.getByRole("button", { name: "Replace all" }));
    expect(editor.state.doc.firstChild?.textContent).toBe("gamma\nbeta gamma\n");
  });
});
