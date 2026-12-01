const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile, execFileSync } = require('child_process');

const AGY_BIN = '/home/felix/.local/bin/agy';
const DEFAULT_BOOK_DIRS = [
  '/home/felix/Book/Math',
  '/home/felix/Book/Physics',
  '/home/felix/Book/Economy',
  '/home/felix/Book/Finance',
  '/home/felix/Book/Programming',
];
const DEFAULT_OUTPUT_ROOT = '/home/felix/Math';
const CONFIG_DIR = path.join(os.homedir(), '.config', 'principia-workbench');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function sanitizeSegment(str) {
  return String(str || 'Untitled')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function getStateFilePath(customRoot) {
  ensureDir(CONFIG_DIR);
  const root = customRoot || DEFAULT_OUTPUT_ROOT;
  try {
    ensureDir(root);
    return path.join(root, '.principia-workbench-db.json');
  } catch {
    return path.join(CONFIG_DIR, 'principia-workbench-db.json');
  }
}

function loadAppState(customRoot) {
  const primary = getStateFilePath(customRoot);
  const fallback = path.join(CONFIG_DIR, 'principia-workbench-db.json');
  const backup = path.join(CONFIG_DIR, 'principia-workbench-db.backup.json');
  for (const p of [primary, fallback, backup]) {
    try {
      if (fs.existsSync(p)) {
        const raw = fs.readFileSync(p, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.subjects)) {
          return parsed;
        }
      }
    } catch (err) {
      console.error('Failed reading state file:', p, err);
    }
  }
  return null;
}

function saveAppState(state) {
  const outputRoot = state?.settings?.outputRootDir || DEFAULT_OUTPUT_ROOT;
  const primary = getStateFilePath(outputRoot);
  const fallback = path.join(CONFIG_DIR, 'principia-workbench-db.json');
  const backup = path.join(CONFIG_DIR, 'principia-workbench-db.backup.json');
  const payload = JSON.stringify(state);
  ensureDir(CONFIG_DIR);

  const hasContent =
    (Array.isArray(state?.books) && state.books.length > 0) ||
    (Array.isArray(state?.sections) && state.sections.length > 0) ||
    (Array.isArray(state?.papers) && state.papers.length > 0);

  // Maintain a rolling non-empty backup so empty/accidental wipes never erase progress
  if (hasContent) {
    fs.promises
      .writeFile(backup + '.tmp', payload, 'utf-8')
      .then(() => fs.promises.rename(backup + '.tmp', backup))
      .catch((err) => console.error('Failed writing backup state:', err));
  }

  fs.promises
    .writeFile(primary + '.tmp', payload, 'utf-8')
    .then(() => fs.promises.rename(primary + '.tmp', primary))
    .catch((err) => console.error('Failed writing primary state:', err));
  fs.promises
    .writeFile(fallback + '.tmp', payload, 'utf-8')
    .then(() => fs.promises.rename(fallback + '.tmp', fallback))
    .catch((err) => console.error('Failed writing fallback state:', err));
  return { ok: true, path: primary };
}

function scanBookDirectories(dirs) {
  const searchDirs = Array.isArray(dirs) && dirs.length > 0 ? dirs : DEFAULT_BOOK_DIRS;
  const discovered = [];
  for (const dir of searchDirs) {
    try {
      if (!fs.existsSync(dir)) continue;
      const folderName = path.basename(dir);
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const lower = entry.name.toLowerCase();
        if (!lower.endsWith('.pdf')) continue;
        const fullPath = path.join(dir, entry.name);
        const stat = fs.statSync(fullPath);
        discovered.push({
          filePath: fullPath,
          fileName: entry.name,
          title: entry.name.replace(/\.pdf$/i, ''),
          folderCategory: folderName,
          fileSize: stat.size,
          modifiedAt: stat.mtimeMs,
        });
      }
    } catch (err) {
      console.error('Error scanning book directory:', dir, err);
    }
  }
  return discovered;
}

function readLocalImageAsDataUrl(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const buf = fs.readFileSync(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const mime =
      ext === '.jpg' || ext === '.jpeg'
        ? 'image/jpeg'
        : ext === '.webp'
        ? 'image/webp'
        : 'image/png';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

function extractFirstBalancedJson(text) {
  if (!text || typeof text !== 'string') return null;
  const fenced =
    text.match(/```json\s*([\s\S]*?)```/i) ||
    text.match(/```\s*([\[{][\s\S]*[\]}])\s*```/i);
  if (fenced) return fenced[1].trim();

  const startObj = text.indexOf('{');
  const startArr = text.indexOf('[');
  let start = -1;
  if (startObj >= 0 && startArr >= 0) start = Math.min(startObj, startArr);
  else start = Math.max(startObj, startArr);
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1).trim();
      }
    }
  }
  return text.slice(start).trim();
}

