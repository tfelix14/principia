/**
 * Obsidian LaTeX Suite Macro Engine for Principia.
 * Mirrors the user's `/home/felix/Math/Calculus/.obsidian/plugins/obsidian-latex-suite/data.json`
 * snippets, autofraction, Tab/Shift-Tab tabstops & tabout, and math/text context rules.
 */

export interface MacroTabstopState {
  stops: number[];
}

export interface MacroApplyResult {
  handled: boolean;
  text: string;
  cursor: number;
  stops: number[];
  didAutofraction?: boolean;
}

export interface MathContextInfo {
  inMath: boolean;
  inDisplayMath: boolean;
  inInlineMath: boolean;
  inTextEnv: boolean;
}

const WORD_DELIM_RE = /[\s.,+\-:;!?/{}[\]()=~$'"|<>*^%#@&\\]/;

const GREEK_LIST = [
  'alpha',
  'beta',
  'gamma',
  'Gamma',
  'delta',
  'Delta',
  'epsilon',
  'varepsilon',
  'zeta',
  'eta',
  'theta',
  'Theta',
  'vartheta',
  'iota',
  'kappa',
  'lambda',
  'Lambda',
  'mu',
  'nu',
  'xi',
  'Xi',
  'pi',
  'Pi',
  'rho',
  'sigma',
  'Sigma',
  'tau',
  'upsilon',
  'Upsilon',
  'phi',
  'Phi',
  'varphi',
  'chi',
  'psi',
  'Psi',
  'omega',
  'Omega',
];

const GREEK_PATTERN = GREEK_LIST.join('|');
const GREEK_SET = new Set(GREEK_LIST);

const SYMBOL_LIST = [
  'infty',
  'sum',
  'prod',
  'lim',
  'pm',
  'mp',
  'dots',
  'nabla',
  'times',
  'cdot',
  'parallel',
  'equiv',
  'neq',
  'geq',
  'leq',
  'gg',
  'll',
  'sim',
  'simeq',
  'propto',
  'leftrightarrow',
  'to',
  'mapsto',
  'implies',
  'impliedby',
  'cap',
  'cup',
  'in',
  'notin',
  'setminus',
  'subseteq',
  'supseteq',
  'emptyset',
  'exists',
  'forall',
  'partial',
  'sqrt',
  'int',
  'oint',
  'iint',
  'iiint',
  'arcsin',
  'arccos',
  'arctan',
  'sin',
  'cos',
  'tan',
  'csc',
  'sec',
  'cot',
  'exp',
  'log',
  'ln',
  'det',
];

const SYMBOL_PATTERN = SYMBOL_LIST.join('|');

const ALL_KNOWN_MACROS = [
  ...GREEK_LIST,
  ...SYMBOL_LIST,
  'frac',
  'text',
  'mathrm',
  'mathbf',
  'mathcal',
  'mathbb',
  'boldsymbol',
  'hat',
  'bar',
  'dot',
  'ddot',
  'tilde',
  'underline',
  'vec',
  'overrightarrow',
  'begin',
  'end',
  'left',
  'right',
  'langle',
  'rangle',
  'lvert',
  'rvert',
  'lVert',
  'rVert',
  'lceil',
  'rceil',
  'lfloor',
  'rfloor',
  'quad',
  'qquad',
  'degree',
  'pmod',
  'operatorname',
  'underbrace',
  'overbrace',
  'underset',
  'cancel',
  'cancelto',
  'bra',
  'ket',
  'braket',
  'oplus',
  'otimes',
  'dagger',
  'not',
];

const ACCENT_LIST = 'hat|bar|dot|ddot|tilde|underline|vec|overrightarrow';

function isWordBoundaryBefore(str: string, matchStart: number): boolean {
  if (matchStart <= 0) return true;
  return WORD_DELIM_RE.test(str[matchStart - 1]);
}

function isInsideTextCommand(segmentBeforeCursor: string): boolean {
  // Check if the innermost unclosed brace belongs to \text{ or \mathrm{
  let depth = 0;
  for (let i = segmentBeforeCursor.length - 1; i >= 0; i--) {
    const ch = segmentBeforeCursor[i];
    if (ch === '}' && segmentBeforeCursor[i - 1] !== '\\') {
      depth++;
    } else if (ch === '{' && segmentBeforeCursor[i - 1] !== '\\') {
      if (depth === 0) {
        const prefix = segmentBeforeCursor.slice(Math.max(0, i - 12), i);
        return /\\(?:text|textbf|textit|textrm|operatorname)$/.test(prefix);
      }
      depth--;
    }
  }
  return false;
}

/**
 * Determine whether the cursor sits inside LaTeX math mode (`$...$`, `$$...$$`,
 * or bare math environments) vs Markdown text mode.
 */
export function getMathContext(
  text: string,
  cursor: number,
  alwaysMath = false
): MathContextInfo {
  const before = text.slice(0, cursor);
  const inTextEnv = isInsideTextCommand(before);

  if (alwaysMath) {
    return {
      inMath: !inTextEnv,
      inDisplayMath: !inTextEnv,
      inInlineMath: false,
      inTextEnv,
    };
  }

  let inInline = false;
  let inDisplay = false;
  let inCodeFence = false;

  let i = 0;
  while (i < before.length) {
    if (before.startsWith('```', i)) {
      inCodeFence = !inCodeFence;
      i += 3;
      continue;
    }
    if (inCodeFence) {
      i++;
      continue;
    }
    if (before[i] === '\\' && before[i + 1] === '$') {
      i += 2;
      continue;
    }
    if (before.startsWith('$$', i)) {
      if (!inInline) {
        inDisplay = !inDisplay;
      }
      i += 2;
      continue;
    }
    if (before[i] === '$' && !inDisplay) {
      inInline = !inInline;
      i++;
      continue;
    }
    i++;
  }

  // Also check bare \begin{aligned|align*|gather*|cases|pmatrix|...} environments
  let inBareEnv = false;
  if (!inInline && !inDisplay && !inCodeFence) {
    const envMatches = Array.from(
      before.matchAll(
        /\\(begin|end)\{(aligned|align\*?|gather\*?|equation\*?|cases|array|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix)\}/g
      )
    );
    let envDepth = 0;
    for (const m of envMatches) {
      if (m[1] === 'begin') envDepth++;
      else envDepth = Math.max(0, envDepth - 1);
    }
    inBareEnv = envDepth > 0;
  }

  const effectiveDisplay = inDisplay || inBareEnv;
  const effectiveMath = (inInline || effectiveDisplay) && !inTextEnv;

  return {
    inMath: effectiveMath,
    inDisplayMath: effectiveDisplay && !inTextEnv,
    inInlineMath: inInline && !effectiveDisplay && !inTextEnv,
    inTextEnv,
  };
}

/**
 * Expand Obsidian/VSCode style tabstops (`$0`, `$1`, `${0:default}`) into
 * final inserted text + primary cursor offset + sorted remaining stop offsets.
 */
function expandTemplate(template: string, baseOffset: number): {
  text: string;
  cursor: number;
  stops: number[];
} {
  const tokenRe = /\$\{(\d+):([^}]*)\}|\$(\d+)/g;
  let out = '';
  let lastIndex = 0;
  const stopPositions = new Map<number, number>();

  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(template)) !== null) {
    out += template.slice(lastIndex, m.index);
    const stopNum = Number(m[1] ?? m[3]);
    const defaultVal = m[2] ?? '';
    const offsetInOut = out.length;
    if (!stopPositions.has(stopNum)) {
      stopPositions.set(stopNum, baseOffset + offsetInOut);
    }
    out += defaultVal;
    lastIndex = tokenRe.lastIndex;
  }
  out += template.slice(lastIndex);

  const primaryCursor = stopPositions.get(0) ?? baseOffset + out.length;
  const remainingStops = Array.from(stopPositions.entries())
    .filter(([num]) => num > 0)
    .sort((a, b) => a[0] - b[0])
    .map(([, pos]) => pos);

  return {
    text: out,
    cursor: primaryCursor,
    stops: remainingStops,
  };
}

