pref("enable", true);

pref("headers.temperature", true);
pref("headers.maxTokens", true);
pref("headers.reasoningEffort", false);
pref("promptCacheCountdown", false);

pref("agent.permissionMode", "confirm-writes");
pref("agent.historyLimit", 200);
pref("agent.aiTasks.autoApproveWrites", false);
pref("agent.nativeTools", "auto");

pref("readerSidePanel.contextMode", "Chat");

pref("obsidian.dir", "");
pref("obsidian.subDir", "");
pref("obsidianCanvas.prompt", "输出语言为简体中文。");

pref("note.preserveReasoning", false);
pref("clipboard.preserveReasoning", false);

pref(
  "AIOutline.prompt",
  "输出语言为中文，描述这段内容讲了啥，不需要太详细请总结以下段落的核心内容，要求总结高度凝练，字数不超过60字。你的总结应提炼主要观点，并可以采用类似“总结了……，指出了……，讨论了……，强调了……”的句式结构。请用中文输出。",
);
pref("AIOutline.translateTitle", false);
pref("AIOutline.concurrencyLimit", 4);
pref("AIOutline.parsingEngine", "ask");

pref("AIOutline.saveAIOutlineNote", true);
pref("AIOutline.saveOutlineNote", false);

pref("reader.chatRefer", "relatedText");
pref("readerSidePanel.layout.reverse", false);
pref("readerSidePanel.showHistoryPrompts", true);
pref("readerSidePanel.quickCommandContextHistory", false);
pref("readerSidePanel.stickyContext", true);
pref("readerSidePanel.messageContrast", "low");
pref("readerSidePanel.chatBackground", "current");
pref("readerSidePanel.noteIncludeCommandInfo", true);

pref("ZoteroGPTConnector.mode", "userscript");
pref("ZoteroGPTConnector.extensionDir", "");
pref("ZoteroGPTConnector.extensionAutoUpdate", true);
pref(
  "ZoteroGPTConnector.extensionUpdateManifest",
  "https://updates.muisedestiny.xyz/extension/stable.json",
);
pref("ZoteroGPTConnector.extensionUpdateState", "{}");

pref("api.type", "base");
pref("api.endpointMode", "");
pref("api.protocol", "openai-chat");
pref("api.urlMode", "base");

pref("embeddings.api", "");
pref("embeddings.enable", true);
pref("embeddings.model", "text-embedding-ada-002");
pref("embeddings.secretKey", "");
pref("embeddings.batchSize", 50);

pref(
  "prompt.system",
  "You are a large language model serving Zotero plugin called Awesome GPT. You can directly output markdown language. Output language is Simplified Chinese.",
);

pref("extraParams", "{}");

pref("reader.textPromptCommentMode", "append");
pref("reader.annotationPromptMode", "");
pref("reader.annotationWriteMode", "none");
pref("reader.lastTextPromptName", "");
pref("reader.lastTextPromptKey", "");
pref("reader.selectionPromptMode", "answer");
pref("reader.selectionAnnotationColor", "#ffd400");

pref("noteTemplates.message", "<b>{{role}}</b><br/>{{content}}");

pref(
  "prompt.text",
  '[{"name":"翻译","text":"用学术的语言翻译这段文字，请直接输出翻译结果。"},{"name":"解释","text":"阅读这段文字，分析它所属的科研领域，扮演一位对该领域精通的专家，现在你面对一位初次接触该领域的学者，他对这段文字并不是很理解，请你用通俗的语言解释这段话，让学者能够理解。解释时候，也尽可能用比较学术的语言。输出文字时候适当使用markdown语法，让文字更清晰易读。请直接解释，不要回答文字所属领域，也不要重复你是一位专家之类的话："},{"name":"概括","text":"现在我在撰写学术论文，想引用这段文字，但它内容太长，现需要你尽可能概括这段文字，概括后的文字表达要准确，简洁。"},{"name":"改写","text":"改写这段文字（专有名词、特殊表达除外），要符合学术风格，适当改进拼写、清晰度、简洁性和整体可读性。必要时，重写整个句子。改写后的结果为："},{"name":"摘要总结","text":"根据上述内容填充下列表格 (如未提及请用\\"-\\"表示，输出为markdown表格)：\\n\\n|项目|内容|\\n|--|--|\\n|📖研究背景| |\\n|🎯研究目的| |\\n|✍️研究方法| |\\n|🕊️研究对象| |\\n|🔍研究结论| |\\n|⭐创新点| |"}]',
);

pref(
  "prompt.fullText",
  '[{"name":"全文总结","text":"请你阅读，并作简要总结，稍后提出的问题，请根据原文作答，你的回答都必须是中文。"}]',
);

pref(
  "prompt.pageText",
  '[{"name":"总结本页","text":"请阅读后总结本页内容，以达到读者不看原文也能知道这一页讲了什么的目的。"},{"name":"翻译本页","text":"请翻译本页内容，去除干扰信息，比如页眉页脚等，翻译过程中对可能是标题的行用markdown # 开头，你本身处于markdown环境，直接输出markdown，不需要```包裹。输出为中文。"}]',
);

pref(
  "prompt.pagesText",
  '[{"name":"部分总结","text":"请阅读文献部分页面文字，然后进行总结。"}]',
);

pref(
  "prompt.noteText",
  '[{"name":"填充笔记","text": "请你找出笔记中需要回答的问题，进行回答你，用中文。"},{"name":"续写","text": "继续写作"},{"name":"总结","text": "请你对上述内容做简要总结（300字以内）"},{"name":"提升写作","text": "As an expert editor skilled in academic writing, please help improve my text in the following ways:\\n1. Enhance clarity and flow\\n2. Strengthen academic language and tone \\n3. Improve sentence structure and transitions\\n4. Fix any grammar or style issues\\n5. Make vocabulary more precise and varied\\n6. Use Chinese output\\n\\nNotion: Give the rewriting result directly, do not describe where it is rewritten, your output will be used directly to replace the original text\\n\\nHere is the text to improve:"}]',
);

pref(
  "prompt.pageImage",
  '[{"name":"截图翻译","text": "请你翻译本页为简体中文"}]',
);

pref(
  "prompt.abstractPagesText​",
  '[{"name":"分析文献","text":"请根据第一页信息提供本文的简要概述。然后提出3-5个我作为读者可能感兴趣的问题。使用中文回答。"},{"name":"提出问题","text":"请帮我提出几个问题，并将问题整理成表格，如下：\\n|序号|问题|为什么提出这个问题|\\n|---|---|---|\\n||||\\n\\n（其中为什么提出这个问题，你应该标注你为什么提出这个问题，比如因为原文说了“xxx”所以值得研究xxx问题，请对原文原句用引号引起来，但引用原文也要翻译为中文。请直接输出表格，不要输出其他非表格内文字。）"}]',
);

pref("prompt.quickFill", "[]");

pref("tags", "[]");
pref("secretKey", "");
pref("model", "gpt-3.5-turbo");
pref("api", "https://api.openai.com/v1/chat/completions");
pref("temperature", "1");
pref("maxTokens", 4096);
pref("reasoningEffort", "medium");
pref("modelPicker.activeProfile", "");
pref("modelPicker.catalogCache", "{}");
pref("chatNumber", 5);
pref("chatNumber.enabled", true);
pref("storage.directory", "");

pref("deltaTime", 0);
pref("width", "55%");
pref("tagsMore", "expand");
pref("relatedNumber", 20);

pref("rag.strategy", "normal");
