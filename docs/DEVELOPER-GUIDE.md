# 开发指南

## 架构

```
bootstrap.js
  └─ 加载 content/scripts/zoteroscribe.js（esbuild 单入口产物）
       └─ src/index.ts
            ├─ src/addon.ts         Addon 状态、api、视图/Meet 注册表
            ├─ src/hooks.ts         生命周期：启动、主窗口装载、偏好面板
            ├─ src/chat/            聊天面板、Markdown 渲染、会话持久化
            ├─ src/llm/             OpenAI-compatible 客户端与流式解析
            ├─ src/zotero/          Zotero 条目、PDF、笔记、Reader 领域服务
            ├─ src/agent/           工具循环、52 工具注册表、撤销日志、草稿
            ├─ src/models/          模型预设与当前模型解析
            ├─ src/rag/            本地确定性 embedding 索引
            ├─ src/citation/       证据 citation 注册与脚注
            ├─ src/vision/         PDF 页面截图/文本降级分析
            ├─ src/memory/         基于标签笔记的 Agent 记忆
            ├─ src/literature/     Crossref/OpenAlex 等文献元数据检索
            ├─ src/web/            公网 HTTPS 页面抓取与验证
            ├─ src/core/            Meet.Global / Meet.Zotero / Meet.OpenAI 门面
            ├─ src/features/        Chat、Menu、Reader、Preferences、独立窗口
            └─ src/modules/         四个默认启用的内置 AI 动作
```

`src/` 是唯一源码入口，`addon/content/scripts/` 与 `.scaffold/build/` 只存放构建产物。仓库中不再有 `src/runtime/`、`src/agent/generated/`、`tools/decompile-bundle.mjs` 或 `addon/content/analyzer_worker_bin.js` 一类预编译产物；不要再引入从 bundle 机械拆分的 chunk 或 `@ts-nocheck` 模块。

## 模块职责

- `src/chat/ChatView.ts`：面板 DOM、消息渲染、流式输出、Agent 模式切换、会话持久化；对外暴露 `ask/show/setText`。
- `src/chat/ConversationStore.ts`：按 `storage.directory` 偏好或 Zotero 数据目录保存 `chat-history.json`。
- `src/chat/Markdown.ts`：无第三方依赖、默认转义的 Markdown 渲染器。
- `src/llm/OpenAIClient.ts`：端点解析、`chat/completions` 请求、SSE、工具调用和错误消息。
- `src/zotero/ZoteroService.ts`：条目、PDF、集合、标签、字段、笔记、标注、关联文献、回收站、高级搜索、Reader、citation 与结果集等领域操作。
- `src/zotero/LocalFileService.ts`：原生文件/文件夹选择、受限枚举、文本/PDF 读取与附件导入；路径不进入模型上下文。
- `src/zotero/ResultSetStore.ts`：有界大结果集，工具只返回 `resultSetId` 和分页元数据。
- `src/agent/ZoteroScribePlainAgent.ts`：工具循环、memory、`lastFinalAnswer`、写操作审批、run 生命周期。
- `src/agent/tools.ts`：完整 52 工具面，覆盖选择快照、工具自描述、计算、记忆、翻译草稿、网页/文献检索、思维导图、结果集、标签建议、恢复校验、本地文件、混合/高级检索、去重、PDF 搜索/抽页/证据/视觉分析、Reader、撤销、集合、批量标签/字段、笔记、标注与回收站。
- `src/agent/UndoJournal.ts`：写工具登记补偿动作，`undoAgentRun` 逆序执行。
- `src/agent/TranslationDrafts.ts` / `TagSuggestionDrafts.ts`：读操作产生的草稿，避免模型转写长文本或未经确认直接落库。
- `src/models/ModelPicker.ts`：模型预设、当前模型与请求模型解析；聊天头部和 LLM 请求共用。
- `src/rag/EmbeddingIndex.ts`：本地 hashed embedding + cosine，供 `hybridSearchLibrary` 与关键词结果融合。
- `src/citation/CitationService.ts`：PDF 搜索、抽页和视觉分析返回稳定 marker 与脚注。
- `src/vision/VisionService.ts`：优先截取 Reader PDF canvas，失败时明确降级为文本证据。
- `src/memory/MemoryStore.ts`：`zoteroscribe-memory` 标签笔记中的四段 canonical memory。
- `src/literature/LiteratureService.ts`、`src/web/WebPageService.ts`：公开文献元数据与公网 HTTPS 页面；均不把网络结果自动当作 PDF 证据。
- `src/core/Meet.ts`：构造 `Meet.Global`、`Meet.Zotero`、`Meet.OpenAI`，是外部动作和聊天视图之间的唯一门面。
- `src/features/ChatFeature.ts`：把视图、Meet、Agent、四个内置动作组装到主窗口。
- `src/features/MenuFeature.ts`：条目右键菜单与工具菜单命令。
- `src/features/ReaderFeature.ts`：Reader toolbar 按钮和选区弹窗。
- `src/features/PreferencesPane.ts`：偏好面板的分区卡片、字段绑定、Prompt 表、连通性测试和存储状态。
- `src/features/StandaloneWindow.ts`：用同一 `ChatView` 组件打开独立聊天窗口。

## 修改代码

- 新功能写独立模块，经 `src/hooks.ts` 或 `src/features/ChatFeature.ts` 接入；不要在菜单回调里复制 prompt 传输逻辑。
- 所有对外动作走 `Meet` 门面，例如 `Meet.Global.views.ask(...)`、`Meet.Zotero.contextForItems(...)`。
- Agent 工具统一在 `src/agent/tools.ts` 注册；工具 schema 与 handler 必须一一对应，写工具必须声明 `write: true`，由 `ChatView` 的 `approveWrite` 弹窗确认。
- 大结果集必须经 `ResultSetStore` 分页；不要在工具返回值里倾倒全部条目。PDF 检索、抽页和视觉分析必须经 `CitationService` 返回 marker。
- 新增写工具必须同步设计可逆补偿动作并写入 `UndoJournal`；无法补偿的操作不能标成 `supportsUndo`。
- 偏好：在 `addon/prefs.js` 写裸键，构建期自动加 `extensions.zotero.zoteroscribe.` 前缀；界面字段用 `preference=` 或 `data-pref`。
- 文案：在 `addon/locale/<locale>/` 写裸 FTL 消息 ID，构建期自动加 `zoteroscribe-` 前缀并重命名文件。

## 内置动作

`src/modules/actions.ts` 注册四个动作：`generateAIOutlines`、`generateAIFilledNotes`、`generateAIAnnotations`、`generatePDFCanvases`。它们通过常规聊天视图执行，优先把选中 PDF 的 `pdf2documents` 结果作为上下文，回退到 `items2documents` 元数据；不检查授权、不读取启用偏好、不需要加密模块。不要重新引入授权层或功能门禁开关。

## 构建与检查

```bash
npm run build        # scaffold 构建 + tsc --noEmit
npm run verify       # 业务模块、产物、内置动作标记与旧身份残留检查
npm run lint:check   # Prettier + ESLint
npm run test         # 真实 Zotero 启动与动作注册测试
```

构建产物在 `.scaffold/build/addon`；`npm run release` 才会生成 XPI。`verify` 要求先构建。

## 调试

复制 `.env.example` 为 `.env`，填写 Zotero 可执行文件路径与开发 profile：

```bash
npm start   # 启动 Zotero，监听 src/ 与 addon/ 并热重载
```

Zotero 日志写入 `.scaffold/logs/`；也可在「工具 → 开发者 → 错误控制台」查看。修改源码后需完全退出 Zotero 以刷新脚本缓存。
