export type LiteratureSource =
  | "crossref"
  | "openalex"
  | "semantic-scholar"
  | "europe-pmc"
  | "datacite"
  | "sciverse";

export interface LiteratureRecord {
  source: LiteratureSource;
  title: string;
  authors: string[];
  year?: string;
  doi?: string;
  abstract?: string;
  url?: string;
}

/**
 * Scholarly metadata search across public APIs. It only returns metadata and
 * abstracts; the agent must not treat an unverified web result as PDF evidence.
 */
export class LiteratureService {
  public async search(
    query: string,
    options: {
      limit?: number;
      sources?: LiteratureSource[];
      includeAbstract?: boolean;
    } = {},
  ): Promise<{
    query: string;
    sources: LiteratureSource[];
    records: LiteratureRecord[];
    requests: Array<{
      source: LiteratureSource;
      ok: boolean;
      resultCount: number;
      error?: string;
    }>;
  }> {
    const sources = options.sources?.length
      ? options.sources
      : (["crossref", "openalex"] as LiteratureSource[]);
    const limit = Math.max(1, Math.min(20, Number(options.limit ?? 5)));
    const records: LiteratureRecord[] = [];
    const requests: Array<{
      source: LiteratureSource;
      ok: boolean;
      resultCount: number;
      error?: string;
    }> = [];
    for (const source of sources) {
      try {
        const batch = await this.querySource(source, query, limit);
        const normalized = batch.map((record) => ({
          ...record,
          abstract:
            options.includeAbstract === false ? undefined : record.abstract,
        }));
        records.push(...normalized);
        requests.push({ source, ok: true, resultCount: normalized.length });
      } catch (error) {
        requests.push({
          source,
          ok: false,
          resultCount: 0,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return { query, sources, records, requests };
  }

  private async querySource(
    source: LiteratureSource,
    query: string,
    limit: number,
  ): Promise<LiteratureRecord[]> {
    const encoded = encodeURIComponent(query);
    switch (source) {
      case "crossref": {
        const data = await getJson<CrossrefResponse>(
          `https://api.crossref.org/works?query=${encoded}&rows=${limit}&select=DOI,title,author,published-print,published-online,abstract,URL`,
        );
        return (data.message?.items ?? []).map((item) => ({
          source,
          title: item.title?.[0] ?? "(untitled)",
          authors: (item.author ?? []).map((author) =>
            [author.given, author.family].filter(Boolean).join(" "),
          ),
          year: firstYear(item["published-print"] ?? item["published-online"]),
          doi: item.DOI,
          abstract: stripJats(item.abstract),
          url: item.URL,
        }));
      }
      case "openalex": {
        const data = await getJson<OpenAlexResponse>(
          `https://api.openalex.org/works?search=${encoded}&per-page=${limit}`,
        );
        return (data.results ?? []).map((item) => ({
          source,
          title: item.display_name ?? "(untitled)",
          authors: (item.authorships ?? [])
            .map((authorship) => authorship.author?.display_name ?? "")
            .filter(Boolean),
          year: item.publication_year
            ? String(item.publication_year)
            : undefined,
          doi: item.doi?.replace(/^https?:\/\/doi.org\//, ""),
          abstract: reconstructAbstract(item.abstract_inverted_index),
          url: item.doi ?? item.id,
        }));
      }
      case "semantic-scholar": {
        const data = await getJson<SemanticScholarResponse>(
          `https://api.semanticscholar.org/graph/v1/paper/search?query=${encoded}&limit=${limit}&fields=title,abstract,year,authors,externalIds,url`,
        );
        return (data.data ?? []).map((item) => ({
          source,
          title: item.title ?? "(untitled)",
          authors: (item.authors ?? []).map((author) => author.name),
          year: item.year ? String(item.year) : undefined,
          doi: item.externalIds?.DOI,
          abstract: item.abstract ?? undefined,
          url: item.url,
        }));
      }
      case "europe-pmc": {
        const data = await getJson<EuropePmcResponse>(
          `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encoded}&format=json&pageSize=${limit}`,
        );
        return (data.resultList?.result ?? []).map((item) => ({
          source,
          title: item.title ?? "(untitled)",
          authors: item.authorString ? [item.authorString] : [],
          year: item.pubYear,
          doi: item.doi,
          abstract: item.abstractText,
          url: item.doi ? `https://doi.org/${item.doi}` : undefined,
        }));
      }
      case "datacite": {
        const data = await getJson<DataCiteResponse>(
          `https://api.datacite.org/dois?query=${encoded}&page[size]=${limit}`,
        );
        return (data.data ?? []).map((item) => ({
          source,
          title: item.attributes?.titles?.[0]?.title ?? "(untitled)",
          authors: (item.attributes?.creators ?? [])
            .map((creator) => creator.name)
            .filter((name): name is string => Boolean(name)),
          year: item.attributes?.publicationYear
            ? String(item.attributes.publicationYear)
            : undefined,
          doi: item.attributes?.doi,
          abstract: item.attributes?.descriptions?.find(
            (description) => description.descriptionType === "Abstract",
          )?.description,
          url: item.attributes?.url,
        }));
      }
      case "sciverse":
        throw new Error("Sciverse search requires an institutional API key.");
    }
  }
}

interface CrossrefResponse {
  message?: { items?: CrossrefItem[] };
}

interface OpenAlexResponse {
  results?: OpenAlexItem[];
}

interface SemanticScholarResponse {
  data?: SemanticScholarItem[];
}

interface EuropePmcResponse {
  resultList?: { result?: EuropePmcItem[] };
}

interface DataCiteResponse {
  data?: DataCiteItem[];
}

interface CrossrefItem {
  DOI?: string;
  title?: string[];
  author?: Array<{ given?: string; family?: string }>;
  abstract?: string;
  URL?: string;
  "published-print"?: DateParts;
  "published-online"?: DateParts;
}

interface OpenAlexItem {
  id?: string;
  doi?: string;
  display_name?: string;
  publication_year?: number;
  authorships?: Array<{ author?: { display_name?: string } }>;
  abstract_inverted_index?: Record<string, number[]>;
}

interface SemanticScholarItem {
  title?: string;
  abstract?: string;
  year?: number;
  authors?: Array<{ name: string }>;
  externalIds?: { DOI?: string };
  url?: string;
}

interface EuropePmcItem {
  title?: string;
  authorString?: string;
  pubYear?: string;
  doi?: string;
  abstractText?: string;
}

interface DataCiteItem {
  attributes?: {
    doi?: string;
    titles?: Array<{ title?: string }>;
    creators?: Array<{ name?: string }>;
    publicationYear?: number;
    descriptions?: Array<{ descriptionType?: string; description?: string }>;
    url?: string;
  };
}

interface DateParts {
  "date-parts"?: number[][];
}

function firstYear(parts?: DateParts): string | undefined {
  const year = parts?.["date-parts"]?.[0]?.[0];
  return year ? String(year) : undefined;
}

function stripJats(abstract?: string): string | undefined {
  return abstract
    ?.replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function reconstructAbstract(
  index?: Record<string, number[]>,
): string | undefined {
  if (!index) return undefined;
  const words: Array<[number, string]> = [];
  for (const [word, positions] of Object.entries(index)) {
    for (const position of positions) words.push([position, word]);
  }
  return words
    .sort((a, b) => a[0] - b[0])
    .map((entry) => entry[1])
    .join(" ");
}

async function getJson<T>(url: string): Promise<T> {
  if (!url.startsWith("https://"))
    throw new Error("Only HTTPS requests are allowed.");
  const xhr = (await Zotero.HTTP.request("GET", url, {
    headers: { Accept: "application/json", "User-Agent": "ZoteroGPT/0.1" },
    responseType: "text",
    timeout: 20000,
  } as Parameters<typeof Zotero.HTTP.request>[2])) as XMLHttpRequest;
  const body = String(xhr.response ?? xhr.responseText ?? "");
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error(`Invalid JSON response from ${url}.`);
  }
}
