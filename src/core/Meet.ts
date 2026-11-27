import type { ChatView } from "../chat/ChatView";
import type { ZoteroService } from "../zotero/ZoteroService";
import type { CitationService } from "../citation/CitationService";

export interface MeetGlobal {
  views?: ChatView;
  overlayView?: ChatView;
  proActions?: Record<string, unknown>;
  citations?: CitationService;
  input?: string;
  mode?: "chat" | "agent";
  [key: string]: unknown;
}

export interface MeetApi {
  Global: MeetGlobal;
  Zotero: ZoteroService;
  OpenAI: {
    getGPTResponse: (prompt: string) => Promise<string>;
  };
  BetterNotes: Record<string, unknown>;
}

export function createMeet(
  views: ChatView,
  zotero: ZoteroService,
  extras: Record<string, unknown> = {},
): MeetApi {
  const met: MeetApi = {
    Global: {
      views,
      overlayView: views,
      citations: zotero.citations,
      input: undefined,
      mode: "chat",
    },
    Zotero: zotero,
    OpenAI: {
      getGPTResponse: (prompt: string) => views.ask(prompt),
    },
    BetterNotes: {},
  };
  Object.assign(met, extras);
  return met;
}
