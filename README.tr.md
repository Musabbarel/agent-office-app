<div align="center">

<img src="assets/icon.svg" width="72" height="72" alt="">

# Agent Office

**Yapay zekâ kodlama ajanların, kendi bilgisayarındaki minik bir 3B ofiste çalışıyor.**

[English](README.md) · Türkçe

<img src="docs/images/office-live.webp" alt="Gece masalarında çalışan ajanlar; her birinin adı, modeli ve görevi görünüyor" width="960">

</div>

Claude, Codex ve Antigravity terminalde ya da sohbet penceresinde çalışır. Birkaçını aynı anda çalıştırınca kimin ne yaptığını takip etmek zorlaşır. Agent Office her birine bir beden, bir masa ve bir isim etiketi verir; tek bakışta görürsün.

## Kurulum

Linux'ta tek komut:

```sh
curl -fsSL https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.sh | sh
```

Ofis `http://localhost:4747` adresinde açılır. Sonra:

1. **Yapay zekâ araçlarını kapatıp aç**, böylece ofise haber vermeye başlarlar.
2. **Yalnızca Codex'te:** `/hooks` yaz ve yeni hook'lara güven.

Node.js 22.1 veya yenisi gerekir; Arch ve CachyOS'ta kendiliğinden kurulur. Kaldırmak için aynı komutun sonunu `| sh -s -- --uninstall` yap.

Windows ve macOS sürümleri üzerinde çalışıyoruz.

## Ofiste ne görürsün?

| Ofiste | Anlamı |
|---|---|
| Turuncu isim etiketi | Ajan **seni bekliyor** |
| Masada yazan ajan | Kod yazıyor |
| Toplantı odasında toplantı | Ana ajan görev dağıtıyor |
| Önce kızaran, sonra alev alan ajan 🔥 | 10, 30, 60 dakikadır ara vermeden çalışıyor |
| Lobideki koltukta oturan ajan | İşi bitti, boşta |
| Sunucu dolabındaki ışıklar | Bilgisayarında yerel bir sunucu çalışıyor |
| Masadaki belge | Ajan bir Markdown veya PDF yazdı; tıklayıp okuyabilirsin |

<img src="docs/images/desks.jpg" alt="Masaların yakından görünümü: ajanlar, bir kedi ve alev almış bir ajan" width="100%">

## Her projenin ofisi farklı

On kat planı, on mobilya tarzı; dışarıda şehir, bahçe ya da su. Ajan sayısı arttıkça ofis büyür, dolunca ikinci kat açılır. Gece ve gündüz saatine göre değişir, bazen yağmur veya kar yağar.

<img src="docs/images/styles.jpg" alt="Altı farklı ofis" width="100%">

## Gizlilik

Her şey yalnızca senin bilgisayarında çalışır. Hesap yok, izleme yok, internete hiçbir şey gönderilmez. Yazdığın istekler, komutlar ve kodun kaydedilmez.

## Daha fazlası

- [Arkadaş kılavuzu](packaging/FRIEND.md): kurulum ve ilk adımlar tek sayfada
- [Ayrıntılı kılavuz](docs/guide.md) (İngilizce)
- Hata mı buldun? [Buraya yaz](https://github.com/Musabbarel/agent-office-app/issues), ekran görüntüsü eklersen çok yardımcı olur.

Lisans: [AGPL-3.0](LICENSE). Serbestçe kullan, değiştir, paylaş; değiştirilmiş bir sürümü dağıtan veya internetten sunan kendi kodunu da açmak zorundadır. Claude, OpenAI ve Gemini logoları sahiplerinin markasıdır, bu projeyle bağlantıları yoktur.
