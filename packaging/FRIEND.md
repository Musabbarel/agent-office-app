# Agent Office: friend's guide

## English

A live 3D office for your AI coding agents. It runs only on your computer, on Linux, macOS and Windows 10/11 (Node.js 22.1 or newer; on Arch, pacman installs it for you).

1. Install:
   - **Linux / macOS** (without sudo; on Arch it asks for your password itself): `curl -fsSL https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.sh | sh`
     (Need Node? macOS: `brew install node`. Arch if pacman cannot fetch `nodejs`: `sudo pacman -Syu`.)
   - **Windows** (PowerShell, without administrator rights): `irm https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.ps1 | iex`
     (Need Node? `winget install OpenJS.NodeJS.LTS`, then open a new terminal.)
   - **Any of them, with Node.js installed:** `npx agent-office-app`
2. The office opens at http://localhost:4747.
3. Restart Claude Code, Codex and T3 Code.
4. In Codex, type `/hooks` and trust the new hooks. Codex skips them until you do.
5. Installed or first used a tool later? Run `agent-office init` again.

- Projects: everything in `~/.t3/projects` is added for you. Others: `agent-office add-root ~/code` or `agent-office add ~/work/shop`.
- Open again: `agent-office open` (or "Agent Office" in your app menu on Arch). The service starts when you log in.
- Open it together with `t3`: `agent-office shell install`, then open a new terminal.
- Settings: the gear button in the left drawer.
- Update: `agent-office update`. The app asks GitHub once a day for the newest version number (sends nothing about you); turn this off in Settings.
- Remove: Arch `sudo pacman -R agent-office`; Linux / macOS `curl -fsSL https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.sh | sh -s -- --uninstall`; Windows `& ([scriptblock]::Create((irm https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.ps1))) -Uninstall`. Hooks come out too; your projects stay.
- Something fails: `~/.agent-office/server.log` (Linux also `journalctl --user -u agent-office`), `agent-office list`.
- "needs Node.js 22.1" (nvm and similar): switch to a newer Node (or `nvm use system`), then try again.

## Türkçe

Yapay zekâ kodlama ajanların için canlı bir 3B ofis. Yalnızca senin bilgisayarında çalışır; Linux, macOS ve Windows 10/11 desteklenir (Node.js 22.1 veya üzeri gerekir; Arch'ta pacman kendisi kurar).

1. Kurulum:
   - **Linux / macOS** (sudo olmadan; Arch'ta parolanı kendisi sorar): `curl -fsSL https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.sh | sh`
     (Node yoksa macOS: `brew install node`. Arch'ta pacman `nodejs` indiremezse: `sudo pacman -Syu`.)
   - **Windows** (PowerShell, yönetici izni gerekmez): `irm https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.ps1 | iex`
     (Node yoksa `winget install OpenJS.NodeJS.LTS` çalıştırıp yeni bir terminal aç.)
   - **Üçünde de, Node.js kuruluysa:** `npx agent-office-app`
2. Ofis http://localhost:4747 adresinde açılır.
3. Claude Code, Codex ve T3 Code'u yeniden başlat.
4. Codex'te `/hooks` yaz ve yeni hook'lara güven. Bunu yapana kadar Codex onları atlar.
5. Bir aracı sonradan kurdun veya ilk kez kullandın mı? `agent-office init` komutunu yeniden çalıştır.

- Projeler: `~/.t3/projects` içindekiler kendiliğinden eklenir. Diğerleri: `agent-office add-root ~/code` veya `agent-office add ~/work/shop`.
- Tekrar açmak: `agent-office open` (Arch'ta uygulama menüsünde "Agent Office"). Servis oturum açınca başlar.
- `t3` ile birlikte açılsın: `agent-office shell install`, sonra yeni bir terminal aç.
- Ayarlar: sol çekmecedeki dişli düğmesi.
- Güncelleme: `agent-office update`. Uygulama günde bir kez GitHub'dan en yeni sürüm numarasını sorar (senin hakkında hiçbir şey göndermez); Ayarlar'dan kapatabilirsin.
- Kaldırma: Arch `sudo pacman -R agent-office`; Linux / macOS `curl -fsSL https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.sh | sh -s -- --uninstall`; Windows `& ([scriptblock]::Create((irm https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.ps1))) -Uninstall`. Hook'ları da siler; projelerin kalır.
- Bir şey çalışmazsa: `~/.agent-office/server.log` (Linux'ta ayrıca `journalctl --user -u agent-office`), `agent-office list`.
- "needs Node.js 22.1" uyarısı (nvm ve benzeri): daha yeni bir Node sürümüne geç (veya `nvm use system`), sonra tekrar dene.
