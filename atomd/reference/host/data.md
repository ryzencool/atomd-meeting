# atomd.data

### atomd.data.download

Downloads files into its own folder (API 2.0). Use call. Grant via name or matching pattern in capabilities.host.

```ts
Data: ({ url: string } | { parts: { url: string; range?: [number, number]; key?: { url: string; iv: string } }[] }) & { to: string; sha256?: string; headers?: Record<string, string>; progress?: boolean }
Result: { path: string; size: number; sha256: string }
```

### atomd.data.unzip

Unpacks archives in its own folder (API 2.0). Use call. Grant via name or matching pattern in capabilities.host.

```ts
Data: { from: string; to: string; include?: string[] }
Result: { files: string[]; bytes: number }
```

### atomd.data.pick

Copies files you pick into its own folder (API 2.0). Use call. Grant via name or matching pattern in capabilities.host.

```ts
Data: { to: string; title?: string; filters?: { name?: string; extensions: string[] }[]; multiple?: boolean }
Result: { path: string; name: string; size: number }[] | null
```

### atomd.data.cancelDownload

Downloads files into its own folder (API 2.6). Use call. Grant via name or matching pattern in capabilities.host.

```ts
Data: { to: string }
Result: null
```
