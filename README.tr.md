**[🇬🇧 English](README.md) | [🇹🇷 Türkçe](README.tr.md)**

<div align="center">

# ♟️ MyChessCoach

**%100 çevrimdışı, Liquid Glass tasarımlı satranç açılış antrenörü, FSRS bellek koçu, Feda Botu ve Tahta OCR stüdyosu.**

[![Sürüm](https://img.shields.io/badge/S%C3%BCr%C3%BCm-v1.0.0-38bdf8?style=for-the-badge)](https://github.com/ReadableMars/mychesscoach/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%20Masa%C3%BCst%C3%BC-6366f1?style=for-the-badge&logo=windows)](https://github.com/ReadableMars/mychesscoach/releases/latest)
[![Diller](https://img.shields.io/badge/Aray%C3%BCz-EN%20%7C%20TR-10b981?style=for-the-badge)](#-temel-%C3%B6zellikler)
[![Çevrimdışı](https://img.shields.io/badge/%25100%20%C3%87evrimd%C4%B1%C5%9F%C4%B1-%C3%9Ccretsiz-f59e0b?style=for-the-badge)](#-neden-mychesscoach)
[![Lisans](https://img.shields.io/badge/Lisans-MIT-slate?style=for-the-badge)](LICENSE)

<!-- Opsiyonel: GitHub web editöründe MyChessCoach_Final_GitHub.mp4 dosyasını sürükleyip bırakarak doğrudan gömülü MP4 oynatıcı ekleyebilirsiniz -->
[![MyChessCoach Tanıtım Filmini İzle (HD 1080p)](docs/media/mychesscoach_preview.gif)](https://github.com/ReadableMars/mychesscoach/releases/download/v1.0.0/MyChessCoach_Final.mp4)

▶️ **[Tam 1080p 60fps Tanıtım Filmini (`MyChessCoach_Final.mp4`) izlemek / indirmek için önizlemeye tıklayın](https://github.com/ReadableMars/mychesscoach/releases/download/v1.0.0/MyChessCoach_Final.mp4)**

</div>

---

## ⚡ Tek Tıkla İndir & Hemen Başla

Python, Node.js veya hesap gerekmez — indirip doğrudan çalıştırın:

1. **[Son Sürümler (Releases)](https://github.com/ReadableMars/mychesscoach/releases/latest)** sayfasından `MyChessCoach-v1.0.0-Windows.zip` dosyasını indirin.
2. ZIP dosyasını bilgisayarınızda istediğiniz bir klasöre çıkartın (ör. `Masaüstü\MyChessCoach`).
3. `MyChessCoach.exe` dosyasını çalıştırın — başlangıç repertuvarları, yerel Stockfish motoru ve `EN | TR` dil seçici anında hazırdır!

---

## ✨ Temel Özellikler

- 🧠 **FSRS Aralıklı Tekrar Antrenörü** — Modern FSRS v5 algoritması hangi hatları unuttuğunuzu takip eder; rehberli öğrenim ve anında testlerle en verimli zamanda tekrar sorar.
- 🔥 **Özel Feda Botu & Yerel Maç Özeti** — Parlak fedalar (`!!`) ve keskin tuzaklar (`?!`) arayan dinamik bota karşı (`600–2800 Elo`) oynayın; maç sonunda tek tıkla yerel Stockfish analizi (`!! / ?! / ! / ? / ??`) alın.
- 📸 **Anında Fotoğraftan Tahta OCR (`Ctrl+V`)** — YouTube, Lichess, Chess.com veya kameradan çekilmiş herhangi bir tahta görüntüsünü kopyalayıp `Ctrl+V` yapın; anında FEN'e çevirip Stockfish veya Feda Botu'nda açın.
- 📊 **Lichess & Chess.com Hesap Analizi** — Son oyunlarınızı çekerek repertuvarınızdan ilk sapma hamlesini tespit edin ve Stockfish yanıtını tek tıkla FSRS kuyruğuna ekleyin.
- 🌐 **Anında Çift Dilli Arayüz (`EN | TR`)** — Kenar çubuğundaki kompakt geçiş düğmesiyle İngilizce ve Türkçe arasında anında geçiş yapın.
- 🔒 **%100 Yerel ve Gizli** — Tüm repertuvarlarınız, tekrar geçmişiniz ve isteğe bağlı API anahtarlarınız yalnızca kendi cihazınızda saklanır (tek tıkla tam JSON yedekleme destekli).

### 🖼️ Arayüz Galerisi

| 🎓 Rehberli Antrenman & FSRS | 🔥 Feda Botu & Yerel Analiz | 🌐 Anında `EN \| TR` Geçişi |
| :---: | :---: | :---: |
| ![MyChessCoach Antrenman](docs/screenshots/mychesscoach_trainer.png) | ![Feda Botu](docs/screenshots/mychesscoach_bot.png) | ![Çift Dilli Arayüz](docs/screenshots/mychesscoach_bilingual.png) |

---

## ⚔️ Neden MyChessCoach?

Popüler satranç çalışma araçlarıyla dürüst ve net karşılaştırma:

| Özellik | ♟️ **MyChessCoach** | Chessable | Chessbook | Lichess Studies |
| :--- | :---: | :---: | :---: | :---: |
| **Fiyat** | **Ücretsiz** | Ücretli Kurslar | Ücretli Abonelik | Ücretsiz |
| **%100 Çevrimdışı Masaüstü** | ✅ Evet (Windows) | ❌ Web/Mobil | ❌ Sadece Web | ❌ Sadece Web |
| **Yerel Stockfish Motoru** | ✅ Dahili WASM | ⚠️ Ücretli Pro | ⚠️ Kısıtlı | ✅ Tarayıcıda |
| **FSRS Aralıklı Tekrar** | ✅ Dahili FSRS v5 | ✅ MoveTrainer | ✅ Dahili | ❌ Manuel |
| **Özel Feda Botu (`!!`)** | ✅ 600–2800 Elo | ❌ Yok | ❌ Yok | ❌ Standart Bot |
| **Ekran Görüntüsü OCR (`Ctrl+V`)** | ✅ Yerel CV + Gemini | ❌ Yok | ❌ Yok | ❌ Yok |
| **Lichess / Chess.com Kaçak Analizi** | ✅ Tek Tıkla | ❌ Yok | ✅ Ücretli | ❌ Manuel |
| **Türkçe & İngilizce (`EN \| TR`)** | ✅ Anında Geçiş | ⚠️ Ağırlıklı EN | ❌ Sadece EN | ✅ Çok Dilli |

---

## ❓ Sık Sorulan Sorular & Sorun Giderme

- **Windows SmartScreen "Windows bilgisayarınızı korudu" uyarısı verirse?**
  Açık kaynaklı ve imzasız ücretsiz masaüstü derlemesi olduğu için **Ek bilgi → Yine de çalıştır** seçeneğine tıklayabilirsiniz.
- **Stockfish internet gerektirir mi?**
  Hayır! Stockfish tamamen bilgisayarınızda çevrimdışı çalışır. Kenar çubuğundan dilediğiniz zaman açıp kapatabilirsiniz.
- **Açılış Gezgini neden HTTP 401 uyarısı gösteriyor?**
  Lichess artık Explorer sorguları için ücretsiz kişisel API token istiyor. **Ayarlar** menüsünden ücretsiz token ekleyebilir veya kendi analiz edilmiş oyunlarınızdan oluşan yerel istatistikleri kullanabilirsiniz.
- **Verilerimi nasıl yedeklerim?**
  **Ayarlar → JSON Yedek İndir** ile tüm repertuvar ve FSRS kartlarınızı tek dosya olarak yedekleyebilirsiniz.

---

<details>
<summary>🛠️ <strong>Geliştiriciler İçin (Kaynaktan Derleme)</strong></summary>

```bash
git clone https://github.com/ReadableMars/mychesscoach.git
cd mychesscoach
npm install
npm run dev           # Vite geliştirme sunucusu
npm run build         # TypeScript + Vite üretim derlemesi
npm run desktop:build # release/win-unpacked/ içine Windows Electron derlemesi
```

</details>
