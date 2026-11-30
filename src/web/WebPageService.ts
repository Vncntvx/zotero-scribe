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

const MAX_REDIRECTS = 5;

/**
 * Fetches public HTTPS pages as text. Redirects are followed manually so every
 * hop is checked before the next request; IPv4/IPv6 literals and DNS answers
 * are rejected when they point at loopback, link-local, private or reserved
 * addresses. DNS is resolved immediately before each request, which narrows
 * (but cannot entirely remove) the DNS-rebinding window in a browser process.
 */
export class WebPageService {
  public async fetch(rawUrl: string, maxChars = 12000): Promise<WebPageResult> {
    let current = validatePublicURL(rawUrl);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      await assertPublicHost(current);
      const xhr = (await Zotero.HTTP.request("GET", current.toString(), {
        headers: {
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
          "User-Agent": "ZoteroScribe/1.0",
        },
        responseType: "text",
        timeout: 20000,
        followRedirects: false,
      } as Parameters<typeof Zotero.HTTP.request>[2])) as XMLHttpRequest;
      const status = Number(xhr.status ?? 0);
      if (status >= 300 && status < 400) {
        const location = xhr.getResponseHeader("Location");
        if (!location)
          throw new Error("Redirect response has no Location header.");
        current = validatePublicURL(
          new URL(location, current.toString()).toString(),
        );
        continue;
      }
      const finalUrl = String(xhr.responseURL || current.toString());
      validatePublicURL(finalUrl.toString());
      const raw = String(xhr.response ?? xhr.responseText ?? "");
      const title = extractTitle(raw) || finalUrl;
      const text = stripHTML(raw);
      const limit = Math.max(1, Math.min(24000, Number(maxChars)));
      return {
        url: current.toString(),
        finalUrl,
        verified: status >= 200 && status < 300,
        status,
        title,
        text: text.slice(0, limit),
        truncated: text.length > limit,
        fetchedAt: new Date().toISOString(),
      };
    }
    throw new Error(`Too many redirects (limit ${MAX_REDIRECTS}).`);
  }
}

function validatePublicURL(raw: string): URL {
  let url: URL;
  try {
    url = new URL(String(raw ?? ""));
  } catch {
    throw new Error("A valid absolute URL is required.");
  }
  if (url.protocol !== "https:") {
    throw new Error("Only public HTTPS URLs may be fetched.");
  }
  if (url.username || url.password) {
    throw new Error("URLs with embedded credentials are rejected.");
  }
  const host = normalizeHost(url.hostname);
  if (isLiteralHost(host)) {
    if (isPrivateAddress(host)) {
      throw new Error("Private, loopback and reserved hosts are rejected.");
    }
  } else if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error("Private, loopback and reserved hosts are rejected.");
  }
  return url;
}

async function assertPublicHost(url: URL): Promise<void> {
  const host = normalizeHost(url.hostname);
  if (isLiteralHost(host)) {
    if (isPrivateAddress(host)) {
      throw new Error("Private, loopback and reserved hosts are rejected.");
    }
    return;
  }
  const dns = (
    Services as unknown as {
      dns?: {
        asyncResolve: (
          host: string,
          flags: number,
          listener: unknown,
          originAttributes: unknown,
        ) => unknown;
      };
    }
  ).dns;
  if (!dns) throw new Error("DNS resolution is unavailable.");
  const record = await new Promise<{
    hasMore: () => boolean;
    getNextAddrAsString: () => string;
  }>((resolve, reject) => {
    dns.asyncResolve(
      host,
      0,
      {
        onLookupComplete: (
          _request: unknown,
          result: {
            hasMore: () => boolean;
            getNextAddrAsString: () => string;
          },
          status: number,
        ) => {
          if (status !== 0 || !result) {
            reject(new Error(`Cannot resolve host ${host}.`));
            return;
          }
          resolve(result);
        },
      },
      {},
    );
  });
  const addresses: string[] = [];
  while (record.hasMore()) addresses.push(record.getNextAddrAsString());
  if (!addresses.length) throw new Error(`Cannot resolve host ${host}.`);
  for (const address of addresses) {
    if (isPrivateAddress(address)) {
      throw new Error(`Host ${host} resolves to a private address.`);
    }
  }
}

function normalizeHost(host: string): string {
  return host.toLowerCase().replace(/^\[|\]$/g, "");
}

function isLiteralHost(host: string): boolean {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":");
}

function isPrivateAddress(address: string): boolean {
  const value = normalizeHost(address);
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) {
    const parts = value.split(".").map(Number);
    if (parts.some((part) => part < 0 || part > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }
  const v6 = value;
  if (v6 === "::" || v6 === "::1" || v6.startsWith("::ffff:")) return true;
  if (/^f[cd][0-9a-f]{2}:/.test(v6)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(v6)) return true;
  if (/^ff[0-9a-f]{2}:/.test(v6)) return true;
  if (/^2001:db8(?::|$)/.test(v6)) return true;
  return false;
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
