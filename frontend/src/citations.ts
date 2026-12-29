import type { SourceReference } from "./types";

type Source = Pick<SourceReference, "document_name" | "page">;

/** The document a page is from; empty when that is not certain. */
const documentFor = (page: number, sources: Source[]): string => {
  const names = (list: Source[]) => [...new Set(list.map((s) => s.document_name))];
  const onPage = names(sources.filter((s) => s.page === page));
  if (onPage.length) return onPage.join(" / ");
  const all = names(sources);
  return all.length === 1 ? all[0] : "";
};

/** "bio.pdf p.2", or "p.2" when the document is not known. */
export const pageLabel = (page: number, sources: Source[] = []): string => `${documentFor(page, sources)} p.${page}`.trim();

/** Each document once, with its pages: "bio.pdf p.4, 7; lab.pdf p.1". */
export const listSources = (sources: Source[]): string => {
  const pages = new Map<string, Set<number>>();
  for (const s of sources) pages.set(s.document_name, (pages.get(s.document_name) ?? new Set()).add(s.page));
  return [...pages].map(([name, set]) => `${name} p.${[...set].sort((a, b) => a - b).join(", ")}`.trim()).join("; ");
};

/** A lesson section's page markers ("[doc p.4]") as document names and pages. */
export const sectionSources = (citations: string[], sources: Source[]): string =>
  listSources(citations.flatMap((c) => {
    const page = Number(c.match(/p\.?\s*(\d+)\]?$/i)?.[1]);
    return page ? [{ document_name: documentFor(page, sources), page }] : [];
  }));
