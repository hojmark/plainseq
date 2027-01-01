# Feature gaps compared with Logseq OG

Features of [Logseq OG](https://github.com/logseq/og) (the file version) that Plainseq does not have, or only has
in part. The Markdown files are left as they are unless you edit them.

~~Struck out~~ features are not planned.

## Display problems

These are missing features that also hide text. The file is unchanged, and the text shows when the block is edited.

- Macros, such as `{{query ...}}`, `{{embed ...}}` and `{{video ...}}`, are not shown at all
- Inline math (`$x^2$`) is not shown
- Footnote references (`[^1]`) are not shown
- Superscript and subscript (`x^{2}`) are not shown
- Email addresses in angle brackets are not shown

## Outline and blocks

- Collapsing and expanding blocks, including honoring `collapsed:: true`
- Zooming into a block, with breadcrumbs
- Moving blocks up and down
- Drag and drop of blocks
- Selecting several blocks
- Copying, cutting, pasting, indenting and deleting several blocks at once
- Pasting an outline or multiple paragraphs as separate blocks
- Undo and redo across blocks
- Joining a block with the previous one using Backspace or Delete
- Block context menu
- Copying a block reference or block embed

## Editor

- `/` slash commands
- `<` commands for inserting `#+BEGIN_...` blocks
- Autocomplete for `[[page]]` links and `#tags`
- Autocomplete for `((block))` references
- Autocomplete for properties, templates and emoji
- Automatic pairing of brackets, quotes and formatting characters
- Shortcuts for bold, italic, highlight, strikethrough and links
- Formatting toolbar for selected text
- Turning a pasted URL on selected text into a link
- Converting pasted HTML to Markdown
- Date picker
- Mobile editing toolbar, for example for indent, outdent and tasks
- Swipe gestures on blocks

## Links, references and embeds

- Block references `((uuid))`
- Block embeds and page embeds
- Labelled block references
- Reference counts on blocks
- Unlinked references
- Filtering linked references
- Editing blocks directly in linked references
- Parent and child blocks shown in linked references
- Hover preview of page and block references
- Page aliases (`alias::`)

## Pages

- Renaming pages, with links updated
- Deleting pages
- Merging pages
- All pages view
- Namespace hierarchy on a page
- Page menu, for example to copy a page or open its file
- Editing page properties in a dedicated way
- Navigating back and forward in history

## Properties

- Property types and links in property values
- Autocomplete of property names and values
- Property pages
- Settings for hiding properties
- Properties other than `title::`, `icon::` and `tags::` having any effect

## Tasks and dates

- Picking scheduled and deadline dates
- Scheduled and deadline tasks listed on today's journal
- Choosing priorities from a menu
- Logbook view with each time entry (only the total is shown, with entries as a tooltip)
- Default queries on the journal page, such as NOW and NEXT

## Queries

- Simple queries `{{query ...}}`
- Advanced Datalog queries
- Query results as a table
- Custom views and query functions

## Markdown and rendering

- Images
- Audio, video and PDF embeds
- Tables
- Lists inside a block (`*`, `+` and numbered)
- Numbered block lists (`logseq.order-list-type::`)
- Horizontal rules
- Math (LaTeX), inline and display
- Admonitions, such as `#+BEGIN_NOTE` and `#+BEGIN_TIP`
- Other `#+BEGIN_...` blocks, such as center and verse
- Footnotes
- Inline HTML and Hiccup
- Diagrams (Mermaid)
- Running code blocks (Clojure)

## Macros and embeds from the web

- User-defined macros from `config.edn`
- YouTube, Vimeo and Bilibili videos, with timestamps
- Tweets
- Cloze deletions
- Custom renderers

## Assets and files

- Adding attachments by drag and drop, paste or file picker
- Opening linked local files
- Resizing images
- Viewing the list of assets
- Editing `config.edn` and `custom.css` in the app
- Org files

## Search and navigation

- Searching within the current page
- Command palette
- Fuzzy matching in block content
- Filtering search by type
- Right sidebar, including opening pages and blocks with Shift+click
- Adding, removing and reordering favorites
- Contents page in the sidebar

## Larger features

- ~~Graph view~~
- ~~Whiteboards~~
- ~~Flashcards and spaced repetition~~
- PDF annotation
- Zotero integration
- Templates, including the default journal template
- Plugins and the plugin marketplace
- Themes from the marketplace, and custom CSS
- Publishing and exporting a graph as HTML
- Exporting as Markdown, OPML, PNG or JSON
- Importing from other tools
- Presentation mode
- Git auto-commit
- Built-in sync (external tools such as Syncthing work)

## Settings and customization

- Custom keyboard shortcuts
- Vim-like navigation and most other keyboard shortcuts
- Many `config.edn` options, such as `:default-home`, `:hidden`, `:default-templates` and `:macros`
- Choosing the date format, preferred workflow and other graph settings in the app
- Custom fonts and wide mode
- Translations
- Creating a new graph with starter files

## Platforms

- Windows
- macOS
- iOS
- Web version
- Quick capture from the Android share menu
- Opening `logseq://` links
