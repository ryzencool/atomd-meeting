# Shared TypeScript types (2)

```ts
/** The events of each type that sends some, and the value each carries (`press` none). */
export interface UiEvents {
  Box: { press: null; };
  Button: { press: null; };
  IconButton: { press: null; };
  Input: { submit: string; change: string; blur: string; key: null; };
  DataTable: { change: unknown; rowPress: null; select: unknown; };
  Toggle: { change: boolean; };
  Checkbox: { change: boolean; };
  Select: { change: unknown; };
  Slider: { change: number; };
  Shape: { press: null; };
  Tabs: { change: unknown; };
  Collapsible: { change: boolean; };
  Dialog: { close: null; };
  Drawer: { close: null; };
  Carousel: { change: number; };
  Textarea: { change: string; blur: string; key: null; };
  Radio: { change: unknown; };
  Switch: { change: boolean; };
  Link: { press: null; };
  DropdownMenu: { select: unknown; };
  ToggleGroup: { change: unknown; };
  ButtonGroup: { change: unknown; };
  Pagination: { change: number; };
  Segmented: { change: unknown; };
  ColorPicker: { change: string; };
  DatePicker: { change: string; };
}
/** The named slots of each type that has some (its default slot is `children`). */
export interface UiSlots {
  Dialog: "footer";
  Drawer: "footer";
}
/** One element of a spec: its type, props, children (ids), and when it shows, repeats, what its events (and `show`, any element's: first shown) and watched state do, and its named slots. A `show` or `watch` runs only what reads: no `command`, no `open`, a plugin's method only when it says `harmless`. */
export type UiElement = { [T in keyof UiProps]: {
  type: T; props?: UiProps[T]; children?: string[];
  visible?: unknown; repeat?: { statePath: string | { $item: string }; key?: string };
  on?: Record<string, UiAction | UiAction[]>;
  watch?: Record<string, UiAction | UiAction[]>;
  slots?: T extends keyof UiSlots ? Partial<Record<UiSlots[T], string[]>> : never;
} }[keyof UiProps]
  | { type: `${string}/${string}`; props?: Record<string, unknown>; children?: string[]; visible?: unknown; repeat?: { statePath: string | { $item: string }; key?: string }; on?: Record<string, UiAction | UiAction[]>; watch?: Record<string, UiAction | UiAction[]>; slots?: Record<string, string[]> };
/** A UI spec (json-render's format): `root` names the element at the top. */
export type UiSpec = { spec?: 1; root: string; elements: Record<string, UiElement>; state?: Record<string, unknown> };
/** What a view shows (`atomd.view.render`): buttons in its bar, its spec, and an element of the spec pinned below (`footer`). */
export type ViewContent = { actions?: { id: string; icon: IconName; label?: string }[]; spec?: UiSpec; footer?: string; follow?: boolean };

/** Calls (`host.call(name, data)`), answered. */
export interface HostCalls {
  /** Reads the open note.
   * @since API 2.0
   */
  "atomd.editor.read": { data: void; result: OpenDocument | null };
  /** Shows its views.
   * @since API 2.0
   */
  "atomd.view.render": { data: { view?: string; leaf?: string; content: ViewContent | null }; result: null };
  /** Shows notices.
   * @since API 2.0
   */
  "atomd.toast.show": { data: { message: string; path?: string; action?: string; failed?: boolean }; result: boolean | null };
  /** Reads any file.
   * @since API 2.0
   */
  "atomd.vault.read": { data: { path: string; encoding?: "utf8" | "base64" }; result: FileContent };
  /** Creates files.
   * @since API 2.0
   */
  "atomd.vault.create": { data: { path: string } & FileBody; result: { path: string; size: number; hash: string } };
  /** Writes any file.
   * @since API 2.0
   */
  "atomd.vault.write": { data: { path: string; ifHash?: string } & FileBody; result: { path: string; size: number; hash: string } };
  /** Creates and writes many files.
   * @since API 2.3
   */
  "atomd.vault.batch": { data: { ops: VaultOp[] }; result: VaultOpResult[] };
  /** Edits any file.
   * @since API 2.0
   */
  "atomd.vault.edit": { data: { path: string; edits: Edit[]; ifHash?: string }; result: { path: string; size: number; hash: string } };
  /** Edits any file.
   * @since API 2.7
   */
  "atomd.vault.append": { data: { path: string; text: string; ifHash?: string }; result: { path: string; size: number; hash: string } };
  /** Renames files and folders.
   * @since API 2.0
   */
  "atomd.vault.rename": { data: { from: string; to: string }; result: { path: string; updated: string[] | number } };
  /** Reads note properties, links and tags.
   * @since API 2.0
   */
  "atomd.vault.readMetadata": { data: { path: string }; result: Metadata | null };
  /** Inserts text at the cursor.
   * @since API 2.0
   */
  "atomd.editor.insert": { data: { path: string; text: string }; result: null };
  /** Opens notes.
   * @since API 2.0
   */
  "atomd.workspace.openFile": { data: { path: string; line?: number; heading?: string }; result: null };
  /** Reads its settings.
   * @since API 2.0
   */
  "atomd.settings.get": { data: void; result: Record<string, unknown> };
  /** Changes its settings.
   * @since API 2.0
   */
  "atomd.settings.set": { data: { key: string; value: unknown }; result: null };
  /** Asks you for text.
   * @since API 2.0
   */
  "atomd.dialog.prompt": { data: { title: string; placeholder?: string; value?: string; multiline?: boolean; confirmLabel?: string }; result: string | null };
  /** Asks you to confirm.
   * @since API 2.0
   */
  "atomd.dialog.confirm": { data: { title: string; message?: string; confirmLabel?: string; danger?: boolean }; result: boolean };
  /** Shows a list to pick from.
   * @since API 2.0
   */
  "atomd.dialog.pick": { data: { title?: string; placeholder?: string; items: PickItem[] }; result: string | null };
  /** Deletes notes.
   * @since API 2.0
   */
  "atomd.vault.delete": { data: { path: string }; result: null };
  /** Replaces the selected text.
   * @since API 2.0
   */
  "atomd.editor.replaceSelection": { data: { path: string; text: string }; result: null };
  /** Reads the selection.
   * @since API 2.0
   */
  "atomd.editor.getSelection": { data: { path: string }; result: Selection };
  /** Runs editor commands.
   * @since API 2.0
   */
  "atomd.editor.runCommand": { data: { path: string; command: string; args?: unknown }; result: boolean };
  /** Replaces text in the open note.
   * @since API 2.0
   */
  "atomd.editor.replaceRange": { data: { path: string; from: number; to: number; text: string }; result: null };
  /** Opens its views in tabs.
   * @since API 2.0
   */
  "atomd.view.open": { data: { view: string; state?: unknown; focus?: boolean; placement?: "tab" | "split" | "left" | "right" | "bottom" }; result: { leaf: string } };
  /** Closes its tabs.
   * @since API 2.0
   */
  "atomd.view.close": { data: { leaf: string }; result: null };
  /** Lists its tabs.
   * @since API 2.0
   */
  "atomd.view.list": { data: void; result: Leaf[] };
  /** Talks between its panels and itself.
   * @since API 2.0
   */
  "atomd.panel.post": { data: { data: unknown; view?: string; leaf?: string }; result: null };
  /** Keeps its tabs' state.
   * @since API 2.0
   */
  "atomd.view.setState": { data: { leaf: string; state: unknown }; result: null };
  /** Names its tabs.
   * @since API 2.0
   */
  "atomd.view.setHeader": { data: { leaf: string; header: ViewHeader | null }; result: null };
  /** Names its tabs.
   * @since API 2.0
   */
  "atomd.view.setTitle": { data: { leaf: string; title?: string; icon?: string }; result: null };
  /** Moves the cursor.
   * @since API 2.0
   */
  "atomd.editor.setSelection": { data: { path: string; from: number; to?: number; scroll?: boolean; focus?: boolean }; result: { from: number; to: number } };
  /** Suggests as you type.
   * @since API 2.0
   */
  "atomd.suggest.query": { data: { seq: number; items: SuggestItem[] }; result: null };
  /** Reads the vault's link graph.
   * @since API 2.0
   */
  "atomd.vault.queryLinks": { data: { from?: string; to?: string; limit?: number; cursor?: string }; result: LinksPage };
  /** Finds where links lead.
   * @since API 2.0
   */
  "atomd.vault.resolveLinks": { data: { from: string; links: string[] }; result: { links: ResolvedLink[]; ready: boolean } };
  /** Shows its commands only where they apply.
   * @since API 2.0
   */
  "atomd.commands.setContext": { data: { key: string; value: unknown }; result: null };
  /** Reads file sizes and dates.
   * @since API 2.0
   */
  "atomd.vault.stat": { data: { path: string }; result: FileStat | null };
  /** Lists all files.
   * @since API 2.0
   */
  "atomd.vault.queryFiles": { data: FilesQuery; result: Page<FileRow> };
  /** Reads note properties, links and tags.
   * @since API 2.0
   */
  "atomd.vault.queryTasks": { data: TasksQuery; result: Page<TaskRow> };
  /** Reads any file.
   * @since API 2.5
   */
  "atomd.vault.queryMarks": { data: MarksQuery; result: Page<MarkRow> };
  /** Lists all files.
   * @since API 2.0
   */
  "atomd.vault.indexStatus": { data: void; result: { ready: boolean; files: number; markdown: number } };
  /** Sees your tabs and splits.
   * @since API 2.0
   */
  "atomd.workspace.get": { data: void; result: WorkspaceState };
  /** Can rearrange and close your tabs.
   * @since API 2.0
   */
  "atomd.workspace.apply": { data: { rev: number; ops: WorkspaceOp[] }; result: { rev: number; leaves: string[] } };
  /** Reads your open notes.
   * @since API 2.0
   */
  "atomd.editor.readTextBlocks": { data: { path: string }; result: { version: number; blocks: { from: number; type: string; text: string }[] } };
  /** Shows cards beside your open notes.
   * @since API 2.0
   */
  "atomd.editor.setMargin": { data: { path: string; margin: string; version: number; cards: MarginCard[] }; result: null };
  /** Marks text in your open notes.
   * @since API 2.0
   */
  "atomd.editor.decorate": { data: { path: string; set?: string; version: number; marks: EditorMark[] }; result: null };
  /** Counts the vault's tags.
   * @since API 2.0
   */
  "atomd.vault.listTags": { data: { prefix?: string } | void; result: { tag: string; count: number }[] };
  /** Changes note properties.
   * @since API 2.0
   */
  "atomd.vault.setFrontmatter": { data: { path: string; set?: Record<string, unknown>; remove?: string[] }; result: null };
  /** Shows dialogs of its own.
   * @since API 2.0
   */
  "atomd.dialog.show": { data: { id: string; title: string; spec?: UiSpec; view?: string; data?: unknown; size?: "small" | "medium" | "large" | "full"; width?: number; height?: number; buttons?: { id: string; label: string; variant?: "primary" | "danger" }[] }; result: { button: string | null; values: Record<string, unknown>; state?: Record<string, unknown>; value?: unknown } | null };
  /** Fills its submenus.
   * @since API 2.0
   */
  "atomd.menu.setItems": { data: { submenu: string; items: MenuItem[] | null }; result: null };
  /** Closes its dialogs.
   * @since API 2.0
   */
  "atomd.dialog.close": { data: { id: string; button?: string; value?: unknown }; result: null };
  /** Keeps data of its own.
   * @since API 2.0
   */
  "atomd.storage.get": { data: { key: string; scope?: StorageScope }; result: unknown };
  /** Keeps data of its own.
   * @since API 2.0
   */
  "atomd.storage.set": { data: { key: string; value: unknown; scope?: StorageScope }; result: null };
  /** Keeps data of its own.
   * @since API 2.0
   */
  "atomd.storage.delete": { data: { key: string; scope?: StorageScope }; result: null };
  /** Keeps data of its own.
   * @since API 2.0
   */
  "atomd.storage.list": { data: { prefix?: string; after?: string; limit?: number; values?: boolean; scope?: StorageScope }; result: { entries: { key: string; value?: unknown }[]; next: string | null } };
  /** Keeps data of its own.
   * @since API 2.0
   */
  "atomd.storage.batch": { data: { ops: ({ op: "set"; key: string; value: unknown } | { op: "delete"; key: string })[]; scope?: StorageScope }; result: null };
  /** Keeps data of its own.
   * @since API 2.0
   */
  "atomd.storage.usage": { data: { scope?: StorageScope }; result: { bytes: number; limit: number } };
  /** Calls other plugins using exact call grants in capabilities.host.
   * @since API 2.0
   */
  "atomd.plugins.call": { data: { plugin: string; method: string; args?: unknown; timeout?: number }; result: unknown };
  /** Answers other plugins.
   * @since API 2.0
   */
  "atomd.plugins.request": { data: { seq: number; result?: unknown; error?: string | null }; result: null };
  /** Tells other plugins of its events.
   * @since API 2.0
   */
  "atomd.plugins.emit": { data: { topic: string; data?: unknown }; result: { heard: number } };
  /** Lists plugins named in exact call or listen grants in capabilities.host.
   * @since API 2.0
   */
  "atomd.plugins.list": { data: void; result: PluginInfo[] };
  /** Opens links in your browser.
   * @since API 2.0
   */
  "atomd.app.openUrl": { data: { url: string }; result: null };
  /** Creates folders.
   * @since API 2.0
   */
  "atomd.vault.createFolder": { data: { path: string }; result: { path: string } };
  /** Copies files.
   * @since API 2.0
   */
  "atomd.vault.copy": { data: { from: string; to: string }; result: { path: string; size: number } };
  /** Marks files in the sidebar.
   * @since API 2.0
   */
  "atomd.workspace.decorateFiles": { data: { set?: string; files: Record<string, { icon?: string; glyph?: string; color?: "primary" | "destructive" | "success" | "link" | "marker" | "muted-foreground"; badge?: string; tooltip?: string }> | null }; result: null };
  /** Edits the open note.
   * @since API 2.0
   */
  "atomd.editor.edit": { data: { path: string; version?: number; changes: { from: number; to?: number; text?: string }[]; selection?: { from: number; to?: number } }; result: { version: number } };
  /** Takes what you paste into notes.
   * @since API 2.0
   */
  "atomd.editor.willPaste": { data: { seq: number; text?: string | null; handled?: boolean }; result: null };
  /** Previews links.
   * @since API 2.0
   */
  "atomd.link.preview": { data: { seq: number; title?: string | null; spec: UiSpec | null }; result: null };
  /** Edits notes as you save them.
   * @since API 2.0
   */
  "atomd.editor.willSave": { data: { seq: number }; result: null };
  /** Edits a task in a note.
   * @since API 2.0
   */
  "atomd.vault.setTask": { data: SetTask; result: null };
  /** Sees atomd's and other plugins' commands.
   * @since API 2.0
   */
  "atomd.commands.list": { data: void; result: CommandInfo[] };
  /** Runs atomd's and other plugins' commands.
   * @since API 2.0
   */
  "atomd.commands.run": { data: { id: string }; result: boolean };
  /** Tells what its tabs show.
   * @since API 2.0
   */
  "atomd.view.setContext": { data: { leaf: string; context: ViewContext | null }; result: null };
  /** Opens its tabs in windows of their own, kept on top when you allow it.
   * @since API 2.0
   */
  "atomd.view.popOut": { data: { leaf: string; onTop?: boolean; size?: { width: number; height: number } }; result: null };
  /** Moves its tabs between the main area and the docks.
   * @since API 2.0
   */
  "atomd.view.move": { data: { leaf: string; placement: "tab" | "left" | "right" | "bottom" }; result: null };
  /** Answers chats.
   * @since API 2.0
   */
  "atomd.chat.update": { data: { chat: string; updates: AgentUpdate[] }; result: null };
  /** Asks you in chats.
   * @since API 2.0
   */
  "atomd.chat.ask": { data: { chat: string; title: string; description?: string; subject?: unknown; options: { id: string; name: string; kind: "allow_once" | "allow_always" | "reject_once" | "reject_always" }[] }; result: { outcome: "selected"; optionId: string } | { outcome: "cancelled" } };
  /** Answers chats.
   * @since API 2.0
   */
  "atomd.chat.setState": { data: { chat: string; state: unknown }; result: null };
  /** Offers agents.
   * @since API 2.0
   */
  "atomd.chat.registerAgent": { data: { id: string; title: string; icon?: string }; result: null };
  /** Offers agents.
   * @since API 2.0
   */
  "atomd.chat.unregisterAgent": { data: { id: string }; result: null };
  /** Adds tools and steps to atomd's agent.
   * @since API 2.0
   */
  "atomd.agent.hook": { data: { seq: number; result?: unknown; error?: string | null }; result: null };
  /** Adds tools and steps to atomd's agent.
   * @since API 2.0
   */
  "atomd.agent.updateTool": { data: { seq: number; partial: AgentToolResult }; result: null };
  /** Sends messages in chats with atomd's agent.
   * @since API 2.0
   */
  "atomd.agent.send": { data: { chat: string; text: string; deliverAs?: "steer" | "followUp" }; result: null };
  /** Sees and sets the tools of atomd's agent.
   * @since API 2.0
   */
  "atomd.agent.listTools": { data: { chat: string }; result: { all: AgentToolInfo[]; active: string[] } };
  /** Sees and sets the tools of atomd's agent.
   * @since API 2.0
   */
  "atomd.agent.setActiveTools": { data: { chat: string; tools: string[] }; result: null };
  /** Adds tools and steps to atomd's agent.
   * @since API 2.0
   */
  "atomd.agent.appendEntry": { data: { chat: string; customType: string; data?: unknown }; result: null };
  /** Adds tools and steps to atomd's agent.
   * @since API 2.0
   */
  "atomd.agent.listEntries": { data: { chat: string; customType?: string }; result: AgentEntry[] };
  /** Sees and sets the model of atomd's agent.
   * @since API 2.0
   */
  "atomd.agent.listModels": { data: { chat?: string } | void; result: { all: AgentModelInfo[]; current: string | null } };
  /** Sees and sets the model of atomd's agent.
   * @since API 2.0
   */
  "atomd.agent.setModel": { data: { model: string | null; chat?: string }; result: null };
  /** Proposes changes to your notes for you to review.
   * @since API 2.0
   */
  "atomd.review.propose": { data: { path: string; reason?: string } & ({ text: string; ifHash?: string } | { edits: Edit[]; ifHash?: string } | { before: string }); result: { changed: boolean } };
  /** Sees your pinned notes and folders.
   * @since API 2.0
   */
  "atomd.pins.list": { data: void; result: { enabled: boolean; pins: { path: string; folder: boolean }[] } };
  /** Sees the changes waiting for your review.
   * @since API 2.0
   */
  "atomd.review.list": { data: { path?: string }; result: { version: number; changes: ReviewChange[] } | { files: { path: string; sources: string[] }[] } };
  /** Accepts or rejects the changes waiting for your review.
   * @since API 2.0
   */
  "atomd.review.settle": { data: { path: string; accept: boolean; ids?: number[] }; result: null };
  /** Sees what you are looking at: the current document, its selection and the tabs shown.
   * @since API 2.0
   */
  "atomd.workspace.getContext": { data: void; result: WorkspaceContext };
  /** Searches the text of your notes.
   * @since API 2.0
   */
  "atomd.vault.search": { data: { query: string; limit?: number; snippets?: boolean }; result: { hits: { path: string; title: string; score: number; snippet?: { text: string; marks: [number, number][] } }[]; ready: boolean; enabled: boolean } };
  /** Shows menus of its own.
   * @since API 2.0
   */
  "atomd.menu.show": { data: { items: ({ id: string; label: string; icon?: string; checked?: boolean; disabled?: boolean; danger?: boolean } | { separator: true })[]; at?: { x: number; y: number } }; result: string | null };
  /** Downloads files into its own folder.
   * @since API 2.0
   */
  "atomd.data.download": { data: ({ url: string } | { parts: { url: string; range?: [number, number]; key?: { url: string; iv: string } }[] }) & { to: string; sha256?: string; headers?: Record<string, string>; progress?: boolean }; result: { path: string; size: number; sha256: string } };
  /** Unpacks archives in its own folder.
   * @since API 2.0
   */
  "atomd.data.unzip": { data: { from: string; to: string; include?: string[] }; result: { files: string[]; bytes: number } };
  /** Keeps databases of its own.
   * @since API 2.0
   */
  "atomd.db.exec": { data: { sql: string; params?: unknown[]; db?: string; scope?: "device" | "vault" }; result: { changes: number; lastId?: number } };
  /** Keeps databases of its own.
   * @since API 2.0
   */
  "atomd.db.query": { data: { sql: string; params?: unknown[]; db?: string; scope?: "device" | "vault"; limit?: number }; result: { columns: string[]; rows: unknown[][]; more: boolean } };
  /** Keeps databases of its own.
   * @since API 2.0
   */
  "atomd.db.batch": { data: { sql: string; rows: unknown[][]; db?: string; scope?: "device" | "vault" }; result: { changes: number } };
  /** Reads whiteboards.
   * @since API 2.0
   */
  "atomd.canvas.read": { data: { path: string }; result: { path: string; rev: string; nodes: CanvasNode[]; edges: CanvasEdge[] } };
  /** Edits whiteboards.
   * @since API 2.0
   */
  "atomd.canvas.apply": { data: { path: string; rev?: string; ops: CanvasOp[] }; result: { rev: string; ids: string[] } };
  /** Shows atomd's menus of your files.
   * @since API 2.0
   */
  "atomd.menu.showFile": { data: { path: string; inside?: boolean; at?: { x: number; y: number } }; result: null };
  /** Copies files you pick into its own folder.
   * @since API 2.0
   */
  "atomd.data.pick": { data: { to: string; title?: string; filters?: { name?: string; extensions: string[] }[]; multiple?: boolean }; result: { path: string; name: string; size: number }[] | null };
  /** Sees your speech models.
   * @since API 2.0
   */
  "atomd.voice.listModels": { data: void; result: VoiceModel[] };
  /** Turns audio into text with your AI providers.
   * @since API 2.0
   */
  "atomd.voice.transcribe": { data: { from?: string; path?: string; model?: string; lang?: string; timestamps?: boolean; speakers?: boolean; prompt?: string }; result: Transcript };
  /** Reads text aloud with your AI providers.
   * @since API 2.0
   */
  "atomd.voice.speak": { data: { text: string; model?: string; voice?: string; rate?: number; format?: "mp3" | "wav" | "opus" | "aac" | "flac"; to?: string }; result: { id: number } | { path: string; size: number } };
  /** Reads text aloud with your AI providers.
   * @since API 2.0
   */
  "atomd.voice.stopSpeaking": { data: { id: number }; result: null };
  /** Listens through your microphone.
   * @since API 2.0
   */
  "atomd.voice.startListening": { data: { model?: string; lang?: string; partial?: boolean; maxMs?: number }; result: { session: number; model: string } };
  /** Listens through your microphone.
   * @since API 2.0
   */
  "atomd.voice.stopListening": { data: { session: number }; result: Transcript };
  /** Listens through your microphone.
   * @since API 2.0
   */
  "atomd.voice.cancelListening": { data: { session: number }; result: null };
  /** Records audio.
   * @since API 2.0
   */
  "atomd.recording.listSources": { data: void; result: RecordSource[] };
  /** Records audio.
   * @since API 2.0
   */
  "atomd.recording.start": { data: { source?: RecordSource; model?: string; lang?: string; maxMs?: number }; result: { session: number; model: string; source: RecordSource } };
  /** Records audio.
   * @since API 2.0
   */
  "atomd.recording.pause": { data: { session: number }; result: null };
  /** Records audio.
   * @since API 2.0
   */
  "atomd.recording.resume": { data: { session: number }; result: null };
  /** Records audio.
   * @since API 2.0
   */
  "atomd.recording.stop": { data: { session: number; to?: string }; result: Recorded };
  /** Records audio.
   * @since API 2.0
   */
  "atomd.recording.cancel": { data: { session: number }; result: null };
  /** Wakes itself at set times.
   * @since API 2.0
   */
  "atomd.schedules.set": { data: ScheduleSet; result: { id: string; next: number | null } };
  /** Wakes itself at set times.
   * @since API 2.0
   */
  "atomd.schedules.cancel": { data: { id: string }; result: null };
  /** Wakes itself at set times.
   * @since API 2.0
   */
  "atomd.schedules.list": { data: void; result: Schedule[] };
  /** Shows system notifications.
   * @since API 2.0
   */
  "atomd.notifications.show": { data: Notify & { id: string }; result: { shown: boolean } };
  /** Shows system notifications.
   * @since API 2.0
   */
  "atomd.notifications.close": { data: { id: string }; result: null };
  /** Sees which apps use the microphone or play sound.
   * @since API 2.0
   */
  "atomd.audio.listApps": { data: void; result: AudioApp[] };
  /** Chats with your AI models.
   * @since API 2.0
   */
  "atomd.ai.listModels": { data: { kind?: "chat" | "embed" } | void; result: AiModel[] | EmbedModel[] };
  /** Chats with your AI models.
   * @since API 2.0
   */
  "atomd.ai.chat": { data: { messages: ChatMessage[]; model?: string; maxTokens?: number; temperature?: number; json?: boolean; stream?: boolean }; result: ChatReply | { id: number } };
  /** Chats with your AI models.
   * @since API 2.0
   */
  "atomd.ai.cancel": { data: { id: number }; result: null };
  /** Turns text into vectors with your AI models.
   * @since API 2.0
   */
  "atomd.ai.embed": { data: { input: string | string[]; model?: string; dimensions?: number }; result: Embedded };
  /** Checks UI specs.
   * @since API 2.0
   */
  "atomd.spec.check": { data: { spec?: UiSpec | string; path?: string }; result: { problems: string[]; layout: string[] } };
  /** Checks UI specs.
   * @since API 2.0
   */
  "atomd.spec.catalog": { data: {}; result: { prompt: string } };
  /** Adds attachments to notes.
   * @since API 2.0
   */
  "atomd.vault.attach": { data: { to: string; name: string; data?: string; from?: string; mime?: string }; result: { path: string; link: string; markdown: string } };
  /** Changes the window's look for the moment.
   * @since API 2.0
   */
  "atomd.app.setLook": { data: { set?: string; tokens: Record<string, LookValue | { light: LookValue; dark: LookValue }> | null }; result: null };
  /** Dresses notes above their titles.
   * @since API 2.0
   */
  "atomd.editor.setHeader": { data: { path: string; header: FileHeader | null }; result: null };
  /** Finds and makes daily and periodic notes.
   * @since API 2.0
   */
  "atomd.vault.periodicFile": { data: { period?: "day" | "week" | "month" | "quarter" | "year"; date?: string; create?: boolean }; result: { path: string; exists: boolean; created: boolean } | null };
  /** Reads the data tables you bind to its blocks.
   * @since API 2.0
   */
  "atomd.vault.queryRows": { data: RowsQuery; result: TableRows };
  /** Changes the data tables you bind to its blocks.
   * @since API 2.0
   */
  "atomd.vault.addRow": { data: { path: string; table?: string; values?: Record<string, unknown>; before?: string | null }; result: { id: string; file?: string } };
  /** Changes the data tables you bind to its blocks.
   * @since API 2.0
   */
  "atomd.vault.updateRow": { data: { path: string; table?: string; row: string; values: Record<string, unknown> }; result: null };
  /** Changes the data tables you bind to its blocks.
   * @since API 2.0
   */
  "atomd.vault.deleteRow": { data: { path: string; table?: string; row: string }; result: null };
  /** Changes the data tables you bind to its blocks.
   * @since API 2.0
   */
  "atomd.vault.moveRow": { data: { path: string; table?: string; row: string; before?: string | null }; result: null };
  /** Writes under a heading of a note.
   * @since API 2.0
   */
  "atomd.vault.setSection": { data: { path: string; heading: string; text: string; level?: number; create?: boolean }; result: null };
  /** Draws code blocks and file embeds in notes.
   * @since API 2.0
   */
  "atomd.block.setState": { data: { key: string; state: unknown }; result: null };
  /** Changes where links to a file lead in notes.
   * @since API 2.0
   */
  "atomd.vault.relink": { data: { path: string; from: string; to: string }; result: { path: string; count: number; hash: string } };
  /** Exports notes as files of its kind.
   * @since API 2.0
   */
  "atomd.export.run": { data: { seq: number; data?: string; from?: string; error?: string }; result: null };
  /** Draws its blocks in exported notes.
   * @since API 2.0
   */
  "atomd.export.block": { data: { seq: number; items: { key: string; src?: string; text?: string }[] }; result: null };
  /** Keeps your vault's synced data in a storage of its own.
   * @since API 2.0
   */
  "atomd.sync.request": { data: { seq: number; data?: string | null; entries?: { key: string; size: number; modified?: number }[]; size?: number | null; folders?: string[]; error?: { kind: "transient" | "busy" | "unavailable" | "auth" | "quota" | "permanent"; message: string; retryAfter?: number } }; result: null };
  /** Sees which part of the open note shows.
   * @since API 2.0
   */
  "atomd.editor.getVisibleRange": { data: { path: string }; result: { from: number; to: number } | null };
  /** Reads any file.
   * @since API 2.0
   */
  "atomd.vault.readBlocks": { data: { path: string; limit?: number; cursor?: string }; result: FileBlocks };
  /** Reads any file.
   * @since API 2.0
   */
  "atomd.pdf.readMarks": { data: { path: string }; result: PdfMarks };
  /** Marks PDFs.
   * @since API 2.0
   */
  "atomd.pdf.addMark": { data: { path: string; page: number; text?: string; region?: [number, number, number, number]; kind?: "highlight" | "underline"; color?: string; comment?: string; ifHash?: string }; result: { id: string; mark: PdfMark; hash: string } };
  /** Marks PDFs.
   * @since API 2.0
   */
  "atomd.pdf.updateMark": { data: { path: string; id: string; kind?: "highlight" | "underline"; color?: string; comment?: string; ifHash?: string }; result: { mark: PdfMark; hash: string } };
  /** Marks PDFs.
   * @since API 2.0
   */
  "atomd.pdf.deleteMark": { data: { path: string; id: string; ifHash?: string }; result: { hash: string } };
  /** Scrolls the open note.
   * @since API 2.2
   */
  "atomd.editor.scrollTo": { data: { path: string; pos: number; align?: "start" | "center" }; result: null };
  /** Downloads files into its own folder.
   * @since API 2.6
   */
  "atomd.data.cancelDownload": { data: { to: string }; result: null };
  /** Writes audio and video files in its own folder.
   * @since API 2.6
   */
  "atomd.media.write": { data: { to: string; tracks: { from: string; kind: "video" | "audio" }[]; cover?: string }; result: { path: string; size: number } };
  /** Opens web pages out of sight to read them, signed in where you are in atomd.
   * @since API 2.6
   */
  "atomd.web.render": { data: { url: string; ready?: string; show?: string; userAgent?: string; timeout?: number }; result: { html: string; url: string; ready: boolean } };
}

/** Posts (`host.post(name, data)`), without a result. */
export interface HostPosts {
  /** Shows its views.
   * @since API 2.0
   */
  "atomd.view.render": Pick<HostCalls["atomd.view.render"], "data">;
  /** Shows notices.
   * @since API 2.0
   */
  "atomd.toast.show": Pick<HostCalls["atomd.toast.show"], "data">;
  /** Shows a status bar item.
   * @since API 2.0
   */
  "atomd.statusBar.set": { data: { id?: string; text?: string | null; tooltip?: string; icon?: string; path?: string } };
  /** Draws code blocks and file embeds in notes.
   * @since API 2.0
   */
  "atomd.ui.block": { data: { key: string; spec: UiSpec } };
  /** Updates its toolbar buttons.
   * @since API 2.0
   */
  "atomd.toolbar.set": { data: { item: string; icon?: string; title?: string; active?: boolean; disabled?: boolean; hidden?: boolean; open?: boolean } };
  /** Talks between its panels and itself.
   * @since API 2.0
   */
  "atomd.panel.post": Pick<HostCalls["atomd.panel.post"], "data">;
  /** Keeps its tabs' state.
   * @since API 2.0
   */
  "atomd.view.setState": Pick<HostCalls["atomd.view.setState"], "data">;
  /** Suggests as you type.
   * @since API 2.0
   */
  "atomd.suggest.query": Pick<HostCalls["atomd.suggest.query"], "data">;
  /** Marks your tabs.
   * @since API 2.0
   */
  "atomd.workspace.decorateTab": { data: { leaf: string; badge?: string; color?: "primary" | "destructive" | "success" | "link" | "marker" | "muted-foreground"; icon?: string; tooltip?: string } };
  /** Answers other plugins.
   * @since API 2.0
   */
  "atomd.plugins.request": Pick<HostCalls["atomd.plugins.request"], "data">;
  /** Adds tools and steps to atomd's agent.
   * @since API 2.0
   */
  "atomd.agent.hook": Pick<HostCalls["atomd.agent.hook"], "data">;
  /** Adds tools and steps to atomd's agent.
   * @since API 2.0
   */
  "atomd.agent.updateTool": Pick<HostCalls["atomd.agent.updateTool"], "data">;
  /** Draws the formulas in notes.
   * @since API 2.0
   */
  "atomd.ui.math": { data: { key: string; src: string; width: number; height: number; baseline?: number } | { key: string; error: string } };
}
```
