# Plainseq

**A lean Logseq alternative. Your notes stay plain files.**

A small outliner for existing Markdown-based Logseq graphs (the format of [Logseq OG](https://github.com/logseq/og)).
It has no database: the Markdown files are the only stored data.

Plainseq is an independent project, not affiliated with or endorsed by Logseq.

## Features

### Supported

- [x] Journals and pages
- [x] `[[links]]`, `#tags` and linked mentions
- [x] Editing: Enter adds a bullet, Tab / Shift+Tab indent and outdent, Shift+Enter adds a line
- [x] Saving that rewrites only the edited bullets and never overwrites a file that changed on disk
- [x] Picks up changes made by other apps, such as Syncthing
- [x] Search over page names and text (Ctrl+K)
- [x] Left sidebar with favorites (from `config.edn`) and recent pages (`t l` hides it)
- [x] Several graphs, switched from the sidebar menu, with a window per graph on desktop
- [x] Light and dark theme, or follow the system
- [x] Accent colors, as in Logseq
- [x] Linux and Android

### Phase 2

- [ ] Collapsing and moving bullets
- [ ] Tasks (today `TODO` and `DONE` are shown as text)
- [ ] Block references and embeds
- [ ] Properties (today they are shown as text)
- [ ] Images and other assets
- [ ] Adding and removing favorites
- [ ] All pages
- [ ] Graph view
- [ ] Right sidebar
- [ ] Back and forward navigation, including the Android Back button
- [ ] Indenting by touch on Android
- [ ] Windows, macOS and iOS

Unsupported syntax is shown as text and left as it is. Org files are not supported.

## Install

Releases are built with the **Release** workflow (Actions tab → Release → Run workflow).

- **Linux:** unpack the archive and run `plainseq`. It needs WebKitGTK 4.1 (Fedora: `webkit2gtk4.1`,
  Ubuntu: `libwebkit2gtk-4.1-0`).
- **Android:** install the APK (arm64), allow "All files access" when asked, then add the folder that
  Syncthing keeps in sync.

## Development

```sh
npm install
npm run dev     # in a browser, using an in-memory copy of sample/
npm test        # core logic, including checks that saving changes only what was edited
npm run test:e2e  # editing in a real browser (needs Google Chrome)
npm run test:android  # the debug APK on a running emulator
cargo test --manifest-path src-tauri/Cargo.toml  # file writing (needs the packages below)
```

The desktop app needs the WebKitGTK development packages. On Fedora, using a toolbox:

```sh
toolbox create plainseq
toolbox run -c plainseq sudo dnf install webkit2gtk4.1-devel openssl-devel librsvg2-devel libxdo-devel gcc gcc-c++ make
toolbox run -c plainseq bash -c 'PATH="$HOME/.cargo/bin:$PATH" npm run tauri build -- --no-bundle'
./src-tauri/target/release/plainseq
```

Use `tauri dev` instead of `tauri build` for live reload.

## Android

Needs the Android SDK and NDK and Java 21. With `JAVA_HOME`, `ANDROID_HOME` and `NDK_HOME` set:

```sh
npm run tauri android build -- --apk --target aarch64
```

The APK is only signed if `src-tauri/gen/android/keystore.properties` exists, with `storeFile`, `password`
and `keyAlias`. The release workflow creates it from the `ANDROID_KEYSTORE_BASE64` and
`ANDROID_KEYSTORE_PASSWORD` secrets.

## License

AGPL-3.0. Page and journal naming is ported from [Logseq OG](https://github.com/logseq/og),
and Markdown parsing uses its `mldoc` parser.
