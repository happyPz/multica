"use client";

import { useMemo } from "react";
import { Markdown } from "@multica/ui/markdown";
import { useT } from "../../../i18n";
import { CodeBlockStatic } from "../../../editor/code-block-static";
import { DocumentSheet } from "../../../editor/document-sheet";
import { StructuredTree } from "../../../editor/structured-tree";
import { TablePreview } from "../../../editor/table-preview";
import { extensionToLanguage, getPreviewKind, structuredFormat, tableDelimiter, wrapsByDefault } from "../../../editor/utils/preview";
import { parseStructured } from "../../../editor/utils/parse-structured";

// A local report is untrusted content, not an application to execute.
// Parse in an inert template, keep only static markup, and isolate it in a
// scriptless iframe with a deny-by-default resource policy.
const STATIC_TAGS = new Set("a abbr address article aside b bdi bdo blockquote br caption center cite code col colgroup dd del details dfn div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hgroup hr i img ins kbd li main mark nav ol p pre q rp rt ruby s samp section small span strong style sub summary sup table tbody td tfoot th thead time tr u ul var wbr".split(" "));
const STATIC_ATTRIBUTES = new Set("alt aria-label class colspan dir height id lang open rowspan scope start style title value width".split(" "));
const rasterData = (src: string) => /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(src);

export function staticHtmlDocument(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const element of template.content.querySelectorAll("*")) {
    const tag = element.localName;
    if (element.namespaceURI !== "http://www.w3.org/1999/xhtml" || !STATIC_TAGS.has(tag)) {
      element.remove();
      continue;
    }
    for (const attribute of Array.from(element.attributes)) {
      if (tag === "img" && attribute.name === "src" && rasterData(attribute.value)) continue;
      if (!STATIC_ATTRIBUTES.has(attribute.name)) element.removeAttribute(attribute.name);
    }
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:16px;font-family:system-ui,sans-serif}img{max-width:100%;height:auto}</style></head><body>${template.innerHTML}</body></html>`;
}

export function localTextKind(name: string) {
  return /\.mdx$/i.test(name) ? "markdown" : getPreviewKind("text/plain", name);
}

export function hasRichPreview(name: string) {
  const kind = localTextKind(name);
  return kind === "markdown" || kind === "html" || kind === "table" || kind === "structured";
}

function HtmlPreview({ text, name }: { text: string; name: string }) {
  const { t } = useT("editor");
  const srcDoc = useMemo(() => staticHtmlDocument(text), [text]);
  return <iframe title={`${t(($) => $.code_block.html_preview)}: ${name}`} sandbox="" referrerPolicy="no-referrer" srcDoc={srcDoc} className="h-full min-h-0 w-full rounded-md border bg-white" />;
}

export function WorkdirTextPreview({ text, name, source }: { text: string; name: string; source: boolean }) {
  const kind = localTextKind(name);
  const format = structuredFormat("text/plain", name);
  const parsed = useMemo(() => !source && kind === "structured" && format ? parseStructured(text, format) : null, [source, kind, format, text]);
  if (!source) {
    if (kind === "markdown") {
      return <DocumentSheet width="prose"><div className="px-6 py-4" onAuxClick={(event) => event.preventDefault()}>
        <Markdown mode="full" onUrlClick={() => {}} renderFileCard={({ filename }) => <span>{filename}</span>} renderImage={({ src, alt }) => rasterData(src) ? <img src={src} alt={alt} className="max-w-full rounded-md" /> : <span>{alt}</span>}>{text}</Markdown>
      </div></DocumentSheet>;
    }
    if (kind === "html") return <HtmlPreview text={text} name={name} />;
    if (kind === "table") return <TablePreview text={text} delimiter={tableDelimiter("text/plain", name)} />;
    if (parsed?.ok) return <DocumentSheet width="code"><div className="px-4 py-4"><StructuredTree value={parsed.value} /></div></DocumentSheet>;
  }
  return <DocumentSheet width="code">
    {parsed && !parsed.ok && <p role="status" className="mb-2 break-words text-caption text-muted-foreground">{parsed.message}</p>}
    <CodeBlockStatic body={text} language={extensionToLanguage(name)} lineNumbers wrap={wrapsByDefault(name)} className="min-h-full" />
  </DocumentSheet>;
}
