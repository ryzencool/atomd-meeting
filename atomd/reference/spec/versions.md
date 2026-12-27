# Versions

`api` in manifest.json is the API's major version: 2. atomd refuses a plugin
written for another, except a package of data alone (themes, icon packs),
which calls nothing. Within it, set `minApi` to the highest level your plugin
relies on (`2.N`); `atomd plugin check` infers it from the host API names it
sees. Use `minAtomdVersion` when you also need a specific atomd app release.

| API level | Added |
|---|---|
| API 2.0 | the API as this spec has it. Names follow one rule: `atomd.<area>.<verb>` for calls, past tense for events, and a request event answered by a call of its own name with its `seq` (Names, above) |
| API 2.1 | each chat its own model: `atomd.agent.listModels` and `setModel` take `chat`; `before_agent_start`'s `message` may be `{content, display}`, kept in the chat; agents' updates `{type: "system"}`, `{type: "usage", kind}` and messages of `role: "custom"` |
| API 2.2 | `editor.scrollTo`: scrolls the open note without moving the cursor (a preview that follows the note, an outline that jumps without taking the cursor) |
| API 2.3 | `vault.batch`: creates and writes many files in one call, the vault refreshed once (importers, syncs) |
| API 2.4 | Live state (Components): `./atomd/live` in the SDK, a component's window read as it changes: `activeFile`, `selection`, `cursorBlock`, `scroll`, `typing`, `theme`, `locale` |
| API 2.5 | `vault.queryMarks`: the vault's highlights and underlines (notes' `==words==`, PDFs' marks) gathered from the index, a page at a time; a spec's `$query: "marks"` |
| API 2.6 | `contributes.webClip`: `sites[].patterns` (which links on its hosts), `sites[].rules` (a site as selectors, read without a script; `script` may then be left out); the clip runtime `atomdSites` version 2 (reasons, helpers). `menus.link` with `linkUrl`: what a plugin does with a web link; `=~` in conditions. `media.write` (MP4 and TS in); `path`, `action` and `failed` of `toast.show`, `path` of `statusBar.set`; `data.cancelDownload`, `data.download`'s `parts` and `progress` (event `data.progress`), several connections, going on after a cut, no 1 GB limit; `web.render` |
| API 2.7 | `vault.append`: text added at the end of a file; `view.popOut` takes `size`; `view.setHeader` takes `live` and an action's `tone: "danger"`, and is the bar of a window kept on top; keybindings in `context: "system"`, heard whichever app has the keyboard; a `both` recording tells the user from the others (`from`: `mic`, `system`) |
| API 2.8 | Speakers told apart by their voices: `voice.transcribe` takes `speakers`, a segment (a recording's too) may have `speaker`; `speakers` of `voice.listModels` |
