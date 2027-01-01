#!/usr/bin/env bash
# Installs Plainseq for the current user, without sudo.
#
#   install.sh            the latest release (a pre-release if there is nothing else)
#   install.sh v1.0.0     a specific release
#   install.sh --local    your own build, from a checkout

set -euo pipefail

REPO="hojmark/plainseq"

fail() {
  echo "Error: $1" >&2
  exit 1
}

require() {
  local command
  for command in "$@"; do
    command -v "$command" > /dev/null || fail "$command is required"
  done
}

# Asks the binary itself which libraries it cannot load, before anything is installed.
check_libraries() {
  local missing
  missing=$(ldd "$1" 2>&1 | grep "not found" || true)
  [[ -z "$missing" ]] && return

  echo "$missing" >&2
  if command -v dnf > /dev/null; then
    echo "Install WebKitGTK with: sudo dnf install webkit2gtk4.1" >&2
  elif command -v apt > /dev/null; then
    echo "Install WebKitGTK with: sudo apt install libwebkit2gtk-4.1-0" >&2
  elif command -v pacman > /dev/null; then
    echo "Install WebKitGTK with: sudo pacman -S webkit2gtk-4.1" >&2
  fi
  echo "Warning: Plainseq will not start until the libraries above are installed." >&2

  # The script itself is on stdin when piped into bash, so the answer is read from the terminal.
  local answer=""
  printf "Install anyway? [y/N] " >&2
  { read -r answer < /dev/tty; } 2> /dev/null || echo >&2
  [[ "$answer" =~ ^[Yy]$ ]] || fail "nothing was installed"
}

latest_tag() {
  local response
  response=$(curl -fsSL "https://api.github.com/repos/$REPO/$1" 2>/dev/null) || return 0
  # Reads all input, so that no command in the pipe is cut off.
  grep -o '"tag_name": *"[^"]*"' <<< "$response" | sed -n '1s/.*"\([^"]*\)"$/\1/p'
}

main() {
  local version="${1:-}"
  local data="${XDG_DATA_HOME:-$HOME/.local/share}"
  local bin="$HOME/.local/bin/plainseq"
  local binary icons size

  [[ "$(uname -sm)" == "Linux x86_64" ]] || fail "only Linux x86_64 is supported"

  require install ldd

  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT

  if [[ "$version" == "--local" ]]; then
    local root
    root=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
    binary="$root/src-tauri/target/release/plainseq"
    icons="$root/src-tauri/icons"
    [[ -x "$binary" ]] || fail "no build found, run: npm run tauri build -- --no-bundle"
  else
    require curl tar gzip sha256sum
    [[ -n "$version" ]] || version=$(latest_tag releases/latest)
    [[ -n "$version" ]] || version=$(latest_tag releases)
    [[ -n "$version" ]] || fail "could not find a release of $REPO"
    version="v${version#v}"

    local archive="plainseq-${version#v}-linux-x86_64.tar.gz"
    local release="https://github.com/$REPO/releases/download/$version"
    echo "Downloading Plainseq ${version#v}..."
    curl -fsSL -o "$tmp/$archive" "$release/$archive" || fail "could not download $archive"
    curl -fsSL -o "$tmp/SHA256SUMS" "$release/SHA256SUMS" || fail "could not download SHA256SUMS"
    (cd "$tmp" && sha256sum --check --quiet --ignore-missing SHA256SUMS) || fail "checksum mismatch"
    tar -xzf "$tmp/$archive" -C "$tmp" plainseq

    binary="$tmp/plainseq"
    icons="$tmp"
    local raw="https://raw.githubusercontent.com/$REPO/$version/src-tauri/icons"
    curl -fsSL -o "$icons/128x128@2x.png" "$raw/128x128@2x.png" || fail "could not download the icon"
    # Older releases have no icon drawn for small sizes.
    if curl -fsSL -o "$tmp/16x16.png" "$raw/16x16.png" 2>/dev/null; then
      curl -fsSL -o "$tmp/32x32.png" "$raw/32x32.png" || fail "could not download the icon"
    fi
  fi

  check_libraries "$binary"

  install -Dm755 "$binary" "$bin"
  install -Dm644 "$icons/128x128@2x.png" "$data/icons/hicolor/256x256/apps/plainseq.png"
  for size in 16x16 32x32; do
    [[ ! -f "$icons/$size.png" ]] || install -Dm644 "$icons/$size.png" "$data/icons/hicolor/$size/apps/plainseq.png"
  done
  # An existing icon cache hides new icons unless it is older than this directory.
  touch "$data/icons/hicolor"
  mkdir -p "$data/applications"
  cat > "$data/applications/plainseq.desktop" << EOF
[Desktop Entry]
Type=Application
Name=Plainseq
Comment=Outliner for Markdown graphs
Exec="$bin"
Icon=plainseq
Categories=Office;
StartupWMClass=plainseq
EOF

  echo "Installed Plainseq to $bin"
}

# Nothing runs until the whole script has arrived when it is piped into bash.
main "$@"
