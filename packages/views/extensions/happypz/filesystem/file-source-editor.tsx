"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Extension } from "@tiptap/core";
import Document from "@tiptap/extension-document";
import Text from "@tiptap/extension-text";
import { history, undo, redo } from "@tiptap/pm/history";
import { EditorContent, useEditor } from "@tiptap/react";
import { Button } from "@multica/ui/components/ui/button";
import { Input } from "@multica/ui/components/ui/input";
import { useT } from "../../../i18n";
import { CodeBlockExtension } from "../../../editor/extensions/code-block";
import { codeLowlight } from "../../../editor/syntax-highlight";
import { extensionToLanguage } from "../../../editor/utils/preview";
import "../../../editor/styles/code.css";
import "./file-source.css";

// Reuse the same code-block schema and lowlight decorations as the original
// rich text editor, but constrain the document to exactly one raw code block.
// No Markdown conversion, HTML parsing, rich-content input rules or uploads.
const RawDocument = Document.extend({ content: "codeBlock" });
const RawCodeBlock = CodeBlockExtension.extend({
  addInputRules() { return []; },
  addPasteRules() { return []; },
  addKeyboardShortcuts() {
    return {
      Enter: () => this.editor.commands.command(({ tr }) => { tr.insertText("\n"); return true; }),
      Tab: () => this.editor.commands.command(({ tr }) => { tr.insertText("\t"); return true; }),
    };
  },
}).configure({ lowlight: codeLowlight, enableTabIndentation: true });
const RawHistory = Extension.create({
  name: "rawFileHistory",
  addProseMirrorPlugins() { return [history()]; },
  addKeyboardShortcuts() {
    const { editor } = this;
    return {
      "Mod-z": () => undo(editor.state, editor.view.dispatch),
      "Mod-Shift-z": () => redo(editor.state, editor.view.dispatch),
      "Mod-y": () => redo(editor.state, editor.view.dispatch),
    };
  },
});
const extensions = [RawDocument, Text, RawCodeBlock, RawHistory];
const contentOf = (name: string, value: string) => ({
  type: "doc",
  content: [{ type: "codeBlock", attrs: { language: extensionToLanguage(name) ?? "plaintext" }, content: value ? [{ type: "text", text: value }] : [] }],
});

/** A source-only editor sharing Multica's existing Tiptap/lowlight engine. */
export function FileSourceEditor({ name, value, onChange }: { name: string; value: string; onChange: (value: string) => void }) {
  const { t } = useT("happypz");
  const { t: editorT } = useT("editor");
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [notFound, setNotFound] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    extensions,
    content: contentOf(name, value),
    editorProps: {
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": t(($) => $.workdir_files.edit_content), spellcheck: "false" },
      handlePaste: (view, event) => {
        const text = event.clipboardData?.getData("text/plain");
        if (text === undefined || !event.clipboardData?.types.includes("text/plain")) return true;
        view.dispatch(view.state.tr.insertText(text.replace(/\r\n?/g, "\n")));
        return true;
      },
      handleDrop: (_view, event) => event.dataTransfer?.files.length ? true : false,
    },
    onUpdate: ({ editor: current }) => changeRef.current(current.state.doc.firstChild?.textContent ?? ""),
  }, [name]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if ((editor.state.doc.firstChild?.textContent ?? "") !== value) {
      editor.commands.setContent(contentOf(name, value), { emitUpdate: false });
    }
  }, [editor, name, value]);
  useEffect(() => { if (editor && !editor.isDestroyed) editor.commands.focus("start"); }, [editor]);
  useEffect(() => { if (searchOpen) searchRef.current?.focus(); }, [searchOpen]);

  const lines = useMemo(() => Array.from({ length: value.split("\n").length }, (_, i) => String(i + 1)).join("\n"), [value]);
  const findNext = () => {
    if (!editor || !query) return null;
    const text = editor.state.doc.firstChild?.textContent ?? "";
    let at = text.indexOf(query, Math.max(0, editor.state.selection.to - 1));
    if (at < 0) at = text.indexOf(query);
    setNotFound(at < 0);
    if (at < 0) return null;
    editor.chain().focus().setTextSelection({ from: at + 1, to: at + query.length + 1 }).scrollIntoView().run();
    return at;
  };
  const replaceOne = () => {
    if (!editor || !query) return;
    const { from, to } = editor.state.selection;
    const text = editor.state.doc.firstChild?.textContent ?? "";
    const at = text.slice(from - 1, to - 1) === query ? from - 1 : findNext();
    if (at === null) return;
    editor.view.dispatch(editor.state.tr.insertText(replacement, at + 1, at + query.length + 1));
    findNext();
  };
  const replaceAll = () => {
    if (!editor || !query) return;
    const text = editor.state.doc.firstChild?.textContent ?? "";
    if (!text.includes(query)) { setNotFound(true); return; }
    const next = text.split(query).join(replacement);
    editor.view.dispatch(editor.state.tr.insertText(next, 1, text.length + 1));
    setNotFound(false);
  };

  return <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-md border" onKeyDownCapture={(event) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && ["f", "h"].includes(event.key.toLowerCase())) {
      event.preventDefault(); event.stopPropagation(); setSearchOpen(true); searchRef.current?.focus();
    }
    if (event.key === "Escape" && searchOpen) { event.stopPropagation(); setSearchOpen(false); editor?.commands.focus(); }
  }}>
    <div className="flex shrink-0 flex-col gap-2 border-b px-2 py-1">
      <Button size="sm" variant="ghost" className="self-end" aria-expanded={searchOpen} onClick={() => setSearchOpen((open) => !open)}>{t(($) => $.workdir_files.search_replace)}</Button>
      {searchOpen && <div className="flex flex-wrap items-center gap-2">
        <Input ref={searchRef} className="min-w-24 flex-1" aria-label={t(($) => $.workdir_files.find_text)} placeholder={t(($) => $.workdir_files.find_text)} value={query} onChange={(event) => { setQuery(event.target.value); setNotFound(false); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); findNext(); } }} />
        <Button size="sm" variant="outline" disabled={!query} onClick={findNext}>{editorT(($) => $.attachment.next)}</Button>
        <Input className="min-w-24 flex-1" aria-label={t(($) => $.workdir_files.replace_text)} placeholder={t(($) => $.workdir_files.replace_text)} value={replacement} onChange={(event) => setReplacement(event.target.value)} />
        <Button size="sm" variant="outline" disabled={!query} onClick={replaceOne}>{t(($) => $.workdir_files.replace_text)}</Button>
        <Button size="sm" variant="outline" disabled={!query} onClick={replaceAll}>{t(($) => $.workdir_files.replace_all)}</Button>
        {notFound && <span role="status" className="text-caption text-muted-foreground">{t(($) => $.workdir_files.no_matches)}</span>}
      </div>}
    </div>
    <div className="file-source-editor flex min-h-0 flex-1 overflow-auto bg-background">
      <div aria-hidden="true" className="file-source-gutter sticky left-0 z-10 shrink-0 border-r bg-muted text-right text-muted-foreground">{lines}</div>
      <EditorContent className="rich-text-editor file-source-content min-w-max flex-1" editor={editor} />
    </div>
  </div>;
}