function buildReplacementResult(
  text: string,
  replaceStart: number,
  replaceEnd: number,
  template: string,
  existingStops: number[]
): MacroApplyResult {
  const expanded = expandTemplate(template, replaceStart);
  const nextText =
    text.slice(0, replaceStart) + expanded.text + text.slice(replaceEnd);
  const delta = expanded.text.length - (replaceEnd - replaceStart);

  // Preserve any outer stops strictly after the replaced span, shifted by delta
  const keptOuterStops = existingStops
    .filter((pos) => pos > replaceEnd)
    .map((pos) => pos + delta);

  return {
    handled: true,
    text: nextText,
    cursor: expanded.cursor,
    stops: [...expanded.stops, ...keptOuterStops],
  };
}

/**
 * Extract the numerator immediately before `/` for Obsidian-style autofraction.
 * Handles parenthesized groups `(...)`, braced groups `{...}`, `[...]`, `\cmd{...}`,
 * superscripts/subscripts like `x^2` / `x_{1}`, numbers, and variables.
 */
function findAutofractionNumeratorStart(beforeSlash: string): number | null {
  if (!beforeSlash) return null;
  const end = beforeSlash.length;
  let i = end - 1;
  const ch = beforeSlash[i];

  // Must end in a numerator-like token; otherwise user wants literal `/` (allowing `//`)
  if (!/[a-zA-Z0-9)\]}']/.test(ch)) {
    return null;
  }

  // Do not autofraction inside URLs (http://) or double slashes
  if (i > 0 && beforeSlash[i] === '/') return null;

  const consumeBalancedBackward = (idx: number, openCh: string, closeCh: string): number => {
    let depth = 0;
    let p = idx;
    while (p >= 0) {
      if (beforeSlash[p] === closeCh && beforeSlash[p - 1] !== '\\') depth++;
      else if (beforeSlash[p] === openCh && beforeSlash[p - 1] !== '\\') {
        depth--;
        if (depth === 0) return p;
      }
      p--;
    }
    return idx;
  };

  while (i >= 0) {
    const c = beforeSlash[i];
    if (c === ')') {
      const openIdx = consumeBalancedBackward(i, '(', ')');
      i = openIdx - 1;
      // Include `\left` if present before `(`
      if (i >= 4 && beforeSlash.slice(i - 4, i + 1) === '\\left') {
        i -= 5;
      }
      // Include function name like `f(...)` or `\sin(...)` before `(`
      if (i >= 0 && /[a-zA-Z0-9]/.test(beforeSlash[i])) {
        continue;
      }
      break;
    }
    if (c === '}') {
      const openIdx = consumeBalancedBackward(i, '{', '}');
      i = openIdx - 1;
      // Include `^{...}` / `_{...}` / `\frac{...}{...}` / `\sqrt{...}`
      if (i >= 0 && (beforeSlash[i] === '^' || beforeSlash[i] === '_')) {
        i--;
        continue;
      }
      if (i >= 0 && /[a-zA-Z]/.test(beforeSlash[i])) {
        while (i >= 0 && /[a-zA-Z]/.test(beforeSlash[i])) i--;
        if (i >= 0 && beforeSlash[i] === '\\') i--;
        // Keep scanning for another attached `{...}` (e.g. `\frac{a}{b}`)
        if (i >= 0 && beforeSlash[i] === '}') continue;
        break;
      }
      if (i >= 0 && beforeSlash[i] === ']') {
        continue;
      }
      break;
    }
    if (c === ']') {
      const openIdx = consumeBalancedBackward(i, '[', ']');
      i = openIdx - 1;
      if (i >= 0 && /[a-zA-Z0-9\\]/.test(beforeSlash[i])) continue;
      break;
    }
    if (/[a-zA-Z0-9.']/.test(c)) {
      i--;
      // Check if `\macro` prefix
      if (i >= 0 && beforeSlash[i] === '\\') {
        i--;
        break;
      }
      if (i >= 0 && (beforeSlash[i] === '^' || beforeSlash[i] === '_')) {
        i--;
      }
      continue;
    }
    break;
  }

  const start = i + 1;
  if (start >= end) return null;
  const candidate = beforeSlash.slice(start);
  // Don't strip outer parens if the whole numerator was a single `(...)`
  if (!candidate.trim()) return null;
  return start;
}

