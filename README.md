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

This adds Plainseq to your applications menu. To update from within the app, turn on **Updates** in the settings, or run
the command again.

### Android 🤖

Download the APK from the [latest release](https://github.com/hojmark/plainseq/releases/latest).

To update from within the app, turn on **Updates** in the settings.

## 🌟 Features

- [x] Journals and pages
- [x] Links, tags and linked mentions
- [x] Outline editing, such as moving, indenting, collapsing, zooming into and selecting blocks
- [x] Back and forward through what you have viewed, also with Android's back button
- [x] Markdown formatting, tables and code highlighting
- [x] Tasks
- [x] Search and autocomplete
- [x] Images
- [x] Logseq's keyboard shortcuts, including your own from the graph's config
- [x] Favorites and recent pages
- [x] Multiple graphs and windows
- [x] A list of problems in the graph's files, such as sync conflict copies and hidden pages
- [x] Themes
- [ ] PDFs, videos and other attachments
- [ ] Task queries and date picking
- [ ] Block references and embeds
- [ ] Properties (only `title::`, `icon::` and `tags::` so far)
- [ ] Reordering favorites
- [ ] Right sidebar
- [ ] ...

Unsupported syntax is shown as text and left as it is. Org files are not supported.

## License

[AGPL-3.0](LICENSE). Includes work from [Logseq OG](https://github.com/logseq/og).

Plainseq is an independent project, not affiliated with or endorsed by Logseq.
