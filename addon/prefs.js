pref("headers.temperature", true);
pref("headers.maxTokens", true);
pref("headers.reasoningEffort", false);

pref("agent.permissionMode", "confirm-writes");
pref("agent.historyLimit", 50);

pref(
  "prompt.system",
  "You are Zotero Scribe, an AI reading and writing assistant inside Zotero. Answer in the user's language. Use Markdown when it improves readability. Never invent item IDs, page numbers, quotes or citation details.",
);

pref(
  "prompt.text",
  '[{"name":"翻译","text":"用学术的语言翻译这段文字，请直接输出翻译结果。"},{"name":"解释","text":"阅读这段文字，分析它所属的科研领域，扮演一位对该领域精通的专家，用通俗的语言解释这段话，让初次接触该领域的学者能够理解。输出时适当使用 Markdown，直接解释，不要重复身份说明："},{"name":"概括","text":"请尽可能准确、简洁地概括这段文字，保留关键限定条件。"},{"name":"改写","text":"改写这段文字（专有名词、特殊表达除外），符合学术风格，改进清晰度、简洁性和可读性。直接输出改写结果："},{"name":"摘要总结","text":"根据上述内容填写摘要表格：研究背景、研究目的、研究方法、研究对象、研究结论、创新点；未提及项填短横线。"}]',
);

pref("extraParams", "{}");

pref("secretKey", "");
pref("model", "gpt-4o-mini");
pref("api", "https://api.openai.com/v1/chat/completions");
pref("api.urlMode", "base");
pref("temperature", "0.7");
pref("maxTokens", 4096);
pref("reasoningEffort", "medium");

pref("chatNumber", 20);
pref("chatNumber.enabled", true);
pref("storage.directory", "");

pref("api.protocol", "openai-chat");
pref("prefs.activeTab.general", "gpt-tab-chat");
pref("prefs.proActiveTab", "gpt-tab-agent");
pref("savedSettings", "[]");
pref("savedSettings.active", "");
pref("usageStats", "{}");

pref("embeddings.api", "https://api.openai.com/v1/embeddings");
pref("embeddings.secretKey", "");
pref("embeddings.model", "text-embedding-3-small");
pref("embeddings.batchSize", 50);

pref("relatedNumber", 20);
pref("rag.strategy", "normal");
pref("promptCacheCountdown", false);
pref("clipboard.preserveReasoning", false);
pref("note.preserveReasoning", false);

pref("AIOutline.enable", true);
pref("AIAnnotation.enable", true);
pref("obsidianCanvas.enable", true);
pref("obsidian.dir", "");
pref("obsidian.subDir", "");
pref(
  "obsidianCanvas.prompt",
  "输出语言为简体中文，生成结构清晰的 Obsidian Canvas。",
);
pref("readerSidePanel.enable", false);
pref("noteSidePanel.enable", false);
pref("UI.reader", true);
pref("reader.continuousSelection.enable", true);
pref("ZoteroScribeConnector.enable", false);
pref("ZoteroScribeConnector.mode", "userscript");
pref("ZoteroScribeConnector.extensionDir", "");
pref("ZoteroScribeConnector.extensionAutoUpdate", true);
pref("ZoteroScribeConnector.extensionUpdateManifest", "");
pref("ZoteroScribeConnector.extensionUpdateState", "{}");
