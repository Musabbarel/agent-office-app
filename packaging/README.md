# Packaging

## What is built

`npm run package` (needs the dev dependencies) writes to `release/`:

| File | Contents |
|---|---|
| `agent-office-<version>/` | The self-contained app: `dist/cli`, `dist/hooks`, `dist/web`, `assets`, `share` (unit, desktop entry), notices. Plain JavaScript, no `node_modules` |
| `agent-office-<version>-linux.tar.gz` | The same, reproducible for the same sources and `SOURCE_DATE_EPOCH` (default: last commit) |
| `agent-office-<version>-1-any.pkg.tar.zst` | Arch package, only where `makepkg` exists |
| `*.sha256`, `latest.txt`, `install.sh` | What the installer downloads |

The version is defined in `package.json` only. `node packaging/build.ts --out <dir>` builds elsewhere without touching the repository. The build deletes `release/` first and takes the web page from the working tree as it is.

## Release

1. Set the version: `npm version <x.y.z> --no-git-tag-version`.
2. `npm test && npm run typecheck`, then commit.
3. `npm run package`. It also updates `arch/PKGBUILD` (version, checksum) and `arch/.SRCINFO`; commit those.
4. Upload the files just built. Do not rebuild in between, or the checksum in `PKGBUILD` no longer matches:

```sh
cd release
gh release create v<x.y.z> -R Musabbarel/agent-office-app --title v<x.y.z> \
  agent-office-*.tar.gz* agent-office-*.pkg.tar.zst* latest.txt install.sh
```

The installer reads the latest release, so do not mark it as a pre-release.

## Before others can use it

- **The public repository is `agent-office-app`. Development happens in a private one that must never be made public:** its old commits, backup branches and refs hold personal data. Publish only an export of the tracked files (`git archive HEAD`), committed on top of the public history. Never add the public repository as a remote of the private checkout.
- **Sign the releases first.** `install.sh` only compares a checksum from the same place as the download, so it does not notice a replaced release.
- The repository has no licence. Choose one, add `LICENSE` to the build and set `license=()` in `PKGBUILD`.
- The provider logos in `assets/logos` are trademarks, used only to show which provider an agent belongs to. Check the owners' brand rules, or leave the folder out (letter badges are shown instead).

## AUR

The release must be public, because the AUR builds from the download URL.

1. Create an account at aur.archlinux.org and add your SSH key.
2. `git clone ssh://aur@aur.archlinux.org/agent-office.git`
3. Copy `arch/PKGBUILD`, `arch/.SRCINFO` and `arch/agent-office.install` into it.
4. Test with `makepkg -si`, then commit and push.

For a packaging change alone, raise `pkgrel` and run `makepkg --printsrcinfo > .SRCINFO`. `build.ts` and `install.sh` assume `pkgrel=1`.

## Later: other platforms

The built folder is platform independent. Per platform these are missing:

- **Windows:** a `.zip` and a PowerShell installer (or winget); a `.cmd` shim for `agent-office`; autostart through the Task Scheduler in place of the systemd unit (`src/cli/service.ts`); a PowerShell `t3` wrapper; a Start menu entry. Hook commands already have a Windows form (`hookCommand`). The local server racks stay Linux only.
- **macOS:** a Homebrew formula or the tarball installer (`install.sh` refuses non-Linux, and needs `shasum -a 256` there); a launchd agent in place of the unit; the tarball must be built with GNU tar.
- **npm:** publish the built folder (`npm publish release/agent-office-<version>`). Its `package.json` has no dependencies and needs `private` unset, which it already is. It needs a licence first. The hooks point into the global `node_modules`, so changing the Node version means running `agent-office init` again.
