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
  '[{"name":"翻译","text":"用学术的语言翻译这段文字，请直接输出翻译结果。"},{"name":"解释","text":"阅读这段文字，分析它所属的科研领域，扮演一位对该领域精通的专家，用通俗的语言解释这段话，让初次接触该领域的学者能够理解。输出时适当使用 Markdown，直接解释，不要重复身份说明："},{"name":"概括","text":"请尽可能准确、简洁地概括这段文字，保留关键限定条件。"},{"name":"改写","text":"改写这段文字（专有名词、特殊表达除外），符合学术风格，改进清晰度、简洁性和可读性。直接输出改写结果："}]',
);

pref("extraParams", "{}");

pref("secretKey", "");
pref("model", "gpt-4o-mini");
pref("api", "https://api.openai.com/v1/chat/completions");
pref("api.urlMode", "full");
pref("temperature", "0.7");
pref("maxTokens", 4096);
pref("reasoningEffort", "medium");

pref("chatNumber", 20);
pref("chatNumber.enabled", true);
pref("storage.directory", "");
