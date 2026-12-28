#!/bin/sh
# Installs Agent Office.
#   curl -fsSL https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.sh | sh
# Options (with a pipe: `sh -s -- <options>`):
#   --user        unpack into ~/.local, without sudo, also on Arch
#   --no-browser  do not open the office afterwards
#   --uninstall   remove Agent Office and what it set up

REPO=Musabbarel/agent-office-app
BASE_URL=${AGENT_OFFICE_BASE_URL:-https://github.com/$REPO/releases/latest/download}

say() { printf '%s\n' "$*"; }
die() { printf 'agent-office: %s\n' "$*" >&2; exit 1; }
has() { command -v "$1" >/dev/null 2>&1; }

# fetch <file name> <folder>
fetch() {
  curl -fsSL "$BASE_URL/$1" -o "$2/$1" 2>/dev/null && return 0
  # A private repository answers 404; a logged-in gh can still read it.
  if [ -z "${AGENT_OFFICE_BASE_URL:-}" ] && has gh; then
    gh release download -R "$REPO" -p "$1" -D "$2" --clobber && return 0
  fi
  die "could not download $1 from $BASE_URL"
}

# download <file name> <folder>: the file and its checksum, verified
download() {
  say "Downloading $1"
  fetch "$1" "$2"
  fetch "$1.sha256" "$2"
  (cd "$2" && sha256sum -c "$1.sha256" >/dev/null 2>&1) || die "checksum of $1 does not match; nothing was installed"
}

as_root() {
  if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi
}

node_ok() {
  has node && node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 1) ? 0 : 1)' 2>/dev/null
}

need_node() {
  node_ok && return 0
  say "Agent Office needs Node.js 22.1 or newer$(has node && printf ' (found %s)' "$(node -v)")." >&2
  say "Get it with your package manager (apt install nodejs, dnf install nodejs), from https://nodejs.org/en/download or with nvm, then run this again." >&2
  exit 1
}

main() {
  set -eu
  user=0 uninstall=0 init_args=''
  for arg in "$@"; do
    case $arg in
      --user) user=1 ;;
      --no-browser) init_args=--no-browser ;;
      --uninstall) uninstall=1 ;;
      *) die "unknown option: $arg" ;;
    esac
  done
  [ "$(uname -s)" = Linux ] || die 'this installer supports Linux only'
  [ -n "${HOME:-}" ] || die 'HOME is not set'
  dest=${XDG_DATA_HOME:-$HOME/.local/share}/agent-office
  link=$HOME/.local/bin/agent-office
  arch=0
  if [ "$user" = 0 ] && has pacman; then arch=1; fi

  if [ "$uninstall" = 1 ]; then
    if [ -x "$dest/dist/cli/main.js" ]; then
      "$dest/dist/cli/main.js" deinit --purge || say 'Could not remove the hooks; see above.'
      rm -rf "$dest"
      if [ -L "$link" ]; then rm -f "$link"; fi
      say "Removed $dest"
    elif has pacman && pacman -Qq agent-office >/dev/null 2>&1; then
      # The package removes the hooks of the user who runs sudo.
      as_root pacman -R --noconfirm agent-office
    else
      say 'Agent Office is not installed.'
    fi
    return 0
  fi

  # As root the archive would land in root's home or leave root's files in yours.
  if [ "$arch" = 0 ] && [ "$(id -u)" = 0 ]; then die 'run this as your own user, without sudo'; fi
  has curl || die 'curl is needed'
  has sha256sum || die 'sha256sum is needed'
  if [ "$arch" = 0 ]; then need_node; has tar || die 'tar is needed'; fi

  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  fetch latest.txt "$tmp"
  version=$(cat "$tmp/latest.txt")
  case $version in *[!0-9.]* | '') die "unexpected version number: $version" ;; esac

  if [ "$arch" = 1 ]; then
    package=agent-office-$version-1-any.pkg.tar.zst
    download "$package" "$tmp"
    has node || say 'Node.js is not installed yet; pacman installs it as a dependency.'
    # pacman and sudo ask on the terminal, not on the pipe this script came from.
    if (: </dev/tty) 2>/dev/null; then as_root pacman -U "$tmp/$package" </dev/tty; else as_root pacman -U --noconfirm "$tmp/$package"; fi
    bin=/usr/bin/agent-office
  else
    archive=agent-office-$version-linux.tar.gz
    download "$archive" "$tmp"
    if [ -e "$dest" ] && ! grep -q '"name": "agent-office"' "$dest/package.json" 2>/dev/null; then
      die "$dest exists and is not an Agent Office installation"
    fi
    mkdir -p "$(dirname "$dest")" "$(dirname "$link")"
    rm -rf "$dest.new"
    mkdir "$dest.new"
    tar -xzf "$tmp/$archive" -C "$dest.new" --strip-components=1 --no-same-owner --no-same-permissions
    # The path stays the same, so the hooks stay valid across upgrades.
    rm -rf "$dest"
    mv "$dest.new" "$dest"
    if [ -e "$link" ] && [ ! -L "$link" ]; then die "$link exists and is not a link; left unchanged"; fi
    ln -sfn "$dest/dist/cli/main.js" "$link"
    say "Installed $dest"
    case :$PATH: in
      *":$HOME/.local/bin:"*) ;;
      *) say "Add $HOME/.local/bin to your PATH to type \`agent-office\`." ;;
    esac
    bin=$dest/dist/cli/main.js
  fi

  if [ "$(id -u)" = 0 ]; then
    say 'Installed. Now run `agent-office init` as your own user.'
    return 0
  fi
  "$bin" init $init_args </dev/null
}

main "$@"
