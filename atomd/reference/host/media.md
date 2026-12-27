# atomd.media

### atomd.media.write

Writes audio and video files in its own folder (API 2.6). Use call. Grant via name or matching pattern in capabilities.host.

```ts
Data: { to: string; tracks: { from: string; kind: "video" | "audio" }[]; cover?: string }
Result: { path: string; size: number }
```
