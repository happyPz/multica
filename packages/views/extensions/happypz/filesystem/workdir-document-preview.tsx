"use client";

import { Component, useEffect, useMemo, useState, type ReactNode } from "react";
import { unzipSync } from "fflate";
import { Button } from "@multica/ui/components/ui/button";
import { useT } from "../../../i18n";
import { PdfPreviewFrame } from "../../../editor/pdf-preview-frame";

const MAX_XML = 8 * 1024 * 1024;
const MAX_TOTAL_XML = 32 * 1024 * 1024;
const MAX_ROWS = 5000;
const MAX_COLUMNS = 100;
const PAGE_ROWS = 100;

type Archive = Record<string, Uint8Array>;
type DocumentKind = "pdf" | "word" | "excel";

function decode(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Extract only inert XML parts used by the preview. Never unpack to disk,
// follow external relationships, execute macros, or evaluate formulas.
function officeArchive(data: string, kind: "word" | "excel"): Archive {
  let total = 0;
  let count = 0;
  return unzipSync(decode(data), {
    filter: ({ name, originalSize }) => {
      const wanted = kind === "word" ? name === "word/document.xml" || name === "word/styles.xml" || name === "word/_rels/document.xml.rels" || /^word\/media\/[^/]+\.(?:png|jpe?g|gif|webp)$/i.test(name)
        : name === "xl/workbook.xml" || name === "xl/_rels/workbook.xml.rels" || name === "xl/sharedStrings.xml" || /^xl\/worksheets\/[^/]+\.xml$/.test(name);
      if (!wanted) return false;
      total += originalSize;
      if (originalSize > MAX_XML || total > MAX_TOTAL_XML || ++count > 128) throw new Error("Office preview limit");
      return true;
    },
  });
}

function xml(archive: Archive, name: string): XMLDocument {
  const bytes = archive[name];
  if (!bytes || bytes.length > MAX_XML) throw new Error("Unavailable document part");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error("Unsupported XML");
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("Invalid XML");
  return doc;
}

function children(node: Element, name: string) {
  return Array.from(node.children).filter((child) => child.localName === name);
}
function descendants(node: Document | Element, name: string) {
  return Array.from(node.getElementsByTagNameNS("*", name));
}
function child(node: Element, name: string) {
  return children(node, name)[0];
}
function val(node?: Element) {
  return node?.getAttributeNS("http://schemas.openxmlformats.org/wordprocessingml/2006/main", "val") ?? node?.getAttribute("w:val") ?? "";
}
function isEnabled(node?: Element) {
  return !!node && !["0", "false", "off"].includes(val(node));
}

function rasterUrl(bytes: Uint8Array): string | undefined {
  const mediaType = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 ? "image/png"
    : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? "image/jpeg"
    : String.fromCharCode(...bytes.subarray(0, 6)).startsWith("GIF8") ? "image/gif"
    : String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP" ? "image/webp" : undefined;
  if (!mediaType) return undefined;
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:${mediaType};base64,${btoa(binary)}`;
}

function wordImages(archive: Archive): Map<string, string> {
  const images = new Map<string, string>();
  if (!archive["word/_rels/document.xml.rels"]) return images;
  for (const rel of descendants(xml(archive, "word/_rels/document.xml.rels"), "Relationship")) {
    if (rel.getAttribute("TargetMode") === "External") continue;
    const target = rel.getAttribute("Target") ?? "";
    const path = target.startsWith("/") ? target.slice(1) : "word/" + target;
    if (!/^word\/media\/[^/]+\.(?:png|jpe?g|gif|webp)$/i.test(path) || !archive[path]) continue;
    const url = rasterUrl(archive[path]);
    if (url) images.set(rel.getAttribute("Id") ?? "", url);
  }
  return images;
}

function wordRun(run: Element, key: number, images: Map<string, string>): ReactNode {
  const props = child(run, "rPr");
  const content = Array.from(run.children).map((item, i) => {
    if (item.localName === "t") return item.textContent;
    if (item.localName === "tab") return "\t";
    if (item.localName === "br" || item.localName === "cr") return <br key={i} />;
    if (item.localName === "drawing") {
      const blip = descendants(item, "blip")[0];
      const src = images.get(blip?.getAttribute("r:embed") ?? "");
      if (src) return <img key={i} src={src} alt={descendants(item, "docPr")[0]?.getAttribute("descr") ?? ""} className="my-2 max-w-full rounded-sm" />;
    }
    return null;
  });
  return <span key={key} style={{
    fontWeight: isEnabled(props && child(props, "b")) ? 700 : undefined,
    fontStyle: isEnabled(props && child(props, "i")) ? "italic" : undefined,
    textDecoration: props && child(props, "u") && val(child(props, "u")) !== "none" ? "underline" : undefined,
  }}>{content}</span>;
}

function wordParagraph(node: Element, index: number, headingStyles: Map<string, number>, images: Map<string, string>) {
  const props = child(node, "pPr");
  const style = val(props && child(props, "pStyle"));
  const level = headingStyles.get(style) ?? Number(/heading\s*([1-6])/i.exec(style)?.[1] ?? 0);
  const align = val(props && child(props, "jc"));
  const content = descendants(node, "r").slice(0, 2000).map((run, i) => wordRun(run, i, images));
  const tag = level >= 1 && level <= 6 ? (`h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6") : "p";
  const Tag = tag;
  return <Tag key={index} className={level ? "mb-3 mt-5 font-semibold" : "mb-3 whitespace-pre-wrap break-words"} style={{
    fontSize: level ? Math.max(16, 27 - level * 3) : undefined,
    textAlign: align === "center" || align === "right" || align === "left" ? align : align === "both" ? "justify" : undefined,
  }}>{props && child(props, "numPr") ? "• " : null}{content.length ? content : <br />}</Tag>;
}

function WordDocument({ archive }: { archive: Archive }) {
  const model = useMemo(() => {
    const doc = xml(archive, "word/document.xml");
    const body = descendants(doc, "body")[0];
    if (!body) throw new Error("Missing document body");
    const styles = new Map<string, number>();
    if (archive["word/styles.xml"]) {
      for (const style of descendants(xml(archive, "word/styles.xml"), "style")) {
        const id = style.getAttribute("w:styleId") ?? "";
        const name = val(child(style, "name"));
        const level = Number(/heading\s*([1-6])/i.exec(name)?.[1] ?? 0);
        if (level) styles.set(id, level);
      }
    }
    const blocks = Array.from(body.children).filter((node) => node.localName === "p" || node.localName === "tbl");
    return { blocks, styles, images: wordImages(archive) };
  }, [archive]);
  const { t } = useT("happypz");
  return <article className="mx-auto max-w-3xl rounded-lg border bg-background px-8 py-10 text-body leading-relaxed shadow-surface">
    {model.blocks.slice(0, 2000).map((node, i) => node.localName === "p" ? wordParagraph(node, i, model.styles, model.images) :
      <div key={i} className="my-4 overflow-x-auto">
        <table className="w-full border-collapse text-body"><tbody>{children(node, "tr").slice(0, 500).map((row, r) =>
          <tr key={r}>{children(row, "tc").slice(0, 100).map((cell, c) => <td key={c} className="border px-3 py-2 align-top" colSpan={Math.max(1, Math.min(100, Number(val(child(child(cell, "tcPr") ?? cell, "gridSpan"))) || 1))}>{children(cell, "p").slice(0, 100).map((p, j) => wordParagraph(p, j, model.styles, model.images))}</td>)}</tr>)}</tbody></table>
      </div>)}
    {model.blocks.length > 2000 && <p className="text-caption text-muted-foreground">{t(($) => $.workdir_files.preview_limited)}</p>}
  </article>;
}

type Sheet = { name: string; path: string };
function workbook(archive: Archive) {
  const doc = xml(archive, "xl/workbook.xml");
  const rels = xml(archive, "xl/_rels/workbook.xml.rels");
  const paths = new Map<string, string>();
  for (const rel of descendants(rels, "Relationship")) {
    if (rel.getAttribute("TargetMode") === "External") continue;
    const target = rel.getAttribute("Target") ?? "";
    const path = target.startsWith("/") ? target.slice(1) : "xl/" + target;
    if (/^xl\/worksheets\/[^/]+\.xml$/.test(path) && archive[path]) paths.set(rel.getAttribute("Id") ?? "", path);
  }
  const sheets: Sheet[] = [];
  for (const node of descendants(doc, "sheet")) {
    const id = node.getAttribute("r:id") ?? node.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ?? "";
    const path = paths.get(id);
    if (path) sheets.push({ name: node.getAttribute("name") ?? "", path });
  }
  if (!sheets.length) throw new Error("No worksheets");
  const strings = archive["xl/sharedStrings.xml"] ? descendants(xml(archive, "xl/sharedStrings.xml"), "si").map((si) => descendants(si, "t").map((t) => t.textContent ?? "").join("")) : [];
  return { sheets, strings };
}

function columnName(index: number): string {
  let result = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) result = String.fromCharCode(65 + (n - 1) % 26) + result;
  return result;
}
function cellPosition(ref: string): [number, number] | null {
  const match = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(ref);
  if (!match) return null;
  let column = 0;
  for (const ch of match[1]!) column = column * 26 + ch.charCodeAt(0) - 64;
  return [Number(match[2]) - 1, column - 1];
}

