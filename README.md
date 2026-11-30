# Zotero Scribe

Zotero Scribe 是面向 Zotero 的 AI 阅读与写作辅助插件。当前源码树作者：Vncntvx。

项目按 [zotero-plugin-template](https://github.com/windingwind/zotero-plugin-template) 的范式组织：`src/` 是唯一入口，esbuild 产出单一 bundle，bootstrap 只负责加载与生命周期转发。支持 Zotero 10–11。

## 目录结构

```
src/                      # 应用源码
  index.ts                # 入口：创建实例、注册全局、装配内置动作
  addon.ts                # Addon 状态、api、视图与 Meet 注册表
  hooks.ts                # 生命周期编排，不放业务逻辑
  chat/                   # ChatView、ConversationStore、Markdown
  llm/                    # OpenAI-compatible 客户端
  zotero/                 # Zotero 领域服务、本地文件、结果集
  agent/                  # 工具循环、52 工具注册表、撤销与草稿
  models/                 # 模型预设与解析
  rag/                    # 本地 embedding 索引
  citation/               # 证据 citation 注册
  vision/                 # PDF 页面视觉分析
  memory/                 # Agent 记忆笔记
  literature/             # 公开文献元数据检索
  web/                    # 公网 HTTPS 页面抓取
  core/                   # Meet.Global / Meet.Zotero / Meet.OpenAI 门面
  features/               # Chat、Menu、Reader、Preferences、独立窗口
  modules/actions.ts          # 内置 AI 大纲 / 填充笔记 / 标注 / 文献鸟瞰动作
  utils/                  # 偏好、locale、toolkit 适配
addon/                    # Zotero 直接加载的静态资源
  bootstrap.js            # 生命周期入口，只加载一个 bundle
  manifest.json           # 插件清单
  prefs.js                # 默认偏好（裸键，构建期加前缀）
  content/                # 界面、样式、图标
  locale/                 # Fluent 资源（裸 ID，构建期加前缀与文件名）
typings/                  # 全局声明与构建生成的 i10n / prefs 类型
test/                     # 真实 Zotero 启动与内置动作测试
tools/verify.mjs          # 业务模块、产物与旧 bundle 残留检查
docs/                     # 开发说明
```

配置单一来源在 `package.json#config`（addonName / addonID / addonRef / addonInstance / prefsPrefix），构建配置在 `zotero-plugin.config.ts`。当前独立身份为 `zotero-scribe@zoterolabs.dev`；更新清单地址为 `https://github.com/Vncntvx/zotero-scribe/releases/download/release/update.json`，发布 `release` 更新清单后生效，不指向原版更新源。

## 构建链

1. `src/index.ts` 被 esbuild 打包为 `addon/content/scripts/zoteroscribe.js`（构建产物，不入库）。
2. 单一 bundle 同时包含聊天、LLM、Zotero 服务、Agent、菜单、Reader 与偏好面板，不再生成或加载第二个 `agent.js` 入口。
3. scaffold 在构建期给 `prefs.js` 键与 FTL 消息加命名空间前缀，并生成 `typings/i10n.d.ts`、`typings/prefs.d.ts`。
4. `npm run build` 在打包后执行 `tsc --noEmit`；类型错误会让构建失败。

## 设置

「Zotero Scribe」偏好面板只保留有后端实现的字段：API 地址与 URL 模式、API Key、模型、生成参数、Agent 写权限与历史条数、聊天历史限制与存储目录、系统 Prompt 和快捷 Prompt。向量模型、Obsidian、连接器、阅读器侧栏等没有运行时代码的旧选项已删除。

## 内置功能，无授权层

AI 大纲、AI 填充笔记、AI 标注、文献鸟瞰由 `src/modules/actions.ts` 直接注册到聊天视图，随插件启动默认启用。项目不再包含：

- 授权 / 激活 / 设备绑定层
- 加密模块（`.enc`）与完整性清单
- 功能门禁开关
- 授权状态查询与后台刷新

## 开发

```bash
npm install
npm run build        # 构建到 .scaffold/build/addon，并做类型检查
npm run verify       # 检查业务模块、产物与旧 bundle 残留
npm run lint:check   # Prettier + ESLint
npm run test         # 在真实 Zotero 中运行启动与内置动作测试（需 Zotero 路径）
```

复制 `.env.example` 为 `.env` 并填写 Zotero 可执行文件路径与开发 profile，即可使用 `npm start` 热重载。发布用 `npm run release` 生成 XPI。

## 隐私

项目不收集或上报功能使用、Token 用量及设备使用数据；相关模块已从源码移除。
