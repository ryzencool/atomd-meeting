# Large data

A plugin's JS heap is 64 MB. What is bigger stays native and JS gets only
what it shows:

- `atomd.data.download` streams a file to its own folder (`${dataDir}`,
  also what `fs` reaches), checked against `sha256` when given. A large
  file comes over several connections when its server allows it, and goes on
  from where it was after a cut. The SDK's `data.download` takes
  `onProgress` and an `AbortSignal` as `signal`.
- A file sent in many pieces, as video streams (HLS) are, is one download
  with `parts` instead of `url`: `[{url, range?, key?}]`, 50,000 at most,
  each 64 MB at most. Several come at once, each asked for again after a
  cut, and they are joined in their order. `range` is `[from, to]`, the
  bytes of `url` the part is, `to` not included. `key` is
  `{url, iv}` when it is encrypted with AES-128 (CBC): where the 16 bytes
  of its key are, and the 32 hex digits it starts from. `headers` go with
  every request. How large the whole is isn't known before the end:
  `total` is what it comes to if the rest are like the parts that came.

  The plugin reads the playlist:

  ```ts
  async function saveStream(playlist: string, to: string) {
    const parts: DownloadPart[] = [];
    const full = (url: string) => new URL(url, playlist).href;
    let key: DownloadPart["key"], iv: string | undefined, range: DownloadPart["range"], number = 0, end = 0;
    // `length@from`; without `from` it goes on after the last.
    const bytes = (text: string): [number, number] => {
      const [length, from = end] = text.split("@").map(Number);
      return [from, (end = from + length)];
    };
    for (const line of (await (await fetch(playlist)).text()).split(/\r?\n/)) {
      const value = (name: string) => line.match(new RegExp(`[:,]${name}=("[^"]*"|[^,]*)`))?.[1].replaceAll('"', "");
      if (line.startsWith("#EXT-X-MEDIA-SEQUENCE:")) number = Number(line.slice(22));
      else if (line.startsWith("#EXT-X-BYTERANGE:")) range = bytes(line.slice(17));
      else if (line.startsWith("#EXT-X-MAP:")) {
        const part = value("BYTERANGE");
        parts.push({ url: full(value("URI")!), range: part ? bytes(part) : undefined });
      }
      else if (line.startsWith("#EXT-X-KEY:")) {
        const method = value("METHOD");
        if (method !== "NONE" && method !== "AES-128") throw new Error("Protected against copying.");
        iv = value("IV");
        key = method === "NONE" ? undefined : { url: full(value("URI")!), iv: "" };
      } else if (line && !line.startsWith("#")) {
        // Without one of its own, a part starts from its number.
        parts.push({ url: full(line), range, key: key && { ...key, iv: iv ?? number.toString(16).padStart(32, "0") } });
        range = undefined;
        number++;
      }
    }
    await data.download(parts, "stream");
    await media.write(to, [{ from: "stream", kind: "video" }, { from: "stream", kind: "audio" }]);
    await unlink("stream");
  }
  ```
- `atomd.data.unzip` unpacks a zip there.
- `atomd.media.write` writes an MP4 of tracks from other files there, MP4,
  ordinary or fragmented (DASH's `.m4s`), or TS (H.264 and AAC), whatever
  they are called: the video of one and the sound of another as one file,
  or the sound of a video alone. `kind` is `video` or
  `audio`: the first such track of `from`. Nothing is encoded anew, so it
  loses nothing and takes about as long as a copy. `to` ends in `.mp4`,
  `.m4v` or `.m4a`. `cover` is a JPEG or a PNG there (10 MB at most), kept
  in the file as its picture: atomd and other players show it before it
  plays. It rejects a file that is neither or is protected.

  ```ts
  await media.write("talk.mp4", [{ from: "v.m4s", kind: "video" }, { from: "a.m4s", kind: "audio" }], { cover: "talk.jpg" });
  await media.write("talk.m4a", [{ from: "talk.mp4", kind: "audio" }]);
  ```
- `atomd.data.pick` shows the system's open dialog and copies
  the files the user picks there, under their own names (a second file of
  one name gets a number), answering their paths in the folder. Picking is
  the user's consent: the plugin needs no `fs` grant outside its folder
  and never learns where the files were. On iOS and Android it is the
  system's document picker. `null` when the user cancels.
- `vault.create`, `vault.write` and `vault.attach` take `from`, a file of
  the folder, instead of `data`: what was downloaded, unpacked or picked
  goes into the vault without passing through JS.

```ts
const picked = await host.call("atomd.data.pick", {
  to: "import", filters: [{ name: "ZIP", extensions: ["zip"] }],
}, { timeout: 0 });
if (picked) {
  await host.call("atomd.data.unzip", { from: picked[0].path, to: "import/x" });
  const { markdown } = await host.call("atomd.vault.attach", {
    to: "Inbox.md", name: "a.png", from: "import/x/file/a.png",
  });
}
```

On a phone a download, an unpacking, `media.write` and `voice.transcribe` go on
while another app is shown or the phone is locked, and so does the plugin, up to
ten seconds after the last of them ([background.md](background.md)). The system
shows them with the plugin's name; stopped there, a call rejects with
`ERR_CANCELLED`: the user's wish, not an error to report.

A dialog waits for the user, and a download, an archive or a big copy may
take minutes, so call them with `{timeout: 0}`; the SDK's `data.download`,
`data.unzip`, `data.pick` and `vault.attach` do.

- `atomd.db.*` keep SQLite databases there, `<dataDir>/<db>.sqlite`. SQL's
  `readfile(path)` reads a file of the folder, so a JSON file becomes a
  table without passing through JS:
  `INSERT INTO words SELECT key, value FROM json_each(readfile('dict/a.json'))`.
  A database reaches no other file: no `ATTACH`, no `VACUUM INTO`, no
  loadable extensions, 1 GB at most.
- `scope: "vault"` gives each vault databases of its own,
  `<dataDir>/vaults/<vault key>/<db>.sqlite`: what a plugin keeps about a
  vault's files (an index, vectors) stays with that vault when the user
  has several. They are this device's and never sync, unlike
  `storage.*`'s `vault` scope; a plugin builds them again on each device.
  `readfile` still reads the plugin's folder. The default, `device`, is
  the one database of every vault.

A plugin's code may run 500 ms without a break; work over many items
(an import) gives the engine a turn now and then. The SDK's
`inTurns(items, fn)` does, every 100 ms. Its `markdown(properties, body)`
writes a new file's front matter as YAML; `vault.setFrontmatter` changes
an existing file's. A query answers `ready: false` until atomd's first
index of the vault is complete; `vault.whenIndexed()` waits for it.

#### Vectors

The databases have sqlite-vec v0.1.9 built in (its
[documentation](https://alexgarcia.xyz/sqlite-vec/)): the `vec0` table,
whose `MATCH` finds the nearest vectors, and the `vec_*` functions
(`vec_distance_cosine`, `vec_distance_l2`, `vec_f32`, `vec_int8`,
`vec_bit`, `vec_quantize_int8`, `vec_quantize_binary`, `vec_normalize`,
`vec_slice`, `vec_each`, `vec_version`…). The ones that read files
(`vec_npy_each`, `vec_npy_file`) are left out. A vector is a JSON list as a
parameter, as `ai.embed` gives it; full-text search (FTS5) is there too, so
one query can join both:

```ts
const db = (sql: string, params?: unknown[]) =>
  host.call("atomd.db.exec", { scope: "vault", sql, params });
