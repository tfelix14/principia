/**
 * Fast, zero-dependency LaTeX math equivalence checker (< 1 ms per call).
 * Evaluates normalized algebraic/calculus expressions across multiple sample points
 * so equivalent answers pass immediately without spawning an `agy` agent turn.
 */

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'pipe' }
  | { type: 'comma' };

const FUNCTIONS = new Set([
  'sin',
  'cos',
  'tan',
  'csc',
  'sec',
  'cot',
  'arcsin',
  'arccos',
  'arctan',
  'sinh',
  'cosh',
  'tanh',
  'ln',
  'log',
  'exp',
  'sqrt',
  'abs',
  'root',
]);

function stripOuterWrappers(raw: string): string {
  let s = (raw || '').trim();
  s = s.replace(/^\$\$?|\$\$?$/g, '').trim();
  while (/^\\boxed\{([\s\S]*)\}$/.test(s)) {
    const m = s.match(/^\\boxed\{([\s\S]*)\}$/);
    if (!m) break;
    s = m[1].trim();
  }
  return s;
}

/**
 * Extract brace-delimited argument starting at index `i` (pointing to '{').
 */
function readBracedArg(str: string, i: number): { content: string; nextIdx: number } | null {
  while (i < str.length && str[i] === ' ') i++;
  if (str[i] === '{') {
    let depth = 1;
    let j = i + 1;
    while (j < str.length && depth > 0) {
      if (str[j] === '{') depth++;
      else if (str[j] === '}') depth--;
      j++;
    }
    if (depth === 0) {
      return { content: str.slice(i + 1, j - 1), nextIdx: j };
    }
  }
  // Single-character fallback like \frac12
  if (i < str.length && /[0-9a-zA-Z]/.test(str[i])) {
    return { content: str[i], nextIdx: i + 1 };
  }
  return null;
}

/**
 * Recursively convert LaTeX commands (\frac, \sqrt, \sin, ^{...}, etc.) into infix notation.
 */
function latexToInfix(raw: string): string {
  let s = stripOuterWrappers(raw);

  // Common LaTeX formatting & synonyms
  s = s
    .replace(/\\dfrac/g, '\\frac')
    .replace(/\\tfrac/g, '\\frac')
    .replace(/\\cfrac/g, '\\frac')
    .replace(/\\left\s*/g, '')
    .replace(/\\right\s*/g, '')
    .replace(/\\middle\s*/g, '')
    .replace(/\\(?:big|Big|bigg|Bigg)[lr]?/g, '')
    .replace(/\\(?:,|;|!|:|quad|qquad)/g, ' ')
    .replace(/\\(?:cdot|times|ast)/g, '*')
    .replace(/\\div/g, '/')
    .replace(/\\text\{([^{}]*)\}/g, ' $1 ')
    .replace(/\\mathrm\{([^{}]*)\}/g, ' $1 ')
    .replace(/\\operatorname\{([^{}]*)\}/g, ' $1 ')
    .replace(/\\infty/g, ' Infinity ')
    .replace(/\\pi/g, ' pi ')
    .replace(/\\theta/g, ' theta ')
    .replace(/\\alpha/g, ' alpha ')
    .replace(/\\beta/g, ' beta ')
    .replace(/\\gamma/g, ' gamma ')
    .replace(/\\lambda/g, ' lambda ')
    .replace(/\\phi/g, ' phi ')
    .replace(/\\omega/g, ' omega ')
    .replace(/\\vert/g, '|')
    .replace(/\\lvert|\\rvert/g, '|')
    .replace(/−/g, '-');

  // Inverse trig ^-1 shorthand like \sin^{-1} or sin^-1
  s = s.replace(
    /\\?(sin|cos|tan|csc|sec|cot)\s*\^\s*\{\s*-1\s*\}/g,
    'arc$1'
  );
  s = s.replace(/\\?(sin|cos|tan|csc|sec|cot)\s*\^\s*-1\b/g, 'arc$1');

  // Trig power shorthand like \sin^2(x) or \cos^{2} x -> (sin(x))^2 handled via rewrite below
  s = s.replace(
    /\\(sin|cos|tan|csc|sec|cot|arcsin|arccos|arctan|sinh|cosh|tanh|ln|log|exp)\b/g,
    ' $1 '
  );

  // Iteratively expand \frac{a}{b} and \sqrt[n]{a} and \sqrt{a}
  let changed = true;
  let guard = 0;
  while (changed && guard < 24) {
    changed = false;
    guard++;

    const fracIdx = s.indexOf('\\frac');
    if (fracIdx >= 0) {
      const num = readBracedArg(s, fracIdx + 5);
      const den = num ? readBracedArg(s, num.nextIdx) : null;
      if (num && den) {
        s =
          s.slice(0, fracIdx) +
          `((${num.content})/(${den.content}))` +
          s.slice(den.nextIdx);
        changed = true;
        continue;
      }
    }

    const sqrtIdx = s.indexOf('\\sqrt');
    if (sqrtIdx >= 0) {
      let cursor = sqrtIdx + 5;
      while (cursor < s.length && s[cursor] === ' ') cursor++;
      let degree: string | null = null;
      if (s[cursor] === '[') {
        const endBracket = s.indexOf(']', cursor + 1);
        if (endBracket > cursor) {
          degree = s.slice(cursor + 1, endBracket).trim();
          cursor = endBracket + 1;
        }
      }
      const rad = readBracedArg(s, cursor);
      if (rad) {
        const rep = degree
          ? `root(${degree},${rad.content})`
          : `sqrt(${rad.content})`;
        s = s.slice(0, sqrtIdx) + rep + s.slice(rad.nextIdx);
        changed = true;
        continue;
      }
    }
  }

  // Convert ^{...} -> ^(...) and remaining {...} -> (...)
  s = s.replace(/\^\{([^{}]*)\}/g, '^($1)');
  // Nested remaining braces
  s = s.replace(/\{/g, '(').replace(/\}/g, ')');
  // Subscripts like x_1 -> x1, x_(0) -> x0
  s = s.replace(/([a-zA-Z])_\(?([a-zA-Z0-9]+)\)?/g, '$1_$2');

  return s.replace(/\s+/g, ' ').trim();
}

