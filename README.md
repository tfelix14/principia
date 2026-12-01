# Principia

A textbook exercise workbench for uploading textbook questions, solving them in-app with LaTeX, and exporting formatted papers.

![Principia Screenshot](docs/screenshot.png)

## Features

- **Upload Textbook Questions** — Import PDF textbooks and extract exercises into organized subjects, courses, and chapters.
- **Solve with LaTeX** — Write and verify solutions using live KaTeX math rendering and built-in LaTeX equivalence checking.
- **Graph Sketchpad** — Built-in sketchpad for plotting and visual problem solving.
- **Output a Paper** — Compile worked solutions into a clean, formatted paper preview.
- **Desktop App** — Runs in the browser via Vite or as a standalone desktop window with Electron.

## Tech Stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Lucide Icons
- **Math & PDF:** KaTeX, `pdfjs-dist`
- **Desktop:** Electron

## Getting Started

```bash
npm install
```

Run the web dev server:

```bash
npm run dev
```

Run as an Electron desktop app:

```bash
npm run electron:dev
```

Build for production:

```bash
npm run build
```
