import { config } from "../../package.json";
import { getConnectorService } from "./ConnectorService";
import { getPref } from "../utils/prefs";
import { logError } from "../utils/log";

const ENDPOINT_PATH = "/zoteroscribe";

interface EndpointRequest {
  method: string;
  pathname: string;
  pathParams: Record<string, string>;
  searchParams: URLSearchParams;
  headers: Record<string, string>;
  data: unknown;
}

type EndpointResult = [number, string, string];

/**
 * Zotero's local server is shared with the official connector API. Registering
 * a path here is the only supported way to expose an addon endpoint on the
 * same localhost port the userscript already probes.
 *
 * The single-argument form is required because the three-argument form drops
 * request headers, and the connector header is the gate that keeps ordinary
 * browser pages from driving a local AI session. Returning a promise lets poll
 * hold the HTTP request until a queued task appears.
 */
class ZoteroScribeConnectorEndpoint {
  public allowRequestsFromUnsafeWebContent = true;
  public supportedMethods = ["GET", "POST"];
  public supportedDataTypes = ["application/json"];

  public init(request: EndpointRequest): Promise<EndpointResult> {
    const clientHeader =
      request.headers?.["x-zotero-scribe-connector"] ??
      request.headers?.["X-Zotero-Scribe-Connector"];
    if (clientHeader !== "1") {
      return Promise.resolve([
        403,
        "application/json",
        '{"error":"CONNECTOR_CLIENT_REQUIRED"}',
      ]);
    }
    return new Promise<EndpointResult>((resolve) => {
      getConnectorService().handleRequest(
        request.data,
        (code, contentType, body) => resolve([code, contentType, body]),
      );
    });
  }
}

let endpointCleanup: (() => void) | undefined;

export function installConnectorServer(): () => void {
  if (endpointCleanup) return endpointCleanup;
  const server = (
    Zotero as unknown as {
      Server?: { Endpoints?: Record<string, unknown> };
    }
  ).Server;
  if (!server?.Endpoints) {
    logError("[ZoteroScribe] Zotero.Server is unavailable; connector disabled");
    return () => {};
  }
  const endpoints = server.Endpoints;
  const previous = endpoints[ENDPOINT_PATH];
  endpoints[ENDPOINT_PATH] = ZoteroScribeConnectorEndpoint;

  const enableObserver = () => {
    if (getPref("ZoteroScribeConnector.enable") === false) {
      getConnectorService().reset();
    }
  };
  const modeObserver = () => {
    if (
      String(getPref("ZoteroScribeConnector.mode") ?? "userscript") !==
      "userscript"
    ) {
      getConnectorService().reset();
    }
  };
  const enableSymbol = Zotero.Prefs.registerObserver(
    `${config.prefsPrefix}.ZoteroScribeConnector.enable`,
    enableObserver,
    true,
  );
  const modeSymbol = Zotero.Prefs.registerObserver(
    `${config.prefsPrefix}.ZoteroScribeConnector.mode`,
    modeObserver,
    true,
  );

  endpointCleanup = () => {
    Zotero.Prefs.unregisterObserver(enableSymbol);
    Zotero.Prefs.unregisterObserver(modeSymbol);
    if (previous) endpoints[ENDPOINT_PATH] = previous;
    else delete endpoints[ENDPOINT_PATH];
    getConnectorService().dispose();
    endpointCleanup = undefined;
  };
  return endpointCleanup;
}