function isTypingPartialMacro(before: string): boolean {
  const m = before.match(/\\([A-Za-z]{2,})$/);
  if (!m) return false;
  const cmd = m[1];
  return ALL_KNOWN_MACROS.some((name) => name.startsWith(cmd));
}

function adjustStops(stops: number[], editPos: number, delta: number): number[] {
  if (delta === 0 || stops.length === 0) return stops;
  return stops
    .map((pos) => (pos >= editPos ? Math.max(0, pos + delta) : pos))
    .filter((pos) => pos >= 0);
}

/**
 * Evaluate text insertion and apply matching Obsidian LaTeX Suite macros.
 */
export function applyObsidianInputChange(params: {
  prevText: string;
  nextText: string;
  prevCursor: number;
  nextCursor: number;
  alwaysMath?: boolean;
  currentStops: number[];
  justAutofractioned?: boolean;
}): MacroApplyResult {
  const {
    prevText,
    nextText,
    prevCursor,
    nextCursor,
    alwaysMath = false,
    currentStops,
    justAutofractioned = false,
  } = params;

  const lengthDelta = nextText.length - prevText.length;
  const shiftedStops = adjustStops(currentStops, prevCursor, lengthDelta);

  // Only trigger automatic snippets on normal forward typing (1-3 chars inserted at cursor)
  if (lengthDelta <= 0 || lengthDelta > 3 || nextCursor <= 0) {
    return {
      handled: false,
      text: nextText,
      cursor: nextCursor,
      stops: shiftedStops,
    };
  }

  const inserted = nextText.slice(Math.max(0, nextCursor - lengthDelta), nextCursor);
  const before = nextText.slice(0, nextCursor);
  const after = nextText.slice(nextCursor);
  const ctx = getMathContext(nextText, nextCursor, alwaysMath);

  // ---------------------------------------------------------------------------
  // 1. TEXT MODE SNIPPETS (tA / tAw)
  // ---------------------------------------------------------------------------
  if (!ctx.inMath && !ctx.inTextEnv) {
    // Explicit `/al` or `\al` shortcut
    if (
      (before.endsWith('/al') || before.endsWith('\\al')) &&
      isWordBoundaryBefore(before, before.length - 3)
    ) {
      return buildReplacementResult(
        nextText,
        before.length - 3,
        nextCursor,
        '$$\n\\begin{aligned}\n$0\n\\end{aligned}\n$$',
        shiftedStops
      );
    }

    // `al` (tAw): Aligned Display Math
    if (
      before.endsWith('al') &&
      isWordBoundaryBefore(before, before.length - 2)
    ) {
      return buildReplacementResult(
        nextText,
        before.length - 2,
        nextCursor,
        '$$\n\\begin{aligned}\n$0\n\\end{aligned}\n$$',
        shiftedStops
      );
    }

    // `/dm`, `\dm`, or `dm` (tAw): Display Math
    if (
      (before.endsWith('/dm') || before.endsWith('\\dm')) &&
      isWordBoundaryBefore(before, before.length - 3)
    ) {
      return buildReplacementResult(
        nextText,
        before.length - 3,
        nextCursor,
        '$$\n$0\n$$',
        shiftedStops
      );
    }

    if (
      before.endsWith('dm') &&
      isWordBoundaryBefore(before, before.length - 2)
    ) {
      return buildReplacementResult(
        nextText,
        before.length - 2,
        nextCursor,
        '$$\n$0\n$$',
        shiftedStops
      );
    }

    // `mk` (tAw): Inline Math `$...$`
    if (
      before.endsWith('mk') &&
      isWordBoundaryBefore(before, before.length - 2)
    ) {
      return buildReplacementResult(
        nextText,
        before.length - 2,
        nextCursor,
        '$$0$$1',
        shiftedStops
      );
    }

    return {
      handled: false,
      text: nextText,
      cursor: nextCursor,
      stops: shiftedStops,
    };
  }

  if (!ctx.inMath) {
    return {
      handled: false,
      text: nextText,
      cursor: nextCursor,
      stops: shiftedStops,
    };
  }

  // ---------------------------------------------------------------------------
  // 2. MATH MODE EXPLICIT HIGH-PRIORITY SNIPPETS
  // ---------------------------------------------------------------------------

  // Custom: `\frac` -> `\frac{$0}{$1}$2` (only if not already followed by `{`)
  if (before.endsWith('\\frac') && !after.startsWith('{')) {
    return buildReplacementResult(
      nextText,
      before.length - 5,
      nextCursor,
      '\\frac{$0}{$1}$2',
      shiftedStops
    );
  }

  // `\\\` -> `\setminus` (keep `\\` as LaTeX line break!)
  if (before.endsWith('\\\\\\')) {
    return buildReplacementResult(
      nextText,
      before.length - 3,
      nextCursor,
      '\\setminus',
      shiftedStops
    );
  }

  // `\xii` -> `x_{i}` (priority 1)
  if (before.endsWith('\\xii')) {
    return buildReplacementResult(
      nextText,
      before.length - 4,
      nextCursor,
      'x_{i}',
      shiftedStops
    );
  }

  // Guard while user is typing an active `\macro` (so `\infty` / `\lambda` / `\text` aren't hijacked)
  if (isTypingPartialMacro(before)) {
    return {
      handled: false,
      text: nextText,
      cursor: nextCursor,
      stops: shiftedStops,
    };
  }

  // Add space after completed macro when user immediately types another letter (e.g. `\tox` -> `\to x`)
  const macroFollowMatch = before.match(/\\([A-Za-z]{2,})([A-Za-z])$/);
  if (macroFollowMatch) {
    const baseMacro = macroFollowMatch[1];
    const nextChar = macroFollowMatch[2];
    const fullName = baseMacro + nextChar;
    if (
      ALL_KNOWN_MACROS.includes(baseMacro) &&
      !ALL_KNOWN_MACROS.some((m) => m.startsWith(fullName))
    ) {
      return buildReplacementResult(
        nextText,
        before.length - fullName.length - 1,
        nextCursor,
        `\\${baseMacro} ${nextChar}`,
        shiftedStops
      );
    }
  }

  // ---------------------------------------------------------------------------
  // 3. FRACTIONS (`//` AND SINGLE `/` AUTOFRACTION)
  // ---------------------------------------------------------------------------
  if (before.endsWith('//')) {
    return buildReplacementResult(
      nextText,
      before.length - 2,
      nextCursor,
      '\\frac{$0}{$1}$2',
      shiftedStops
    );
  }

  if (inserted === '/' && !before.endsWith('\\/')) {
    if (justAutofractioned && before.endsWith('{/')) {
      return {
        handled: true,
        text: prevText,
        cursor: prevCursor,
        stops: currentStops,
        didAutofraction: false,
      };
    }
    const beforeSlash = before.slice(0, -1);
    const numStart = findAutofractionNumeratorStart(beforeSlash);
    if (numStart !== null) {
      let numerator = beforeSlash.slice(numStart);
      // Strip single matching outer parentheses `(a+b)/` -> `\frac{a+b}{}` (unless `\left(...\right)`)
      if (
        numerator.startsWith('(') &&
        numerator.endsWith(')') &&
        !numerator.startsWith('\\left(')
      ) {
        let depth = 0;
        let wrapsAll = true;
        for (let idx = 0; idx < numerator.length; idx++) {
          if (numerator[idx] === '(') depth++;
          else if (numerator[idx] === ')') depth--;
          if (depth === 0 && idx < numerator.length - 1) {
            wrapsAll = false;
            break;
          }
        }
        if (wrapsAll) {
          numerator = numerator.slice(1, -1);
        }
      }
      const res = buildReplacementResult(
        nextText,
        numStart,
        nextCursor,
        `\\frac{${numerator}}{$0}$1`,
        shiftedStops
      );
      return { ...res, didAutofraction: true };
    }
  }

  // ---------------------------------------------------------------------------
  // 4. AUTO-CLOSING BRACKETS & QUOTES IN MATH MODE
  // ---------------------------------------------------------------------------
  if (inserted === '"' && !before.endsWith('\\"')) {
    return buildReplacementResult(
      nextText,
      before.length - 1,
      nextCursor,
      '\\text{$0}$1',
      shiftedStops
    );
  }

  if (
    (inserted === ')' || inserted === ']' || inserted === '}') &&
    after.startsWith(inserted)
  ) {
    // Skip over auto-closed delimiter instead of producing `))` / `]]` / `}}`
    const restoredText = nextText.slice(0, nextCursor - 1) + nextText.slice(nextCursor);
    return {
      handled: true,
      text: restoredText,
      cursor: nextCursor,
      stops: shiftedStops.filter((p) => p > nextCursor),
    };
  }

  if (
    inserted === '(' &&
    !before.endsWith('\\(') &&
    !before.endsWith('lr(') &&
    (!after || /^[\s)\]}$,;=+\-*^_]/.test(after))
  ) {
    return buildReplacementResult(
      nextText,
      before.length - 1,
      nextCursor,
      '($0)$1',
      shiftedStops
    );
  }

  if (
    inserted === '[' &&
    !before.endsWith('\\[') &&
    !before.endsWith('lr[') &&
    (!after || /^[\s)\]}$,;=+\-*^_]/.test(after))
  ) {
    return buildReplacementResult(
      nextText,
      before.length - 1,
      nextCursor,
      '[$0]$1',
      shiftedStops
    );
  }

  if (
    inserted === '{' &&
    !before.endsWith('\\{') &&
    !before.endsWith('lr{') &&
    (!after || /^[\s)\]}$,;=+\-*^_]/.test(after))
  ) {
    return buildReplacementResult(
      nextText,
      before.length - 1,
      nextCursor,
      '{$0}$1',
      shiftedStops
    );
  }

  // `_` auto-brace `_{$0}$1`
  if (inserted === '_' && !before.endsWith('\\_') && !after.startsWith('{')) {
    return buildReplacementResult(
      nextText,
      before.length - 1,
      nextCursor,
      '_{$0}$1',
      shiftedStops
    );
  }

  // ---------------------------------------------------------------------------
  // 5. REGEX & WORD SNIPPETS IN MATH MODE (exact Obsidian LaTeX Suite order)
  // ---------------------------------------------------------------------------

  // `lr(`, `lr{`, `lr[`, `lr|`, `lra`
  const lrMap: Array<[string, string]> = [
    ['lr(', '\\left( $0 \\right) $1'],
    ['lr{', '\\left\\{ $0 \\right\\} $1'],
    ['lr[', '\\left[ $0 \\right] $1'],
    ['lr|', '\\left| $0 \\right| $1'],
    ['lra', '\\left< $0 \\right> $1'],
  ];
  for (const [trig, rep] of lrMap) {
    if (before.endsWith(trig)) {
      return buildReplacementResult(
        nextText,
        before.length - trig.length,
        nextCursor,
        rep,
        shiftedStops
      );
    }
  }

  // Environments: `pmat`, `bmat`, `Bmat`, `vmat`, `Vmat`, `matrix`, `cases`, `array`, `align`, `beg`
  const matMatch = before.match(/([pbBvV]mat)$/);
  if (matMatch && !before.endsWith(`\\begin{${matMatch[1]}`)) {
    const env = `${matMatch[1]}rix`;
    const rep = ctx.inDisplayMath
      ? `\\begin{${env}}\n$0\n\\end{${env}}`
      : `\\begin{${env}}$0\\end{${env}}`;
    return buildReplacementResult(
      nextText,
      before.length - matMatch[0].length,
      nextCursor,
      rep,
      shiftedStops
    );
  }

  if (before.endsWith('align') && !before.endsWith('\\begin{align') && isWordBoundaryBefore(before, before.length - 5)) {
    const rep = ctx.inDisplayMath
      ? '\\begin{aligned}\n$0\n\\end{aligned}'
      : '\\begin{aligned}$0\\end{aligned}';
    return buildReplacementResult(
      nextText,
      before.length - 5,
      nextCursor,
      rep,
      shiftedStops
    );
  }

  const envMatch = before.match(/(matrix|cases|array)$/);
  if (envMatch && isWordBoundaryBefore(before, before.length - envMatch[1].length)) {
    const env = envMatch[1];
    const rep = ctx.inDisplayMath
      ? `\\begin{${env}}\n$0\n\\end{${env}}`
      : `\\begin{${env}}$0\\end{${env}}`;
    return buildReplacementResult(
      nextText,
      before.length - env.length,
      nextCursor,
      rep,
      shiftedStops
    );
  }

  if (before.endsWith('beg') && isWordBoundaryBefore(before, before.length - 3)) {
    const rep = ctx.inDisplayMath
      ? '\\begin{$0}\n$1\n\\end{$0}'
      : '\\begin{$0} $1 \\end{$0}';
    return buildReplacementResult(
      nextText,
      before.length - 3,
      nextCursor,
      rep,
      shiftedStops
    );
  }

  // Accent shortcuts attached to Greek/symbols: `\alpha sr`, `\alpha hat`, etc.
  const greekPowMatch = before.match(
    new RegExp(`\\\\(${GREEK_PATTERN}|${SYMBOL_PATTERN}) (sr|cb|rd)$`)
  );
  if (greekPowMatch) {
    const cmd = greekPowMatch[1];
    const op = greekPowMatch[2];
    const suffix = op === 'sr' ? '^{2}' : op === 'cb' ? '^{3}' : '^{$0}$1';
    return buildReplacementResult(
      nextText,
      before.length - greekPowMatch[0].length,
      nextCursor,
      `\\${cmd}${suffix}`,
      shiftedStops
    );
  }

  const greekAccentMatch = before.match(
    new RegExp(`\\\\(${GREEK_PATTERN}) (hat|dot|bar|vec|tilde|und)$`)
  );
  if (greekAccentMatch) {
    const cmd = greekAccentMatch[1];
    const acc = greekAccentMatch[2] === 'und' ? 'underline' : greekAccentMatch[2];
    return buildReplacementResult(
      nextText,
      before.length - greekAccentMatch[0].length,
      nextCursor,
      `\\${acc}{\\${cmd}}`,
      shiftedStops
    );
  }

  // Letter accents (`xhat`, `xbar`, `xddot`, `xdot`, `xtilde`, `xund`, `xvec`)
  const letterAccentMatch = before.match(/([a-zA-Z])(ddot|hat|bar|dot|tilde|und|vec)$/);
  if (letterAccentMatch && isWordBoundaryBefore(before, before.length - letterAccentMatch[0].length)) {
    const ch = letterAccentMatch[1];
    const acc = letterAccentMatch[2] === 'und' ? 'underline' : letterAccentMatch[2];
    return buildReplacementResult(
      nextText,
      before.length - letterAccentMatch[0].length,
      nextCursor,
      `\\${acc}{${ch}}`,
      shiftedStops
    );
  }

  // Bold vector shorthand: `x,.` or `x.,` -> `\mathbf{x}`, `\alpha,.` -> `\boldsymbol{\alpha}`
  const boldGreekMatch = before.match(
    new RegExp(`\\\\(${GREEK_PATTERN})(?:,\\.|\\.,)$`)
  );
  if (boldGreekMatch) {
    return buildReplacementResult(
      nextText,
      before.length - boldGreekMatch[0].length,
      nextCursor,
      `\\boldsymbol{\\${boldGreekMatch[1]}}`,
      shiftedStops
    );
  }

  const boldCharMatch = before.match(/([a-zA-Z])(?:,\.|\.,)$/);
  if (boldCharMatch) {
    return buildReplacementResult(
      nextText,
      before.length - boldCharMatch[0].length,
      nextCursor,
      `\\mathbf{${boldCharMatch[1]}}`,
      shiftedStops
    );
  }

  // Nth root: `3rt` -> `\sqrt[3]{ $0 }$1`
  const nthRootMatch = before.match(/(\d)rt$/);
  if (nthRootMatch) {
    return buildReplacementResult(
      nextText,
      before.length - 3,
      nextCursor,
      `\\sqrt[${nthRootMatch[1]}]{ $0 }$1`,
      shiftedStops
    );
  }

  // Auto-backslash before trig & common math functions (`sin`, `cos`, `tan`, `ln`, `log`, `exp`, `det`, etc.)
  const invTrigMatch = before.match(/(arccsc|arcsec|arccot)$/);
  if (invTrigMatch && isWordBoundaryBefore(before, before.length - invTrigMatch[1].length)) {
    return buildReplacementResult(
      nextText,
      before.length - invTrigMatch[1].length,
      nextCursor,
      `\\operatorname{${invTrigMatch[1]}}$0`,
      shiftedStops
    );
  }

  const funcMatch = before.match(
    /(?:^|[^\\a-zA-Z])(arcsin|arccos|arctan|sin|cos|tan|csc|sec|cot|exp|log|ln|det)$/
  );
  if (funcMatch) {
    const fn = funcMatch[1];
    // Avoid turning `sin` prematurely if user is typing `arcsin`? Actually `arc` already precedes `sin`,
    // and checking `[^\\a-zA-Z]` prevents `arc` + `sin` from triggering `sin`!
    return buildReplacementResult(
      nextText,
      before.length - fn.length,
      nextCursor,
      `\\${fn}`,
      shiftedStops
    );
  }

  // Auto-backslash before bare Greek letter names (`alpha` -> `\alpha`)
  const greekNameMatch = before.match(new RegExp(`(?:^|[^\\\\a-zA-Z])(${GREEK_PATTERN})$`));
  if (greekNameMatch) {
    const gName = greekNameMatch[1];
    return buildReplacementResult(
      nextText,
      before.length - gName.length,
      nextCursor,
      `\\${gName}`,
      shiftedStops
    );
  }

  // Exact string snippets in math mode (ordered longest-first so e.g. `notin` beats `in`, `===` beats `=`)
  const exactMathSnippets: Array<{
    trigger: string;
    replacement: string;
    wordBoundary?: boolean;
  }> = [
    // Brackets & Norms
    { trigger: 'floor', replacement: '\\lfloor $0 \\rfloor $1', wordBoundary: true },
    { trigger: 'ceil', replacement: '\\lceil $0 \\rceil $1', wordBoundary: true },
    { trigger: 'Norm', replacement: '\\lVert $0 \\rVert $1', wordBoundary: true },
    { trigger: 'norm', replacement: '\\lvert $0 \\rvert $1', wordBoundary: true },
    { trigger: 'avg', replacement: '\\langle $0 \\rangle $1', wordBoundary: true },
    { trigger: 'mod', replacement: '|$0|$1', wordBoundary: true },

    // Special multi-char expressions
    { trigger: 'tayl', replacement: '${0:f}(${1:x} + ${2:h}) = ${0:f}(${1:x}) + ${0:f}\'(${1:x})${2:h} + ${0:f}\'\'(${1:x}) \\frac{${2:h}^{2}}{2!} + \\dots$3' },
    { trigger: 'trace', replacement: '\\mathrm{Tr}', wordBoundary: true },
    { trigger: 'notin', replacement: '\\not\\in' },
    { trigger: 'iiint', replacement: '\\iiint' },
    { trigger: 'iint', replacement: '\\iint' },
    { trigger: 'oint', replacement: '\\oint' },
    { trigger: 'dint', replacement: '\\int_{${0:0}}^{${1:1}} $2 \\, d${3:x} $4' },
    { trigger: 'oinf', replacement: '\\int_{0}^{\\infty} $0 \\, d${1:x} $2' },
    { trigger: 'infi', replacement: '\\int_{-\\infty}^{\\infty} $0 \\, d${1:x} $2' },
    { trigger: 'text', replacement: '\\text{$0}$1', wordBoundary: true },
    { trigger: 'conj', replacement: '^{*}' },
    { trigger: 'invs', replacement: '^{-1}' },
    { trigger: 'nabl', replacement: '\\nabla' },
    { trigger: 'para', replacement: '\\parallel', wordBoundary: true },
    { trigger: 'sim=', replacement: '\\simeq' },
    { trigger: 'simm', replacement: '\\sim' },
    { trigger: 'prop', replacement: '\\propto', wordBoundary: true },
    { trigger: 'sub=', replacement: '\\subseteq' },
    { trigger: 'sup=', replacement: '\\supseteq' },
    { trigger: 'eset', replacement: '\\emptyset' },
    { trigger: 'pmod', replacement: '\\pmod{${0:n}}$1', wordBoundary: true },
    { trigger: 'tilde', replacement: '\\tilde{$0}$1', wordBoundary: true },
    { trigger: 'ddot', replacement: '\\ddot{$0}$1', wordBoundary: true },
    { trigger: 'cdot', replacement: '\\cdot' },
    { trigger: 'prod', replacement: '\\prod', wordBoundary: true },
    { trigger: 'msun', replacement: 'M_{\\odot}' },

    // 3-char snippets
    { trigger: '===', replacement: '\\equiv' },
    { trigger: '<->', replacement: '\\leftrightarrow ' },
    { trigger: '...', replacement: '\\dots' },
    { trigger: 'sts', replacement: '_\\text{$0}$1' },
    { trigger: 'ome', replacement: '\\omega', wordBoundary: true },
    { trigger: 'Ome', replacement: '\\Omega', wordBoundary: true },
    { trigger: 'hat', replacement: '\\hat{$0}$1', wordBoundary: true },
    { trigger: 'bar', replacement: '\\bar{$0}$1', wordBoundary: true },
    { trigger: 'dot', replacement: '\\dot{$0}$1', wordBoundary: true },
    { trigger: 'und', replacement: '\\underline{$0}$1', wordBoundary: true },
    { trigger: 'vec', replacement: '\\vec{$0}$1', wordBoundary: true },
    { trigger: 'xnn', replacement: 'x_{n}' },
    { trigger: 'xjj', replacement: 'x_{j}' },
    { trigger: 'xp1', replacement: 'x_{n+1}' },
    { trigger: 'ynn', replacement: 'y_{n}' },
    { trigger: 'yii', replacement: 'y_{i}' },
    { trigger: 'yjj', replacement: 'y_{j}' },
    { trigger: 'ooo', replacement: '\\infty' },
    { trigger: 'sum', replacement: '\\sum', wordBoundary: true },
    { trigger: 'lim', replacement: '\\lim_{ ${0:n} \\to ${1:\\infty} } $2', wordBoundary: true },
    { trigger: 'deg', replacement: '\\degree', wordBoundary: true },
    { trigger: 'and', replacement: '\\cap', wordBoundary: true },
    { trigger: 'orr', replacement: '\\cup', wordBoundary: true },
    { trigger: 'inn', replacement: '\\in', wordBoundary: true },
    { trigger: 'set', replacement: '\\{ $0 \\}$1', wordBoundary: true },
    { trigger: 'ddt', replacement: '\\frac{d}{dt} ', wordBoundary: true },
    { trigger: 'kbt', replacement: 'k_{B}T' },
    { trigger: 'dag', replacement: '^{\\dagger}', wordBoundary: true },
    { trigger: 'bra', replacement: '\\bra{$0} $1', wordBoundary: true },
    { trigger: 'ket', replacement: '\\ket{$0} $1', wordBoundary: true },
    { trigger: 'brk', replacement: '\\braket{ $0 | $1 } $2', wordBoundary: true },
    { trigger: 'cee', replacement: '\\ce{ $0 }', wordBoundary: true },
    { trigger: 'he4', replacement: '{}^{4}_{2}He ' },
    { trigger: 'he3', replacement: '{}^{3}_{2}He ' },
    { trigger: 'iso', replacement: '{}^{${0:4}}_{${1:2}}${2:He}' },

    // 2-char Greek `@x` / `:x`
    { trigger: '@a', replacement: '\\alpha' },
    { trigger: '@b', replacement: '\\beta' },
    { trigger: '@g', replacement: '\\gamma' },
    { trigger: '@G', replacement: '\\Gamma' },
    { trigger: '@d', replacement: '\\delta' },
    { trigger: '@D', replacement: '\\Delta' },
    { trigger: '@e', replacement: '\\epsilon' },
    { trigger: ':e', replacement: '\\varepsilon' },
    { trigger: '@z', replacement: '\\zeta' },
    { trigger: '@t', replacement: '\\theta' },
    { trigger: '@T', replacement: '\\Theta' },
    { trigger: ':t', replacement: '\\vartheta' },
    { trigger: '@i', replacement: '\\iota' },
    { trigger: '@k', replacement: '\\kappa' },
    { trigger: '@l', replacement: '\\lambda' },
    { trigger: '@L', replacement: '\\Lambda' },
    { trigger: '@s', replacement: '\\sigma' },
    { trigger: '@S', replacement: '\\Sigma' },
    { trigger: '@u', replacement: '\\upsilon' },
    { trigger: '@U', replacement: '\\Upsilon' },
    { trigger: '@o', replacement: '\\omega' },
    { trigger: '@O', replacement: '\\Omega' },

    // 2-char math symbols & operations
    { trigger: '!=', replacement: '\\neq' },
    { trigger: '>=', replacement: '\\geq' },
    { trigger: '<=', replacement: '\\leq' },
    { trigger: '>>', replacement: '\\gg' },
    { trigger: '<<', replacement: '\\ll' },
    { trigger: '+-', replacement: '\\pm' },
    { trigger: '-+', replacement: '\\mp' },
    { trigger: '->', replacement: '\\to' },
    { trigger: '!>', replacement: '\\mapsto' },
    { trigger: '=>', replacement: '\\implies' },
    { trigger: '=<', replacement: '\\impliedby' },
    { trigger: 'xx', replacement: '\\times' },
    { trigger: '**', replacement: '\\cdot' },
    { trigger: 'sr', replacement: '^{2}' },
    { trigger: 'cb', replacement: '^{3}' },
    { trigger: 'rd', replacement: '^{$0}$1' },
    { trigger: 'sq', replacement: '\\sqrt{ $0 }$1', wordBoundary: true },
    { trigger: 'ee', replacement: 'e^{ $0 }$1', wordBoundary: true },
    { trigger: 'Re', replacement: '\\mathrm{Re}', wordBoundary: true },
    { trigger: 'Im', replacement: '\\mathrm{Im}', wordBoundary: true },
    { trigger: 'bf', replacement: '\\mathbf{$0}$1', wordBoundary: true },
    { trigger: 'rm', replacement: '\\mathrm{$0}$1', wordBoundary: true },
    { trigger: 'LL', replacement: '\\mathcal{L}' },
    { trigger: 'HH', replacement: '\\mathcal{H}' },
    { trigger: 'CC', replacement: '\\mathbb{C}' },
    { trigger: 'RR', replacement: '\\mathbb{R}' },
    { trigger: 'ZZ', replacement: '\\mathbb{Z}' },
    { trigger: 'NN', replacement: '\\mathbb{N}' },
    { trigger: 'QQ', replacement: '\\mathbb{Q}' },
    { trigger: 'o+', replacement: '\\oplus ' },
    { trigger: 'ox', replacement: '\\otimes ', wordBoundary: true },
    { trigger: 'pu', replacement: '\\pu{ $0 }', wordBoundary: true },
  ];

  for (const rule of exactMathSnippets) {
    if (before.endsWith(rule.trigger)) {
      const startIdx = before.length - rule.trigger.length;
      if (rule.wordBoundary && !isWordBoundaryBefore(before, startIdx)) {
        continue;
      }
      return buildReplacementResult(
        nextText,
        startIdx,
        nextCursor,
        rule.replacement,
        shiftedStops
      );
    }
  }

  // `int` -> `\int` when not preceded by backslash (`\int`, `\iint`, `\dint` etc.) or word
  if (
    before.endsWith('int') &&
    isWordBoundaryBefore(before, before.length - 3) &&
    before[before.length - 4] !== '\\'
  ) {
    return buildReplacementResult(
      nextText,
      before.length - 3,
      nextCursor,
      '\\int',
      shiftedStops
    );
  }

  // Auto subscript: `x_{3}4` -> `x_{34}`, `\alpha_{3}4` -> `\alpha_{34}`
  const combineSubMatch = before.match(
    new RegExp(`(\\\\(?:${GREEK_PATTERN})|[A-Za-z])_\\{(\\d+)\\}(\\d)$`)
  );
  if (combineSubMatch) {
    return buildReplacementResult(
      nextText,
      before.length - combineSubMatch[0].length,
      nextCursor,
      `${combineSubMatch[1]}_{${combineSubMatch[2]}${combineSubMatch[3]}}`,
      shiftedStops
    );
  }

  // Auto subscript: `x3` -> `x_{3}`, `\alpha3` -> `\alpha_{3}`
  const autoSubMatch = before.match(/(\\?)([A-Za-z]+)(\d)$/);
  if (autoSubMatch) {
    const isMacro = autoSubMatch[1] === '\\';
    const letters = autoSubMatch[2];
    const digit = autoSubMatch[3];
    if (!isMacro && letters.length === 1 && (before.length - 2 === 0 || !/[A-Za-z]/.test(before[before.length - 3]))) {
      return buildReplacementResult(
        nextText,
        before.length - 2,
        nextCursor,
        `${letters}_{${digit}}`,
        shiftedStops
      );
    }
    if (isMacro) {
      if (GREEK_SET.has(letters)) {
        return buildReplacementResult(
          nextText,
          before.length - autoSubMatch[0].length,
          nextCursor,
          `\\${letters}_{${digit}}`,
          shiftedStops
        );
      }
      return buildReplacementResult(
        nextText,
        before.length - autoSubMatch[0].length,
        nextCursor,
        `\\${letters} ${digit}`,
        shiftedStops
      );
    }
  }

  // Accent auto-subscript: `\dot{x}3` -> `\dot{x}_{3}`
  const accentSubMatch = before.match(
    new RegExp(`\\\\(${ACCENT_LIST})\\{(\\\\(?:${GREEK_PATTERN})|[A-Za-z])\\}(\\d)$`)
  );
  if (accentSubMatch) {
    return buildReplacementResult(
      nextText,
      before.length - accentSubMatch[0].length,
      nextCursor,
      `\\${accentSubMatch[1]}{${accentSubMatch[2]}}_{${accentSubMatch[3]}}`,
      shiftedStops
    );
  }

  return {
    handled: false,
    text: nextText,
    cursor: nextCursor,
    stops: shiftedStops,
  };
}