function readSheet(archive: Archive, sheet: Sheet, strings: string[]) {
  const doc = xml(archive, sheet.path);
  const cells = new Map<number, Map<number, string>>();
  let rowCount = 0;
  let columnCount = 0;
  let limited = false;
  for (const cell of descendants(doc, "c")) {
    const position = cellPosition(cell.getAttribute("r") ?? "");
    if (!position) continue;
    const [row, col] = position;
    if (row >= MAX_ROWS || col >= MAX_COLUMNS) { limited = true; continue; }
    const type = cell.getAttribute("t");
    const value = child(cell, "v")?.textContent ?? "";
    const text = type === "s" ? strings[Number(value)] ?? "" : type === "inlineStr" ? descendants(cell, "t").map((t) => t.textContent ?? "").join("") : type === "b" ? (value === "1" ? "TRUE" : "FALSE") : value || (child(cell, "f") ? "=" + (child(cell, "f")?.textContent ?? "") : "");
    if (!cells.has(row)) cells.set(row, new Map());
    cells.get(row)!.set(col, text);
    rowCount = Math.max(rowCount, row + 1);
    columnCount = Math.max(columnCount, col + 1);
  }
  return { cells, rowCount, columnCount, limited };
}

function ExcelDocument({ archive }: { archive: Archive }) {
  const { t } = useT("happypz");
  const model = useMemo(() => workbook(archive), [archive]);
  const [selected, setSelected] = useState(0);
  const [page, setPage] = useState(0);
  const sheet = useMemo(() => readSheet(archive, model.sheets[selected]!, model.strings), [archive, model, selected]);
  const pages = Math.max(1, Math.ceil(sheet.rowCount / PAGE_ROWS));
  const rows = Array.from({ length: Math.min(PAGE_ROWS, Math.max(0, sheet.rowCount - page * PAGE_ROWS)) }, (_, index) => page * PAGE_ROWS + index);
  const columns = Array.from({ length: Math.max(1, sheet.columnCount) }, (_, index) => index);
  return <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-md border">
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="border-collapse text-caption"><thead className="sticky top-0 z-10 bg-muted"><tr><th className="sticky left-0 border bg-muted px-3 py-2" />{columns.map((c) => <th key={c} className="min-w-24 border px-3 py-2 font-medium">{columnName(c)}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r}><th className="sticky left-0 border bg-muted px-3 py-1.5 font-medium tabular-nums">{r + 1}</th>{columns.map((c) => <td key={c} className="max-w-80 truncate border px-3 py-1.5" title={sheet.cells.get(r)?.get(c)}>{sheet.cells.get(r)?.get(c) ?? ""}</td>)}</tr>)}</tbody></table>
    </div>
    <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-t px-2 py-2">
      {model.sheets.map((item, i) => <Button key={item.path} size="sm" variant={selected === i ? "secondary" : "ghost"} aria-pressed={selected === i} onClick={() => { setSelected(i); setPage(0); }}>{item.name}</Button>)}
    </div>
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-t px-3 py-2 text-caption text-muted-foreground">
      <span className="flex-1">{rows.length ? `${rows[0]! + 1}–${rows.at(-1)! + 1} / ${sheet.rowCount}` : "0"}{sheet.limited && ` · ${t(($) => $.workdir_files.preview_limited)}`}</span>
      <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>{t(($) => $.workdir_files.previous_page)}</Button>
      <span className="tabular-nums">{page + 1} / {pages}</span>
      <Button size="sm" variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>{t(($) => $.workdir_files.next_page)}</Button>
    </div>
  </div>;
}

function PdfDocument({ data, name }: { data: string; name: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const objectUrl = URL.createObjectURL(new Blob([decode(data)], { type: "application/pdf" }));
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [data]);
  return url ? <PdfPreviewFrame url={url} name={name} className="h-full w-full rounded-md border" /> : null;
}

// Catch malformed or oversized Office documents in a render-local boundary
// instead of letting a broken document crash the task screen.

class DocumentBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}
function OfficeDocument({ data, kind }: { data: string; kind: "word" | "excel" }) {
  const archive = useMemo(() => officeArchive(data, kind), [data, kind]);
  return kind === "word" ? <WordDocument archive={archive} /> : <ExcelDocument archive={archive} />;
}
export function WorkdirDocumentPreview({ kind, data, name }: { kind: DocumentKind; data: string; name: string }) {
  const { t } = useT("happypz");
  return <DocumentBoundary fallback={<p role="status" className="text-caption text-muted-foreground">{t(($) => $.workdir_files.error)}</p>}>
    {kind === "pdf" ? <PdfDocument data={data} name={name} /> : <OfficeDocument data={data} kind={kind} />}
  </DocumentBoundary>;
}