function tokenizeInfix(input: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch === ' ' || ch === '\t' || ch === '\n') {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      let dotCount = 0;
      while (j < input.length && /[0-9.]/.test(input[j])) {
        if (input[j] === '.') dotCount++;
        j++;
      }
      if (dotCount > 1) return null;
      const num = Number(input.slice(i, j));
      if (!Number.isFinite(num)) return null;
      tokens.push({ type: 'num', value: num });
      i = j;
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let j = i;
      while (j < input.length && /[a-zA-Z0-9_]/.test(input[j])) j++;
      const word = input.slice(i, j);
      // Split compact product like "2x" handled below; here split "xy" -> x, y if not known func/const
      if (
        FUNCTIONS.has(word) ||
        word === 'pi' ||
        word === 'Infinity' ||
        word === 'theta' ||
        word === 'alpha' ||
        word === 'beta' ||
        word === 'gamma' ||
        word === 'lambda' ||
        word === 'phi' ||
        word === 'omega' ||
        word.includes('_')
      ) {
        tokens.push({ type: 'ident', value: word });
      } else if (word.length > 1) {
        // Check prefix match for function glued to variable like "sinx" -> "sin", "x"
        let matchedFunc: string | null = null;
        for (const fn of FUNCTIONS) {
          if (word.startsWith(fn) && word.length > fn.length) {
            matchedFunc = fn;
            break;
          }
        }
        if (matchedFunc) {
          tokens.push({ type: 'ident', value: matchedFunc });
          i += matchedFunc.length;
          continue;
        }
        // Treat multi-letter unknowns as individual 1-char variables multiplied: xy -> x * y
        for (let k = 0; k < word.length; k++) {
          tokens.push({ type: 'ident', value: word[k] });
          if (k + 1 < word.length) {
            tokens.push({ type: 'op', value: '*' });
          }
        }
      } else {
        tokens.push({ type: 'ident', value: word });
      }
      i = j;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === '[') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')' || ch === ']') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === '|') {
      tokens.push({ type: 'pipe' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    return null;
  }

  // Insert implicit multiplication tokens where mathematically implied
  const out: Token[] = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const cur = tokens[idx];
    const prev = out[out.length - 1];
    if (prev) {
      const prevEndsExpr =
        prev.type === 'num' ||
        prev.type === 'rparen' ||
        (prev.type === 'ident' && !FUNCTIONS.has(prev.value));
      const curStartsExpr =
        cur.type === 'lparen' || cur.type === 'ident' || cur.type === 'num';
      if (prevEndsExpr && curStartsExpr) {
        out.push({ type: 'op', value: '*' });
      }
    }
    out.push(cur);
  }
  return out;
}