/**
 * Handle Tab / Shift-Tab inside the Obsidian LaTeX editor:
 * 1) Manual Tab-triggered snippets (`\sum`, `\prod`, `\int`, `par`),
 * 2) Pending placeholder tabstops (`$1`, `$2`, ... from fractions/roots),
 * 3) Obsidian Tabout out of closing `}`, `)`, `]`, `$`, `$$`.
 */
export function handleObsidianTabKey(params: {
  text: string;
  cursor: number;
  shiftKey: boolean;
  alwaysMath?: boolean;
  currentStops: number[];
}): MacroApplyResult {
  const { text, cursor, shiftKey, alwaysMath = false, currentStops } = params;
  const before = text.slice(0, cursor);
  const ctx = getMathContext(text, cursor, alwaysMath);

  if (shiftKey) {
    // Move backward to previous opening brace/paren or `$`
    const openMatch = before.match(/([({[$])[^({[$]*$/);
    if (openMatch && openMatch.index !== undefined) {
      const target = Math.max(0, openMatch.index);
      return {
        handled: true,
        text,
        cursor: target,
        stops: currentStops,
      };
    }
    return { handled: false, text, cursor, stops: currentStops };
  }

  // Manual Tab-triggered snippets in math mode
  if (ctx.inMath) {
    const manualTriggers: Array<[string, string]> = [
      ['\\sum', '\\sum_{${0:i}=${1:1}}^{${2:N}} $3'],
      ['\\prod', '\\prod_{${0:i}=${1:1}}^{${2:N}} $3'],
      ['\\int', '\\int $0 \\, d${1:x} $2'],
      ['par', '\\frac{ \\partial ${0:y} }{ \\partial ${1:x} } $2'],
    ];
    for (const [trig, rep] of manualTriggers) {
      if (before.endsWith(trig)) {
        return buildReplacementResult(
          text,
          before.length - trig.length,
          cursor,
          rep,
          currentStops
        );
      }
    }
  }

  // Jump to next remaining tabstop strictly ahead of cursor
  const nextIdx = currentStops.findIndex((pos) => pos > cursor && pos <= text.length);
  if (nextIdx !== -1) {
    const targetPos = currentStops[nextIdx];
    const remaining = currentStops.slice(nextIdx + 1);
    return {
      handled: true,
      text,
      cursor: targetPos,
      stops: remaining,
    };
  }

  // Tabout: jump past closing `}`, `)`, `]`, `$$`, or `$` inside math mode
  if (ctx.inMath || text.slice(cursor).startsWith('$')) {
    const after = text.slice(cursor);
    if (after.startsWith('$$')) {
      return { handled: true, text, cursor: cursor + 2, stops: [] };
    }
    if (after.startsWith('$') || after.startsWith('}') || after.startsWith(')') || after.startsWith(']')) {
      return { handled: true, text, cursor: cursor + 1, stops: [] };
    }
    // Find nearest closing delimiter on the same line
    const lineEnd = after.indexOf('\n');
    const lineSlice = lineEnd === -1 ? after : after.slice(0, lineEnd);
    const closeMatch = lineSlice.match(/(\$\$|\$|\}|\\right\)|\\right\]|\\right\}|\)|\])/);
    if (closeMatch && closeMatch.index !== undefined) {
      return {
        handled: true,
        text,
        cursor: cursor + closeMatch.index + closeMatch[0].length,
        stops: [],
      };
    }
  }

  return { handled: false, text, cursor, stops: currentStops };
}

