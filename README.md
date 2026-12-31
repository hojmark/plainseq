# Plainseq

**A lean Logseq alternative. Your notes stay plain files.**

A small outliner for existing Markdown-based Logseq graphs (the format of [Logseq OG](https://github.com/logseq/og)),
for Linux and Android.
It has no database: the Markdown files are the only stored data.

Plainseq is an independent project, not affiliated with or endorsed by Logseq.

## Install

On Linux (x86_64), without `sudo`:

```sh
curl -fsSL https://raw.githubusercontent.com/hojmark/plainseq/main/scripts/install.sh | bash
```

This adds Plainseq to your applications menu and needs WebKitGTK 4.1. Run it again to update.

For Android, download the APK from the [releases](https://github.com/hojmark/plainseq/releases).

## Features

### Supported

- [x] Journals and pages
- [x] Links, tags and linked mentions
- [x] Text formatting, quotes and code blocks
- [x] Outline editing
- [x] Tasks, as in Logseq OG: checkboxes, markers, priorities, scheduled and deadline dates, repeating tasks and
  time tracking. Ctrl+Enter cycles the marker.
- [x] Search
- [x] Favorites from the graph's config and recent pages, with page icons (`icon::`)
- [x] Multiple graphs and windows
- [x] Light and dark themes, system sync and accent colors

### Planned

- [ ] Collapsing and moving bullets
- [ ] Task queries, and picking scheduled and deadline dates
- [ ] Block references and embeds
- [ ] Properties (today only `title::`, `icon::` and `tags::` have an effect)
- [ ] Images and other assets
- [ ] Adding and removing favorites
- [ ] All pages
- [ ] Graph view
- [ ] Right sidebar
- [ ] Back and forward navigation, including the Android Back button
- [ ] Indenting by touch on Android
- [ ] Windows, macOS and iOS

Unsupported syntax is shown as text and left as it is. Org files are not supported.

## License

AGPL-3.0. Page and journal naming, tag names, colors and spacing are ported from
[Logseq OG](https://github.com/logseq/og), and Markdown parsing uses its `mldoc` parser.
