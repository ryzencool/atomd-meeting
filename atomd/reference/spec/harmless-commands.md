# Harmless commands

A UI spec (docs/ui-specs.md) may run commands from a button. A plugin's command asks the user first,
under its title, unless the manifest says it is `harmless`: it
deletes, moves and overwrites nothing and changes no settings.

```json
{ "id": "count", "title": "Count words", "harmless": true }
```
