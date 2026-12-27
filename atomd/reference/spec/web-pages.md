# Web pages

`fetch` gives what a server sends. Many pages send little and make the rest
with scripts, some with requests only their own scripts can sign.
`atomd.web.render` opens such a page in a web view no one sees and gives its
HTML once it is drawn; the plugin takes from it what it needs. It works on
computers and phones.

```ts
const { html, url, ready } = await web.render("https://example.com/post/1", {
  ready: "!!document.querySelector('article')",
});
```

- `ready` is a JavaScript expression, asked in the page about three times a
  second: once it is true the page is taken. Without it, once the page's text
  stops changing. It may do more than look: start one of the page's own
  requests and leave the answer in the page as an element, which `html` then
  holds.
- After `timeout` milliseconds (15,000; 1,000 to 60,000) the page is taken as
  it is, and `ready` in the answer is `false`. A page that did not load at all
  rejects.
- `show` is another expression, for what only a person can do: a check that
  they are one, a sign-in. While it is true the page comes up on the screen
  as it is, named by its site; once it is false it goes back out of sight,
  and `timeout` begins again. The user may close it instead: the page is then
  taken as it is, `ready` false. Make it true only where the page can't go on
  without them, and look for what is on the page, not for what is missing:

  ```ts
  await web.render(url, { ready, show: "!!document.querySelector('#captcha iframe')" });
  ```

- `userAgent` is `desktop`, `mobile` or a whole one; without it the page sees
  the device's own web view.
- The page's address and every one it leads to must be allowed by the
  plugin's `network` capability; it rejects when led elsewhere. Pages on this
  device or its network (`localhost`, `192.168.…`) are never opened, and
  `http` addresses are opened over `https`.
- The page has the cookies of atomd's own web views, and those it sets stay:
  a site the user signed in to in atomd (in a plugin's `WebView`) knows them
  here too. The user's browser keeps its cookies to itself: no app can read
  them. What such a page holds may be the user's own: take only what the
  user asked for.
- `url` in the answer is where the page ended up; `html` is 16 MB at most.
- A plugin's pages are drawn one at a time, its next waiting for the last.
  Each costs a page's worth of memory: prefer `fetch` where it is enough.
  On a phone, atomd in the background may not draw pages.
- The page makes no sound, and its dialogs are answered as dismissed.
