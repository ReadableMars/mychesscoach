**[🇬🇧 English](README.md) | [🇹🇷 Türkçe](README.tr.md)**

<div align="center">

# ♟️ MyChessCoach

**Your 100% offline, Liquid Glass chess opening trainer, FSRS memory coach, Sacrifice Bot & Board OCR studio.**

[![Version](https://img.shields.io/badge/Version-v1.0.0-38bdf8?style=for-the-badge)](https://github.com/ReadableMars/mychesscoach/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%20Desktop-6366f1?style=for-the-badge&logo=windows)](https://github.com/ReadableMars/mychesscoach/releases/latest)
[![Languages](https://img.shields.io/badge/UI-EN%20%7C%20TR-10b981?style=for-the-badge)](#-key-features)
[![Offline](https://img.shields.io/badge/100%25%20Offline-Free%20%26%20Local-f59e0b?style=for-the-badge)](#-why-choose-mychesscoach)
[![License](https://img.shields.io/badge/License-MIT-slate?style=for-the-badge)](LICENSE)

<!-- Optional: Drag & drop MyChessCoach_Final_GitHub.mp4 directly in the GitHub web editor to embed native inline MP4 playback -->
[![Watch MyChessCoach Launch Film (HD 1080p)](docs/media/mychesscoach_preview.gif)](https://github.com/ReadableMars/mychesscoach/releases/download/v1.0.0/MyChessCoach_Final.mp4)

▶️ **[Click the preview above to watch / download the full 1080p 60fps Launch Film (`MyChessCoach_Final.mp4`)](https://github.com/ReadableMars/mychesscoach/releases/download/v1.0.0/MyChessCoach_Final.mp4)**

</div>

---

## ⚡ 1-Click Download & Quick Start

No Python, no Node.js, no accounts required — just download and play:

1. **Download** `MyChessCoach-v1.0.0-Windows.zip` from the **[Latest Releases Page](https://github.com/ReadableMars/mychesscoach/releases/latest)**.
2. **Extract** the ZIP anywhere on your PC (for example, `Desktop\MyChessCoach`).
3. **Run** `MyChessCoach.exe` — your starter repertoires, local Stockfish engine, and `EN | TR` switcher are ready immediately!

---

## ✨ Key Features

- 🧠 **FSRS Spaced Repetition Trainer** — Modern FSRS v5 scheduling remembers which lines you forget and quizzes you at the exact optimal interval, with guided learning and instant tests.
- 🔥 **Custom Sacrifice Bot & Game Review** — Play against a dynamic showman bot (`600–2800 Elo`) that hunts for brilliant sacrifices (`!!`) and sharp traps (`?!`), plus 1-click local Stockfish post-game review (`!! / ?! / ! / ? / ??`).
- 📸 **Instant Board Screenshot OCR (`Ctrl+V`)** — Paste any chessboard screenshot from YouTube, Lichess, Chess.com, or your camera anywhere in the app to convert it to FEN and jump straight into Stockfish analysis or Bot play.
- 📊 **Lichess & Chess.com Account Analyzer** — Pull your recent games to pinpoint the exact move where you (or your opponent) first deviated from your repertoire, and add Stockfish's refutation to your FSRS queue in one click.
- 🌐 **Instant Bilingual UI (`EN | TR`)** — Switch seamlessly between English and Turkish right from the sidebar; preference is saved automatically.
- 🔒 **100% Local & Private** — All repertoires, review logs, and optional API keys stay on your device (with 1-click full JSON backup & restore).

### 🖼️ Interface Gallery

| 🎓 Guided Trainer & FSRS | 🔥 Sacrifice Bot & Local Review | 🌐 Instant `EN \| TR` Switch |
| :---: | :---: | :---: |
| ![MyChessCoach Trainer](docs/screenshots/mychesscoach_trainer.png) | ![Sacrifice Bot](docs/screenshots/mychesscoach_bot.png) | ![Bilingual EN/TR UI](docs/screenshots/mychesscoach_bilingual.png) |

---

## ⚔️ Why Choose MyChessCoach?

An honest, side-by-side comparison with popular chess training tools:

| Feature | ♟️ **MyChessCoach** | Chessable | Chessbook | Lichess Studies |
| :--- | :---: | :---: | :---: | :---: |
| **Price** | **Free** | Freemium / Paid Courses | Freemium / Sub | Free |
| **100% Offline Desktop App** | ✅ Yes (Windows) | ❌ Web/Mobile | ❌ Web only | ❌ Web only |
| **Built-in Stockfish Engine** | ✅ Local WASM | ⚠️ Paid Pro | ⚠️ Limited | ✅ Browser |
| **FSRS Spaced Repetition** | ✅ Built-in FSRS v5 | ✅ MoveTrainer | ✅ Built-in | ❌ Manual |
| **Custom Sacrifice Bot (`!!`)** | ✅ 600–2800 Elo | ❌ No | ❌ No | ❌ Standard Bots |
| **Board Screenshot OCR (`Ctrl+V`)** | ✅ Offline CV + Gemini | ❌ No | ❌ No | ❌ No |
| **Lichess & Chess.com Leak Finder** | ✅ 1-Click Diff | ❌ No | ✅ Paid Tier | ❌ Manual |
| **Bilingual `EN \| TR` UI** | ✅ Instant Toggle | ⚠️ English-first | ❌ English only | ✅ Multi-lang |

---

## ❓ Quick FAQ & Troubleshooting

- **Windows SmartScreen says "Windows protected your PC"?**
  Because this is a free, unsigned open-source desktop build, click **More info → Run anyway**.
- **Does Stockfish require internet?**
  No! Stockfish runs 100% locally inside the app. Toggle it anytime from the sidebar.
- **Why does Opening Explorer show an HTTP 401 notice?**
  Lichess now requires a free personal API token for Explorer queries. You can paste a free token in **Settings**, or use the automatic **Local Games** fallback from your own analyzed games.
- **How do I back up my repertoires and FSRS progress?**
  Open **Settings → Download JSON Backup** to save a single portable `.json` file.

---

<details>
<summary>🛠️ <strong>For Developers (Build from Source)</strong></summary>

```bash
git clone https://github.com/ReadableMars/mychesscoach.git
cd mychesscoach
npm install
npm run dev          # Start Vite dev server
npm run build        # TypeScript + Vite production build
npm run desktop:build # Package Windows Electron build into release/win-unpacked/
```

</details>
