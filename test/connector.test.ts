import { assert } from "chai";
import { ConnectorService } from "../src/connector/ConnectorService";

describe("Zotero Scribe connector protocol", function () {
  it("probes, connects, queues a task and accepts streaming updates", async function () {
    const previousEnable = Zotero.Prefs.get(
      "extensions.zotero.zoteroscribe.ZoteroScribeConnector.enable",
      true,
    );
    const previousMode = Zotero.Prefs.get(
      "extensions.zotero.zoteroscribe.ZoteroScribeConnector.mode",
      true,
    );
    Zotero.Prefs.set(
      "extensions.zotero.zoteroscribe.ZoteroScribeConnector.enable",
      true,
      true,
    );
    Zotero.Prefs.set(
      "extensions.zotero.zoteroscribe.ZoteroScribeConnector.mode",
      "userscript",
      true,
    );
    const service = new ConnectorService();
    const replies: Array<Record<string, any>> = [];
    const send = (_code: number, _type: string, body: string) => {
      replies.push(JSON.parse(body) as Record<string, any>);
    };
    try {
      service.handleRequest(null, send);
      assert.equal(replies.pop()?.status, "available");

      service.handleRequest(
        {
          action: "connect",
          client: "userscript",
          ai: "ChatGPT",
          version: "1.0.0",
          url: "https://chatgpt.com/",
          sessionSecret: "secret",
        },
        send,
      );
      assert.equal(replies.pop()?.status, "connected");
      assert.isTrue(service.isAvailable());
      assert.equal(service.snapshot().ai, "ChatGPT");

      const answer = service.ask("hello");
      const task = replies.filter((reply) => reply.task).at(-1)?.task as Record<
        string,
        any
      >;
      assert.isUndefined(task);
      service.handleRequest({ action: "poll", sessionSecret: "secret" }, send);
      const delivered = replies.at(-1)?.task as Record<string, any>;
      assert.equal(delivered.messages[0].text, "hello");

      service.handleRequest(
        {
          action: "update",
          id: delivered.id,
          text: "partial",
          isDone: false,
          sessionSecret: "secret",
        },
        send,
      );
      service.handleRequest(
        {
          action: "update",
          id: delivered.id,
          text: "final answer",
          isDone: true,
          sessionSecret: "secret",
        },
        send,
      );
      assert.equal(await answer, "final answer");
      assert.equal(replies.at(-1)?.status, "ok");
    } finally {
      service.dispose();
      if (previousEnable === undefined) {
        Zotero.Prefs.clear(
          "extensions.zotero.zoteroscribe.ZoteroScribeConnector.enable",
          true,
        );
      } else {
        Zotero.Prefs.set(
          "extensions.zotero.zoteroscribe.ZoteroScribeConnector.enable",
          previousEnable,
          true,
        );
      }
      if (previousMode === undefined) {
        Zotero.Prefs.clear(
          "extensions.zotero.zoteroscribe.ZoteroScribeConnector.mode",
          true,
        );
      } else {
        Zotero.Prefs.set(
          "extensions.zotero.zoteroscribe.ZoteroScribeConnector.mode",
          previousMode,
          true,
        );
      }
    }
  });
});