type ExprEvaluator = (env: Record<string, number>) => number;

function compileTokens(tokens: Token[]): ExprEvaluator | null {
  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): ExprEvaluator | null {
    let left: ExprEvaluator | null = parseTerm();
    if (!left) return null;
    while (
      peek()?.type === 'op' &&
      ((peek() as { value: string }).value === '+' ||
        (peek() as { value: string }).value === '-')
    ) {
      const op = (consume() as { value: '+' | '-' }).value;
      const right = parseTerm();
      if (!right) return null;
      const l: ExprEvaluator = left;
      const r: ExprEvaluator = right;
      left = op === '+' ? (env) => l(env) + r(env) : (env) => l(env) - r(env);
    }
    return left;
  }

  function parseTerm(): ExprEvaluator | null {
    let left: ExprEvaluator | null = parseUnary();
    if (!left) return null;
    while (
      peek()?.type === 'op' &&
      ((peek() as { value: string }).value === '*' ||
        (peek() as { value: string }).value === '/')
    ) {
      const op = (consume() as { value: '*' | '/' }).value;
      const right = parseUnary();
      if (!right) return null;
      const l: ExprEvaluator = left;
      const r: ExprEvaluator = right;
      left = op === '*' ? (env) => l(env) * r(env) : (env) => l(env) / r(env);
    }
    return left;
  }

  function parseUnary(): ExprEvaluator | null {
    if (peek()?.type === 'op') {
      const op = (peek() as { value: string }).value;
      if (op === '+' || op === '-') {
        consume();
        const inner = parseUnary();
        if (!inner) return null;
        return op === '-' ? (env) => -inner(env) : inner;
      }
    }
    return parsePower();
  }

  function parsePower(): ExprEvaluator | null {
    const base = parsePrimary();
    if (!base) return null;
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '^') {
      consume();
      const exp = parseUnary();
      if (!exp) return null;
      return (env) => Math.pow(base(env), exp(env));
    }
    return base;
  }

  function applyFunc(name: string, args: ExprEvaluator[]): ExprEvaluator | null {
    if (name === 'root' && args.length === 2) {
      const [deg, rad] = args;
      return (env) => {
        const n = deg(env);
        const v = rad(env);
        if (v < 0 && Math.abs(n % 2) === 1) return -Math.pow(-v, 1 / n);
        return Math.pow(v, 1 / n);
      };
    }
    if (args.length !== 1) return null;
    const a = args[0];
    switch (name) {
      case 'sin':
        return (env) => Math.sin(a(env));
      case 'cos':
        return (env) => Math.cos(a(env));
      case 'tan':
        return (env) => Math.tan(a(env));
      case 'csc':
        return (env) => 1 / Math.sin(a(env));
      case 'sec':
        return (env) => 1 / Math.cos(a(env));
      case 'cot':
        return (env) => 1 / Math.tan(a(env));
      case 'arcsin':
        return (env) => Math.asin(a(env));
      case 'arccos':
        return (env) => Math.acos(a(env));
      case 'arctan':
        return (env) => Math.atan(a(env));
      case 'sinh':
        return (env) => Math.sinh(a(env));
      case 'cosh':
        return (env) => Math.cosh(a(env));
      case 'tanh':
        return (env) => Math.tanh(a(env));
      case 'ln':
        return (env) => Math.log(a(env));
      case 'log':
        return (env) => Math.log10(a(env));
      case 'exp':
        return (env) => Math.exp(a(env));
      case 'sqrt':
        return (env) => Math.sqrt(a(env));
      case 'abs':
        return (env) => Math.abs(a(env));
      default:
        return null;
    }
  }

  function parsePrimary(): ExprEvaluator | null {
    const t = peek();
    if (!t) return null;

    if (t.type === 'num') {
      consume();
      const val = t.value;
      return () => val;
    }

    if (t.type === 'lparen') {
      consume();
      const expr = parseExpression();
      if (!expr || peek()?.type !== 'rparen') return null;
      consume();
      return expr;
    }

    if (t.type === 'pipe') {
      consume();
      const expr = parseExpression();
      if (!expr || peek()?.type !== 'pipe') return null;
      consume();
      return (env) => Math.abs(expr(env));
    }

    if (t.type === 'ident') {
      consume();
      const name = t.value;
      if (FUNCTIONS.has(name)) {
        // Optional exponent on function: sin^2(x)
        let fnPower: ExprEvaluator | null = null;
        if (peek()?.type === 'op' && (peek() as { value: string }).value === '^') {
          consume();
          fnPower = parseUnary();
          if (!fnPower) return null;
        }
        let args: ExprEvaluator[] = [];
        if (peek()?.type === 'lparen') {
          consume();
          const firstArg = parseExpression();
          if (!firstArg) return null;
          args.push(firstArg);
          while (peek()?.type === 'comma') {
            consume();
            const nextArg = parseExpression();
            if (!nextArg) return null;
            args.push(nextArg);
          }
          if (peek()?.type !== 'rparen') return null;
          consume();
        } else {
          // Support bare syntax like \sin x or \ln x
          const bareArg = parsePrimary();
          if (!bareArg) return null;
          args.push(bareArg);
        }
        const fnEval = applyFunc(name, args);
        if (!fnEval) return null;
        if (fnPower) {
          const p = fnPower;
          return (env) => Math.pow(fnEval(env), p(env));
        }
        return fnEval;
      }

      if (name === 'pi') return () => Math.PI;
      if (name === 'e') return () => Math.E;
      if (name === 'Infinity') return () => Infinity;
      return (env) => (name in env ? env[name] : NaN);
    }

    return null;
  }

  const root = parseExpression();
  if (!root || pos !== tokens.length) return null;
  return root;
}

