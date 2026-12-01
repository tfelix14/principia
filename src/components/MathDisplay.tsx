import React, { useMemo } from 'react';
import katex from 'katex';

/**
 * Safely unwrap outer math delimiters ($$...$$, $...$, \[...\], \(...\)) and
 * matched \boxed{...} wrappers without stripping trailing braces of expressions
 * like \frac{1}{81} or \text{False}, and without breaking multi-segment $a$ or $b$.
 */
export function unwrapFinalAnswerLatex(raw: string): string {
  let s = (raw || '').trim();
  if (!s) return '';

  let prev = '';
  while (s !== prev) {
    prev = s;
    if (s.startsWith('$$') && s.endsWith('$$') && s.length > 4) {
      const inner = s.slice(2, -2).trim();
      if (!inner.includes('$$')) {
        s = inner;
        continue;
      }
    }
    if (s.startsWith('$') && s.endsWith('$') && s.length > 2 && !s.startsWith('$$')) {
      const inner = s.slice(1, -1).trim();
      if (!inner.includes('$')) {
        s = inner;
        continue;
      }
    }
    if (s.startsWith('\\[') && s.endsWith('\\]') && s.length > 4) {
      s = s.slice(2, -2).trim();
      continue;
    }
    if (s.startsWith('\\(') && s.endsWith('\\)') && s.length > 4) {
      s = s.slice(2, -2).trim();
      continue;
    }
    if (s.startsWith('\\boxed{') && s.endsWith('}')) {
      let depth = 0;
      let closesAtEnd = true;
      for (let i = 6; i < s.length; i++) {
        if (s[i] === '\\') {
          i++;
          continue;
        }
        if (s[i] === '{') depth++;
        else if (s[i] === '}') {
          depth--;
          if (depth === 0 && i < s.length - 1) {
            closesAtEnd = false;
            break;
          }
        }
      }
      if (closesAtEnd && depth === 0) {
        s = s.slice(7, -1).trim();
        continue;
      }
    }
  }
  return s;
}

interface MathDisplayProps {
  latex: string;
  block?: boolean;
  className?: string;
  mixedTextMode?: boolean;
}

function normalizeLatexForKatex(
  mathStr: string,
  displayMode: boolean
): { latex: string; displayMode: boolean } {
  let s = mathStr.trim();
  let mode = displayMode;

  // KaTeX does not support top-level align/align*/gather/gather*/equation environments natively;
  // map them to aligned/gathered so user/AI LaTeX blocks always render cleanly.
  s = s
    .replace(/\\begin\{align\*?\}/g, '\\begin{aligned}')
    .replace(/\\end\{align\*?\}/g, '\\end{aligned}')
    .replace(/\\begin\{gather\*?\}/g, '\\begin{gathered}')
    .replace(/\\end\{gather\*?\}/g, '\\end{gathered}');

  if (/^\\begin\{equation\*?\}/.test(s) && /\\end\{equation\*?\}$/.test(s)) {
    s = s
      .replace(/^\\begin\{equation\*?\}\s*/, '')
      .replace(/\s*\\end\{equation\*?\}$/, '')
      .trim();
    mode = true;
  }

  return { latex: s, displayMode: mode };
}