function repairJsonStringBackslashes(jsonText) {
  let out = '';
  let inString = false;
  let i = 0;
  while (i < jsonText.length) {
    const ch = jsonText[i];
    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      i++;
      continue;
    }

    if (ch === '"') {
      inString = false;
      out += ch;
      i++;
      continue;
    }

    if (ch === '\n') {
      out += '\\n';
      i++;
      continue;
    }
    if (ch === '\r') {
      i++;
      continue;
    }

    if (ch === '\\') {
      const next = jsonText[i + 1];
      if (next === undefined) {
        out += '\\\\';
        i++;
        continue;
      }
      if (next === '"' || next === '\\' || next === '/') {
        out += '\\' + next;
        i += 2;
        continue;
      }
      if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(jsonText.slice(i + 2, i + 6))) {
        out += jsonText.slice(i, i + 6);
        i += 6;
        continue;
      }
      if (next === 'n') {
        const tail = jsonText.slice(i + 2);
        if (/^(?:eq|e|abla|ot|otin|u|ewline|less)(?![a-zA-Z])/.test(tail)) {
          out += '\\\\n';
        } else {
          out += '\\n';
        }
        i += 2;
        continue;
      }
      if ((next === 'b' || next === 'f' || next === 'r' || next === 't') && /[a-zA-Z]/.test(jsonText[i + 2] || '')) {
        out += '\\\\' + next;
        i += 2;
        continue;
      }
      if (next === 'b' || next === 'f' || next === 'r' || next === 't') {
        out += '\\' + next;
        i += 2;
        continue;
      }
      // Invalid JSON escape such as \frac -> \f handled above, \sqrt, \sin, \pi, \{, etc.
      out += '\\\\' + next;
      i += 2;
      continue;
    }

    out += ch;
    i++;
  }
  return out;
}

function healCorruptedLatexControlChars(value) {
  if (typeof value === 'string') {
    return value
      .replace(/\x08/g, '\\b')
      .replace(/\x0c/g, '\\f')
      .replace(/\r(?=[a-zA-Z])/g, '\\r')
      .replace(
        /\t(?=(?:ext|an|heta|imes|au|riangle|frac|op|ilde|o(?![a-zA-Z])))/g,
        '\\t'
      );
  }
  if (Array.isArray(value)) {
    return value.map(healCorruptedLatexControlChars);
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = healCorruptedLatexControlChars(v);
    }
    return out;
  }
  return value;
}

function parseAgyJsonPayload(rawResponse) {
  const candidate = extractFirstBalancedJson(rawResponse);
  if (!candidate) return null;
  try {
    return healCorruptedLatexControlChars(JSON.parse(candidate));
  } catch {
    try {
      const repaired = repairJsonStringBackslashes(candidate);
      return healCorruptedLatexControlChars(JSON.parse(repaired));
    } catch {
      return null;
    }
  }
}

function runAgyPrompt({ prompt, model = 'gemini-4-hydrogen-medium', imageDataUrls = [] }) {
  return new Promise((resolve) => {
    const tmpDir = path.join(os.tmpdir(), 'principia-agy-workspace');
    ensureDir(tmpDir);

    const savedImagePaths = [];
    for (let i = 0; i < imageDataUrls.length; i++) {
      const dataUrl = imageDataUrls[i];
      if (!dataUrl || typeof dataUrl !== 'string') continue;
      const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
      if (match) {
        const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
        const imgPath = path.join(tmpDir, `page_${Date.now()}_${i}.${ext}`);
        fs.writeFileSync(imgPath, Buffer.from(match[2], 'base64'));
        savedImagePaths.push(imgPath);
      }
    }

    let fullPrompt = prompt;
    if (savedImagePaths.length > 0) {
      fullPrompt =
        `First read and inspect these image file(s) using read_file: ${savedImagePaths.join(', ')}\n\n` +
        prompt;
    }

    const args = [
      '--model',
      model,
      '--disable-slash-commands',
      '--add-dir',
      tmpDir,
      '--dangerously-skip-permissions',
      '--output-format',
      'json',
      '-p',
      fullPrompt,
    ];

    execFile(
      AGY_BIN,
      args,
      { timeout: 180000, maxBuffer: 25 * 1024 * 1024 },
      (error, stdout, stderr) => {
        for (const p of savedImagePaths) {
          try {
            if (fs.existsSync(p)) fs.unlinkSync(p);
          } catch {}
        }

        if (error) {
          resolve({
            ok: false,
            error: error.message || String(stderr || 'agy execution failed'),
          });
          return;
        }

        try {
          const lines = stdout
            .trim()
            .split('\n')
            .filter((l) => l.trim().startsWith('{'));
          const lastJsonLine = lines[lines.length - 1] || stdout.trim();
          const outer = JSON.parse(lastJsonLine);
          const rawResponse = outer.response || stdout;
          const parsed = parseAgyJsonPayload(rawResponse);
          resolve({
            ok: true,
            raw: rawResponse,
            data: parsed,
            usage: outer.usage,
          });
        } catch (parseErr) {
          resolve({
            ok: true,
            raw: stdout,
            data: null,
          });
        }
      }
    );
  });
}

