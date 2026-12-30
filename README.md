# Logseq Light

A small outliner for existing Markdown-based Logseq graphs (the format of [Logseq OG](https://github.com/logseq/og)).
It has no database: the Markdown files are the only stored data.

## Features

- Journals and pages
- Several graphs, switched from the menu in the sidebar, and one window per graph if wanted
- `[[links]]`, `#tags` and linked mentions
- Search over page names and text (Ctrl+K)
- Left sidebar with favorites and recent pages (`t l` hides it)
- Light and dark theme, or follow the system
- Editing: Enter adds a bullet, Tab / Shift+Tab indent and outdent, Shift+Enter adds a line

Saving rewrites only the edited bullets, and never overwrites a file that changed on disk.
Org files are not supported.

## Development

```sh
npm install
npm run dev     # in a browser, using an in-memory copy of sample/
npm test        # core logic, including checks that saving changes only what was edited
npm run test:e2e  # editing in a real browser (needs Google Chrome)
cargo test --manifest-path src-tauri/Cargo.toml  # file writing (needs the packages below)
```

The desktop app needs the WebKitGTK development packages. On Fedora, using a toolbox:

```sh
toolbox create logseq-light
toolbox run -c logseq-light sudo dnf install webkit2gtk4.1-devel openssl-devel librsvg2-devel libxdo-devel gcc gcc-c++ make
toolbox run -c logseq-light bash -c 'PATH="$HOME/.cargo/bin:$PATH" npm run tauri build -- --no-bundle'
./src-tauri/target/release/logseq-light
```

Use `tauri dev` instead of `tauri build` for live reload.

## Later

- Android (needs folder access through the Storage Access Framework)
- Collapsing and moving bullets, quick switcher, tasks, block references and embeds, properties, images
- Windows, macOS, iOS

## License

AGPL-3.0. Page and journal naming is ported from [Logseq OG](https://github.com/logseq/og),
and Markdown parsing uses its `mldoc` parser.