function renderRawKatex(mathStr: string, displayMode: boolean): string {
  const trimmed = mathStr.trim();
  if (!trimmed) return '';
  const normalized = normalizeLatexForKatex(trimmed, displayMode);
  try {
    return katex.renderToString(normalized.latex, {
      displayMode: normalized.displayMode,
      throwOnError: false,
      strict: false,
      trust: true,
    });
  } catch {
    return `<span class="font-mono text-xs text-amber-700">${escapeHtml(trimmed)}</span>`;
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br/>');
}

/**
 * Detect whether a string without $ or \text{} contains natural-language prose sentences
 * (3+ consecutive English words separated by spaces, excluding standard LaTeX math function names).
 */
function looksLikeMixedProse(str: string): boolean {
  const withoutCommands = str
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(
      /\b(?:sin|cos|tan|sec|csc|cot|arcsin|arccos|arctan|sinh|cosh|tanh|ln|log|exp|lim|sup|inf|max|min|det|dim|ker|rank|mod|gcd|lcm|and|or)\b/gi,
      ' '
    );
  return /\b[a-zA-Z]{2,}\s+[a-zA-Z]{2,}\s+[a-zA-Z]{2,}\b/.test(withoutCommands);
}

type ParsedSegment =
  | { type: 'displayMath'; content: string }
  | { type: 'inlineMath'; content: string }
  | { type: 'topText'; content: string }
  | { type: 'raw'; content: string };

/**
 * Brace-aware scanner that splits a LaTeX/prose string into:
 * - displayMath: \begin{env}...\end{env}, $$...$$, \[...\]
 * - inlineMath: $...$, \(...\)
 * - topText: top-level \text{...} (at brace depth 0) so long textbook sentences can wrap naturally
 * - raw: everything else (either prose between $...$ or LaTeX math between top-level \text{...})
 */
function tokenizeLatexAndProse(input: string): ParsedSegment[] {
  const segments: ParsedSegment[] = [];
  let rawBuffer = '';
  let i = 0;
  let braceDepth = 0;

  const flushRaw = () => {
    if (rawBuffer) {
      segments.push({ type: 'raw', content: rawBuffer });
      rawBuffer = '';
    }
  };

  while (i < input.length) {
    // 1. Check for \begin{env} ... \end{env}
    if (input.startsWith('\\begin{', i)) {
      const envMatch = input.slice(i).match(/^\\begin\{([a-zA-Z*]+)\}/);
      if (envMatch) {
        const envName = envMatch[1];
        const endTag = `\\end{${envName}}`;
        const endIdx = input.indexOf(endTag, i + envMatch[0].length);
        if (endIdx !== -1) {
          flushRaw();
          const fullEnv = input.slice(i, endIdx + endTag.length);
          segments.push({ type: 'displayMath', content: fullEnv });
          i = endIdx + endTag.length;
          continue;
        }
      }
    }

    // 2. Check for $$ ... $$ (skipping escaped \$)
    if (braceDepth === 0 && input.startsWith('$$', i)) {
      let searchIdx = i + 2;
      let endIdx = -1;
      while (searchIdx < input.length - 1) {
        if (input[searchIdx] === '\\') {
          searchIdx += 2;
          continue;
        }
        if (input.startsWith('$$', searchIdx)) {
          endIdx = searchIdx;
          break;
        }
        searchIdx++;
      }
      if (endIdx !== -1) {
        flushRaw();
        segments.push({ type: 'displayMath', content: input.slice(i + 2, endIdx) });
        i = endIdx + 2;
        continue;
      }
    }

    // 3. Check for \[ ... \]
    if (input.startsWith('\\[', i)) {
      const endIdx = input.indexOf('\\]', i + 2);
      if (endIdx !== -1) {
        flushRaw();
        segments.push({ type: 'displayMath', content: input.slice(i + 2, endIdx) });
        i = endIdx + 2;
        continue;
      }
    }

    // 4. Check for \( ... \)
    if (input.startsWith('\\(', i)) {
      const endIdx = input.indexOf('\\)', i + 2);
      if (endIdx !== -1) {
        flushRaw();
        segments.push({ type: 'inlineMath', content: input.slice(i + 2, endIdx) });
        i = endIdx + 2;
        continue;
      }
    }

    // 5. Check for top-level \text{...} or \textrm{...} at braceDepth === 0
    if (braceDepth === 0 && (input.startsWith('\\text{', i) || input.startsWith('\\textrm{', i))) {
      const prefixLen = input.startsWith('\\textrm{', i) ? 8 : 6;
      let j = i + prefixLen;
      let innerDepth = 1;
      while (j < input.length && innerDepth > 0) {
        if (input[j] === '\\') {
          j += 2;
          continue;
        }
        if (input[j] === '{') innerDepth++;
        else if (input[j] === '}') innerDepth--;
        j++;
      }
      if (innerDepth === 0) {
        flushRaw();
        const innerText = input.slice(i + prefixLen, j - 1);
        segments.push({ type: 'topText', content: innerText });
        i = j;
        continue;
      }
    }

    // 6. Check for inline $ ... $ (when at braceDepth === 0, not $$, not crossing blank lines)
    if (braceDepth === 0 && input[i] === '$' && !input.startsWith('$$', i)) {
      let j = i + 1;
      let endIdx = -1;
      while (j < input.length) {
        if (input[j] === '\\') {
          j += 2;
          continue;
        }
        if (input[j] === '\n' && input[j + 1] === '\n') {
          break;
        }
        if (input[j] === '$' && !input.startsWith('$$', j)) {
          endIdx = j;
          break;
        }
        j++;
      }
      if (endIdx !== -1 && endIdx > i + 1) {
        flushRaw();
        segments.push({ type: 'inlineMath', content: input.slice(i + 1, endIdx) });
        i = endIdx + 1;
        continue;
      }
    }

    // Track escaped characters & brace depth for raw content
    if (input[i] === '\\' && i + 1 < input.length) {
      rawBuffer += input[i] + input[i + 1];
      i += 2;
      continue;
    }

    if (input[i] === '{') {
      braceDepth++;
    } else if (input[i] === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
    }

    rawBuffer += input[i];
    i++;
  }

  flushRaw();
  return segments;
}

function consumeBalancedGroup(str: string, startIdx: number, openChar: string, closeChar: string): number {
  if (str[startIdx] !== openChar) return startIdx;
  let depth = 1;
  let j = startIdx + 1;
  while (j < str.length && depth > 0) {
    if (str[j] === '\\') {
      j += 2;
      continue;
    }
    if (str[j] === openChar) depth++;
    else if (str[j] === closeChar) depth--;
    j++;
  }
  return depth === 0 ? j : startIdx;
}

function consumeSingleLatexCommandAndArgs(str: string, startIdx: number): number {
  if (str[startIdx] !== '\\') return startIdx;
  let j = startIdx + 1;
  if (j < str.length && /[a-zA-Z]/.test(str[j])) {
    while (j < str.length && /[a-zA-Z*]/.test(str[j])) j++;
  } else if (j < str.length) {
    return j + 1;
  }

  // Consume optional [...] or required {...}, plus attached _{...} / ^{...}
  let progressed = true;
  while (progressed && j < str.length) {
    progressed = false;
    let k = j;
    while (k < str.length && str[k] === ' ') k++;
    if (str[k] === '{') {
      const end = consumeBalancedGroup(str, k, '{', '}');
      if (end > k) {
        j = end;
        progressed = true;
        continue;
      }
    }
    if (str[k] === '[') {
      const end = consumeBalancedGroup(str, k, '[', ']');
      if (end > k) {
        j = end;
        progressed = true;
        continue;
      }
    }
    if (str[j] === '^' || str[j] === '_') {
      let argIdx = j + 1;
      if (str[argIdx] === '{') {
        const end = consumeBalancedGroup(str, argIdx, '{', '}');
        if (end > argIdx) {
          j = end;
          progressed = true;
          continue;
        }
      } else if (argIdx < str.length && /[a-zA-Z0-9+-]/.test(str[argIdx])) {
        j = argIdx + 1;
        progressed = true;
        continue;
      }
    }
  }
  return j;
}

function renderBareLatexOutsideDollar(text: string): string {
  if (!text) return '';
  let out = '';
  let i = 0;

  while (i < text.length) {
    // Handle escaped currency / literal characters in prose: \$ -> $, \& -> &
    if (text[i] === '\\' && (text[i + 1] === '$' || text[i + 1] === '&' || text[i + 1] === '%')) {
      out += escapeHtml(text[i + 1]);
      i += 2;
      continue;
    }

    // Start of a bare \command (supports nested braces, e.g. \frac{1}{\sqrt{x}})
    if (text[i] === '\\' && /[a-zA-Z]/.test(text[i + 1] || '')) {
      const endCmd = consumeSingleLatexCommandAndArgs(text, i);
      if (endCmd > i + 1) {
        out += renderRawKatex(text.slice(i, endCmd), false);
        i = endCmd;
        continue;
      }
    }

    // Start of bare superscript/subscript token like x^{2}, (x+1)^3, a_{n}
    const supSubMatch = text
      .slice(i)
      .match(/^([a-zA-Z0-9)]+(?:\([^()\n]+\))?)(\^|_)/);
    if (supSubMatch && (i === 0 || !/[a-zA-Z]/.test(text[i - 1]))) {
      let j = i + supSubMatch[1].length;
      while (j < text.length && (text[j] === '^' || text[j] === '_')) {
        if (text[j + 1] === '{') {
          const end = consumeBalancedGroup(text, j + 1, '{', '}');
          if (end > j + 1) {
            j = end;
            continue;
          }
          break;
        }
        const simpleArg = text.slice(j + 1).match(/^[a-zA-Z0-9+-]+/);
        if (simpleArg) {
          j = j + 1 + simpleArg[0].length;
          continue;
        }
        break;
      }
      if (j > i + supSubMatch[1].length) {
        out += renderRawKatex(text.slice(i, j), false);
        i = j;
        continue;
      }
    }

    // Accumulate plain prose until next potential escaped char, \cmd, or sup/sub
    let nextIdx = i + 1;
    while (nextIdx < text.length) {
      if (text[nextIdx] === '\\') break;
      if (
        (text[nextIdx] === '^' || text[nextIdx] === '_') &&
        nextIdx > i &&
        /[a-zA-Z0-9)]/.test(text[nextIdx - 1])
      ) {
        // Rewind to include the base token in the math match above
        let baseStart = nextIdx - 1;
        while (baseStart > i && /[a-zA-Z0-9)]/.test(text[baseStart - 1])) {
          baseStart--;
        }
        if (baseStart > i) nextIdx = baseStart;
        break;
      }
      nextIdx++;
    }
    if (nextIdx === i) nextIdx = i + 1;
    out += escapeHtml(text.slice(i, nextIdx));
    i = nextIdx;
  }
  return out;
}

