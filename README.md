# dsh-mcp-skills-manager

DSH（DeepSeek Harness）的可视化管理插件，在**设置 → MCP 与技能**中提供 MCP 服务器与 Agent 技能的图形化管控。桌面端与自部署 Web 界面通用。

## 功能

### 技能面板
- 汇总所有项目的项目级技能与全局技能，按来源分组显示。
- 搜索、按范围过滤（全部 / 项目 / 全局）。
- 点击行查看详情：frontmatter、正文、同目录文件清单。
- 右键菜单：重命名、复制、删除。

### MCP 面板
- 「用户配置」列出用户级 MCP。选中项目后，列表显示该项目的独有条目及从用户配置继承的条目，不再重复列出可编辑的用户级卡片。
- 项目内停用继承条目，只影响该项目；重新启用可恢复继承。项目内删除继承条目会将它从本项目排除，不会删除用户配置，也不影响其他项目。
- 独有条目带「项目」标记，继承条目带「继承」标记。卡片显示已连接、连接中、连接失败或已停用；可独立重连的失败条目提供重试按钮。
- 点击新建或已有条目可配置传输方式、命令或 URL、环境变量、请求头、超时和启用状态。继承条目始终在当前项目内编辑。

## 架构

### 全局 MCP
直接读写 home 级 `~/.dsh/cordis.patch.yml` 中的 `@deepseek-ai/dsh-mcp-client` 行，保留注释与 `!!js` 表达式。

### 项目继承与会话隔离

没有独有条目或覆盖的项目直接使用 DSH 继承的用户工具，不会重复启动 MCP 连接。本插件只在项目保存了独有条目、停用覆盖或排除记录时，为它动态注册 `<项目名> (MCP)` Agent 预设。独有连接挂在该预设内；停用或排除继承项则通过 DSH 的作用域工具限制实现。

在**设置 → MCP 与技能**保存后，项目列表立即反映配置。要让会话使用项目设置，请选择页面提示的 Agent 预设。已打开的会话可能仍使用旧版本；请重新选择预设，或用新预设开启新会话。

### 与 DSH 的集成点
- 只使用 `ctx.get()` 惰性取服务（`agentPresets`、`tools`、`skills`），不硬依赖包解析。
- preset 句柄通过 `Symbol.for('dsh-mcp-skills-manager.presets')` 跨实例共享，配合 `forceDropPreset()` 兜底，避免热重载留下孤儿定义。
- Host 通过 `ctx.webServer` 提供 `/api/dsh-mcp-skills`，并通过 `ctx.connection.requestRejection()` 复用 DSH 的来源校验与会话鉴权。客户端使用同源相对路径，适用于桌面的 `dsh-app://` 协议代理和自部署 Web。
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

验证脚本检查 JavaScript 语法、双语词条、主题 token、Host 路由、客户端组件渲染、作用域分发和项目继承。Host 测试使用临时配置，不会修改实际的用户 MCP。Windows 桌面安装还可用 `ELECTRON_RUN_AS_NODE=1` 调用 DSH 的 Electron 可执行文件，传入 `tools/native-scope-test.cjs` 和安装的 `resources` 目录，验证实际 DSH 加载器、Agent 预设注册表和工具注册表中的项目会话隔离。

改完源码需重载插件：

```
plugin_manager set_plugin target='include:mcp-skills-manager' enabled=false
plugin_manager set_plugin target='include:mcp-skills-manager' enabled=true
```

## 已知限制

- 项目级 MCP 的工具握手状态在 preset 作用域内，插件只能观察到 preset 是否注册成功，无法读取具体的工具清单。
- 全局配置的变更是否热更新取决于 DSH 的运行状态；如未生效，请重启 DSH。项目列表保存后更新，已打开的会话可能需要重新选择预设或另开会话。
- `tools/check-tokens3.mjs` 需要 `.ref/src/fe-index.css`（从 DSH 前端产物解包得到）才能比对主题 token，缺失时自动跳过。
