# Plainseq

> 🧪 **Beta**  
> Keep a backup of your graphs.

**A lean Logseq OG (file version) alternative.**

An outliner for existing Markdown-based Logseq graphs, for Linux and Android.
For those who prefer to keep their notes as plain files: there is no database, just your Markdown.

<p align="center">
  <a href="docs/linux-dark.png">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/linux-dark.png">
      <img src="docs/linux.png" alt="Plainseq on Linux" width="70%">
    </picture>
  </a>
  <a href="docs/android-dark.png">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/android-dark.png">
      <img src="docs/android.png" alt="Plainseq on Android" width="24%">
    </picture>
  </a>
</p>

## Install

### Linux 🐧

```bash
curl -fsSL https://raw.githubusercontent.com/hojmark/plainseq/main/install.sh | bash
```

This adds Plainseq to your applications menu. Run it again to update.

### Android 🤖

Download the APK from the [latest release](https://github.com/hojmark/plainseq/releases/latest).

To update from within the app, turn on **Check for updates** in the settings. It then looks for a new release on
GitHub when the app starts, and daily while it stays open. This is off by default. When you install an update, Android asks you to allow Plainseq to
install apps.

## 🌟 Features

- [x] Journals and pages
- [x] Links, tags and linked mentions
- [x] Text formatting, tables, lists, rules, quotes and code blocks with syntax highlighting
- [x] Outline editing, moving blocks, selecting, copying, indenting and deleting blocks, pasting outlines, collapsing, with buttons on Android for indenting and for selected blocks
- [x] Tasks
- [x] Search
- [x] Autocomplete for links and tags
- [x] Images, added by paste, drag and drop, or from the phone, and copied or deleted on hover or long press
- [x] Logseq's keyboard shortcuts, including your own from the graph's config
- [x] Favorites from the graph's config and recent pages
- [x] Multiple graphs and windows
- [x] Light and dark themes, system sync and accent colors
- [ ] Dragging bullets
- [x] Assets page, off by default, to browse and clean up `assets/`
- [ ] Other assets in notes, such as PDFs and videos
- [ ] Task queries, and picking scheduled and deadline dates
- [ ] Block references and embeds
- [ ] Properties (only `title::`, `icon::` and `tags::` so far)
- [ ] Adding and removing favorites
- [ ] Right sidebar
- [ ] ...

Unsupported syntax is shown as text and left as it is. Org files are not supported.

## License

[AGPL-3.0](LICENSE). Includes work from [Logseq OG](https://github.com/logseq/og).

Plainseq is an independent project, not affiliated with or endorsed by Logseq.