/**
 * Auto-delete matching empty `()`, `[]`, `{}`, or `$$` pair on Backspace.
 */
export function handleObsidianBackspaceKey(params: {
  text: string;
  selectionStart: number;
  selectionEnd: number;
  alwaysMath?: boolean;
  currentStops: number[];
}): MacroApplyResult {
  const { text, selectionStart, selectionEnd, alwaysMath = false, currentStops } = params;
  if (selectionStart !== selectionEnd || selectionStart <= 0) {
    return { handled: false, text, cursor: selectionStart, stops: currentStops };
  }

  const prevCh = text[selectionStart - 1];
  const nextCh = text[selectionStart];
  const pair = prevCh + nextCh;
  const ctx = getMathContext(text, selectionStart, alwaysMath);

  if (pair === '$$' || (ctx.inMath && (pair === '()' || pair === '[]' || pair === '{}'))) {
    const nextText = text.slice(0, selectionStart - 1) + text.slice(selectionStart + 1);
    const nextPos = selectionStart - 1;
    const nextStops = adjustStops(currentStops, selectionStart, -2);
    return {
      handled: true,
      text: nextText,
      cursor: nextPos,
      stops: nextStops,
    };
  }

  return { handled: false, text, cursor: selectionStart, stops: currentStops };
}
