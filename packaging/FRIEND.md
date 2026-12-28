# Agent Office: friend's guide

## English

A live 3D office for your AI coding agents. It runs only on your computer. You need CachyOS or Arch.

1. As yourself, without sudo (it asks for your password itself): `curl -fsSL https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.sh | sh`
   If pacman cannot fetch `nodejs`, run `sudo pacman -Syu` and try again.
2. The office opens at http://localhost:4747.
3. Restart Claude Code, Codex and T3 Code.
4. In Codex, type `/hooks` and trust the new hooks. Codex skips them until you do.
5. Installed or first used a tool later? Run `agent-office init` again.

- Projects: everything in `~/.t3/projects` is added for you. Others: `agent-office add-root ~/code` or `agent-office add ~/work/shop`.
- Open again: `agent-office open`, or "Agent Office" in your app menu. The service starts when you log in.
- Open it together with `t3`: `agent-office shell install`, then open a new terminal.
- Settings: the gear button in the left drawer.
- Update: `agent-office update`. The app asks GitHub once a day for the newest version number (sends nothing about you); turn this off in Settings.
- Remove: `sudo pacman -R agent-office`. It also takes your hooks out. Your projects stay.
- Something fails: `journalctl --user -u agent-office`, `~/.agent-office/server.log`, `agent-office list`.
- "needs Node.js 22.1" (nvm and similar): run `nvm use system`, then try again.

## Türkçe

Yapay zekâ kodlama ajanların için canlı bir 3B ofis. Yalnızca senin bilgisayarında çalışır. CachyOS veya Arch gerekir.

1. Kendi kullanıcınla, sudo olmadan (parolanı kendisi sorar): `curl -fsSL https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.sh | sh`
   pacman `nodejs` paketini indiremezse `sudo pacman -Syu` çalıştırıp tekrar dene.
2. Ofis http://localhost:4747 adresinde açılır.
3. Claude Code, Codex ve T3 Code'u yeniden başlat.
4. Codex'te `/hooks` yaz ve yeni hook'lara güven. Bunu yapana kadar Codex onları atlar.
5. Bir aracı sonradan kurdun veya ilk kez kullandın mı? `agent-office init` komutunu yeniden çalıştır.

- Projeler: `~/.t3/projects` içindekiler kendiliğinden eklenir. Diğerleri: `agent-office add-root ~/code` veya `agent-office add ~/work/shop`.
- Tekrar açmak: `agent-office open` ya da uygulama menüsünde "Agent Office". Servis oturum açınca başlar.
- `t3` ile birlikte açılsın: `agent-office shell install`, sonra yeni bir terminal aç.
- Ayarlar: sol çekmecedeki dişli düğmesi.
- Güncelleme: `agent-office update`. Uygulama günde bir kez GitHub'dan en yeni sürüm numarasını sorar (senin hakkında hiçbir şey göndermez); Ayarlar'dan kapatabilirsin.
- Kaldırma: `sudo pacman -R agent-office`. Hook'ları da siler. Projelerin kalır.
- Bir şey çalışmazsa: `journalctl --user -u agent-office`, `~/.agent-office/server.log`, `agent-office list`.
- "needs Node.js 22.1" uyarısı (nvm ve benzeri): `nvm use system` çalıştırıp tekrar dene.
