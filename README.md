# MyChessCoach

A desktop and web chess repertoire trainer, opening explorer, account analyzer, and engine-assisted coaching app built with React, TypeScript, Vite, Electron, and Stockfish WASM.

## Features

- **Opening Repertoire & FSRS Trainer**: Build, import (PGN), and drill opening repertoires using FSRS spaced repetition (`ts-fsrs`).
- **Interactive Board & Engine Evaluation**: Play and analyze positions with Chessground, `chess.js`, a live evaluation bar, and embedded Stockfish WASM.
- **Bot Play Mode**: Practice against configurable bot playstyles directly in the app.
- **Account Analyzer**: Connect public Lichess and Chess.com games to compare your play against your repertoire and review performance heatmaps.
- **Board OCR**: Scan chessboard positions from images into FEN.
- **Local-First Storage**: Persists repertoires and training statistics locally in IndexedDB via Dexie.
- **Desktop & Web Support**: Runs as a Vite web app/PWA or as a native Windows desktop app via Electron.

## Requirements

- **Node.js** 18+ and **npm**
- Windows 10/11 (for Electron desktop builds)

## Installation

```bash
git clone https://github.com/ReadableMars/mychesscoach.git
cd mychesscoach
npm install
```

## Usage

### Web Development Server

```bash
npm run dev
```

### Production Web Build

```bash
npm run build
npm run preview
```

### Electron Desktop App

```bash
# Run in desktop mode
npm run desktop:dev

# Build unpacked Windows desktop release
npm run desktop:build
```

### Utility Scripts

```bash
# Validate seed repertoires
npm run validate:seeds

# Regenerate application icons
npm run generate:icon
```

## Screenshots

> _No screenshots included yet. Add UI screenshots to `docs/screenshots/` and embed them here._

<!-- Example:
![Main Repertoire View](docs/screenshots/repertoire.png)
-->
