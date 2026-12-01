# dsh-mcp-skills-manager

DSH（DeepSeek Harness）的可视化管理插件，在**设置 → MCP 与技能**中提供 MCP 服务器与 Agent 技能的图形化管控。桌面端与自部署 Web 界面通用。

## 功能

### 技能面板
- 汇总所有项目的项目级技能与全局技能，按来源分组显示。
- 搜索、按范围过滤（全部 / 项目 / 全局）。
- 点击行查看详情：frontmatter、正文、同目录文件清单。
- 右键菜单：重命名、复制、删除。

### MCP 面板
- 列出全局与各项目的 MCP 服务器，显示连接状态（已连接 / 连接中 / 连接失败 / 已停用）。
- 连接失败的卡片带**重试**按钮。
- 项目专属条目带「项目」标记，并显示所属项目名。
- 点击新建或已有条目进入配置页：传输方式、命令 / URL、环境变量、请求头、超时、启用开关。
- 支持在全局 ↔ 项目、项目 ↔ 项目之间迁移条目。

## 架构

### 全局 MCP
直接读写 home 级 `~/.dsh/cordis.patch.yml` 中的 `@deepseek-ai/dsh-mcp-client` 行，保留注释与 `!!js` 表达式。

### 项目级 MCP（真隔离）
DSH 的 MCP 有两层：全局 `mcpManager` 和 **agent preset 作用域**。本插件为每个配置了 MCP 的项目动态注册一个 agent preset：

```
id:   mcp-project:<projectId>
name: <项目名> (MCP)
plugins: [...标准预设的全部行, ...该项目的 mcp-client 行]
```

因为 preset 注册表按作用域隔离，项目 A 的 MCP 只对绑定 A 的 preset 的会话可见，**不会**出现在其他项目或全局列表中。改动项目 MCP 时只重注册该项目的 preset，全局配置零改动。

在界面顶部选中某个项目时，MCP 面板会提示该项目对应哪个 preset —— 开启会话时选中它，该项目的 MCP 才会加载。

### 与 DSH 的集成点
- 只使用 `ctx.get()` 惰性取服务（`agentPresets`、`tools`、`skills`），不硬依赖包解析。
- preset 句柄通过 `Symbol.for('dsh-mcp-skills-manager.presets')` 跨实例共享，配合 `forceDropPreset()` 兜底，避免热重载留下孤儿定义。
- HTTP 路由挂在 `ctx.webServer` 的 `/api/dsh-mcp-skills` 前缀下，相对路径调用在桌面端（`dsh-app://` 协议反向代理）与 Web 端都能命中。
- 界面使用 DSH 主题 token 与原生分段控件规格，跟随明暗主题。

## 目录结构

```
packages/dsh-mcp-skills-manager/
  package.json          插件清单（dsh.bundle.patch + dsh.client）
  cordis.patch.yml      bundle 插入行
  lib/index.js          Host 半：HTTP 路由、preset 管理、技能读写
  lib/client.js         Client 半：设置页 React 组件
  lib/patch-yaml.js     YAML 行级读写，保留注释与 !!js
  assets/standard.patch.yml   标准预设快照
  locale/{zh,en}.json   界面词条
  docs/DETAIL.md        插件详情文档
```

## 开发

```bash
bash tools/verify-all.sh
```

依次执行：三个文件的语法检查、i18n 词条对齐、主题 token 存在性、Host 路由冒烟（35 项断言）、客户端组件深度渲染（真实执行组件树，能抓到未声明变量这类运行期错误）、作用域分发行为测试（检查实际发出的 payload）。

改完源码需重载插件：

```
plugin_manager set_plugin target='include:mcp-skills-manager' enabled=false
plugin_manager set_plugin target='include:mcp-skills-manager' enabled=true
```

## 已知限制

- 项目级 MCP 的工具握手状态在 preset 作用域内，插件只能观察到 preset 是否注册成功，无法读取具体的工具清单。
- 全局 MCP 的改动需要重启 DSH 才能对所有会话生效；项目级改动立即生效。
- `tools/check-tokens3.mjs` 需要 `.ref/src/fe-index.css`（从 DSH 前端产物解包得到）才能比对主题 token，缺失时自动跳过。