function getAgyUsage() {
  return new Promise((resolve) => {
    execFile(
      AGY_BIN,
      ['--output-format', 'json', '-p', '/usage'],
      { timeout: 20000, maxBuffer: 5 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          resolve({
            ok: false,
            error: error.message || String(stderr || 'Failed to read agy quota usage'),
            groups: [],
          });
          return;
        }
        try {
          const lines = stdout
            .trim()
            .split('\n')
            .filter((l) => l.trim().startsWith('{'));
          const lastJsonLine = lines[lines.length - 1] || stdout.trim();
          const outer = JSON.parse(lastJsonLine);
          const cmdData = outer?.command?.data;
          if (!cmdData || !Array.isArray(cmdData.groups)) {
            resolve({
              ok: false,
              error: 'Usage data unavailable in agy response',
              groups: [],
            });
            return;
          }
          resolve({
            ok: true,
            fetchedAt: Date.now(),
            description: cmdData.description || '',
            groups: cmdData.groups,
          });
        } catch (parseErr) {
          resolve({
            ok: false,
            error: parseErr?.message || 'Could not parse agy usage JSON',
            groups: [],
          });
        }
      }
    );
  });
}

function saveAcademicPaperFiles({
  outputRootDir,
  paperTitle,
  htmlSource,
  renderPdfWithChrome = false,
  returnPdfBase64 = false,
}) {
  const root = outputRootDir || DEFAULT_OUTPUT_ROOT;
  const targetDir = path.join(root, 'ShowcasePaper');
  ensureDir(targetDir);

  const baseName = sanitizeSegment(paperTitle || 'Exercise-Paper');
  const pdfPath = returnPdfBase64
    ? path.join(
        os.tmpdir(),
        `principia-paper-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`
      )
    : path.join(targetDir, `${baseName}.pdf`);

  let pdfBase64;
  if (renderPdfWithChrome && htmlSource) {
    const tmpHtmlPath = path.join(
      os.tmpdir(),
      `principia-paper-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`
    );
    try {
      fs.writeFileSync(tmpHtmlPath, htmlSource, 'utf-8');
      execFileSync(
        'google-chrome',
        [
          '--headless',
          '--no-sandbox',
          '--disable-gpu',
          '--no-pdf-header-footer',
          `--print-to-pdf=${pdfPath}`,
          `file://${tmpHtmlPath}`,
        ],
        { stdio: 'pipe', timeout: 30000 }
      );
      if (returnPdfBase64 && fs.existsSync(pdfPath)) {
        pdfBase64 = fs.readFileSync(pdfPath).toString('base64');
      }
    } finally {
      try {
        if (fs.existsSync(tmpHtmlPath)) fs.unlinkSync(tmpHtmlPath);
        if (returnPdfBase64 && fs.existsSync(pdfPath)) fs.unlinkSync(pdfPath);
      } catch {
        // ignore temp cleanup error
      }
    }
  }

  return {
    ok: true,
    directory: targetDir,
    pdfPath: returnPdfBase64 ? undefined : pdfPath,
    pdfBase64,
    suggestedFileName: `${baseName}.pdf`,
  };
}

module.exports = {
  DEFAULT_BOOK_DIRS,
  DEFAULT_OUTPUT_ROOT,
  loadAppState,
  saveAppState,
  scanBookDirectories,
  readLocalImageAsDataUrl,
  runAgyPrompt,
  parseAgyJsonPayload,
  getAgyUsage,
  saveAcademicPaperFiles,
  ensureDir,
  sanitizeSegment,
};
