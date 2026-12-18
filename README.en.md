[简体中文](README.md) | [English](README.en.md)

# MCP & Skills Manager

Manage **MCP servers** and **Agent Skills** together in DeepSeek Harness (DSH) settings. Browse global and project skills, configure servers for individual projects, and inherit, disable, or exclude user-level servers as needed.

The plugin works in the DSH desktop app and self-hosted Web UI and follows the DSH light and dark themes.

The plugin is compatible with DSH ≥ 0.3.0 and has been verified on 0.3.0-rc.3.

## Features

| Feature                   | Description                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Skill management          | Browse and search project and global skills, inspect their details, and rename, copy, or delete them.              |
| MCP management            | Create, edit, enable, and disable servers, inspect connection status, and retry failed connections when supported. |
| Per-project configuration | Manage project-specific servers and overrides for inherited user servers.                                          |

## Manage skills

Open **Settings → MCP & Skills** and select the **Skills** tab:

- Browse project and global skills together; search by name, description, or source, and filter by **All**, **Project**, or **User**.
- Select a skill to inspect its frontmatter, body, and files in the same directory.
- Right-click a skill to rename, copy, or delete it. Deletion requires confirmation.
- Skill names must use kebab-case, such as `code-review`. Renaming also updates the `name` field in `SKILL.md`.

Operations are limited to managed skill directories. Copying does not overwrite an existing destination.

## Manage MCP servers

In the MCP panel, leave the project selector on its default to manage user-level servers; they are listed under **Global (shared by every project)**. Create or open a server to configure:

- **stdio**: command, arguments, environment variables, and working directory.
- **streamable-http**: server URL and request headers.
- Enabled state, startup timeout, and tool-call timeout.

Cards show connection status; failed connections that support independent reconnection can be retried. Server names use letters, digits, underscores, or hyphens, must be 1–32 characters long, and must be unique among user-level servers.

In DSH 0.3, user-level MCP servers are stored through the `mcp-manager` Settings namespace. The plugin preserves and writes back DSH connection fields not shown in the editor (for example `reconnect`, `oauth`, `toolLoading`, and `expandTemplates`) so editing does not lose existing configuration. Deleting a server inherited from the base configuration disables it instead of trying to remove the base-layer definition.

## Manage projects independently

Select a project in the MCP panel to see its **project-specific** servers alongside servers **inherited** from the user configuration:

1. Add a server specific to the selected project without adding it to other projects.
2. Disable an inherited server only for the selected project; re-enable it to restore inheritance.
3. Delete an inherited entry from the project to exclude it there, without deleting the user configuration or affecting other projects.
4. After saving project settings, select the `<project name> (MCP)` agent preset indicated on the page for the session. Existing sessions may need the preset reselected or a new session.

Project MCP cards derive connection status and tool count from tools visible in that project preset's scope. If the status cannot be read, the card shows **Status unavailable** and omits the count.

Projects without their own entries or overrides inherit user MCP servers directly, without starting duplicate connections. The project list updates after saving; when a user-level configuration change does not take effect, restart DSH.

## Usage and configuration locations

In the DSH plugin manager, choose **Add plugin → Git repository** and enter `https://github.com/OrangeNekoo/dsh-mcp_and_skills-manager`. For a local checkout, choose **Local directory** and select `packages/dsh-mcp-skills-manager`. Once loaded, open **Settings → MCP & Skills**.

| Data                                 | Location                                                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| User-level MCP (0.3)                 | DSH `mcp-manager` Settings namespace (the user layer is usually written by DSH to `~/.dsh/cordis.patch.yml`) |
| Legacy row-based MCP (compatibility) | `@deepseek-ai/dsh-mcp-client` rows in `~/.dsh/cordis.patch.yml`                                              |
| Project MCP overrides                | `~/.dsh/mcp-skills-manager/projects.json`                                                                      |
| Common global skill directories      | `~/.dsh/skills`, `~/.agents/skills`                                                                          |
| Project skill directories            | `<project>/.dsh/skills`, `<project>/.agents/skills`                                                          |

These are default locations; actual paths depend on DSH configuration and environment. `~` refers to `DSH_HOME` (default `~/.dsh`) and `DSH_AGENTS_HOME` (default `~/.agents`). New user-level MCP entries are written through `settings.mutate('mcp-manager', ...)`, leaving validation, layering, and persistence to DSH. Legacy home-patch rows are still edited at the line level to preserve other settings, comments, and `!!js` expressions. Project presets are generated from the bundled DSH 0.3 standard-preset snapshot and retain nested `!!js` expressions such as skill directories.

## Development and verification

The main implementation lives in `packages/dsh-mcp-skills-manager/`: `lib/index.js` provides Host routes and project preset management, `lib/client.js` provides the settings UI, `lib/patch-yaml.js` edits YAML lines, `lib/scope-guard.js` hides the tools of servers disabled or excluded for a project inside that project's preset, and `locale/` contains the Chinese and English UI strings.

Run the repository checks:

```bash
bash tools/verify-all.sh
```

On Windows, run it in Git Bash; the WSL `bash` needs Node installed first.

The checks cover the Git repository bundle manifest, syntax, locale parity, theme tokens, Host routes, client rendering, scoped dispatch, cross-project isolation, project inheritance, and DSH 0.3 rc.2 compatibility (`tools/upgrade-rc2-test.mjs`). The theme-token comparison requires `.ref/src/fe-index.css` and is skipped if that file is absent. Host tests use temporary configuration and do not modify the user's MCP configuration.

## Known limitations

- A session must use the corresponding project preset for project overrides to apply. An existing session may still use an older preset.
- Whether user-level changes take effect without restarting depends on the DSH runtime state.
- DSH 0.3's `mcp-client` no longer exposes a public per-preset connection-status API, so project MCP cards use the count of visible `mcp__<name>__*` tools in that scope as the connectivity signal. Servers that register no tools may show **Status unavailable**.
- DSH 0.3 MCP fields not shown in the editor are preserved as-is; changing them still requires DSH's own settings or direct configuration editing.

## License

This project is licensed under the [Apache License 2.0](LICENSE).