/**
 * Render prose string that may contain inline $...$ (including mixed bare LaTeX commands).
 */
function renderProseWithInlineMath(text: string): string {
  if (!text) return '';
  let out = '';
  let i = 0;
  let plainStart = 0;

  while (i < text.length) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (text[i] === '$' && !text.startsWith('$$', i)) {
      let j = i + 1;
      let closeIdx = -1;
      while (j < text.length) {
        if (text[j] === '\\') {
          j += 2;
          continue;
        }
        if (text[j] === '$' && !text.startsWith('$$', j)) {
          closeIdx = j;
          break;
        }
        j++;
      }
      if (closeIdx > i + 1) {
        if (i > plainStart) {
          out += renderBareLatexOutsideDollar(text.slice(plainStart, i));
        }
        out += renderRawKatex(text.slice(i + 1, closeIdx), false);
        i = closeIdx + 1;
        plainStart = i;
        continue;
      }
    }
    i++;
  }

  if (plainStart < text.length) {
    out += renderBareLatexOutsideDollar(text.slice(plainStart));
  }
  return out;
}

/**
 * Render a pure LaTeX math chunk, handling aligned & markers and multi-line \\ breaks gracefully.
 */
function renderMathChunk(mathStr: string, block: boolean): string {
  const trimmed = mathStr.trim();
  if (!trimmed) return '';

  const hasUnescapedAmp = /(^|[^\\])&/.test(trimmed);
  const hasEnv = trimmed.includes('\\begin{');

  // Multi-line alignment with & outside an environment -> wrap in aligned.
  // Single-line expression with stray & (e.g. "&P=28.569" or "f(x)&=kx^a" pasted from scratchpad) -> strip stray &.
  if (hasUnescapedAmp && !hasEnv) {
    if (trimmed.includes('\\\\')) {
      return renderRawKatex(`\\begin{aligned}\n${trimmed}\n\\end{aligned}`, true);
    }
    const stripped = trimmed.replace(/(^|[^\\])&/g, '$1').trim();
    return renderRawKatex(stripped, block);
  }

  // If it has \\ line breaks outside an environment
  if (trimmed.includes('\\\\') && !hasEnv) {
    const lines = trimmed
      .split(/\\\\/g)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length > 1) {
      return lines
        .map((line, idx) =>
          idx === 0
            ? renderRawKatex(line, false)
            : `<div class="my-1.5 max-w-full">${renderRawKatex(line, false)}</div>`
        )
        .join('');
    }
  }

  return renderRawKatex(trimmed, block);
}