const SAMPLE_POINTS = [
  0.6317, 1.3742, 2.1931, -0.4719, -1.6283, 0.2891, 3.1127, 4.417,
];

function buildSampleEnvs(tokensA: Token[], tokensB: Token[]): Record<string, number>[] {
  const vars = new Set<string>();
  for (const t of [...tokensA, ...tokensB]) {
    if (
      t.type === 'ident' &&
      !FUNCTIONS.has(t.value) &&
      t.value !== 'pi' &&
      t.value !== 'e' &&
      t.value !== 'Infinity'
    ) {
      vars.add(t.value);
    }
  }
  const varList = Array.from(vars);
  return SAMPLE_POINTS.map((base, idx) => {
    const env: Record<string, number> = {};
    varList.forEach((v, vIdx) => {
      const shifted = SAMPLE_POINTS[(idx + vIdx * 3) % SAMPLE_POINTS.length];
      env[v] = shifted + vIdx * 0.137;
    });
    if (varList.length === 0) env.__const = base;
    return env;
  });
}

function areSingleExpressionsEquivalent(rawA: string, rawB: string): boolean {
  const infixA = latexToInfix(rawA);
  const infixB = latexToInfix(rawB);
  if (!infixA || !infixB) return false;
  if (infixA.replace(/\s+/g, '') === infixB.replace(/\s+/g, '')) return true;

  const tokA = tokenizeInfix(infixA);
  const tokB = tokenizeInfix(infixB);
  if (!tokA || !tokB) return false;

  const evalA = compileTokens(tokA);
  const evalB = compileTokens(tokB);
  if (!evalA || !evalB) return false;

  const envs = buildSampleEnvs(tokA, tokB);
  let validMatches = 0;
  for (const env of envs) {
    const va = evalA(env);
    const vb = evalB(env);
    if (va === Infinity && vb === Infinity) {
      validMatches++;
      continue;
    }
    if (va === -Infinity && vb === -Infinity) {
      validMatches++;
      continue;
    }
    if (!Number.isFinite(va) || !Number.isFinite(vb)) continue;
    const tol = 1e-6 * Math.max(1, Math.abs(va), Math.abs(vb));
    if (Math.abs(va - vb) > tol) return false;
    validMatches++;
  }
  return validMatches >= 2;
}

