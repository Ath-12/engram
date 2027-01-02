# Engram Galaxy

**Use a new database or Neon project. Never use one already running Engram.**

Save and search cited memories from a local MCP client. Requires Node.js 22.17 or later and a dedicated PostgreSQL 17 database with pgvector 0.7.0 or newer available. Use a dedicated cluster or Neon project because setup creates cluster-wide roles and restricts public privileges.

```sh
npm install -g engram-galaxy@0.1.0
engram-galaxy setup
engram-galaxy
```

Run setup in a terminal. Paste the direct, non-pooled administrator URL into the hidden prompt. Use a database owner with permission to create roles, enable vector and manage grants. Remote connections require verified TLS. Localhost can use plain PostgreSQL. Choose an absolute local model cache path on any drive and an existing import directory containing only files you intend to share. The first embedding downloads a pinned model.

Setup stores the app connection and paths in `~/.engram-galaxy/config.json` with user-only access. Keep this file private. The administrator URL is discarded. To recover from interrupted setup, rerun setup. Typing `RESET engram_app` rotates the shared login password. Other applications using that login will need the new password.

Set your MCP client's command to `engram-galaxy` with no arguments. It uses stdio. Registry name: `io.github.Ath-12/engram-galaxy`.

- `search_memory` searches the whole library by default. Supply `main_brain` or `brain_id` to narrow results.
- `list_brains` and `get_brain` browse brains, their files and their notes.
- `add_memory` saves a note with its source.
- `prepare_source` and `submit_notes` support agent-authored import without an LLM key. The connected agent sees the source chunks.
- `ingest_source` uses a [configured LLM provider](https://github.com/Ath-12/engram/blob/main/packages/mcp/README.md). Supply provider settings through the server environment.

File import works on Windows and Linux. macOS file import is unsupported. Dream maintenance, the dashboard and the 3D map require the [full repository](https://github.com/Ath-12/engram).

## MCP client configuration

On Windows, launch the installed command shim through cmd.exe with the npm global bin directory on PATH.

```json
{
  "mcpServers": {
    "engram": {
      "command": "cmd.exe",
      "args": ["/d", "/c", "engram-galaxy.cmd"]
    }
  }
}
```

On Linux, run the executable directly.

```json
{ "mcpServers": { "engram": { "command": "engram-galaxy", "args": [] } } }
```
