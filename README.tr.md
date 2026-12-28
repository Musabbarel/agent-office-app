<div align="center">

<img src="assets/icon.svg" width="72" height="72" alt="">

# Agent Office

**Yapay zekâ kodlama ajanların, kendi bilgisayarındaki minik bir 3B ofiste çalışıyor.**

[English](README.md) · Türkçe

<img src="docs/images/office-live.webp" alt="Gece masalarında çalışan ajanlar; her birinin adı, modeli ve görevi görünüyor" width="960">

<a href="https://musabbarel.github.io/agent-office-app/">Tarayıcıda dene</a>

</div>

Claude, Codex, Antigravity, OpenCode ve Cursor terminalde ya da sohbet penceresinde çalışır. Birkaçını aynı anda çalıştırınca kimin ne yaptığını takip etmek zorlaşır. Agent Office her birine bir beden, bir masa ve bir isim etiketi verir; tek bakışta görürsün.

## Kurulum

Linux ve macOS'ta tek komut:

```sh
curl -fsSL https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.sh | sh
```

Ofis `http://localhost:4747` adresinde açılır. Sonra:

1. **Yapay zekâ araçlarını kapatıp aç**, böylece ofise haber vermeye başlarlar.
2. **Yalnızca Codex'te:** `/hooks` yaz ve yeni hook'lara güven.

Node.js 22.1 veya yenisi gerekir; Arch ve CachyOS'ta kendiliğinden kurulur. Güncellemek için `agent-office update` çalıştır. Kaldırmak için aynı komutun sonunu `| sh -s -- --uninstall` yap.

Windows 10 ve 11'de bunun yerine PowerShell'de şunu çalıştır (kaldırmak için [kılavuza](docs/guide.md) bak):

```powershell
irm https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.ps1 | iex
```

Node.js zaten varsa `npx agent-office-app` üçünde de kurar; `npx agent-office-app demo` yalnızca gösterir.

## Ofiste ne görürsün?

| Ofiste | Anlamı |
|---|---|
| Turuncu isim etiketi | Ajan **seni bekliyor** |
| Masada yazan ajan | Kod yazıyor |
| Toplantı odasında toplantı | Ana ajan görev dağıtıyor |
| Önce kızaran, sonra alev alan ajan 🔥 | 10, 30, 60 dakikadır ara vermeden çalışıyor |
| Lobideki koltukta oturan ajan | İşi bitti, ya da bir komutu veya başka bir ajanı bekliyor; etiketinde yazar |
| Etikette dal adı | Başka bir git dalında ya da ayrı bir kopyada çalışıyor |
| Sunucu dolabındaki ışıklar | Bilgisayarında yerel bir sunucu çalışıyor |
| Masadaki belge | Ajan bir Markdown veya PDF yazdı; tıklayıp okuyabilirsin |

İstersen ayarlardan "Notify me" ve "Sound"u aç: bir ajan seni beklediğinde veya hata verdiğinde bildirim gelir ve kısa bir zil çalar.

<img src="docs/images/desks.jpg" alt="Masaların yakından görünümü: ajanlar, bir kedi ve alev almış bir ajan" width="100%">

## Çalıştığı araçlar

| Araç | Durum |
|---|---|
| Claude Code, Codex | Çalışıyor |
| Antigravity | Çalışıyor, biraz daha az şey gösterir |
| Gemini CLI | Destekleniyor, henüz pek denenmedi |
| OpenCode (2.x) | Çalışıyor; Linux'ta 2.6.7 ile denendi |
| Cursor | Belgelerine göre destekleniyor, gerçek oturumda denenmedi; daha az şey gösterir, onayını beklediğini gösteremez |

## Her projenin ofisi farklı

On kat planı, on mobilya tarzı; dışarıda şehir, bahçe ya da su. Ajan sayısı arttıkça ofis büyür, dolunca ikinci kat açılır. Gece ve gündüz saatine göre değişir, bazen yağmur veya kar yağar.

<img src="docs/images/styles.jpg" alt="Altı farklı ofis" width="100%">

## Sürprizler

Ofisin kendi hayatı var. Hiçbiri ajanlarına dokunmaz, ayarlardaki tek anahtarla hepsi kapanır.

- **ChatGPT 3** dışarıda oturup token ister. Bağış yap (gerçek değil) ya da temizlikçi olarak işe al.
- **Çocuklar** iş yerinde anne babalarını ziyaret eder. Hataları sorar, kedileri sever, ebelemece oynarlar.
- **Maskota on kez tıkla**, ne olduğunu gör.
- **Altın isimler:** yeni gelen her yüz ajandan birine çıkar.

<img src="docs/images/surprises.jpg" alt="Dört resim: bardağıyla oturan ChatGPT 3, önlüğüyle süpüren ChatGPT 3, bir ajanla konuşan çocuk ve dev maskot" width="100%">

## Gizlilik

Her şey kendi bilgisayarında çalışır. Hesap yok, izleme yok; yazdığın istekler, komutlar ve kodun kaydedilmez. Paketlenmiş sürüm günde bir kez GitHub'dan en yeni sürüm numarasını sorar, senin hakkında hiçbir bilgi göndermez; bunu Ayarlar'dan (`config.json` içinde `checkUpdates`) kapatabilirsin.

## Daha fazlası

- [Arkadaş kılavuzu](packaging/FRIEND.md): kurulum ve ilk adımlar tek sayfada
- [Ayrıntılı kılavuz](docs/guide.md) (İngilizce)
- Hata mı buldun? [Buraya yaz](https://github.com/Musabbarel/agent-office-app/issues), ekran görüntüsü eklersen çok yardımcı olur.

Lisans: [AGPL-3.0](LICENSE). Serbestçe kullan, değiştir, paylaş; değiştirilmiş bir sürümü dağıtan veya internetten sunan kendi kodunu da açmak zorundadır. Claude, OpenAI, Gemini, OpenCode ve Cursor logoları sahiplerinin markasıdır, bu projeyle bağlantıları yoktur.