await db(`CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING vec0(
  id TEXT PRIMARY KEY, embedding float[1536], file TEXT, +text TEXT)`);

// A file changed: its rows go, its pieces come in again.
const { vectors } = await host.call("atomd.ai.embed", { input: texts });
await db("DELETE FROM chunks WHERE file = ?", [file]);
await host.call("atomd.db.batch", {
  scope: "vault", sql: "INSERT INTO chunks VALUES (?, ?, ?, ?)",
  rows: texts.map((t, i) => [ids[i], vectors[i], file, t]),
});

const [q] = (await host.call("atomd.ai.embed", { input: question })).vectors;
const { rows } = await host.call("atomd.db.query", {
  scope: "vault",
  sql: `SELECT id, file, text, distance FROM chunks
        WHERE embedding MATCH ? AND k = 10 ORDER BY distance`,
  params: [q],
});
```

- `vec0` searches every row (no approximate index): fast enough for
  tens of thousands of vectors of a few hundred numbers; ask `ai.embed`
  for fewer `dimensions`, or keep `int8[]` / `bit[]` vectors, for more.
- Metadata columns (`file TEXT` above, 16 at most) filter in `MATCH` with
  `=`, `!=`, `<`, `<=`, `>`, `>=` and `IN`; auxiliary columns (`+text`)
  are only returned. A row's vector finds its neighbours without leaving
  SQLite: `MATCH (SELECT embedding FROM chunks WHERE id = ?)`.
- On normalized vectors (OpenAI's, Gemini's) cosine and L2 order alike,
  and L2, `vec0`'s default, is the fast one on ARM.
- A `vec0` table takes no `INSERT OR REPLACE`: delete the rows, then
  insert them (`UPDATE` changes one in place).
- Vectors of two models don't compare: keep the `model` `ai.embed`
  answers, and build the table again when it changes.
- Selected, a vector comes back as `{base64}` (its bytes); `vec_to_json`
  gives it as a list.

Each path is relative to the folder and stays in it. The calls are
declared like the rest (`"atomd.data.*"`, `"atomd.db.*"`); a download's
host must also be in `network.hosts`.
