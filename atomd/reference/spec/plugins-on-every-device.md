# Plugins on every device

The plugins installed from the registry, and which of them are on, are the
vault's: its shared setting `communityPlugins` (`{"<id>": true}` on,
`false` off) lists them, and every device that follows it does the same
(`crates/atomd-plugin-host/src/plugins/roster.rs`).

The list and the device's plugins are merged three ways, over what both
were at the device's last merge, at start, as sync brings another device's
list, and as plugins are installed, turned on or off and removed here:

- Changed on this device since (installed, switched, removed, in this
  vault's window or another's): the list takes the change.
- Changed in the list since (another device did it): a plugin missing here is
  installed from the registry, then turned on if the list has it on; one
  installed here is turned on or off, or removed (its data stays).
- The first merge of a vault on a device adds the two up: the list's plugins
  are installed, the device's join the list; a plugin in both takes the
  list's switch.
- One the registry doesn't have, or not for this platform (`platforms`), is
  left out here and stays on the list; so is one whose install failed, until
  atomd starts again. One that won't turn on here isn't taken for this device
  turning it off.
- One made for an older plugin API, waiting for an update, counts as
  installed: atomd's own update removes no plugin from the list.
- A plugin in a folder of its own (Developer mode, the vault's
  `.atomd/plugins`) is never listed here, and never replaced by the
  registry's; the vault's own sync another way (below).
- A device keeps its own plugins with Sync → Sync plugins off (the key goes in
  its `notSynced`), or with Sync appearance and preferences off.

These plugins' files are never synced: each device downloads its own, checked
as any install.

The plugins written in the vault (`.atomd/plugins/<id>`: made by atomd's
agent, or built there) are on no registry, so they sync themselves while the
vault does (`own.rs` and `own_packs.rs`, beside `roster.rs`):

- What syncs is each one's pack, `.atomd/own-plugins/<id>.tar`: its source
  and its build in one file, so another device takes a version whole or not
  at all. Left out: `node_modules`, `target`, hidden files (`.env`, `.git`),
  source maps, packages and keys. A folder of links, one past 32 MB or one
  that doesn't load isn't packed; its page in Settings says why.
- A plugin is packed once it has been left alone for 30 seconds, not at each
  save.
- Folder and pack are merged three ways, over what they were when they last
  agreed (`.atomd/plugins/.synced.json`, this device's, gone with the
  folder). Changed on two devices, the newer stands; the other is kept as
  the pack's conflict copy, which the plugin's page offers to use or delete.
- Which are on is the shared setting `ownPlugins` (`"on"`, `"off"`, or
  `"parked"`: set aside for its published version).
- It is code: on each device it first waits for the user's **Allow**, which
  lets that plugin run there without Developer mode, in that vault
  (`ownAllowed` in `plugins.json`). A later version asks again only when it
  declares other permissions. Turned off on a device, that device forgets it.
- Deleted on one device (its page's Delete, or its folder removed), it goes on
  the others, unless it was changed there since.
- Sync → Sync plugins off keeps these to the device too.