const MATH_RENDER_CACHE = new Map<string, string>();
const MAX_MATH_CACHE_SIZE = 800;

export function renderMathAndProseToHtml(
  latex: string,
  block = false,
  mixedTextMode = false
): string {
  if (!latex || !latex.trim()) return '';
  // Heal accidental line-leading \$$ / \\$$ -> $$ so it isn't misparsed as escaped \$ + single $
  let trimmedInput = latex.trim().replace(/(^|\n)\\+\$\$/g, '$1$$$$');
  // Unwrap broken compiler artifact "$Text with $x$ inside$" -> "Text with $x$ inside"
  if (
    trimmedInput.startsWith('$') &&
    !trimmedInput.startsWith('$$') &&
    trimmedInput.endsWith('$') &&
    !trimmedInput.endsWith('$$') &&
    trimmedInput.length > 2
  ) {
    const inner = trimmedInput.slice(1, -1).trim();
    const innerDollarCount = (inner.match(/(^|[^\\])\$/g) || []).length;
    if (innerDollarCount >= 2 && innerDollarCount % 2 === 0 && /[a-zA-Z]{3,}\s+[a-zA-Z]{2,}/.test(inner)) {
      trimmedInput = inner;
    }
  }
  const cacheKey = `${block ? 1 : 0}|${mixedTextMode ? 1 : 0}|${trimmedInput}`;
  const cached = MATH_RENDER_CACHE.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const segments = tokenizeLatexAndProse(trimmedInput);
  const hasTopText = segments.some((s) => s.type === 'topText');
  const hasExplicitInlineMath = segments.some((s) => s.type === 'inlineMath');
  const hasDisplayMath = segments.some((s) => s.type === 'displayMath');
  const isSingleRawSegment = segments.length === 1 && segments[0].type === 'raw';

  let output = '';
  if (isSingleRawSegment) {
    const raw = segments[0].content;
    if ((mixedTextMode || !block) && looksLikeMixedProse(raw)) {
      output = renderProseWithInlineMath(raw);
    } else {
      output = renderMathChunk(raw, block);
    }
  } else {
    const parts: string[] = [];
    for (let idx = 0; idx < segments.length; idx++) {
      const seg = segments[idx];

      if (seg.type === 'displayMath') {
        const rendered = renderRawKatex(seg.content, true);
        parts.push(
          segments.length > 1
            ? `<div class="my-2 max-w-full">${rendered}</div>`
            : rendered
        );
        continue;
      }

      if (seg.type === 'inlineMath') {
        const rendered = renderRawKatex(seg.content, false);
        // Glue immediately trailing punctuation or hyphenated suffix (e.g. "$y$-intercept", "$(0,200)$.")
        // so browser/PDF line-breaking never strands a period or "-intercept" on the next line.
        const nextSeg = segments[idx + 1];
        if (nextSeg && nextSeg.type === 'raw') {
          const glueMatch = nextSeg.content.match(/^([.,;:!?)]+|-[a-zA-Z0-9]+)/);
          if (glueMatch) {
            const glued = glueMatch[1];
            nextSeg.content = nextSeg.content.slice(glued.length);
            parts.push(
              `<span style="white-space:nowrap">${rendered}${escapeHtml(glued)}</span>`
            );
            continue;
          }
        }
        parts.push(rendered);
        continue;
      }

      if (seg.type === 'topText') {
        let htmlText = renderProseWithInlineMath(seg.content);
        const nextSeg = segments[idx + 1];
        // Add a space when \text{...word} is immediately followed by math with no leading space (e.g. "because\sqrt{x}")
        if (
          nextSeg &&
          /[a-zA-Z0-9,.;:]$/.test(seg.content) &&
          ((nextSeg.type === 'inlineMath') ||
            (nextSeg.type === 'raw' && nextSeg.content.length > 0 && !/^\s/.test(nextSeg.content) && !/^[.,;:!?)]/.test(nextSeg.content)))
        ) {
          htmlText += ' ';
        }
        parts.push(htmlText);
        continue;
      }

      const raw = seg.content;
      if (!raw) continue;
      if (!raw.trim()) {
        parts.push(raw.includes('\n') ? '<br/>' : escapeHtml(raw));
        continue;
      }

      if (hasTopText && !hasExplicitInlineMath && !looksLikeMixedProse(raw)) {
        const leadingSpace = /^\s/.test(raw) ? ' ' : '';
        const trailingSpace = /\s$/.test(raw) ? ' ' : '';
        parts.push(`${leadingSpace}${renderMathChunk(raw, false)}${trailingSpace}`);
        continue;
      }

      if (hasExplicitInlineMath || looksLikeMixedProse(raw)) {
        parts.push(renderProseWithInlineMath(raw));
        continue;
      }

      parts.push(renderMathChunk(raw, block && !hasDisplayMath));
    }
    output = parts.join('');
  }

  if (MATH_RENDER_CACHE.size >= MAX_MATH_CACHE_SIZE) {
    const oldestKey = MATH_RENDER_CACHE.keys().next().value;
    if (oldestKey !== undefined) MATH_RENDER_CACHE.delete(oldestKey);
  }
  MATH_RENDER_CACHE.set(cacheKey, output);
  return output;
}

export const MathDisplay: React.FC<MathDisplayProps> = React.memo(
  ({ latex, block = false, className = '', mixedTextMode = false }) => {
    const html = useMemo(
      () => renderMathAndProseToHtml(latex, block, mixedTextMode),
      [latex, block, mixedTextMode]
    );

    if (!html) return null;

    return (
      <div
        className={`math-render-container whitespace-normal max-w-full leading-relaxed ${className}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }
);
