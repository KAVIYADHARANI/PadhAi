import { describe, expect, it } from "vitest";
import { listSources, pageLabel, sectionSources } from "../citations";

const src = (document_name: string, page: number) => ({ document_name, page });

describe("source names", () => {
  it("names the document a page marker points to", () => {
    expect(pageLabel(2, [src("bio.pdf", 2), src("lab.pdf", 5)])).toBe("bio.pdf p.2");
  });
  it("uses the only document when the page itself is not listed", () => {
    expect(pageLabel(9, [src("bio.pdf", 2), src("bio.pdf", 3)])).toBe("bio.pdf p.9");
  });
  it("does not guess between documents", () => {
    expect(pageLabel(9, [src("bio.pdf", 2), src("lab.pdf", 5)])).toBe("p.9");
    expect(pageLabel(2, [src("bio.pdf", 2), src("lab.pdf", 2)])).toBe("bio.pdf / lab.pdf p.2");
    expect(pageLabel(9)).toBe("p.9");
  });
  it("says each document once, with its pages in order", () => {
    expect(listSources([src("bio.pdf", 7), src("bio.pdf", 4), src("lab.pdf", 1), src("bio.pdf", 4)])).toBe("bio.pdf p.4, 7; lab.pdf p.1");
    expect(sectionSources(["[doc p.4]", "[doc p.5]"], [src("bio.pdf", 4)])).toBe("bio.pdf p.4, 5");
  });
});
