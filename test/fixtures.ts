/** Files with the kinds of syntax and formatting that a careless rewrite would damage. */
export const fixtures: Record<string, string> = {
  plain: "- one\n- two\n- three\n",
  nested: "- a\n\t- b\n\t\t- c\n\t- d\n- e\n\t- f\n",
  spaces: "- a\n  - b\n    - c\n  - d\n- e\n",
  crlf: "- a é\r\n\t- b\r\n\t  more\r\n- c\r\n",
  noFinalNewline: "- a\n\t- b\n- c",
  bom: "\uFEFF- a\n- b\n",
  preamble: "title:: Page\ntags:: x, y\n\nSome intro text.\n\n- a\n- b\n",
  properties: "- a\n  id:: 63b70dc8-1d59-4348-9737-e62b17fdabca\n  collapsed:: true\n\t- b\n\t  key:: value\n- c\n",
  code: "- ```js\n  - not a bullet\n\n  const x = 1;\n  ```\n- after\n\t- ```\n\t  * nope\n\t  ```\n- end\n",
  blankLines: "- a\n\n- b\n  \n  second paragraph\n\n\n- c\n\n",
  markers: "- TODO [#A] a\n  SCHEDULED: <2026-12-30 Wed>\n- DONE b\n  :LOGBOOK:\n  CLOCK: [2026-12-30 Wed 10:00:00]\n  :END:\n- c\n",
  blocks: "- #+BEGIN_QUERY\n  {:title \"x\"}\n  #+END_QUERY\n- | a | b |\n  |---|---|\n  | 1 | 2 |\n- > quote\n- ## Heading\n- {{query [[x]]}}\n",
  emptyBullets: "-\n- \n\t-\n- a\n",
  headings: "# Title\n\nintro\n\n## Section\n- a\n\t- b\n",
  emoji: "- 🎉 [[Ærø]] #日本\n\t- ((63b70dc8-1d59-4348-9737-e62b17fdabca)) 👨‍👩‍👧\n- z\n",
};
