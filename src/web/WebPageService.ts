export interface WebPageResult {
  url: string;
  finalUrl: string;
  verified: boolean;
  status: number;
  title: string;
  text: string;
  truncated: boolean;
  fetchedAt: string;
}

/**
 * Fetches public HTTPS pages as text. Private, loopback and non-HTTPS hosts are
 * rejected before any request; a response is only marked verified after a
 * successful HTTP status and a still-public final URL.
 */
export class WebPageService {
  public async fetch(rawUrl: string, maxChars = 12000): Promise<WebPageResult> {
    const requested = validatePublicURL(rawUrl);
    const xhr = (await Zotero.HTTP.request("GET", requested.toString(), {
      headers: {
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
        "User-Agent": "ZoteroGPT/0.1",
      },
      responseType: "text",
      timeout: 20000,
      followRedirects: true,
    } as Parameters<typeof Zotero.HTTP.request>[2])) as XMLHttpRequest;
    const finalUrl = String(xhr.responseURL || requested.toString());
    if (!isPublicHTTPS(finalUrl)) {
      throw new Error("The page redirected to a non-public or non-HTTPS URL.");
    }
    const status = Number(xhr.status ?? 0);
    const raw = String(xhr.response ?? xhr.responseText ?? "");
    const title = extractTitle(raw) || finalUrl;
    const text = stripHTML(raw);
    const limit = Math.max(1, Math.min(24000, Number(maxChars)));
    return {
      url: requested.toString(),
      finalUrl,
      verified: status >= 200 && status < 300,
      status,
      title,
      text: text.slice(0, limit),
      truncated: text.length > limit,
      fetchedAt: new Date().toISOString(),
    };
  }
}

function validatePublicURL(raw: string): URL {
  let url: URL;
  try {
    url = new URL(String(raw ?? ""));
  } catch {
    throw new Error("A valid absolute URL is required.");
  }
  if (!isPublicHTTPS(url.toString())) {
    throw new Error("Only public HTTPS URLs may be fetched.");
  }
  return url;
}

function isPublicHTTPS(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return false;
    if (url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host === "0.0.0.0" ||
      host === "[::1]"
    ) {
      return false;
    }
    if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) {
      return false;
    }
    const private172 = host.match(/^172\.([0-9]+)\./);
    if (
      private172 &&
      Number(private172[1]) >= 16 &&
      Number(private172[1]) <= 31
    ) {
      return false;
    }
    if (/^169\.254\./.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

function extractTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? decodeEntities(stripTags(match[1])).trim() : "";
}

function stripHTML(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<(nav|footer|header|aside)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/\r/g, " "),
  )
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ");
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_match, code) => String.fromCharCode(Number(code)));
}
