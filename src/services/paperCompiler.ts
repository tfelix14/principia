import {
  CourseTopic,
  ExerciseSection,
  ShowcasePaper,
  SubjectTab,
  TextbookItem,
  WorkbenchSettings,
} from '../types/workbench';
import {
  renderMathAndProseToHtml,
  unwrapFinalAnswerLatex,
} from '../components/MathDisplay';

function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function compileAcademicPaperSources(params: {
  section: ExerciseSection;
  book?: TextbookItem;
  subject?: SubjectTab;
  course?: CourseTopic;
  settings: WorkbenchSettings;
  customPaperTitle?: string;
  includeUnansweredWithRef?: boolean;
}): {
  paperMeta: ShowcasePaper;
  latexSource: string;
  markdownSource: string;
  htmlSource: string;
} {
  const {
    section,
    book,
    subject,
    course,
    settings,
    customPaperTitle,
    includeUnansweredWithRef = true,
  } = params;

  const courseName = course?.name || 'Calculus';
  const subjectName = subject?.name || 'Mathematics';
  const courseCode = course?.courseCode || '18.01';
  const paperTitle =
    customPaperTitle ||
    `Solutions to ${section.title.replace(/^[A-Z0-9.]+:\s*/i, '')}`;

  const now = new Date();
  const dateStr = now.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const termStr = `${now.getMonth() >= 7 ? 'Fall' : 'Spring'} ${now.getFullYear()}`;

  let solvedSubParts = 0;
  let correctSubParts = 0;
  let totalSubParts = 0;

  for (const q of section.questions) {
    for (const sp of q.subParts) {
      totalSubParts++;
      if (sp.scratchpadLatex.trim() || sp.finalAnswerLatex.trim() || sp.status === 'correct') {
        solvedSubParts++;
      }
      if (sp.status === 'correct') {
        correctSubParts++;
      }
    }
  }

  // 1. Academic Black & White LaTeX (.tex)
  const texLines: string[] = [
    '\\documentclass[12pt,letterpaper]{article}',
    '\\usepackage[margin=0.95in,headheight=42pt]{geometry}',
    '\\usepackage{amsmath,amssymb,amsthm,mathtools}',
    '\\usepackage{fancyhdr}',
    '',
    '\\setlength{\\parindent}{0pt}',
    '\\setlength{\\parskip}{6pt}',
    '',
    '\\pagestyle{fancy}',
    '\\fancyhf{}',
    '\\renewcommand{\\headrulewidth}{0.8pt}',
    `\\fancyhead[L]{\\textbf{${courseCode} ${courseName} \\\\ Solutions to ${section.sectionCode} \\\\ ${dateStr}}}`,
    `\\fancyhead[R]{\\textbf{${settings.authorName} \\\\ ${termStr}}}`,
    '\\fancyfoot[C]{\\thepage}',
    '',
    '\\begin{document}',
    '',
    '\\begin{center}',
    `  \\Large\\textbf{${paperTitle}}`,
    '\\end{center}',
    '\\vspace{8pt}',
    '',
  ];

  // 2. Clean Obsidian Markdown (.md)
  const mdLines: string[] = [
    `# ${paperTitle}`,
    `**${courseCode} ${courseName}** | **${settings.authorName}** (${termStr})  `,
    `> **Source:** ${book?.title || courseName} — ${section.sectionCode} | **Date:** ${dateStr} | **Verified:** ${correctSubParts}/${totalSubParts}`,
    '',
    '---',
    '',
  ];

  // 3. Academic Black & White HTML (for Print / PDF Export)
  const htmlQuestions: string[] = [];

  for (const q of section.questions) {
    const rawPrompt = (q.promptText || '').trim();
    const cleanPrompt =
      rawPrompt && !/^(Question|Problem)\s*\d+$/i.test(rawPrompt)
        ? rawPrompt
        : '';

    texLines.push(
      `\\textbf{Problem ${q.numberLabel}} ${cleanPrompt}`.trim()
    );
    mdLines.push(`## Problem ${q.numberLabel}${cleanPrompt ? ` — ${cleanPrompt}` : ''}`);
    mdLines.push('');

    const subHtmlBlocks: string[] = [];

    for (const sp of q.subParts) {
      const partPrefix = sp.partLabel ? `(${sp.partLabel})` : '';
      const solTarget = sp.partLabel
        ? `(${sp.partLabel})`
        : `Problem ${q.numberLabel}`;

      const qLatex = sp.questionLatex.trim();
      const userScratch = sp.scratchpadLatex.trim();
      const userFinal = sp.finalAnswerLatex.trim();
      const rawScratch =
        userScratch || (includeUnansweredWithRef ? sp.referenceStepsLatex.trim() : '');
      const scratch = rawScratch.replace(/(^|\n)\\+\$\$/g, '$1$$$$');
      const finalAns =
        userFinal || (includeUnansweredWithRef ? sp.referenceAnswerLatex.trim() : '');

      // Normalize broken outer single-$ around prose with internal $...$
      const normalizeQuestionText = (txt: string) => {
        const s = txt.trim();
        if (s.startsWith('$') && !s.startsWith('$$') && s.endsWith('$') && !s.endsWith('$$') && s.length > 2) {
          const inner = s.slice(1, -1).trim();
          const dc = (inner.match(/(^|[^\\])\$/g) || []).length;
          if (dc >= 2 && dc % 2 === 0 && /[a-zA-Z]{3,}\s+[a-zA-Z]{2,}/.test(inner)) {
            return inner;
          }
        }
        return s;
      };
      const normalizedQLatex = qLatex ? normalizeQuestionText(qLatex) : '';
      // Avoid repeating identical prompt text on single-part problems (e.g. Problem 13)
      const isDuplicateSinglePrompt =
        q.subParts.length === 1 &&
        !partPrefix &&
        Boolean(cleanPrompt) &&
        normalizedQLatex.toLowerCase() === cleanPrompt.toLowerCase();
      const cleanQLatex = isDuplicateSinglePrompt ? '' : normalizedQLatex;

      // TeX entry
      if (partPrefix || cleanQLatex) {
        const formattedQLatex = cleanQLatex
          ? cleanQLatex.includes('$') || cleanQLatex.includes('\\begin{') || /[a-zA-Z]{3,}\s+[a-zA-Z]{2,}/.test(cleanQLatex)
            ? cleanQLatex
            : `$${cleanQLatex}$`
          : '';
        texLines.push(
          `${partPrefix ? `\\textbf{${partPrefix}} ` : ''}${formattedQLatex}`.trim()
        );
      }
      if (scratch) {
        texLines.push(`\\textbf{Solution to ${solTarget}}`);
        const innerScratch =
          scratch.startsWith('$$') && scratch.endsWith('$$') && scratch.length > 4
            ? scratch.slice(2, -2).trim()
            : scratch;
        if (innerScratch.includes('\\begin{align') || !/[a-zA-Z]{2,}\s+[a-zA-Z]{2,}/.test(innerScratch)) {
          const wrapped = innerScratch.includes('\\begin{align')
            ? innerScratch
            : `\\begin{aligned}\n${innerScratch}\n\\end{aligned}`;
          texLines.push('\\[', wrapped, '\\]');
        } else {
          texLines.push(scratch);
        }
      } else {
        texLines.push(`\\textbf{Solution to ${solTarget}} \\textit{(Pending)}`);
      }
      if (finalAns) {
        let cleanAns = unwrapFinalAnswerLatex(finalAns).replace(/\\degree\b/g, '^{\\circ}');
        if (!cleanAns.includes('\\\\') && !cleanAns.includes('\\begin{')) {
          cleanAns = cleanAns.replace(/(^|[^\\])&/g, '$1').trim();
        }
        const texBoxContent = cleanAns.includes('$') ? cleanAns : `$${cleanAns}$`;
        texLines.push(
          '\\begin{center}',
          `  \\setlength{\\fboxrule}{1pt}\\fbox{${texBoxContent}}`,
          '\\end{center}'
        );
      }
      texLines.push('');

      // Markdown entry
      if (partPrefix || cleanQLatex) {
        const mdQLatex = cleanQLatex
          ? cleanQLatex.includes('$') || cleanQLatex.includes('\\begin{') || /[a-zA-Z]{3,}\s+[a-zA-Z]{2,}/.test(cleanQLatex)
            ? cleanQLatex
            : `$${cleanQLatex}$`
          : '';
        mdLines.push(`${partPrefix ? `**${partPrefix}** ` : ''}${mdQLatex}`.trim());
        mdLines.push('');
      }
      if (scratch) {
        mdLines.push(`**Solution to ${solTarget}**`);
        mdLines.push('');
        mdLines.push(scratch.includes('$') || scratch.includes('\\begin{') ? scratch : `$$\n${scratch}\n$$`);
      }
      if (finalAns) {
        const cleanAns = unwrapFinalAnswerLatex(finalAns);
        mdLines.push(
          cleanAns.includes('$')
            ? `> **Answer:** ${cleanAns}`
            : `> **Answer:** $\\boxed{${cleanAns}}$`
        );
      }
      mdLines.push('');

      // HTML entry matching black & white academic layout
      const qRendered = cleanQLatex ? renderMathAndProseToHtml(cleanQLatex, false, true) : '';
      const scratchRendered = scratch ? renderMathAndProseToHtml(scratch, true, true) : '';
      const cleanFinalAns = unwrapFinalAnswerLatex(finalAns);
      const finalRendered = cleanFinalAns
        ? renderMathAndProseToHtml(cleanFinalAns, false, true)
        : '';

      subHtmlBlocks.push(`
        <div class="ocw-subpart">
          ${
            partPrefix || qRendered
              ? `<div class="ocw-prompt-line">
                  ${partPrefix ? `<span class="ocw-bold ocw-prefix">${escapeHtmlText(partPrefix)}</span>` : ''}
                  <div class="ocw-flex-content">${qRendered}</div>
                </div>`
              : ''
          }
          <div class="ocw-solution-body">
            <div class="ocw-red ocw-sol-label">Solution to ${escapeHtmlText(solTarget)}</div>
            ${
              scratchRendered
                ? `<div class="ocw-derivation">${scratchRendered}</div>`
                : `<span class="ocw-pending">(Derivation pending)</span>`
            }
          </div>
          ${
            sp.answerGraphDataUrl
              ? `<div class="ocw-figure">
                  <img src="${sp.answerGraphDataUrl}" alt="Coordinate Graph Sketch" />
                  <div class="ocw-caption">Figure ${escapeHtmlText(q.numberLabel)}${escapeHtmlText(partPrefix)}</div>
                </div>`
              : ''
          }
          ${
            finalRendered
              ? `<div class="ocw-answer-center">
                  <span class="ocw-answer-box">${finalRendered}</span>
                </div>`
              : ''
          }
        </div>
      `);
    }

    htmlQuestions.push(`
      <section class="ocw-problem">
        <div class="ocw-problem-heading">
          <span class="ocw-bold ocw-prefix">Problem ${escapeHtmlText(q.numberLabel)}</span>
          ${cleanPrompt ? `<div class="ocw-flex-content">${renderMathAndProseToHtml(cleanPrompt, false, true)}</div>` : ''}
        </div>
        ${subHtmlBlocks.join('\n')}
      </section>
    `);
  }

  texLines.push('\\end{document}');

  const htmlSource = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtmlText(paperTitle)}</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css" />
  <style>
    @page {
      size: letter;
      margin: 22mm 22mm 22mm 22mm;
    }
    body {
      font-family: 'KaTeX_Main', 'Latin Modern Roman', 'Computer Modern', 'Times New Roman', Georgia, serif;
      color: #111111;
      background: #ffffff;
      line-height: 1.56;
      font-size: 14.5px;
      max-width: 740px;
      margin: 0 auto;
      padding: 32px 36px 48px;
    }
    .ocw-running-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      color: #111111;
      font-weight: 700;
      font-size: 14px;
      line-height: 1.32;
      padding-bottom: 6px;
      border-bottom: 1.5px solid #111111;
      margin-bottom: 24px;
    }
    .ocw-running-right {
      text-align: right;
    }
    .ocw-main-title {
      text-align: center;
      color: #111111;
      font-weight: 700;
      font-size: 22px;
      margin: 8px 0 22px;
      padding-bottom: 10px;
      border-bottom: 1px solid #d4d4d4;
      letter-spacing: -0.01em;
    }
    .ocw-red {
      color: #111111;
      font-weight: 700;
    }
    .ocw-bold {
      font-weight: 700;
    }
    .ocw-index-block {
      margin-bottom: 18px;
      font-size: 14px;
    }
    .ocw-index-title {
      margin-bottom: 4px;
    }
    .ocw-index-row {
      margin-left: 24px;
      line-height: 1.45;
    }
    .ocw-index-label {
      display: inline-block;
      min-width: 34px;
    }
    .ocw-problem {
      margin-bottom: 18px;
    }
    .ocw-problem-heading {
      display: flex;
      align-items: baseline;
      gap: 8px;
      margin-bottom: 8px;
      break-inside: avoid;
      page-break-inside: avoid;
      break-after: avoid;
      page-break-after: avoid;
    }
    .ocw-prefix {
      flex-shrink: 0;
    }
    .ocw-flex-content {
      flex: 1;
      min-width: 0;
    }
    .ocw-subpart {
      margin-bottom: 14px;
      orphans: 3;
      widows: 3;
    }
    .ocw-prompt-line {
      display: flex;
      align-items: baseline;
      gap: 8px;
      margin-bottom: 6px;
      break-inside: avoid;
      page-break-inside: avoid;
      break-after: avoid;
      page-break-after: avoid;
    }
    .ocw-solution-body {
      margin-top: 4px;
    }
    .ocw-sol-label {
      margin-bottom: 4px;
      break-after: avoid;
      page-break-after: avoid;
    }
    .ocw-derivation {
      display: block;
    }
    .ocw-derivation .katex-display {
      margin: 10px 0 !important;
      text-align: center;
      overflow: visible !important;
      max-width: 100%;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .katex, .katex-display > .katex, .katex-display > .katex > .katex-html {
      white-space: normal !important;
      max-width: 100%;
      line-height: 1.45;
    }
    .math-render-container {
      overflow-wrap: break-word;
      word-break: normal;
      max-width: 100%;
    }
    .ocw-pending {
      color: #6B7280;
      font-style: italic;
    }
    .ocw-answer-center {
      text-align: center;
      margin: 12px 0 6px;
      break-inside: avoid;
      page-break-inside: avoid;
      break-before: avoid;
      page-break-before: avoid;
    }
    .ocw-answer-box {
      display: inline-block;
      min-width: 110px;
      max-width: 100%;
      background-color: #ffffff;
      border: 1.5px solid #111111;
      border-radius: 2px;
      padding: 8px 18px;
      color: #111111;
      box-sizing: border-box;
      overflow-wrap: break-word;
      word-break: normal;
      line-height: 1.5;
    }
    .ocw-figure {
      text-align: center;
      margin: 12px 0;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .ocw-figure img {
      max-width: 360px;
      border: 1px solid #D1D5DB;
    }
    .ocw-caption {
      font-size: 12px;
      font-style: italic;
      color: #444444;
      margin-top: 4px;
    }
  </style>
</head>
<body>
  <header class="ocw-running-header">
    <div>
      <div>${escapeHtmlText(courseCode)} ${escapeHtmlText(courseName)}</div>
      <div>${escapeHtmlText(section.sectionCode)}</div>
      <div>${escapeHtmlText(dateStr)}</div>
    </div>
    <div class="ocw-running-right">
      <div>${escapeHtmlText(settings.authorName)}</div>
      <div>${escapeHtmlText(termStr)}</div>
      <div style="font-weight:500;font-size:12px;">${escapeHtmlText(subjectName)} &bull; ${correctSubParts}/${totalSubParts}</div>
    </div>
  </header>

  <h1 class="ocw-main-title">${escapeHtmlText(paperTitle)}</h1>

  <main>
    ${htmlQuestions.join('\n')}
  </main>
</body>
</html>`;

  const paperMeta: ShowcasePaper = {
    id: section.paperId || `paper-${section.id}`,
    title: paperTitle,
    courseHeader: `${courseCode} — ${courseName.toUpperCase()}`,
    exerciseHeader: `${section.sectionCode}: ${section.title}`,
    subjectId: section.subjectId,
    courseId: section.courseId,
    bookId: section.bookId,
    sectionId: section.id,
    authorName: settings.authorName,
    institutionHeader: settings.institutionHeader,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    solvedSubParts,
    totalSubParts,
    correctSubParts,
  };

  return {
    paperMeta,
    latexSource: texLines.join('\n'),
    markdownSource: mdLines.join('\n'),
    htmlSource,
  };
}