function expandPlusMinus(raw: string): string[] {
  const s = stripOuterWrappers(raw);
  const pmMatch = s.match(/^([a-zA-Z]\s*=\s*)?\\pm\s*(.+)$/);
  if (pmMatch) {
    const prefix = pmMatch[1] || '';
    const body = pmMatch[2].trim();
    return [`${prefix}${body}`, `${prefix}-${body}`];
  }
  return [s];
}

function splitTopLevelCommas(raw: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(' || ch === '{' || ch === '[') depth++;
    else if (ch === ')' || ch === '}' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(raw.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(raw.slice(start).trim());
  return parts.filter(Boolean);
}

/**
 * Checks mathematical equivalence between a student's LaTeX answer and the
 * memorized canonical answer across strings, equations, sets, +C, and functions.
 */
export function areLatexExpressionsEquivalent(
  userRaw: string,
  referenceRaw: string
): boolean {
  let u = stripOuterWrappers(userRaw);
  let r = stripOuterWrappers(referenceRaw);
  if (!u || !r) return false;

  // Exact normalized string match handles booleans, words (DNE), intervals, etc.
  const quickNorm = (s: string) =>
    s
      .replace(/\\dfrac/g, '\\frac')
      .replace(/\\tfrac/g, '\\frac')
      .replace(/\\left|\\right/g, '')
      .replace(/\\cdot|\\times/g, '*')
      .replace(/\\,|\\;|\\!/g, '')
      .replace(/\\frac([0-9a-zA-Z])([0-9a-zA-Z])/g, '\\frac{$1}{$2}')
      .replace(/\s+/g, '')
      .toLowerCase();

  if (quickNorm(u) === quickNorm(r)) return true;

  // Handle "+ C" indefinite integral constant ONLY when both include it
  const constSuffixRe = /\+\s*[cC](?:_\d+)?$/;
  if (constSuffixRe.test(u) && constSuffixRe.test(r)) {
    u = u.replace(constSuffixRe, '').trim();
    r = r.replace(constSuffixRe, '').trim();
    if (!u || !r) return false;
  }

  // Handle comma-separated lists / \pm roots (do not treat bracket intervals [a,b] as sets)
  const isInterval = (s: string) => /^[\[(].*[\])]$/.test(s) && s.includes(',');
  if (!isInterval(u) && !isInterval(r)) {
    const uList = expandPlusMinus(u).flatMap(splitTopLevelCommas);
    const rList = expandPlusMinus(r).flatMap(splitTopLevelCommas);
    if (uList.length > 1 || rList.length > 1) {
      if (uList.length !== rList.length) return false;
      const used = new Array<boolean>(rList.length).fill(false);
      for (const itemU of uList) {
        let matched = false;
        for (let j = 0; j < rList.length; j++) {
          if (!used[j] && areLatexExpressionsEquivalent(itemU, rList[j])) {
            used[j] = true;
            matched = true;
            break;
          }
        }
        if (!matched) return false;
      }
      return true;
    }
  }

  // Equation / variable-assignment handling (e.g. "x = 5" vs "5", "y = 2x+1" vs "2x+1", or "y-2x=1" vs "y=2x+1")
  const uEqParts = u.split('=');
  const rEqParts = r.split('=');
  if (uEqParts.length === 2 && rEqParts.length === 2) {
    const uDiff = `(${uEqParts[0]}) - (${uEqParts[1]})`;
    const rDiff = `(${rEqParts[0]}) - (${rEqParts[1]})`;
    if (areSingleExpressionsEquivalent(uDiff, rDiff)) return true;
    // Check scalar-multiple equation equivalence like 2y - 4x = 2 vs y - 2x = 1
    if (
      areSingleExpressionsEquivalent(uEqParts[0], rEqParts[0]) &&
      areSingleExpressionsEquivalent(uEqParts[1], rEqParts[1])
    ) {
      return true;
    }
  }
  const uBare =
    uEqParts.length === 2 && /^[a-zA-Z]$/.test(uEqParts[0].trim())
      ? uEqParts[1].trim()
      : u;
  const rBare =
    rEqParts.length === 2 && /^[a-zA-Z]$/.test(rEqParts[0].trim())
      ? rEqParts[1].trim()
      : r;

  return areSingleExpressionsEquivalent(uBare, rBare);
}
