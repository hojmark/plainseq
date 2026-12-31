# Plainseq

> 🧪 **Beta**  
> Keep a backup of your graph.

**A lean Logseq OG (file version) alternative.**

A small outliner for existing Markdown-based Logseq graphs (the format of [Logseq OG](https://github.com/logseq/og)),
for Linux and Android.
It has no database: the Markdown files are the only stored data.

<!-- markdownlint-disable MD033 -->
<p align="center">
  <a href="docs/linux.png">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/linux-dark.png">
      <img src="docs/linux.png" alt="Plainseq on Linux" width="70%">
    </picture>
  </a>
  <a href="docs/android.png">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/android-dark.png">
      <img src="docs/android.png" alt="Plainseq on Android" width="24%">
    </picture>
  </a>
</p>
<!-- markdownlint-enable MD033 -->

## Install

### Linux 🐧

```bash
curl -fsSL https://raw.githubusercontent.com/hojmark/plainseq/main/install.sh | bash
```

This adds Plainseq to your applications menu and needs WebKitGTK 4.1.
If Plainseq is already installed, it will be updated to the latest version.

### Android 🤖

Download the APK from the [releases](https://github.com/hojmark/plainseq/releases).

## 🌟 Features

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

[AGPL-3.0](LICENSE). Includes work from [Logseq OG](https://github.com/logseq/og).

Plainseq is an independent project, not affiliated with or endorsed by Logseq.
