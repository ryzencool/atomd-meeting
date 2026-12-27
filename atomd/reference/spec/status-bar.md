# Status bar

`atomd.statusBar.set` puts a plugin's items (up to 4, by `id`) in a
bar along the bottom of the note (shown only while some plugin has an
item), with their icons and the tooltips on hover; on a phone each is a
pill over the page's foot. With `path`, the file the plugin is at work on,
a phone shows that file's title instead, with a ring of how far the
plugin's download or transcription is, which stops it; a press on the rest
opens the file. They go when the plugin stops. Pressing one sends `atomd.statusBar.pressed` with `id` the item's
(none for the item set without one); the SDK's `statusBar.onPressed` hears it.
