// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
import { renderWithI18n } from "../../../test/i18n";
import { WorkdirDocumentPreview } from "./workdir-document-preview";

function archive(parts: Record<string, string>) {
  const bytes = zipSync(Object.fromEntries(Object.entries(parts).map(([name, value]) => [name, strToU8(value)])));
  return btoa(String.fromCharCode(...bytes));
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("local Office document preview", () => {
  it("renders Word headings, formatted runs and tables, without external resources", () => {
    const data = archive({
      "word/document.xml": '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Report</w:t></w:r></w:p><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bold text</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Table cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>',
    });
    renderWithI18n(<WorkdirDocumentPreview kind="word" data={data} name="report.docx" />);
    expect(screen.getByRole("heading", { name: "Report", level: 1 })).toBeVisible();
    expect(screen.getByText("Bold text")).toHaveStyle({ fontWeight: "700" });
    expect(within(screen.getByRole("table")).getByText("Table cell")).toBeVisible();
  });

  it("shows Excel worksheets, sparse cells and stored formula results", () => {
    const data = archive({
      "xl/workbook.xml": '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Summary" r:id="rId1"/><sheet name="Details" r:id="rId2"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
      "xl/sharedStrings.xml": '<sst><si><t>Sales</t></si></sst>',
      "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><f>2+3</f><v>5</v></c></row><row r="101"><c r="A101" t="inlineStr"><is><t>Next page value</t></is></c></row></sheetData></worksheet>',
      "xl/worksheets/sheet2.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Other worksheet</t></is></c></row></sheetData></worksheet>',
    });
    renderWithI18n(<WorkdirDocumentPreview kind="excel" data={data} name="sales.xlsx" />);
    expect(screen.getByText("Sales")).toBeVisible();
    expect(within(screen.getByRole("table")).getByRole("cell", { name: "5" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Next page value")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByText("Other worksheet")).toBeVisible();
    expect(screen.queryByText("Next page value")).toBeNull();
  });

  it("uses a local blob URL for PDF and releases it on close", async () => {
    const create = vi.fn(() => "blob:local-pdf");
    const revoke = vi.fn();
    vi.stubGlobal("URL", class extends URL { static createObjectURL = create; static revokeObjectURL = revoke; });
    const view = renderWithI18n(<WorkdirDocumentPreview kind="pdf" data={btoa("%PDF-1.7")} name="report.pdf" />);
    expect(await screen.findByTitle("report.pdf")).toHaveAttribute("src", "blob:local-pdf");
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ type: "application/pdf" }));
    view.unmount();
    expect(revoke).toHaveBeenCalledWith("blob:local-pdf");
  });
});
