# MCP 与技能管理

在 DSH 设置的同一个页面里管理 **MCP 服务器连接**与 **Skills 技能目录**。桌面端与自部署 Web 端使用同一份实现：Host 半在本地注册 `/api/dsh-mcp-skills` 路由，Client 半用同源相对路径访问，因此两端行为一致。

## 技能面板

- 一屏列出 **项目技能**（`<项目>/.dsh/skills`、`<项目>/.agents/skills`）与 **全局技能**（`~/.dsh/skills`、`~/.agents/skills` 以及自定义目录、内置目录）。
- 顶部搜索框按名称、描述、来源过滤；分段控件在「全部 / 项目 / 全局」之间切换。
- 右键任意技能行可 **重命名**、**复制**、**删除**：
  - 重命名会同步改写 `SKILL.md` frontmatter 里的 `name:`，保证技能名继续可解析；
  - 复制生成 `<新名>` 副本，不覆盖已存在的目标；
  - 删除前二次确认。
- 技能名遵循 DSH 的 kebab-case 规则（`^[a-z0-9]+(?:-[a-z0-9]+)*$`）；不合规的名字会被拒绝。
- 安全性：只允许操作受管的 skills 根目录内的条目，路径越界会被拒绝。

## MCP 面板

- 在「用户配置」中管理用户级 MCP；选中项目后，查看该项目从用户配置继承的条目和带有「项目」标记的独有条目。
- 卡片显示已连接、连接中、连接失败或已停用；可独立重连的失败条目提供重试按钮。
- 项目内停用继承条目，只在此项目生效；项目内删除继承条目，会将它从此项目排除。其他项目继续继承，用户配置不会被改动。
- 可搜索或点击「新建 MCP 服务器」进入配置界面。

### 配置界面

新建或点击已有卡片进入详情，可编辑：

| 字段 | 说明 |
| --- | --- |
| 服务器名称 | `[A-Za-z0-9_-]{1,32}`，全局内唯一 |
| 作用域 | 全局（写入 `~/.dsh/cordis.patch.yml`）或某个项目（写入本插件托管区） |
| 传输方式 | `stdio` 或 `streamable-http` |
| stdio | 启动命令、逐行参数、环境变量、工作目录 |
| streamable-http | 服务器 URL、请求头 |
| 高级 | 启动超时、工具调用超时（留空则沿用 DSH 默认值） |
| 启用服务器 | 保存后是否立即参与连接 |

## 两种作用域的实现差异

- **全局 MCP** 是 `~/.dsh/cordis.patch.yml` 中一行 `@deepseek-ai/dsh-mcp-client` 配置，也就是 DSH 原生的 MCP 定义位置。本插件对该文件做 **行级手术**：只增删改目标那一行的 `config`/`disabled`，保留文件里的注释与其他 `!!js` 表达式。保存后需要重启 DSH 才会生效（页面上有提示）。
- **项目级 MCP** 保存在 `~/.dsh/mcp-skills-manager/projects.json`。没有覆盖的项目直接继承用户 MCP，不会重复建立连接。配置了独有条目、停用或排除的项目有独立的 Agent 预设：独有连接挂载到该预设，停用或排除通过 DSH 的作用域工具限制实现。
- 项目保存无需重启 DSH。会话需要使用页面提示的 Agent 预设才能应用项目配置；已打开的会话可能仍使用旧版预设，请重新选择，或开启新会话。

## 数据位置

| 内容 | 路径 |
| --- | --- |
| 全局 MCP 定义 | `~/.dsh/cordis.patch.yml` |
| 项目作用域 MCP | `~/.dsh/mcp-skills-manager/projects.json` |
| 全局技能 | `~/.dsh/skills`、`~/.agents/skills` |
| 项目技能 | `<项目>/.dsh/skills`、`<项目>/.agents/skills` |

`~` 指 `DSH_HOME`（默认 `C:\Users\<you>\.dsh`）与 `DSH_AGENTS_HOME`（默认 `~/.agents`）。

## 接口

所有操作都走同一个前缀 `/api/dsh-mcp-skills`：

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/state?cwd=<path>` | 读取技能、MCP、项目列表 |
| POST | `/mcp/save` | 新建或更新服务器 |
| POST | `/mcp/delete` | 删除服务器 |
| POST | `/mcp/toggle` | 启用 / 停用 |
| POST | `/mcp/restart` | 重启连接 |
| POST | `/project/save` | 新建或更新项目作用域服务器 |
| POST | `/project/delete` | 删除项目作用域服务器 |
| POST | `/project/toggle` | 启用 / 停用项目作用域服务器 |
| POST | `/project/register` | 把项目加入托管列表 |
| POST | `/skills/rename` | 重命名技能 |
| POST | `/skills/duplicate` | 复制技能 |
| POST | `/skills/delete` | 删除技能 |

路由只接受来自本机回环地址或 `dsh-app://app` 的请求，其他 `Origin` 一律 403。
