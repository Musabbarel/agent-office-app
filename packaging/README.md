# Packaging

## What is built

`npm run package` (needs the dev dependencies and GNU `tar`) writes to `release/`:

| File | Contents |
|---|---|
| `agent-office-<version>/` | The self-contained app: `dist/cli`, `dist/hooks`, `dist/web`, `assets`, `share` (unit, desktop entry), notices. Plain JavaScript, no `node_modules` |
| `agent-office-<version>-linux.tar.gz` | The same for Linux and macOS, reproducible for the same sources and `SOURCE_DATE_EPOCH` (default: last commit) |
| `agent-office-<version>-windows.zip` | The same for Windows, reproducible for the same sources and `SOURCE_DATE_EPOCH` |
| `agent-office-<version>-1-any.pkg.tar.zst` | Arch package, only where `makepkg` exists |
| `*.sha256`, `latest.txt`, `install.sh`, `install.ps1` | What the installers download |
| `SHA256SUMS` | The version and the checksum of every uploaded file; signed into `SHA256SUMS.sig` |
| `npm/` | The npm package `agent-office-app` (not uploaded to GitHub) |

The version is defined in `package.json` only. `node packaging/build.ts --out <dir>` builds elsewhere without touching the repository. The build deletes `release/` first and takes the web page from the working tree as it is.

## Release

1. Set the version: `npm version <x.y.z> --no-git-tag-version`.
2. `npm test && npm run typecheck`, then commit.
3. `npm run package`. It also updates `arch/PKGBUILD` (version, checksum) and `arch/.SRCINFO`; commit those.
4. Sign: `node packaging/sign.ts` (asks for the passphrase). Skip this only while no release key exists.
5. Upload the files just built. Do not rebuild in between, or the checksum in `PKGBUILD` and the signature no longer match. Without a key, leave out `SHA256SUMS.sig`:

```sh
cd release
gh release create v<x.y.z> -R Musabbarel/agent-office-app --title v<x.y.z> \
  agent-office-*.tar.gz* agent-office-*.zip* agent-office-*.pkg.tar.zst* latest.txt install.sh install.ps1 SHA256SUMS SHA256SUMS.sig
```

The installers read the latest release, so do not mark it as a pre-release.

6. Publish to npm (below).

## npm

The name `agent-office` belongs to somebody else there, so the package is `agent-office-app`. Once: an npm account with two-factor authentication, then `npm login`. For each release, from the folder built above:

```sh
cd release/npm
npm pack --dry-run   # only dist, assets, docs, share and the text files
npm publish
```

A published version cannot be replaced; raise the version instead. `npx agent-office-app` copies the package to the per-user folder of the installers and runs `init`, so updates then come from the GitHub releases, not from npm. The signature below does not cover npm: whoever holds the npm account can publish there.

## Signing

With a public key in `src/shared/release-keys.ts`, `agent-office update` installs only what that key signed: `SHA256SUMS` must carry a valid signature, name the version in `latest.txt`, be newer than the installed one, and match the installer and the package. So somebody who takes over the GitHub account cannot push a changed version to people who already have the app.

**Once**

1. `node packaging/sign.ts --new-key` writes the encrypted private key to `~/.config/agent-office-release/key.pem` and prints the public key.
2. Put the public key into `RELEASE_KEYS`, commit, and make a release. Updates are checked from that version on.

`AGENT_OFFICE_KEY` names another key file; `AGENT_OFFICE_KEY_PASSPHRASE_FILE` names a file with the passphrase instead of the prompt.

**Keeping it.** The key never goes into a repository, a CI secret or GitHub. Copy `key.pem` to a second place you control (a USB stick, a password manager) and keep the passphrase apart from it. If the key or the passphrase is lost, no installed copy can update any more: everybody has to run the install command again.

**Replacing it.** Add the new public key to `RELEASE_KEYS` next to the old one and publish that release signed with the *old* key. Later releases are signed with the new key, and the old entry can go. Whoever skipped the transition release has to run the install command again. If the old key was stolen, do not sign with it any more; say so publicly and have people reinstall.

**What it does not protect**

- The very first install: `curl … | sh`, `irm … | iex`, a downloaded archive, the Arch package and `npx` trust GitHub or npm as they are. The same holds for every later run of those commands by hand.
- A takeover cannot push a change, but it can hold back updates by leaving `latest.txt` at an old version.
- Copies older than the first release with a key update without any check.
- A key or a build machine in the wrong hands.

## Before others can use it

- **The public repository is `agent-office-app`. Development happens in a private one that must never be made public:** its old commits, backup branches and refs hold personal data. Publish only an export of the tracked files (`git archive HEAD`), committed on top of the public history. Never add the public repository as a remote of the private checkout.
- **Sign the releases first** (see Signing). Run by hand, `install.sh` and `install.ps1` only compare a checksum from the same place as the download, so they do not notice a replaced release.
- The provider logos in `assets/logos` are trademarks, used only to show which provider an agent belongs to. Check the owners' brand rules, or leave the folder out (letter badges are shown instead).

## AUR

The release must be public, because the AUR builds from the download URL.

1. Create an account at aur.archlinux.org and add your SSH key.
2. `git clone ssh://aur@aur.archlinux.org/agent-office.git`
3. Copy `arch/PKGBUILD`, `arch/.SRCINFO` and `arch/agent-office.install` into it.
4. Test with `makepkg -si`, then commit and push.

For a packaging change alone, raise `pkgrel` and run `makepkg --printsrcinfo > .SRCINFO`. `build.ts` and `install.sh` assume `pkgrel=1`.

## Later: other channels

- **Windows:** a winget manifest and a Start menu shortcut (`.zip`, `install.ps1`, `.cmd` shim, Task Scheduler autostart and PowerShell `t3` wrapper are in place; local server racks stay Linux only).
- **macOS:** a Homebrew formula (`install.sh` and launchd autostart are in place; official release tarballs must still be built on Linux with GNU tar).
