# atomd.web

### atomd.web.render

Opens web pages out of sight to read them, signed in where you are in atomd (API 2.6). Use call. Grant via name or matching pattern in capabilities.host.

```ts
Data: { url: string; ready?: string; show?: string; userAgent?: string; timeout?: number }
Result: { html: string; url: string; ready: boolean }
```
