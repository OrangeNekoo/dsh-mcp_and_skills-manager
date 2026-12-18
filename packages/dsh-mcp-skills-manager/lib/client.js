window.__ModuleLoader__.load({
  id: '@local/dsh-mcp-skills-manager',
  factory: function (require) {
    'use strict'

    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useMemo, useRef, useCallback } = React

    const API = '/api/dsh-mcp-skills'
    const NS = 'mcp-skills-manager'
    const SECTION_ID = 'mcp-skills-manager'

    /* ------------------------------------------------------------ dictionaries */

    const DICT = {
      zh: {
        'nav.label': 'MCP 与技能',
        'title': 'MCP 与技能管理',
        'subtitle': '统一的服务器连接与技能目录管理界面',
        'tab.skills': '技能',
        'tab.mcp': 'MCP 服务器',
        'search.skills': '搜索技能',
        'search.mcp': '搜索服务器',
        'scope.all': '全部',
        'scope.project': '项目技能',
        'scope.global': '用户技能',
        'scope.other': '其它',
        'group.project': '项目技能',
        'group.global': '用户 / 全局技能',
        'group.other': '其它来源',
        'empty.skills': '没有匹配的技能',
        'detail.title': '技能详情',
        'detail.loading': '正在读取…',
        'detail.files': '目录文件',
        'empty.mcp': '还没有配置任何 MCP 服务器',
        'empty.projects': '未发现项目',
        'count': '共 {n} 项',
        'action.rename': '重命名',
        'action.duplicate': '复制',
        'action.delete': '删除',
        'action.create': '新建 MCP 服务器',
        'action.save': '保存',
        'action.cancel': '取消',
        'action.back': '返回',
        'action.restart': '重启连接',
        'action.retry': '重试',
        'action.retrying': '重试中…',
        'action.refresh': '刷新',
        'dlg.rename.title': '重命名技能',
        'dlg.rename.hint': '名称需为小写 kebab-case，例如 code-review',
        'dlg.duplicate.title': '复制技能',
        'dlg.duplicate.hint': '将复制整个技能目录到新名称',
        'dlg.delete.title': '删除技能',
        'dlg.delete.hint': '该操作不可撤销，技能目录将被删除。',
        'field.name': '名称',
        'field.scope': '作用域',
        'field.scope.global': '全局（所有项目可用）',
        'field.scope.project': '仅项目',
        'field.transport': '传输方式',
        'field.command': '启动命令',
        'field.args': '参数（每行一个）',
        'field.project': '项目',
        'field.cwd': '工作目录',
        'field.env': '环境变量（每行 KEY=VALUE）',
        'field.url': '服务器地址',
        'field.headers': '请求头（每行 Key: Value）',
        'field.enabled': '启用服务器',
        'field.advanced': '高级选项',
        'field.timeout.startup': '启动超时（毫秒）',
        'field.timeout.tool': '调用超时（毫秒）',
        'field.timeout.inherit': '留空则使用默认值',
        'hint.projectSaved': '更改只保存到本项目；会话需使用对应项目的预设。',
        'mcp.connected': '已连接',
        'mcp.connecting': '连接中',
        'mcp.reconnecting': '重连中',
        'mcp.failed': '连接失败',
        'mcp.disabled': '已停用',
        'mcp.unknown': '状态未知',
        'mcp.closed': '已关闭',
        'mcp.credentials': '等待凭据',
        'mcp.unmanaged': '未加载',
        'mcp.inactive': '未激活',
        'tag.project': '项目',
        'hint.isolation': '项目默认继承用户配置；项目中的更改不会影响用户配置或其他项目。',
        'group.own': '本项目',
        'group.inherited': '从用户配置继承',
        'tag.inherited': '继承',
        'hint.inherited': '这里的停用和移除只影响当前项目。共享连接请在用户配置中重试。',
        'action.exclude': '从项目移除',
        'hint.presetUnavailable': '项目预设未就绪，请检查 DSH 日志。',
        'group.shared': '全局（所有项目共用）',
        'hint.globalScope': '这是全局条目，改它会影响所有项目。',
        'hint.projectScope': '这是本项目的条目，只影响当前项目。',
        'tag.globalShort': '全局',
        'hint.presetPick': '开启会话时选择预设「{name}」，使本项目的覆盖和排除生效。已有会话需要重新选择预设。',
        'hint.presetIdle': '该项目没有活动的覆盖或排除，使用常规预设即可继承用户 MCP。',
        'tag.global': '全局',
        'hint.scopeSwitch': '保存时会迁移到新的归属位置。',
        'hint.restart': '全局 MCP 的改动由 DSH 热重载自动生效，通常只要 1-2 秒。',
        'hint.disabledInstead': '该服务器继承自 DSH 基层配置，无法删除，已改为停用。',
        'hint.tools': '{n} 个工具',
        'hint.retrying': '正在重新连接，稍等几秒会自动刷新状态。',
        'error.generic': '操作失败',
        'local.server': '本地服务器',
        'remote.server': '远程服务器',
      },
      en: {
        'nav.label': 'MCP & Skills',
        'title': 'MCP and skills',
        'subtitle': 'One place for server connections and skill directories',
        'tab.skills': 'Skills',
        'tab.mcp': 'MCP servers',
        'search.skills': 'Search skills',
        'search.mcp': 'Search servers',
        'scope.all': 'All',
        'scope.project': 'Project',
        'scope.global': 'User',
        'scope.other': 'Other',
        'group.project': 'Project skills',
        'group.global': 'User and global skills',
        'group.other': 'Other sources',
        'empty.skills': 'No skills match this search',
        'detail.title': 'Skill details',
        'detail.loading': 'Loading…',
        'detail.files': 'Files',
        'empty.mcp': 'No MCP servers configured yet',
        'empty.projects': 'No projects found',
        'count': '{n} items',
        'action.rename': 'Rename',
        'action.duplicate': 'Duplicate',
        'action.delete': 'Delete',
        'action.create': 'New MCP server',
        'action.save': 'Save',
        'action.cancel': 'Cancel',
        'action.back': 'Back',
        'action.restart': 'Restart',
        'action.retry': 'Retry',
        'action.retrying': 'Retrying…',
        'action.refresh': 'Refresh',
        'dlg.rename.title': 'Rename skill',
        'dlg.rename.hint': 'Use lower-case kebab-case, for example code-review',
        'dlg.duplicate.title': 'Duplicate skill',
        'dlg.duplicate.hint': 'Copies the whole skill directory under a new name',
        'dlg.delete.title': 'Delete skill',
        'dlg.delete.hint': 'This cannot be undone; the skill directory is removed.',
        'field.name': 'Name',
        'field.scope': 'Scope',
        'field.scope.global': 'Global (available to every project)',
        'field.scope.project': 'This project only',
        'field.transport': 'Transport',
        'field.command': 'Command',
        'field.args': 'Arguments (one per line)',
        'field.project': 'Project',
        'field.cwd': 'Working directory',
        'field.env': 'Environment (KEY=VALUE per line)',
        'field.url': 'Server URL',
        'field.headers': 'Headers (Key: Value per line)',
        'field.enabled': 'Enable server',
        'field.advanced': 'Advanced options',
        'field.timeout.startup': 'Startup timeout (ms)',
        'field.timeout.tool': 'Tool call timeout (ms)',
        'field.timeout.inherit': 'Leave empty for the default',
        'hint.projectSaved': 'Changes are saved to this project only. Select its preset in the session.',
        'mcp.connected': 'Connected',
        'mcp.connecting': 'Connecting',
        'mcp.reconnecting': 'Reconnecting',
        'mcp.failed': 'Connection failed',
        'mcp.disabled': 'Disabled',
        'mcp.unknown': 'Status unavailable',
        'mcp.closed': 'Closed',
        'mcp.credentials': 'Waiting for credentials',
        'mcp.unmanaged': 'Not loaded',
        'mcp.inactive': 'Inactive',
        'tag.project': 'Project',
        'hint.isolation': 'Projects inherit user settings by default. Project changes do not affect user settings or other projects.',
        'group.own': 'This project',
        'group.inherited': 'Inherited from user settings',
        'tag.inherited': 'Inherited',
        'hint.inherited': 'Disabling or removing an entry here only affects this project. Retry shared connections in user settings.',
        'action.exclude': 'Remove from project',
        'hint.presetUnavailable': 'The project preset is not ready. Check the DSH logs.',
        'group.shared': 'Global (shared by every project)',
        'hint.globalScope': 'Global entry \u2014 changes here affect every project.',
        'hint.projectScope': 'Project entry \u2014 changes here only affect the current project.',
        'tag.globalShort': 'Global',
        'hint.presetPick': 'Select “{name}” for new sessions to apply project overrides and exclusions. Reselect it for existing sessions.',
        'hint.presetIdle': 'No active overrides or exclusions. Use your usual preset to inherit user MCP servers.',
        'tag.global': 'Global',
        'hint.scopeSwitch': 'Saving will move this entry to the new owner.',
        'hint.restart': 'Global MCP changes hot-reload in DSH, usually within a second or two.',
        'hint.disabledInstead': 'This server is inherited from the DSH base profile, so it was disabled instead of deleted.',
        'hint.tools': '{n} tools',
        'hint.retrying': 'Reconnecting; the status refreshes on its own in a few seconds.',
        'error.generic': 'The operation failed',
        'local.server': 'Local server',
        'remote.server': 'Remote server',
      },
    }

    /* ----------------------------------------------------------------- helpers */

    const CSS = `
.msm-root { display: flex; flex-direction: column; gap: 14px; height: 100%; min-height: 0;
  color: var(--dsw-alias-label-primary); font-size: 13px; }
.msm-head { display: flex; flex-direction: column; gap: 6px; }
.msm-title { font-size: 18px; font-weight: 600; line-height: 1.3; }
.msm-subtitle { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.msm-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.msm-project-picker { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.msm-project-label { font-size: 11px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; }
.msm-project-select { max-width: 210px; }
.msm-search { display: flex; align-items: center; gap: 6px; flex: 1 1 220px; min-width: 160px;
  height: 30px; padding: 0 10px; border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.msm-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent;
  color: inherit; font: inherit; }
.msm-btn { display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 11px;
  border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  font: inherit; cursor: pointer; white-space: nowrap; }
.msm-btn:hover { background: var(--dsw-alias-bg-layer-2); }
.msm-btn[data-variant="primary"] { background: var(--dsw-alias-brand-primary); color: #fff;
  border-color: transparent; }
.msm-btn[data-variant="danger"] { color: var(--dsw-alias-state-error-primary);
  border-color: var(--dsw-alias-state-error-primary); }
.msm-btn:disabled { opacity: .5; cursor: default; }
.msm-btn[data-size="sm"] { height: 26px; padding: 0 9px; font-size: 12px; }
/* Mirrors the shipped SegmentedControl so the switcher reads as native DSH chrome. */
.msm-tabs { position: relative; display: inline-grid; grid-auto-flow: column; grid-auto-columns: 1fr;
  gap: 2px; padding: 4px; border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-interactive-bg-hover); }
.msm-tabs-indicator { position: absolute; top: 4px; left: 4px;
  width: calc((100% - 8px - 2px * (var(--msm-segment-count) - 1)) / var(--msm-segment-count));
  height: calc(100% - 8px); border: 0; border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-1); box-shadow: var(--dsw-elevation-soft);
  transform: translate(calc(var(--msm-segment-index) * (100% + 2px))); pointer-events: none; }
.msm-tab { box-sizing: border-box; position: relative; z-index: 1; height: 28px; padding: 0 16px;
  border: 0; border-radius: var(--dsw-radius-sm); background: transparent;
  color: var(--dsw-alias-label-secondary); font: inherit; font-size: 13px; line-height: 20px;
  font-weight: 500; white-space: nowrap; cursor: pointer; }
.msm-tab:hover:not(:disabled) { color: var(--dsw-alias-label-primary); }
.msm-tab[data-active="true"] { color: var(--dsw-alias-label-primary); }
.msm-tab:disabled { cursor: default; opacity: .4; }
.msm-tab:focus-visible { outline: var(--dsw-focus-ring-width) solid
  var(--dsw-focus-ring-color, var(--dsw-alias-brand-primary)); outline-offset: -2px; }
.msm-body { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 16px;
  padding-right: 4px; }
.msm-group { display: flex; flex-direction: column; gap: 8px; }
.msm-group-head { display: flex; align-items: baseline; gap: 8px; padding: 0 2px; }
.msm-group-title { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary);
  text-transform: uppercase; letter-spacing: .04em; }
.msm-group-count { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.msm-row { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-radius: 9px;
  border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.msm-row:hover { background: var(--dsw-alias-bg-layer-2); }
.msm-row { cursor: pointer; }
.msm-row:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: -2px; }
.msm-row[data-active="true"] { background: var(--dsw-alias-interactive-bg-hover); box-shadow: inset 2px 0 0 var(--dsw-alias-state-business-primary); }
.msm-split { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(220px, 38%) 1fr; gap: 12px; }
.msm-split-list { min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 16px; padding-right: 4px; }
.msm-detail { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-layer-1); padding: 12px; overflow: hidden; }
.msm-detail-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.msm-detail-title { font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msm-detail-actions { display: flex; align-items: center; gap: 2px; flex: none; }
.msm-detail-meta { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.msm-kv-key { color: var(--dsw-alias-label-tertiary); flex: none; min-width: 74px; }
.msm-kv-val { color: var(--dsw-alias-label-secondary); word-break: break-all; }
.msm-detail-body { flex: 1; min-height: 0; margin: 0; overflow: auto; padding: 10px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-family: var(--dsw-font-markdown-code-font-family); font-size: 12px; line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
.msm-row-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.msm-row-name { font-weight: 550; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.msm-row-desc { font-size: 12px; color: var(--dsw-alias-label-secondary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msm-row-path { font-size: 11px; color: var(--dsw-alias-label-tertiary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
.msm-more { width: 26px; height: 26px; border-radius: 6px; border: 0; background: transparent;
  color: var(--dsw-alias-label-secondary); cursor: pointer; font-size: 16px; line-height: 1; }
.msm-more:hover { background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
.msm-menu { position: fixed; z-index: 60; min-width: 132px; padding: 4px; border-radius: 9px;
  background: var(--dsw-alias-bg-mask-1); border: 1px solid var(--dsw-alias-border-l2);
  box-shadow: 0 8px 24px rgba(0,0,0,.22); display: flex; flex-direction: column; }
.msm-menu button { display: flex; align-items: center; gap: 7px; height: 28px; padding: 0 9px;
  border: 0; border-radius: 6px; background: transparent; color: inherit; font: inherit;
  cursor: pointer; text-align: left; }
.msm-menu button:hover { background: var(--dsw-alias-bg-layer-2); }
.msm-menu button[data-danger="true"] { color: var(--dsw-alias-state-error-primary); }
.msm-group { display: flex; flex-direction: column; gap: 8px; }
.msm-group + .msm-group { margin-top: 20px; }
.msm-group-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.msm-group-title { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.msm-group-hint { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.msm-tag[data-kind="global"] { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); border: 1px solid var(--dsw-alias-border-l1); }

.msm-tile-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(248px, 1fr)); gap: 10px; }
.msm-tile { display: flex; flex-direction: column; gap: 7px; padding: 12px; border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1);
  cursor: pointer; text-align: left; color: inherit; font: inherit; }
.msm-tile:hover { background: var(--dsw-alias-bg-layer-2); }
.msm-tile:focus-visible { outline: var(--dsw-focus-ring-width) solid
  var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: -2px; }
.msm-tile[data-state="disabled"] { opacity: .62; }
.msm-tile-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.msm-tile-name { font-weight: 600; display: flex; align-items: center; gap: 6px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msm-tile-target { font-size: 11px; color: var(--dsw-alias-label-tertiary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msm-tile-foot { display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
  font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.msm-tile-retry { margin-left: auto; height: 22px; padding: 0 9px; border-radius: 6px;
  font: inherit; font-size: 11px; font-weight: 600; cursor: pointer;
  color: var(--dsw-alias-state-error-primary);
  background: var(--dsw-alias-bg-base);
  border: 1px solid var(--dsw-alias-state-error-primary); }
.msm-tile-retry:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.msm-tile-retry:disabled { cursor: default; opacity: .5; }
.msm-tag { display: inline-flex; align-items: center; height: 17px; padding: 0 6px;
  border-radius: 5px; font-size: 10px; font-weight: 600; letter-spacing: .02em;
  border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); }
.msm-tag[data-kind="project"] { color: var(--dsw-alias-brand-primary);
  border-color: var(--dsw-alias-brand-primary); }
.msm-status { display: inline-flex; align-items: center; gap: 5px; height: 19px; padding: 0 7px;
  border-radius: 999px; font-size: 11px; white-space: nowrap;
  background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); }
.msm-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
.msm-status[data-state="connected"] { color: var(--dsw-alias-state-success-primary); }
.msm-status[data-state="connected"] .msm-dot { background: var(--dsw-alias-state-success-primary); }
.msm-status[data-state="failed"] { color: var(--dsw-alias-state-error-primary); }
.msm-status[data-state="failed"] .msm-dot { background: var(--dsw-alias-state-error-primary); }
.msm-status[data-state="disabled"] { color: var(--dsw-alias-label-tertiary); }
.msm-status[data-state="disabled"] .msm-dot { background: var(--dsw-alias-state-idle-primary); }
.msm-status[data-state="warming"] { color: var(--dsw-alias-state-warn-primary); }
.msm-status[data-state="warming"] .msm-dot { background: var(--dsw-alias-state-warn-primary); animation: msm-pulse 1.2s ease-in-out infinite; }
.msm-tile[data-state="warming"] { opacity: .8; }
@keyframes msm-pulse { 0%, 100% { opacity: 1 } 50% { opacity: .3 } }
.msm-form { display: flex; flex-direction: column; gap: 14px; }
.msm-field { display: grid; grid-template-columns: 168px 1fr; gap: 12px; align-items: start; }
.msm-label { padding-top: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.msm-input, .msm-select, .msm-textarea { width: 100%; box-sizing: border-box; border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary); font: inherit; padding: 7px 10px; outline: 0; }
.msm-textarea { min-height: 68px; resize: vertical; font-family:
  ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.5; }
.msm-input:focus, .msm-select:focus, .msm-textarea:focus {
  border-color: var(--dsw-alias-brand-primary); }
.msm-check { display: inline-flex; align-items: center; gap: 7px; padding-top: 5px; cursor: pointer; }
.msm-note { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.msm-actions { display: flex; gap: 8px; flex-wrap: wrap; padding-top: 2px; }
.msm-stack { display: flex; flex-direction: column; gap: 8px; }
.msm-disclosure { display: inline-flex; align-items: center; gap: 6px; align-self: flex-start;
  padding: 4px 0; border: 0; background: transparent; cursor: pointer; font: inherit;
  font-size: 12px; color: var(--dsw-alias-label-secondary); }
.msm-disclosure:hover { color: var(--dsw-alias-label-primary); }
.msm-chevron { display: inline-block; width: 10px; font-size: 10px; line-height: 1;
  color: var(--dsw-alias-label-tertiary); }
.msm-empty { padding: 34px 12px; text-align: center; font-size: 12px;
  color: var(--dsw-alias-label-tertiary); border: 1px dashed var(--dsw-alias-border-l1);
  border-radius: 10px; }
.msm-banner { padding: 8px 11px; border-radius: 8px; font-size: 12px;
  border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.msm-banner[data-kind="info"] {
  background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
}
.msm-banner-sub { margin-top: 4px; color: var(--dsw-alias-label-primary); }

.msm-banner[data-kind="error"] { color: var(--dsw-alias-state-error-primary);
  border-color: var(--dsw-alias-state-error-primary); }
.msm-banner[data-kind="ok"] { color: var(--dsw-alias-state-success-primary);
  border-color: var(--dsw-alias-state-success-primary); }
.msm-overlay { position: fixed; inset: 0; z-index: 70; display: flex; align-items: center;
  justify-content: center; background: rgba(0,0,0,.36); }
.msm-dialog { width: min(420px, calc(100vw - 48px)); padding: 18px; border-radius: 12px;
  background: var(--dsw-alias-bg-mask-1); border: 1px solid var(--dsw-alias-border-l2);
  box-shadow: 0 18px 48px rgba(0,0,0,.32); display: flex; flex-direction: column; gap: 12px; }
.msm-dialog-title { font-size: 15px; font-weight: 600; }
.msm-crumb { display: flex; align-items: center; gap: 8px; }
.msm-kv { display: flex; gap: 6px; flex-wrap: wrap; font-size: 11px;
  color: var(--dsw-alias-label-tertiary); }
`

    function useStyles() {
      useEffect(() => {
        const el = document.createElement('style')
        el.setAttribute('data-plugin', SECTION_ID)
        el.textContent = CSS
        document.head.appendChild(el)
        return () => {
          el.remove()
        }
      }, [])
    }

    function fmt(template, params) {
      return String(template).replace(/\{(\w+)\}/g, (whole, key) =>
        params && params[key] !== undefined ? String(params[key]) : whole,
      )
    }

    /**
     * Resolve the API prefix against the page base so the plugin also works when
     * the Web build is served from a sub-path (self-hosted deployments), not only
     * from the root of 127.0.0.1 or the desktop `dsh-app://app/` origin.
     */
    function resolveApiUrl(relative) {
      const doc = globalThis.document
      if (!doc || typeof doc.baseURI !== 'string' || doc.baseURI === '') return API + relative
      try {
        const base = new URL(doc.baseURI)
        const lastSlash = base.pathname.lastIndexOf('/')
        const lastSegment = base.pathname.slice(lastSlash + 1)
        if (/\.(html?|php|aspx?|jsp)$/i.test(lastSegment)) base.pathname = base.pathname.slice(0, lastSlash + 1)
        else if (!base.pathname.endsWith('/')) base.pathname += '/'
        return new URL((API + relative).slice(1), base.href).href
      } catch {
        return API + relative
      }
    }

    /**
   * The settings page is global, so the browser has to name the project whose
   * .dsh/.agents skill roots should be scanned. `document.baseURI` is not a
   * project path, so fall back to the workspace the shell is currently showing.
   */
  function activeCwd() {
    try {
      const shell = globalThis.__DSH_ACTIVE_CWD__
      if (typeof shell === 'string' && shell) return shell
    } catch {
      /* ignore */
    }
    return ''
  }

  async function api(path, options) {
      const response = await fetch(resolveApiUrl(path), {
        credentials: 'same-origin',
        ...options,
        headers: {
          'content-type': 'application/json',
          ...(options && options.headers ? options.headers : {}),
        },
      })
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = { ok: false, error: `HTTP ${response.status}` }
      }
      if (!response.ok || payload.ok === false) {
        throw new Error(payload.error || `HTTP ${response.status}`)
      }
      return payload
    }

    /* -------------------------------------------------------------- primitives */

    /**
     * Replica of the shipped SegmentedControl: a sliding indicator behind
     * role="tab" buttons, driven by two CSS variables.
     */
    function Segmented(props) {
      const { id, value, options, onChange, label } = props
      const index = Math.max(0, options.findIndex((option) => option.value === value))
      const style = {
        '--msm-segment-count': String(options.length),
        '--msm-segment-index': String(index),
      }
      return h('div', {
        role: 'tablist',
        'aria-label': label,
        className: 'msm-tabs',
        style,
      },
      h('span', { key: 'indicator', 'aria-hidden': 'true', className: 'msm-tabs-indicator' }),
      options.map((option) => h('button', {
        key: option.value,
        id: id ? id + '-' + option.value : undefined,
        type: 'button',
        role: 'tab',
        'aria-selected': String(option.value === value),
        tabIndex: option.value === value ? 0 : -1,
        className: 'msm-tab',
        'data-active': String(option.value === value),
        onClick: () => {
          if (option.value !== value) onChange(option.value)
        },
      }, option.label)))
    }

    function Button(props) {
      const { variant, size, ...rest } = props
      return h('button', {
        ...rest,
        className: 'msm-btn',
        'data-variant': variant,
        'data-size': size,
        type: 'button',
      }, props.children)
    }

    function StatusBadge(props) {
      const state = props.state || 'unknown'
      const t = props.t
      const map = {
        connected: 'mcp.connected',
        warming: 'mcp.connecting',
        failed: 'mcp.failed',
        disabled: 'mcp.disabled',
        unknown: 'mcp.unknown',
      }
      const label = map[state] ? t(map[state]) : state
      const hint = props.error || (props.rawState ? props.rawState : '')
      return h('span', { className: 'msm-status', 'data-state': state, title: hint },
        h('span', { className: 'msm-dot' }), label)
    }

    function Field(props) {
      return h('div', { className: 'msm-field' },
        h('label', { className: 'msm-label' }, props.label),
        h('div', null, props.children))
    }

    function Dialog(props) {
      const { title, hint, children, onCancel } = props
      useEffect(() => {
        const onKey = (event) => {
          if (event.key === 'Escape') onCancel()
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [onCancel])
      return h('div', {
        className: 'msm-overlay',
        onMouseDown: (event) => {
          if (event.target === event.currentTarget) onCancel()
        },
      }, h('div', { className: 'msm-dialog' },
        h('div', { className: 'msm-dialog-title' }, title),
        hint ? h('div', { className: 'msm-note' }, hint) : null,
        children))
    }

    /* ---------------------------------------------------------------- skills UI */

    function SkillDetail(props) {
      const { detail, loading, error, t, onClose, onMenu } = props
      if (loading) {
        return h('div', { className: 'msm-detail' },
          h('div', { className: 'msm-detail-head' },
            h('span', { className: 'msm-detail-title' }, t('detail.loading')),
            h('button', { type: 'button', className: 'msm-more', onClick: onClose }, '×')),
          h('div', { className: 'msm-empty' }, t('detail.loading')))
      }
      if (error) {
        return h('div', { className: 'msm-detail' },
          h('div', { className: 'msm-detail-head' },
            h('span', { className: 'msm-detail-title' }, t('detail.title')),
            h('button', { type: 'button', className: 'msm-more', onClick: onClose }, '×')),
          h('div', { className: 'msm-banner', 'data-kind': 'error' }, error))
      }
      if (!detail) return null
      const fm = detail.frontmatter || {}
      const metaRows = [
        ['name', fm.name || ''],
        ['description', fm.description || ''],
        ['when-to-use', fm['when-to-use'] || fm.whenToUse || ''],
        ['license', fm.license || ''],
        ['allowed-tools', fm['allowed-tools'] || ''],
      ].filter(([, value]) => value)
      const body = String(detail.body || '')
      const preview = body.length > 24000 ? body.slice(0, 24000) + '\n\n...' : body
      return h('div', { className: 'msm-detail' },
        h('div', { className: 'msm-detail-head' },
          h('span', { className: 'msm-detail-title', title: detail.path }, fm.name || t('detail.title')),
          h('div', { className: 'msm-detail-actions' },
            h('button', {
              type: 'button',
              className: 'msm-more',
              title: t('action.rename'),
              onClick: (event) => onMenu(event, detail),
            }, '⋯'),
            h('button', { type: 'button', className: 'msm-more', onClick: onClose }, '×'))),
        h('div', { className: 'msm-detail-meta' },
          metaRows.map(([key, value]) => h('div', { key, className: 'msm-kv' },
            h('span', { className: 'msm-kv-key' }, key),
            h('span', { className: 'msm-kv-val' }, value))),
          h('div', { className: 'msm-kv' },
            h('span', { className: 'msm-kv-key' }, 'path'),
            h('span', { className: 'msm-kv-val', title: detail.path }, detail.path)),
          h('div', { className: 'msm-kv' },
            h('span', { className: 'msm-kv-key' }, 'size'),
            h('span', { className: 'msm-kv-val' }, detail.size + ' B')),
          detail.files && detail.files.length > 0
            ? h('div', { className: 'msm-kv' },
              h('span', { className: 'msm-kv-key' }, t('detail.files')),
              h('span', { className: 'msm-kv-val' }, detail.files.map((f) => f.name).join('  ')))
            : null),
        h('pre', { className: 'msm-detail-body' }, preview))
    }

    function SkillRow(props) {
      const { skill, t, onMenu, onOpen, active } = props
      return h('div', {
        className: 'msm-row',
        role: 'button',
        tabIndex: 0,
        'data-active': String(active === true),
        onClick: () => onOpen(skill),
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onOpen(skill)
          }
        },
        onContextMenu: (event) => {
          event.preventDefault()
          onMenu(event, skill)
        },
      },
      h('div', { className: 'msm-row-main' },
        h('div', { className: 'msm-row-name' }, skill.name),
        skill.description ? h('div', { className: 'msm-row-desc', title: skill.description }, skill.description) : null,
        h('div', { className: 'msm-row-path', title: skill.path }, skill.path)),
      h('button', {
        className: 'msm-more',
        type: 'button',
        title: t('action.rename'),
        onClick: (event) => {
          event.stopPropagation()
          onMenu(event, skill)
        },
      }, '\u22EF'))
    }

    function SkillsPane(props) {
      const { state, t, reload } = props
      const [query, setQuery] = useState('')
      const [scope, setScope] = useState('all')
      const [menu, setMenu] = useState(null)
      const [dialog, setDialog] = useState(null)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)
      const [detail, setDetail] = useState(null)
      const [detailLoading, setDetailLoading] = useState(false)
      const [detailError, setDetailError] = useState('')

      const openSkill = useCallback(async (skill) => {
        setDetail(null)
        setDetailError('')
        setDetailLoading(true)
        try {
          const query = `?path=${encodeURIComponent(skill.path)}&cwd=${encodeURIComponent(state.cwd || '')}`
          const data = await api('/skills/detail' + query)
          setDetail(data)
        } catch (err) {
          setDetailError(String(err && err.message ? err.message : err))
        } finally {
          setDetailLoading(false)
        }
      }, [state.cwd])

      useEffect(() => {
        if (!menu) return undefined
        const close = () => setMenu(null)
        document.addEventListener('mousedown', close)
        window.addEventListener('blur', close)
        return () => {
          document.removeEventListener('mousedown', close)
          window.removeEventListener('blur', close)
        }
      }, [menu])

      const skills = state.skills || []
      const filtered = useMemo(() => {
        const q = query.trim().toLowerCase()
        return skills.filter((skill) => {
          if (scope !== 'all' && skill.scope !== scope) return false
          if (!q) return true
          return `${skill.name} ${skill.description} ${skill.path}`.toLowerCase().includes(q)
        })
      }, [skills, query, scope])

      const groups = useMemo(() => ([
        ['project', t('group.project'), filtered.filter((s) => s.scope === 'project')],
        ['global', t('group.global'), filtered.filter((s) => s.scope === 'global')],
        ['other', t('group.other'), filtered.filter((s) => s.scope !== 'project' && s.scope !== 'global')],
      ].filter(([, , items]) => items.length > 0)), [filtered, t])

      const run = useCallback(async (fn) => {
        setBusy(true)
        setError('')
        try {
          await fn()
          await reload()
        } catch (err) {
          setError(String(err && err.message ? err.message : err))
        } finally {
          setBusy(false)
        }
      }, [reload])

      const submitRename = (skill, value, copy) => {
        const name = value.trim()
        if (!name) return
        setDialog(null)
        run(() => api(copy ? '/skills/duplicate' : '/skills/rename', {
          method: 'POST',
          body: JSON.stringify({ path: skill.path, name, cwd: state.cwd }),
        }))
      }


      return h(React.Fragment, null,
        error ? h('div', { className: 'msm-banner', 'data-kind': 'error' }, error) : null,
        h('div', { className: 'msm-toolbar' },
          h('div', { className: 'msm-search' },
            h('span', { style: { opacity: 0.55 } }, '\u2315'),
            h('input', {
              value: query,
              placeholder: t('search.skills'),
              onChange: (event) => setQuery(event.target.value),
            })),
          h(Segmented, {
            id: 'msm-skill-scope',
            label: t('search.skills'),
            value: scope,
            onChange: setScope,
            options: ['all', 'project', 'global'].map((key) => ({ value: key, label: t(`scope.${key}`) })),
          }),
          h('span', { className: 'msm-note' }, fmt(t('count'), { n: filtered.length }))),
        h('div', { className: detail || detailLoading || detailError ? 'msm-split' : 'msm-body' },
          detail || detailLoading || detailError
            ? h(SkillDetail, {
              detail,
              loading: detailLoading,
              error: detailError,
              t,
              onClose: () => {
                setDetail(null)
                setDetailError('')
                setDetailLoading(false)
              },
              onMenu: (event, target) => {
                setMenu({ skill: { path: detail.path, name: detail.frontmatter?.name || detail.dir }, x: event.clientX, y: event.clientY })
              },
            })
            : null,
          h('div', { className: detail || detailLoading || detailError ? 'msm-split-list' : null },
            skills.length === 0
            ? h('div', { className: 'msm-empty' }, t('empty.skills'))
            : groups.length === 0
              ? h('div', { className: 'msm-empty' }, t('empty.skills'))
              : groups.map(([key, title, items]) => h('div', { key, className: 'msm-group' },
                h('div', { className: 'msm-group-head' },
                  h('span', { className: 'msm-group-title' }, title),
                  h('span', { className: 'msm-group-count' }, items.length)),
                items.map((skill) => h(SkillRow, {
                  key: `${skill.source}:${skill.name}:${skill.path}`,
                  skill,
                  t,
                  active: detail != null && detail.path === skill.path,
                  onOpen: openSkill,
                  onMenu: (event, target) => {
                    const rect = event.currentTarget.getBoundingClientRect
                      ? event.currentTarget.getBoundingClientRect()
                      : { left: event.clientX, bottom: event.clientY + 4 }
                    setMenu({ skill: target, x: Math.min(event.clientX || rect.left, window.innerWidth - 160), y: Math.min(event.clientY || rect.bottom, window.innerHeight - 130) })
                  },
                })))))),
        menu ? h('div', {
          className: 'msm-menu',
          style: { left: `${menu.x}px`, top: `${menu.y}px` },
          onMouseDown: (event) => event.stopPropagation(),
        },
        h('button', {
          type: 'button',
          onClick: () => {
            setDialog({ kind: 'rename', skill: menu.skill, value: menu.skill.name })
            setMenu(null)
          },
        }, t('action.rename')),
        h('button', {
          type: 'button',
          onClick: () => {
            setDialog({ kind: 'duplicate', skill: menu.skill, value: `${menu.skill.name}-copy` })
            setMenu(null)
          },
        }, t('action.duplicate')),
        h('button', {
          type: 'button',
          'data-danger': 'true',
          onClick: () => {
            setDialog({ kind: 'delete', skill: menu.skill, value: menu.skill.name })
            setMenu(null)
          },
        }, t('action.delete'))) : null,
        dialog && dialog.kind === 'delete'
          ? h(Dialog, {
            title: t('dlg.delete.title'),
            hint: t('dlg.delete.hint'),
            onCancel: () => setDialog(null),
          },
          h('div', { className: 'msm-note' }, dialog.skill.path),
          h('div', { className: 'msm-actions' },
            h(Button, {
              variant: 'danger',
              disabled: busy,
              onClick: () => {
                const skill = dialog.skill
                setDialog(null)
                run(() => api('/skills/delete', {
                  method: 'POST',
                  body: JSON.stringify({ path: skill.path, cwd: state.cwd }),
                }))
              },
            }, t('action.delete')),
            h(Button, { onClick: () => setDialog(null) }, t('action.cancel'))))
          : null,
        dialog && (dialog.kind === 'rename' || dialog.kind === 'duplicate')
          ? h(Dialog, {
            title: t(`dlg.${dialog.kind}.title`),
            hint: t(`dlg.${dialog.kind}.hint`),
            onCancel: () => setDialog(null),
          },
          h('input', {
            className: 'msm-input',
            autoFocus: true,
            value: dialog.value,
            onChange: (event) => setDialog({ ...dialog, value: event.target.value }),
            onKeyDown: (event) => {
              if (event.key === 'Enter') submitRename(dialog.skill, dialog.value, dialog.kind === 'duplicate')
            },
          }),
          h('div', { className: 'msm-actions' },
            h(Button, {
              variant: 'primary',
              disabled: busy,
              onClick: () => submitRename(dialog.skill, dialog.value, dialog.kind === 'duplicate'),
            }, dialog.kind === 'duplicate' ? t('action.duplicate') : t('action.save')),
            h(Button, { onClick: () => setDialog(null) }, t('action.cancel'))))
          : null)
    }

    /* ------------------------------------------------------------------ mcp UI */

    function splitLines(value) {
      return String(value || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
    }

    function parseEnv(text) {
      const out = {}
      for (const line of splitLines(text)) {
        const index = line.indexOf('=')
        if (index <= 0) continue
        out[line.slice(0, index).trim()] = line.slice(index + 1).trim()
      }
      return out
    }

    function parseHeaders(text) {
      const out = {}
      for (const line of splitLines(text)) {
        const index = line.indexOf(':')
        if (index <= 0) continue
        out[line.slice(0, index).trim()] = line.slice(index + 1).trim()
      }
      return out
    }

    function envToText(env) {
      return Object.entries(env || {}).map(([key, value]) => `${key}=${value}`).join('\n')
    }

    function headersToText(headers) {
      return Object.entries(headers || {}).map(([key, value]) => `${key}: ${value}`).join('\n')
    }

    function McpTile(props) {
      const { server, t, onOpen, onRetry, retrying } = props
      const target = server.transport === 'stdio'
        ? [server.command, ...(server.args || [])].filter(Boolean).join(' ')
        : server.url
      const status = server.status || {}
      const failed = status.state === 'failed' && !server.inherited
      const enter = (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen(server)
        }
      }
      return h('div', {
        className: 'msm-tile',
        role: 'button',
        tabIndex: 0,
        'data-state': status.state || 'unknown',
        onClick: () => onOpen(server),
        onKeyDown: enter,
      },
      h('div', { className: 'msm-tile-top' },
        h('span', { className: 'msm-tile-name' },
          server.name,
          server.scope === 'project'
            ? h('span', { className: 'msm-tag', 'data-kind': 'project' }, t(server.inherited ? 'tag.inherited' : 'tag.project'))
            : h('span', { className: 'msm-tag', 'data-kind': 'global' }, t('tag.globalShort'))),
        h(StatusBadge, { state: status.state, error: status.error, rawState: status.rawState, t })),
      h('div', { className: 'msm-tile-target', title: target }, target || '\u2014'),
      h('div', { className: 'msm-tile-foot' },
        server.transport === 'stdio' ? t('local.server') : t('remote.server'),
        status.tools !== undefined && status.state === 'connected'
          ? ' \u00B7 ' + fmt(t('hint.tools'), { n: status.tools })
          : '',
        server.scope === 'project' && server.projectName ? ' \u00B7 ' + server.projectName : '',
        failed
          ? h('button', {
            type: 'button',
            className: 'msm-tile-retry',
            disabled: retrying === true,
            onClick: (event) => {
              event.preventDefault()
              event.stopPropagation()
              onRetry(server)
            },
          }, retrying === true ? t('action.retrying') : t('action.retry'))
          : null))
    }

    function McpEditor(props) {
      const { draft, setDraft, state, t, onSave, onDelete, onRestart, onBack, busy, defaultProjectRoot } = props
      const isNew = draft.isNew === true
      const inherited = draft.inherited === true
      const readOnly = draft.editable === false
      const projectMode = draft.scope === 'project'
      const currentRoot = draft.projectRoot || defaultProjectRoot || (state.projects && state.projects[0] && state.projects[0].root) || state.cwd || ''
      const [projectRoot, setProjectRoot] = useState(currentRoot)
      const [advanced, setAdvanced] = useState(false)

      const update = (patch) => setDraft({ ...draft, ...patch })
      const target = projectMode ? projectRoot : undefined
      const transport = draft.transport || 'stdio'

      const nameField = h(Field, { label: t('field.name') },
        h('input', {
          className: 'msm-input',
          value: draft.name || '',
          placeholder: 'my-server',
          readOnly: inherited,
          onChange: (event) => update({ name: event.target.value }),
        }))

      // 改归属由 Host 按来源和目标作用域执行迁移。
      const nextScope = projectMode ? 'project' : 'global'
      const moved = !isNew && Boolean(draft.scopeOriginal)
        && (draft.scopeOriginal !== nextScope
          || (nextScope === 'project'
            && Boolean(draft.projectRootOriginal)
            && draft.projectRootOriginal !== projectRoot))
      const scopeField = inherited
        ? h(Field, { label: t('field.scope') }, draft.projectName || projectRoot,
          h('div', { className: 'msm-note' }, t('hint.inherited')))
        : h(Field, { label: t('field.scope') },
        h('div', { className: 'msm-stack' },
          h(Segmented, {
            id: 'msm-draft-scope',
            label: t('field.scope'),
            value: projectMode ? 'project' : 'global',
            onChange: (value) => update({ scope: value }),
            options: [
              { value: 'global', label: t('tag.global') },
              { value: 'project', label: t('tag.project') },
            ],
          }),
          projectMode
            ? h('select', {
              className: 'msm-select',
              value: projectRoot,
              onChange: (event) => {
                setProjectRoot(event.target.value)
                update({ projectRoot: event.target.value })
              },
            },
            (state.projects || []).map((project) =>
              h('option', { key: project.id, value: project.root }, `${project.name} — ${project.root}`)))
            : null,
          moved
            ? h('div', { className: 'msm-note' }, t('hint.scopeSwitch'))
            : null))

      const transportField = h(Field, { label: t('field.transport') },
        h('select', {
          className: 'msm-select',
          value: transport,
          onChange: (event) => update({ transport: event.target.value }),
        },
        h('option', { value: 'stdio' }, 'stdio'),
        h('option', { value: 'streamable-http' }, 'streamable-http')))

      const stdioFields = h(React.Fragment, null,
        h(Field, { label: t('field.command') },
          h('input', {
            className: 'msm-input',
            value: draft.command || '',
            placeholder: 'npx',
            onChange: (event) => update({ command: event.target.value }),
          })),
        h(Field, { label: t('field.args') },
          h('textarea', {
            className: 'msm-textarea',
            value: (draft.args || []).join('\n'),
            placeholder: '-y\n@modelcontextprotocol/server-postgres',
            onChange: (event) => update({ args: splitLines(event.target.value) }),
          })),
        h(Field, { label: t('field.env') },
          h('textarea', {
            className: 'msm-textarea',
            value: draft.envText !== undefined ? draft.envText : envToText(draft.env),
            placeholder: 'API_KEY=...',
            onChange: (event) => update({ envText: event.target.value, env: parseEnv(event.target.value) }),
          })),
        h(Field, { label: t('field.cwd') },
          h('input', {
            className: 'msm-input',
            value: draft.cwd || '',
            onChange: (event) => update({ cwd: event.target.value }),
          })))

      const httpFields = h(React.Fragment, null,
        h(Field, { label: t('field.url') },
          h('input', {
            className: 'msm-input',
            value: draft.url || '',
            placeholder: 'https://mcp.example.com/mcp',
            onChange: (event) => update({ url: event.target.value }),
          })),
        h(Field, { label: t('field.headers') },
          h('textarea', {
            className: 'msm-textarea',
            value: draft.headersText !== undefined ? draft.headersText : headersToText(draft.headers),
            placeholder: 'Authorization: Bearer ...',
            onChange: (event) => update({ headersText: event.target.value, headers: parseHeaders(event.target.value) }),
          })))

      const advancedFields = !advanced ? null : h('div', { className: 'msm-stack' },
        h(Field, { label: t('field.timeout.startup') },
          h('input', {
            className: 'msm-input',
            type: 'number',
            min: 1,
            value: draft.startupTimeoutMs === undefined ? 30000 : draft.startupTimeoutMs,
            onChange: (event) => update({ startupTimeoutMs: Number(event.target.value) || undefined }),
          })),
        h(Field, { label: t('field.timeout.tool') },
          h('input', {
            className: 'msm-input',
            type: 'number',
            min: 1,
            value: draft.toolCallTimeoutMs === undefined ? '' : draft.toolCallTimeoutMs,
            placeholder: t('field.timeout.inherit'),
            onChange: (event) => update({ toolCallTimeoutMs: Number(event.target.value) || undefined }),
          })))

      const enabledField = h(Field, { label: t('field.enabled') },
        h('label', { className: 'msm-check' },
          h('input', {
            type: 'checkbox',
            checked: draft.enabled !== false,
            onChange: (event) => update({ enabled: event.target.checked }),
          }),
          h('span', null, t('field.enabled'))))

      const collectEntry = () => {
        const entry = {
          name: (draft.name || '').trim(),
          transport,
          enabled: draft.enabled !== false,
        }
        if (transport === 'stdio') {
          entry.command = draft.command || ''
          entry.args = draft.args || []
          entry.env = draft.env || {}
          entry.cwd = draft.cwd || ''
        } else {
          entry.url = draft.url || ''
          entry.headers = draft.headers || {}
        }
        if (draft.startupTimeoutMs !== undefined) entry.startupTimeoutMs = draft.startupTimeoutMs
        if (draft.toolCallTimeoutMs !== undefined) entry.toolCallTimeoutMs = draft.toolCallTimeoutMs
        if (draft.closeTimeoutMs !== undefined) entry.closeTimeoutMs = draft.closeTimeoutMs
        if (draft.expandTemplates !== undefined) entry.expandTemplates = draft.expandTemplates
        // 界面暂不编辑的 0.3 新字段随草稿带走。
        if (draft.toolLoading !== undefined) entry.toolLoading = draft.toolLoading
        if (draft.reconnect !== undefined) entry.reconnect = draft.reconnect
        if (draft.oauth !== undefined) entry.oauth = draft.oauth
        if (draft.failOnStartupError !== undefined) entry.failOnStartupError = draft.failOnStartupError
        if (draft.maxInstructionBytes !== undefined) entry.maxInstructionBytes = draft.maxInstructionBytes
        if (draft.catalogDescriptionMaxLength !== undefined) entry.catalogDescriptionMaxLength = draft.catalogDescriptionMaxLength
        return entry
      }

      const saveButton = h(Button, {
        variant: 'primary',
        disabled: busy,
        onClick: () => onSave({
          originalName: draft.originalName,
          projectRoot: target,
          scope: projectMode ? 'project' : 'global',
          scopeOriginal: isNew ? undefined : draft.scopeOriginal,
          projectRootOriginal: isNew ? undefined : draft.projectRootOriginal,
          toggleOnly: readOnly,
          entry: collectEntry(),
        }),
      }, t('action.save'))

      const restartButton = isNew || inherited ? null : h(Button, {
        disabled: busy,
        onClick: () => onRestart({ name: draft.originalName || draft.name,
          scope: draft.scopeOriginal || draft.scope, projectRoot: draft.projectRootOriginal || target }),
      }, t('action.restart'))

      const deleteButton = isNew ? null : h(Button, {
        variant: 'danger',
        disabled: busy,
        onClick: () => onDelete({ originalName: draft.originalName,
          projectRoot: draft.projectRootOriginal, name: draft.originalName || draft.name }),
      }, t(inherited ? 'action.exclude' : 'action.delete'))

      const cancelButton = h(Button, { onClick: onBack }, t('action.cancel'))

      const advancedToggle = h('button', {
        type: 'button',
        className: 'msm-disclosure',
        'data-open': String(advanced),
        onClick: () => setAdvanced(!advanced),
      }, h('span', { className: 'msm-chevron' }, advanced ? '▾' : '▸'), t('field.advanced'))

      const scopeNote = projectMode
        ? h('div', { className: 'msm-note' }, t('hint.projectSaved'))
        : h('div', { className: 'msm-note' }, t('hint.restart'))

      const statusBadge = draft.status
        ? h(StatusBadge, { state: draft.status.state, error: draft.status.error, t })
        : null

      const crumbTitle = isNew ? t('action.create') : draft.name + (projectMode ? ` · ${t('tag.project')}` : '')

      return h('div', { className: 'msm-form' },
        h('div', { className: 'msm-crumb' },
          h(Button, { size: 'sm', onClick: onBack }, '← ' + t('action.back')),
          h('span', { className: 'msm-note' }, crumbTitle),
          statusBadge),
        props.error ? h('div', { className: 'msm-banner', 'data-kind': 'error' }, props.error) : null,
        nameField,
        scopeField,
        readOnly ? null : transportField,
        readOnly ? null : transport === 'stdio' ? stdioFields : httpFields,
        enabledField,
        readOnly ? null : advancedToggle,
        readOnly ? null : advancedFields,
        h('div', { className: 'msm-actions' }, saveButton, restartButton, deleteButton, cancelButton),
        scopeNote)
    }

    function McpPane(props) {
      const { state, t, reload, projectRoot } = props
      const [query, setQuery] = useState('')
      const [filter, setFilter] = useState('all')
      const [draft, setDraft] = useState(null)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [busy, setBusy] = useState(false)
      const [retrying, setRetrying] = useState('')

      const servers = state.mcp || []

      const activeProject = projectRoot
        ? (state.projects || []).find((p) => p.root === projectRoot)
        : null
      const filtered = useMemo(() => {
        const q = query.trim().toLowerCase()
        return servers.filter((server) => {
          if (projectRoot) {
            if (server.scope !== 'project' || server.projectRoot !== projectRoot) return false
            if (filter === 'inherited' && !server.inherited) return false
            if (filter === 'own' && server.inherited) return false
          } else if (server.scope !== 'global') return false
          if (!q) return true
          return [server.name, server.url, server.command, server.projectName].filter(Boolean)
            .join(' ').toLowerCase().includes(q)
        })
      }, [servers, query, filter, projectRoot])

      // DSH 的配置热重载是异步的：写入 patch 后要等 HMR 重建插件行，
      // MCP 真正连上还会再晚一点。这里在后台做一段阶梯刷新，让卡片自己追上
      // 状态，但不阻塞保存/重试按钮返回。
      const stepsRef = useRef([])
      useEffect(() => () => {
        for (const timer of stepsRef.current) clearTimeout(timer)
        stepsRef.current = []
      }, [])

      const settle = useCallback(() => {
        for (const timer of stepsRef.current) clearTimeout(timer)
        stepsRef.current = [900, 2200, 4500, 7000, 10000].map((delay) => setTimeout(() => {
          reload().catch(() => {})
        }, delay))
      }, [reload])

      const run = useCallback(async (fn, success) => {
        setBusy(true)
        setError('')
        setNotice('')
        try {
          const result = await fn()
          await reload()
          if (success) setNotice(success(result))
          settle()
          return true
        } catch (err) {
          setError(String(err && err.message ? err.message : err))
          await reload().catch(() => {})
        } finally {
          setBusy(false)
        }
      }, [reload, settle])

      // 切换项目时收起编辑器：草稿里还带着上一个项目的条目，
      // 留着会让人以为正在编辑的是新项目的东西。
      // 同时清掉排队的后台刷新，否则旧项目那批 setTimeout 还会触发 reload，
      // 把列表又刷回上一个项目的状态。
      useEffect(() => {
        setDraft(null)
        setFilter('all')
        setError('')
        setNotice('')
        for (const timer of stepsRef.current) clearTimeout(timer)
        stepsRef.current = []
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [projectRoot])

      const retryServer = useCallback(async (server) => {
        const key = server.scope === 'project' ? `${server.projectId || ''}:${server.name}` : `global:${server.name}`
        setRetrying(key)
        setError('')
        setNotice('')
        try {
          await api('/mcp/reconnect', {
            method: 'POST',
            body: JSON.stringify({
              name: server.name,
              scope: server.scope,
              projectRoot: server.projectRoot,
            }),
          })
          setNotice(t('hint.retrying'))
          await reload()
          settle()
        } catch (err) {
          setError(String(err && err.message ? err.message : err))
        } finally {
          setRetrying('')
        }
      }, [reload, settle, t])

      // 顶部选中的项目就是新建时的默认归属：选"用户技能/全部"时落到全局，
      // 选了项目就落到该项目，不再一律写 home 级 patch。
      const openNew = () => setDraft({
        isNew: true,
        scope: projectRoot ? 'project' : 'global',
        projectRoot: projectRoot || '',
        name: '',
        transport: 'stdio',
        command: '',
        args: [],
        env: {},
        cwd: '',
        url: '',
        headers: {},
        enabled: true,
      })

      const openExisting = (server) => setDraft({
        isNew: false,
        scope: server.scope,
        scopeOriginal: server.scope,
        projectRoot: server.projectRoot,
        projectRootOriginal: server.projectRoot,
        projectId: server.projectId,
        projectName: server.projectName,
        inherited: server.inherited,
        editable: server.editable,
        startupTimeoutMs: server.startupTimeoutMs,
        toolCallTimeoutMs: server.toolCallTimeoutMs,
        closeTimeoutMs: server.closeTimeoutMs,
        expandTemplates: server.expandTemplates,
        toolLoading: server.toolLoading,
        reconnect: server.reconnect,
        oauth: server.oauth,
        failOnStartupError: server.failOnStartupError,
        maxInstructionBytes: server.maxInstructionBytes,
        catalogDescriptionMaxLength: server.catalogDescriptionMaxLength,
        originalName: server.name,
        name: server.name,
        transport: server.transport,
        command: server.command,
        args: server.args,
        env: server.env,
        cwd: server.cwd,
        url: server.url,
        headers: server.headers,
        enabled: server.enabled !== false,
        status: server.status,
      })

      if (draft) {
        return h(McpEditor, {
          draft,
          setDraft,
          state,
          t,
          error,
          busy,
          defaultProjectRoot: projectRoot,
          onBack: () => setDraft(null),
          onSave: (payload) => run(async () => {
            const scope = payload.scope || (payload.projectRoot ? 'project' : 'global')
            if (draft.inherited && (scope !== 'project' || payload.projectRoot !== draft.projectRootOriginal)) {
              throw new Error(t('hint.inherited'))
            }
            if (payload.toggleOnly) return api('/project/toggle', {
              method: 'POST', body: JSON.stringify({ projectRoot: payload.projectRoot,
                name: payload.originalName, enabled: payload.entry.enabled }),
            })
            if (payload.scopeOriginal) {
              const target = scope === 'project' ? String(payload.projectRoot || '') : ''
              const origin = payload.scopeOriginal === 'project'
                ? String(payload.projectRootOriginal || '')
                : ''
              if (payload.scopeOriginal !== scope || origin !== target) {
                return api('/mcp/move', { method: 'POST', body: JSON.stringify(payload) })
              }
            }
            return scope === 'project'
              ? api('/project/save', { method: 'POST', body: JSON.stringify(payload) })
              : api('/mcp/save', { method: 'POST', body: JSON.stringify(payload) })
          },
          (result) => (result.restartRequired ? t('hint.restart') : null),
          ).then((ok) => { if (ok) setDraft(null) }),
          onDelete: (payload) => run(
            () => (payload.projectRoot
              ? api('/project/delete', { method: 'POST', body: JSON.stringify(payload) })
              : api('/mcp/delete', { method: 'POST', body: JSON.stringify({ name: payload.originalName || payload.name }) })),
            (result) => (result && result.disabledInstead ? t('hint.disabledInstead') : null),
          ).then((ok) => { if (ok) setDraft(null) }),
          onRestart: (target) => run(() => api('/mcp/reconnect', {
            method: 'POST',
            body: JSON.stringify(target),
          })),
        })
      }

      const groups = projectRoot ? [
        { key: 'own', title: t('group.own'), hint: t('hint.projectScope'), items: filtered.filter((server) => !server.inherited) },
        { key: 'inherited', title: t('group.inherited'), hint: t('hint.inherited'), items: filtered.filter((server) => server.inherited) },
      ] : [{ key: 'shared', title: t('group.shared'), hint: t('hint.globalScope'), items: filtered }]

      const isolationNote = activeProject
        ? h('div', { className: 'msm-banner', 'data-kind': 'info' },
          h('div', null, t('hint.isolation')),
          h('div', { className: 'msm-banner-sub' },
            activeProject.presetReady
              ? t('hint.presetPick', { name: activeProject.presetName || activeProject.name })
              : t(activeProject.presetRequired ? 'hint.presetUnavailable' : 'hint.presetIdle')))
        : null
      return h(React.Fragment, null,
        error ? h('div', { className: 'msm-banner', 'data-kind': 'error' }, error) : null,
        notice ? h('div', { className: 'msm-banner', 'data-kind': 'ok' }, notice) : null,
        h('div', { className: 'msm-toolbar' },
          h('div', { className: 'msm-search' },
            h('span', { style: { opacity: 0.55 } }, '\u2315'),
            h('input', {
              value: query,
              placeholder: t('search.mcp'),
              onChange: (event) => setQuery(event.target.value),
            })),
          projectRoot ? h(Segmented, {
            id: 'msm-mcp-scope',
            label: t('field.scope'),
            value: filter,
            onChange: setFilter,
            options: [{ value: 'all', label: t('scope.all') },
              { value: 'own', label: t('tag.project') }, { value: 'inherited', label: t('tag.inherited') }],
          }) : null,
          h(Button, { variant: 'primary', onClick: openNew }, `+ ${t('action.create')}`)),
        isolationNote,
        h(McpList, {
          groups,
          t,
          retrying,
          onOpen: openExisting,
          onRetry: retryServer,
        }))
    }

    /**
     * 分组渲染 MCP 卡片。
     *
     * 全局条目和项目条目可能同名（比如都叫 github），平铺在一起时用户
     * 分不清自己点的是哪一层，很容易在项目视图里误改了全局配置。
     * 这里按归属明确分组并标注，标题就直接说明影响范围。
     */
    function McpList(props) {
      const { groups, t, retrying, onOpen, onRetry } = props
      const total = groups.reduce((sum, group) => sum + group.items.length, 0)
      if (total === 0) return h('div', { className: 'msm-empty' }, t('empty.mcp'))
      return h('div', { className: 'msm-body' }, groups.map((group) => {
        if (group.items.length === 0) return null
        return h('section', { key: group.key, className: 'msm-group' },
          h('div', { className: 'msm-group-head' },
            h('span', { className: 'msm-group-title' }, group.title),
            h('span', { className: 'msm-group-hint' }, group.hint)),
          h('div', { className: 'msm-tile-grid' },
            group.items.map((server) => h(McpTile, {
              key: `${server.scope}:${server.projectId || ''}:${server.name}`,
              server,
              t,
              onOpen,
              onRetry,
              retrying: retrying === (server.scope === 'project'
                ? `${server.projectId || ''}:${server.name}`
                : `global:${server.name}`),
            }))))
      }))
    }

    /* ------------------------------------------------------------------ section */

    function ManagerSection(props) {
      const { t } = props
      useStyles()
      const [state, setState] = useState({ loading: true, skills: [], mcp: [], projects: [] })
      const [tab, setTab] = useState('skills')
      const [fatal, setFatal] = useState('')
      const [projectRoot, setProjectRoot] = useState(activeCwd)

      const reload = useCallback(async () => {
        try {
          const query = projectRoot ? '?cwd=' + encodeURIComponent(projectRoot) : ''
          const payload = await api('/state' + query, { method: 'GET' })
          setState({ loading: false, ...payload })
          setFatal('')
        } catch (err) {
          setFatal(String(err && err.message ? err.message : err))
          setState((prev) => ({ ...prev, loading: false }))
        }
      }, [projectRoot])

      useEffect(() => {
        reload()
      }, [reload])

      // MCP 的连接状态会自己变（预热、重连、进程重启），列表页要自己跟上，
      // 不必等用户点「刷新」。只轮询轻量的 /mcp/status，不重建技能目录；
      // 页面不可见时停表，切回来时立刻补一次。
      const mcpRef = useRef([])
      useEffect(() => {
        mcpRef.current = state.mcp || []
      }, [state.mcp])

      useEffect(() => {
        if (tab !== 'mcp') return undefined
        let cancelled = false
        let timer = 0
        let busy = false
        let failures = 0
        let flagged = false
        const query = projectRoot ? '?cwd=' + encodeURIComponent(projectRoot) : ''

        const poll = async () => {
          if (cancelled || busy || document.hidden) return
          busy = true
          try {
            const payload = await api('/mcp/status' + query, { method: 'GET' })
            if (cancelled) return
            failures = 0
            if (flagged) {
              flagged = false
              setFatal('')
            }
            setState((prev) => {
              if (prev.loading) return prev
              const mcp = payload.mcp || []
              const projects = payload.projects || prev.projects
              // 内容没变就不动 state，避免无谓重渲染打断弹层和输入。
              if (JSON.stringify(prev.mcp) === JSON.stringify(mcp)
                && JSON.stringify(prev.projects) === JSON.stringify(projects)) return prev
              return { ...prev, mcp, projects }
            })
          } catch (err) {
            // 偶发失败不弹横幅；连续失败才把真实原因亮出来。
            failures += 1
            if (!cancelled && failures >= 3) {
              flagged = true
              setFatal(String(err && err.message ? err.message : err))
            }
          } finally {
            busy = false
          }
        }

        const schedule = () => {
          if (cancelled) return
          clearTimeout(timer)
          // 有条目在「连接中」时加密轮询，否则放慢到 6 秒。
          const warming = mcpRef.current.some((server) => server.status && server.status.state === 'warming')
          timer = setTimeout(() => { poll().finally(schedule) }, warming ? 2000 : 6000)
        }

        const wake = () => {
          if (document.hidden) return
          clearTimeout(timer)
          poll().finally(schedule)
        }

        poll().finally(schedule)
        document.addEventListener('visibilitychange', wake)
        window.addEventListener('focus', wake)
        return () => {
          cancelled = true
          clearTimeout(timer)
          document.removeEventListener('visibilitychange', wake)
          window.removeEventListener('focus', wake)
        }
      }, [tab, projectRoot])

      return h('div', { className: 'msm-root' },
        h('div', { className: 'msm-head' },
          h('div', { className: 'msm-title' }, t('title')),
          h('div', { className: 'msm-subtitle' }, t('subtitle'))),
        fatal ? h('div', { className: 'msm-banner', 'data-kind': 'error' }, fatal) : null,
        h('div', { className: 'msm-toolbar' },
          h('label', { className: 'msm-project-picker' },
            h('span', { className: 'msm-project-label' }, t('field.project')),
            h('select', {
              className: 'msm-input msm-project-select',
              value: projectRoot || '',
              onChange: (event) => setProjectRoot(event.target.value),
            },
            h('option', { value: '' }, t('scope.global')),
            (state.projects || []).map((project) => h('option', {
              key: project.root,
              value: project.root,
            }, project.name || project.root)))),
          h(Segmented, {
            id: 'msm-main-tab',
            label: t('title'),
            value: tab,
            onChange: setTab,
            options: [
              { value: 'skills', label: t('tab.skills') },
              { value: 'mcp', label: t('tab.mcp') },
            ],
          }),
          h(Button, { size: 'sm', onClick: reload }, t('action.refresh'))),
        state.loading
          ? h('div', { className: 'msm-empty' }, '\u2026')
          : tab === 'skills'
            ? h(SkillsPane, { state, t, reload })
            : h(McpPane, { state, t, reload, projectRoot }))
    }

    /* --------------------------------------------------------------------- icon */

    function SectionIcon() {
      return h('svg', {
        width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none',
        xmlns: 'http://www.w3.org/2000/svg', 'aria-hidden': 'true',
      },
      h('rect', {
        x: 1.75, y: 1.75, width: 5.5, height: 5.5, rx: 1.4,
        stroke: 'currentColor', strokeWidth: 1.3,
      }),
      h('rect', {
        x: 8.75, y: 1.75, width: 5.5, height: 5.5, rx: 1.4,
        stroke: 'currentColor', strokeWidth: 1.3,
      }),
      h('rect', {
        x: 1.75, y: 8.75, width: 5.5, height: 5.5, rx: 1.4,
        stroke: 'currentColor', strokeWidth: 1.3,
      }),
      h('path', {
        d: 'M11.5 9.2v4.6M9.2 11.5h4.6',
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round',
      }))
    }

    /* -------------------------------------------------------------------- entry */

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const locale = ctx.get('locale')

        if (locale && typeof locale.register === 'function') {
          ctx.effect(() => locale.register(NS, DICT), 'mcp-skills-manager: dictionaries')
        }

        const translate = (key, params) => {
          if (!locale || typeof locale.bind !== 'function') return fmt(key, params)
          try {
            const bound = locale.bind(NS)
            const value = bound(key, params)
            return value === undefined || value === key ? fmt(key, params) : value
          } catch {
            return fmt(key, params)
          }
        }

        ctx.effect(() => {
          const dispose = ctx.slots.inject('settings.section', () => {
            const disposers = []
            const register = (options, component) => {
              try {
                const result = ctx.slots.register(options, component)
                if (typeof result === 'function') disposers.push(result)
              } catch {
                /* slot id already taken by an earlier run */
              }
            }
            register({ name: 'settings.section.icon', id: SECTION_ID, locale: NS }, SectionIcon)
            register({
              name: 'settings.section',
              id: SECTION_ID,
              order: 50,
              label: () => translate('nav.label'),
              locale: NS,
            }, (props) => h(ManagerSection, { ...props, t: translate }))
            return () => {
              for (const dispose of disposers) {
                try {
                  dispose()
                } catch {
                  /* ignore */
                }
              }
            }
          })
          return dispose
        }, 'mcp-skills-manager: settings section')
      },
    }
  },
})
