# Principia

MIT-Style Textbook Exercise Workbench, LaTeX Verifier & Academic Paper Generator.

![Principia Screenshot](docs/screenshot.png)

## Features

- **Exercise Workbench** — Organize textbooks, chapters, and problem sets by subject and course.
- **LaTeX Rendering & Verification** — Live math display powered by KaTeX with built-in LaTeX equivalence checking and grading.
- **PDF Textbook Inspector** — Import PDF textbooks and extract exercises directly using `pdfjs-dist`.
- **Graph Sketchpad** — Built-in sketchpad for plotting and visual problem solving.
- **Paper Preview & Compiler** — Compile worked solutions into formatted academic paper previews.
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
