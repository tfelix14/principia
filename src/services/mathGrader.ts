import { AgyModelOption, ExerciseQuestion, ExerciseSubPart } from '../types/workbench';
import { bridgeClient } from './bridgeClient';
import { areLatexExpressionsEquivalent } from './latexEquivalence';

const VISUAL_CUE_RE =
  /\b(graph|figure|diagram|table|curve|sketch|plot|shaded|shown|below|above|illustration|following)\b/i;

export function canSkipPrimaryImageForTextProblem(params: {
  promptText: string;
  questionLatex: string;
  referenceAnswerLatex: string;
  hasReferenceImages: boolean;
}): boolean {
  const { promptText, questionLatex, referenceAnswerLatex, hasReferenceImages } = params;
  if (hasReferenceImages) return false;
  const cleanPrompt = promptText.trim();
  const isPlaceholderPrompt = /^Question\s+[\w.()-]+$/i.test(cleanPrompt);
  const hasRealText =
    questionLatex.trim().length > 0 ||
    (!isPlaceholderPrompt && cleanPrompt.length > 12 && referenceAnswerLatex.trim().length > 0);
  if (!hasRealText) return false;
  if (VISUAL_CUE_RE.test(cleanPrompt) || VISUAL_CUE_RE.test(questionLatex)) return false;
  return true;
}

/**
 * Normalize LaTeX expressions so common equivalent forms match immediately
 */
export function normalizeLatexForComparison(raw: string): string {
  if (!raw) return '';
  let s = raw.trim();
  // Strip outer $ or $$ or \boxed{}
  s = s.replace(/^\$\$?|\$\$?$/g, '').trim();
  s = s.replace(/^\\boxed\{([\s\S]*)\}$/, '$1').trim();
  // Strip leading variable assignment like "x =" or "y =" if comparing against bare value
  s = s
    .replace(/\\dfrac/g, '\\frac')
    .replace(/\\tfrac/g, '\\frac')
    .replace(/\\left/g, '')
    .replace(/\\right/g, '')
    .replace(/\\cdot/g, '*')
    .replace(/\\times/g, '*')
    .replace(/\\,/g, '')
    .replace(/\\;/g, '')
    .replace(/\\!/g, '')
    .replace(/\s+/g, '');

  // Normalize simple fractions \frac{a}{b} vs \frac a b
  s = s.replace(/\\frac([0-9a-zA-Z])([0-9a-zA-Z])/g, '\\frac{$1}{$2}');
  return s.toLowerCase();
}

export function checkFastLocalEquivalence(
  userFinal: string,
  referenceFinal: string
): boolean {
  return areLatexExpressionsEquivalent(userFinal, referenceFinal);
}

export interface GradeResult {
  isCorrect: boolean;
  feedbackMessage: string;
  mistakeDiagnosis?: string;
  computedReferenceAnswer?: string;
  computedReferenceSteps?: string;
}

export async function gradeExerciseSubPart(params: {
  questionNumberLabel?: string;
  questionPrompt: string;
  questionImageDataUrl?: string;
  additionalImageDataUrls?: string[];
  subPart: ExerciseSubPart;
  model: AgyModelOption;
  forceDeepStepCheck?: boolean;
}): Promise<GradeResult> {
  const {
    questionNumberLabel = '1',
    questionPrompt,
    questionImageDataUrl,
    additionalImageDataUrls,
    subPart,
    model,
    forceDeepStepCheck,
  } = params;
  const userFinal = subPart.finalAnswerLatex.trim();
  const userScratch = subPart.scratchpadLatex.trim();
  const userGraph = subPart.answerGraphDataUrl;
  const refFinal = subPart.referenceAnswerLatex.trim();

  if (!userFinal && !userScratch && !userGraph) {
    return {
      isCorrect: false,
      feedbackMessage:
        'Please enter your work in the Scratchpad, draw a graph, or enter your Final Answer first.',
    };
  }

  // 1. Fast local equivalence check (only when a reference answer is already known and no deep step/graph check requested)
  if (
    !forceDeepStepCheck &&
    !userGraph &&
    refFinal &&
    checkFastLocalEquivalence(userFinal, refFinal)
  ) {
    return {
      isCorrect: true,
      feedbackMessage: `Correct! Your final answer matches the reference result (${refFinal}).`,
    };
  }

  // Build attached images list: skip primary image if problem text & expression are already transcribed (avoids extra read_file turn)
  const extraRefs = (additionalImageDataUrls || []).filter(Boolean);
  const skipPrimaryImg = canSkipPrimaryImageForTextProblem({
    promptText: questionPrompt,
    questionLatex: subPart.questionLatex,
    referenceAnswerLatex: refFinal,
    hasReferenceImages: extraRefs.length > 0,
  });
  const effectivePrimaryImg = skipPrimaryImg ? undefined : questionImageDataUrl;

  const attachedImages: string[] = [];
  if (effectivePrimaryImg) {
    attachedImages.push(effectivePrimaryImg);
  }
  for (const refImg of extraRefs) {
    attachedImages.push(refImg);
  }
  const refImageCount = extraRefs.length;
  const studentGraphIndex = userGraph ? attachedImages.length + 1 : 0;
  if (userGraph) {
    attachedImages.push(userGraph);
  }

  const subBranchDesc = subPart.partLabel
    ? `Question ${questionNumberLabel}, Sub-branch (${subPart.partLabel})`
    : `Question ${questionNumberLabel}`;

  const questionImageContext = effectivePrimaryImg
    ? `IMPORTANT: Image #1 is the student's cropped screenshot of the textbook question. Read the exact problem for ${subBranchDesc} directly from that image!${
        refImageCount > 0
          ? ` Images #2${refImageCount > 1 ? `–#${1 + refImageCount}` : ''} are additional reference figures/graphs/tables for this question — inspect them as part of the textbook problem.`
          : ''
      }`
    : refImageCount > 0
      ? `IMPORTANT: Attached image(s) #1${refImageCount > 1 ? `–#${refImageCount}` : ''} are reference figures/graphs/tables for this question — inspect them as part of the problem.`
      : '';

  // 2. Screenshot + Student Answer Check via Antigravity CLI (gemini-4-hydrogen-medium)
  const prompt = `You are a rigorous, encouraging MIT Mathematics TA checking a student's answer to a textbook question.

Target Question to Check: ${subBranchDesc}
${questionImageContext}
Problem Text (if transcribed): ${questionPrompt}
Sub-branch Expression (if transcribed): ${subPart.questionLatex || '(Refer to attached question screenshot for ' + subBranchDesc + ')'}
${refFinal ? `Known Reference Answer: ${refFinal}` : ''}

Student's Scratchpad / Method Steps (LaTeX/text):
"""
${userScratch || '(No intermediate steps written)'}
"""

Student's Final Answer Box:
"""
${userFinal || '(Left blank — check last line of scratchpad or attached graph sketch)'}
"""
${
  userGraph
    ? `\nNOTE: Image #${studentGraphIndex} is the student's own Coordinate Graph Sketch. Visually inspect their plotted curve, intercepts, slopes, asymptotes, and endpoints against the problem!`
    : ''
}

Instructions:
1. First, read ${subBranchDesc} from the attached question screenshot (and/or transcribed text) and solve ${subBranchDesc} yourself so you know the exact mathematical answer.
2. Check whether the student's answer and steps for ${subBranchDesc} are mathematically CORRECT.
3. CRITICAL — DO NOT SPOIL THE ANSWER IF INCORRECT:
   - If the student is CORRECT: congratulate them and confirm why their method/answer works.
   - If the student is INCORRECT: DO NOT reveal the final answer yet! Instead, point out which step in their Scratchpad has an error or give a helpful conceptual nudge for ${subBranchDesc} so they can try again.
4. Return ONLY valid JSON (double-escape all LaTeX backslashes like \\\\frac, \\\\begin, \\\\text, \\\\theta) matching this exact structure:
{
  "isCorrect": true or false,
  "feedbackMessage": "Short 1-sentence verdict for ${subBranchDesc} (use $...$ for inline LaTeX math; do NOT reveal the final answer if isCorrect is false)",
  "mistakeDiagnosis": "Specific feedback on the student's steps or a guiding hint without spoiling the final answer (use $...$ for inline math), or empty string if correct",
  "computedReferenceAnswer": "The exact simplified LaTeX final answer (stored hidden by the app for reference/paper compilation)",
  "computedReferenceSteps": "Concise step-by-step LaTeX derivation (stored hidden by the app until the student solves it or clicks Reveal)"
}`;

  const res = await bridgeClient.runAgy({
    prompt,
    model,
    imageDataUrls: attachedImages,
  });
  if (res.ok && res.data && typeof res.data.isCorrect === 'boolean') {
    return {
      isCorrect: res.data.isCorrect,
      feedbackMessage:
        res.data.feedbackMessage ||
        (res.data.isCorrect ? 'Correct!' : 'Not quite right — check your steps.'),
      mistakeDiagnosis: res.data.mistakeDiagnosis || undefined,
      computedReferenceAnswer: res.data.computedReferenceAnswer
        ? String(res.data.computedReferenceAnswer)
        : undefined,
      computedReferenceSteps: res.data.computedReferenceSteps
        ? String(res.data.computedReferenceSteps)
        : undefined,
    };
  }

  // Fallback if offline or JSON parse didn't match
  if (refFinal) {
    const looseMatch = checkFastLocalEquivalence(userFinal, refFinal);
    return {
      isCorrect: looseMatch,
      feedbackMessage: looseMatch
        ? 'Correct!'
        : `Not quite right yet. Check your steps and signs and try again.`,
      mistakeDiagnosis: !looseMatch
        ? `Double-check your simplification steps for ${subBranchDesc}.`
        : undefined,
    };
  }

  return {
    isCorrect: false,
    feedbackMessage: res.error || 'Could not verify automatically. Please check your expression.',
  };
}

/**
 * Grade all attempted sub-parts of a single question in one AI pass so whole-paper
 * checking stays fast while still verifying both method steps and final answers.
 */
export async function gradeQuestionAllSubParts(params: {
  question: ExerciseQuestion;
  questionImageDataUrl?: string;
  additionalImageDataUrls?: string[];
  model: AgyModelOption;
  subPartsToGrade: ExerciseSubPart[];
}): Promise<Record<string, GradeResult>> {
  const {
    question,
    questionImageDataUrl,
    additionalImageDataUrls,
    model,
    subPartsToGrade,
  } = params;
  const results: Record<string, GradeResult> = {};
  if (subPartsToGrade.length === 0) return results;

  const extraRefs = (additionalImageDataUrls ?? question.referenceImages ?? []).filter(Boolean);

  // 1. Instant local check for any sub-part with a memorized reference answer & no sketch
  const remainingForAi: ExerciseSubPart[] = [];
  for (const sp of subPartsToGrade) {
    const refFinal = sp.referenceAnswerLatex.trim();
    const userFinal = sp.finalAnswerLatex.trim();
    if (
      !sp.answerGraphDataUrl &&
      refFinal &&
      userFinal &&
      checkFastLocalEquivalence(userFinal, refFinal)
    ) {
      results[sp.id] = {
        isCorrect: true,
        feedbackMessage: `Correct! Matches reference result (${refFinal}).`,
      };
    } else {
      remainingForAi.push(sp);
    }
  }
  if (remainingForAi.length === 0) return results;

  // Single remaining sub-part delegates cleanly to the dedicated grader
  if (remainingForAi.length === 1) {
    const sp = remainingForAi[0];
    results[sp.id] = await gradeExerciseSubPart({
      questionNumberLabel: question.numberLabel,
      questionPrompt: `${question.promptText}${sp.questionLatex ? ` — (${sp.partLabel}) ${sp.questionLatex}` : ''}`,
      questionImageDataUrl,
      additionalImageDataUrls: extraRefs,
      subPart: sp,
      model,
      forceDeepStepCheck: Boolean(sp.answerGraphDataUrl),
    });
    return results;
  }

  const skipPrimaryImg = remainingForAi.every((sp) =>
    canSkipPrimaryImageForTextProblem({
      promptText: question.promptText,
      questionLatex: sp.questionLatex,
      referenceAnswerLatex: sp.referenceAnswerLatex,
      hasReferenceImages: extraRefs.length > 0,
    })
  );
  const effectivePrimaryImg = skipPrimaryImg ? undefined : questionImageDataUrl;

  const attachedImages: string[] = [];
  if (effectivePrimaryImg) {
    attachedImages.push(effectivePrimaryImg);
  }
  for (const refImg of extraRefs) {
    attachedImages.push(refImg);
  }
  const graphNoteLines: string[] = [];
  for (const sp of remainingForAi) {
    if (sp.answerGraphDataUrl) {
      attachedImages.push(sp.answerGraphDataUrl);
      graphNoteLines.push(
        `- Sub-part (${sp.partLabel || question.numberLabel}) includes attached sketch image #${attachedImages.length}.`
      );
    }
  }

  const batchImageContext = effectivePrimaryImg
    ? `IMPORTANT: Image #1 shows Question ${question.numberLabel}.${
        extraRefs.length > 0
          ? ` Image(s) #2${extraRefs.length > 1 ? `–#${1 + extraRefs.length}` : ''} are additional reference figures/graphs/tables for Question ${question.numberLabel}.`
          : ''
      } Verify every sub-part directly against the textbook problem.`
    : extraRefs.length > 0
      ? `IMPORTANT: Image(s) #1${extraRefs.length > 1 ? `–#${extraRefs.length}` : ''} are reference figures/graphs/tables for Question ${question.numberLabel}.`
      : '';

  const partsBlock = remainingForAi
    .map((sp) => {
      const label = sp.partLabel || 'main';
      return [
        `Sub-part id="${sp.id}" (${label}):`,
        `  Problem Expression: ${sp.questionLatex || '(Refer to attached question image)'}`,
        sp.referenceAnswerLatex.trim()
          ? `  Known Reference Answer: ${sp.referenceAnswerLatex.trim()}`
          : '',
        `  Student Scratchpad / Method:\n"""\n${sp.scratchpadLatex.trim() || '(None written)'}\n"""`,
        `  Student Final Answer Box: ${sp.finalAnswerLatex.trim() || '(Blank — check last line of scratchpad)'}`,
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');

  const prompt = `You are a rigorous, encouraging MIT Mathematics TA grading ALL attempted sub-parts of Question ${question.numberLabel} together.

Problem Statement: ${question.promptText}
${batchImageContext}
${graphNoteLines.length > 0 ? '\nCoordinate Sketches Attached:\n' + graphNoteLines.join('\n') : ''}

Evaluate each of these sub-parts carefully (check BOTH intermediate method steps and the final answer):

${partsBlock}

CRITICAL INSTRUCTIONS:
1. Check every listed sub-part id accurately.
2. If incorrect, DO NOT reveal the final answer in feedbackMessage or mistakeDiagnosis; point out the step mistake or give a concise hint.
3. Return ONLY valid JSON with a top-level "results" object keyed by exact sub-part "id":
{
  "results": {
    "<subPartId>": {
      "isCorrect": true or false,
      "feedbackMessage": "Short 1-sentence verdict using $...$ inline LaTeX",
      "mistakeDiagnosis": "Specific step diagnosis using $...$ inline math, or empty string if correct",
      "computedReferenceAnswer": "Exact simplified LaTeX final answer",
      "computedReferenceSteps": "Concise step-by-step LaTeX derivation"
    }
  }
}`;

  const res = await bridgeClient.runAgy({
    prompt,
    model,
    imageDataUrls: attachedImages,
  });

  const batchMap =
    res.ok && res.data && typeof res.data.results === 'object' && res.data.results
      ? res.data.results
      : null;

  const missing: ExerciseSubPart[] = [];
  for (const sp of remainingForAi) {
    const entry = batchMap?.[sp.id];
    if (entry && typeof entry.isCorrect === 'boolean') {
      results[sp.id] = {
        isCorrect: entry.isCorrect,
        feedbackMessage:
          entry.feedbackMessage ||
          (entry.isCorrect ? 'Correct!' : 'Not quite right — check your steps.'),
        mistakeDiagnosis: entry.mistakeDiagnosis || undefined,
        computedReferenceAnswer: entry.computedReferenceAnswer
          ? String(entry.computedReferenceAnswer)
          : undefined,
        computedReferenceSteps: entry.computedReferenceSteps
          ? String(entry.computedReferenceSteps)
          : undefined,
      };
    } else {
      missing.push(sp);
    }
  }

  // Fallback per-sub-part if batch JSON omitted any item
  for (const sp of missing) {
    results[sp.id] = await gradeExerciseSubPart({
      questionNumberLabel: question.numberLabel,
      questionPrompt: `${question.promptText}${sp.questionLatex ? ` — (${sp.partLabel}) ${sp.questionLatex}` : ''}`,
      questionImageDataUrl,
      additionalImageDataUrls: extraRefs,
      subPart: sp,
      model,
      forceDeepStepCheck: Boolean(sp.answerGraphDataUrl),
    });
  }

  return results;
}

/**
 * Grade multiple text-ready sub-parts from across different questions in a single agy call
 * (no images -> 1 fast turn, avoids spawning separate CLI processes per question).
 */
export async function gradeTextBatchAcrossQuestions(params: {
  items: Array<{ question: ExerciseQuestion; subPart: ExerciseSubPart }>;
  model: AgyModelOption;
}): Promise<Record<string, GradeResult>> {
  const { items, model } = params;
  const results: Record<string, GradeResult> = {};
  if (items.length === 0) return results;

  const blocks = items
    .map(({ question, subPart }) => {
      const label = subPart.partLabel
        ? `Q${question.numberLabel}(${subPart.partLabel})`
        : `Q${question.numberLabel}`;
      return [
        `Item id="${subPart.id}" (${label}):`,
        `  Problem Statement: ${question.promptText}`,
        `  Sub-question: ${subPart.questionLatex || question.promptText}`,
        subPart.referenceAnswerLatex.trim()
          ? `  Known Reference Answer: ${subPart.referenceAnswerLatex.trim()}`
          : '',
        `  Student Scratchpad:\n"""\n${subPart.scratchpadLatex.trim() || '(None written)'}\n"""`,
        `  Student Final Answer Box: ${subPart.finalAnswerLatex.trim() || '(Blank — check last line of scratchpad)'}`,
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');

  const prompt = `You are a rigorous, encouraging MIT Mathematics TA grading multiple textbook sub-problems together.

${blocks}

INSTRUCTIONS:
1. Check every listed Item id accurately (check both method steps and final answer).
2. If incorrect, DO NOT reveal the final answer in feedbackMessage or mistakeDiagnosis; point out the mistake or give a concise hint.
3. Return ONLY valid JSON with a top-level "results" object keyed by exact Item "id":
{
  "results": {
    "<subPartId>": {
      "isCorrect": true or false,
      "feedbackMessage": "Short 1-sentence verdict using $...$ inline LaTeX",
      "mistakeDiagnosis": "Specific step diagnosis using $...$ inline math, or empty string if correct",
      "computedReferenceAnswer": "Exact simplified LaTeX final answer",
      "computedReferenceSteps": "Concise step-by-step LaTeX derivation"
    }
  }
}`;

  const res = await bridgeClient.runAgy({
    prompt,
    model,
    imageDataUrls: [],
  });

  const batchMap =
    res.ok && res.data && typeof res.data.results === 'object' && res.data.results
      ? res.data.results
      : null;

  for (const { question, subPart } of items) {
    const entry = batchMap?.[subPart.id];
    if (entry && typeof entry.isCorrect === 'boolean') {
      results[subPart.id] = {
        isCorrect: entry.isCorrect,
        feedbackMessage:
          entry.feedbackMessage ||
          (entry.isCorrect ? 'Correct!' : 'Not quite right — check your steps.'),
        mistakeDiagnosis: entry.mistakeDiagnosis || undefined,
        computedReferenceAnswer: entry.computedReferenceAnswer
          ? String(entry.computedReferenceAnswer)
          : undefined,
        computedReferenceSteps: entry.computedReferenceSteps
          ? String(entry.computedReferenceSteps)
          : undefined,
      };
    } else if (subPart.referenceAnswerLatex.trim()) {
      const ok = checkFastLocalEquivalence(
        subPart.finalAnswerLatex,
        subPart.referenceAnswerLatex
      );
      results[subPart.id] = {
        isCorrect: ok,
        feedbackMessage: ok
          ? 'Correct!'
          : 'Not quite right yet. Check your steps and try again.',
        mistakeDiagnosis: !ok
          ? `Double-check Q${question.numberLabel}${subPart.partLabel ? `(${subPart.partLabel})` : ''}.`
          : undefined,
      };
    } else {
      results[subPart.id] = {
        isCorrect: false,
        feedbackMessage: res.error || 'Could not verify automatically. Try checking individually.',
      };
    }
  }

  return results;
}

/**
 * Generate & memorize a step-by-step reference solution + hint for a specific sub-branch on demand
 * (used when the student clicks "Show Solution" or "Hint" and it hasn't been memorized yet).
 */
export async function generateSubPartSolutionWithAgy(params: {
  questionNumberLabel: string;
  questionPrompt: string;
  questionImageDataUrl?: string;
  additionalImageDataUrls?: string[];
  subPart: ExerciseSubPart;
  model: AgyModelOption;
}): Promise<{
  ok: boolean;
  referenceStepsLatex?: string;
  referenceAnswerLatex?: string;
  hintLatex?: string;
  error?: string;
}> {
  const {
    questionNumberLabel = '1',
    questionPrompt,
    questionImageDataUrl,
    additionalImageDataUrls,
    subPart,
    model,
  } = params;

  const extraRefs = (additionalImageDataUrls || []).filter(Boolean);
  const skipPrimaryImg = canSkipPrimaryImageForTextProblem({
    promptText: questionPrompt,
    questionLatex: subPart.questionLatex,
    referenceAnswerLatex: 'available',
    hasReferenceImages: extraRefs.length > 0,
  });
  const allQuestionImages = [
    ...(!skipPrimaryImg && questionImageDataUrl ? [questionImageDataUrl] : []),
    ...extraRefs,
  ];

  const subBranchDesc = subPart.partLabel
    ? `Question ${questionNumberLabel}, Sub-branch (${subPart.partLabel})`
    : `Question ${questionNumberLabel}`;

  const prompt = `You are an MIT Mathematics TA providing the clean reference solution and a 1-sentence hint for ${subBranchDesc}.
${
  allQuestionImages.length > 0
    ? `IMPORTANT: Read ${subBranchDesc} directly from the attached textbook question screenshot${
        allQuestionImages.length > 1 ? ' and reference figure(s)/graph(s)' : ''
      }!`
    : ''
}
Main Prompt: ${questionPrompt}
Sub-question Expression: ${subPart.questionLatex || `(Refer to attached screenshot for ${subBranchDesc})`}

Return ONLY valid JSON (double-escape all LaTeX backslashes like \\\\frac, \\\\begin, \\\\text) matching this exact structure (no extra commentary):
{
  "referenceStepsLatex": "Step-by-step derivation (use \\\\begin{aligned} ... \\\\end{aligned} for pure equations, or clear text with inline $...$ math)",
  "referenceAnswerLatex": "Simplified final LaTeX answer (without outer $ signs)",
  "hintLatex": "1-sentence conceptual hint (use $...$ for inline math)"
}`;

  const res = await bridgeClient.runAgy({
    prompt,
    model,
    imageDataUrls: allQuestionImages,
  });

  if (res.ok && res.data) {
    return {
      ok: true,
      referenceStepsLatex: String(res.data.referenceStepsLatex || ''),
      referenceAnswerLatex: String(res.data.referenceAnswerLatex || ''),
      hintLatex: String(res.data.hintLatex || ''),
    };
  }

  return {
    ok: false,
    error: res.error || 'Could not generate reference solution.',
  };
}

/**
 * 1-Question Initialization via agy (Gemini 4 Hydrogen).
 * Detects sub-branches (e.g. a, b, c) for this 1 question AND memorizes concise reference solutions & hints.
 */
export async function initializeSingleQuestionWithAgy(params: {
  bookTitle: string;
  sectionTitle: string;
  questionNumberLabel: string;
  imageDataUrl: string;
  additionalImageDataUrls?: string[];
  model: AgyModelOption;
  pageNumber?: number;
  onProgress?: (percent: number, logMessage: string) => void;
}): Promise<{
  ok: boolean;
  question?: ExerciseQuestion;
  error?: string;
}> {
  const {
    questionNumberLabel,
    imageDataUrl,
    additionalImageDataUrls,
    model,
    pageNumber = 1,
    onProgress,
  } = params;

  const extraRefs = (additionalImageDataUrls || []).filter(Boolean);
  const allImages = [imageDataUrl, ...extraRefs];

  onProgress?.(
    30,
    `Detecting sub-branches (e.g. a, b, c) & memorizing reference solution for Question #${questionNumberLabel} with ${model}...`
  );

  const prompt = `Look at the attached cropped image${
    allImages.length > 1
      ? 's of Question ' +
        questionNumberLabel +
        ' from a textbook (image #1 is the question; additional images are reference figures/graphs/tables)'
      : ' of Question ' + questionNumberLabel + ' from a textbook'
  }.
1. Identify if this question has sub-branches like (a), (b), (c)... or if it is a single standalone question (use "partLabel": "" if single).
2. For "questionLatex": if the sub-question is a pure math expression, write its LaTeX; if it contains English words/sentences, wrap ONLY the math symbols in $...$ and keep English words outside $...$ so the sentence wraps naturally on screen!
3. For each sub-branch, also include a concise step-by-step reference derivation ("referenceStepsLatex"), the final answer ("referenceAnswerLatex"), and a 1-sentence hint ("hintLatex").

Return ONLY valid JSON with this exact structure (no markdown commentary):
{
  "numberLabel": "${questionNumberLabel}",
  "promptText": "Main instruction from the image (wrap any inline math in $...$)",
  "subParts": [
    {
      "partLabel": "a",
      "questionLatex": "Sub-problem (a) text/expression (use $...$ around math if mixed with words)",
      "referenceStepsLatex": "Concise step-by-step derivation",
      "referenceAnswerLatex": "Simplified final LaTeX answer",
      "hintLatex": "1-sentence hint"
    }
  ]
}`;

  const res = await bridgeClient.runAgy({
    prompt,
    model,
    imageDataUrls: allImages,
  });

  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: res.error || 'Failed to detect sub-branches with AI.',
    };
  }

  const rawQ = Array.isArray(res.data.questions) ? res.data.questions[0] : res.data;
  if (!rawQ) {
    return {
      ok: false,
      error: 'AI response did not contain a valid question structure.',
    };
  }

  const qId = `q-${Date.now()}`;
  const subParts: ExerciseSubPart[] =
    Array.isArray(rawQ.subParts) && rawQ.subParts.length > 0
      ? rawQ.subParts.map((sp: any, spIdx: number) => ({
          id: `${qId}-sp-${spIdx}`,
          partLabel: sp.partLabel ? String(sp.partLabel).replace(/[()]/g, '') : '',
          questionLatex: String(sp.questionLatex || ''),
          scratchpadLatex: '',
          finalAnswerLatex: '',
          referenceStepsLatex: String(sp.referenceStepsLatex || ''),
          referenceAnswerLatex: String(sp.referenceAnswerLatex || ''),
          hintLatex: sp.hintLatex ? String(sp.hintLatex) : undefined,
          status: 'unstarted',
        }))
      : [
          {
            id: `${qId}-sp-0`,
            partLabel: '',
            questionLatex: String(rawQ.questionLatex || ''),
            scratchpadLatex: '',
            finalAnswerLatex: '',
            referenceStepsLatex: String(rawQ.referenceStepsLatex || ''),
            referenceAnswerLatex: String(rawQ.referenceAnswerLatex || ''),
            hintLatex: rawQ.hintLatex ? String(rawQ.hintLatex) : undefined,
            status: 'unstarted',
          },
        ];

  const question: ExerciseQuestion = {
    id: qId,
    numberLabel: String(rawQ.numberLabel || questionNumberLabel || '1'),
    promptText: String(rawQ.promptText || `Question ${questionNumberLabel}`),
    snipImageDataUrl: imageDataUrl,
    ...(extraRefs.length > 0 ? { referenceImages: extraRefs } : {}),
    sourcePageNumber: pageNumber,
    subParts,
  };

  onProgress?.(
    100,
    `Question #${question.numberLabel} created with ${subParts.length} sub-branch(es)!`
  );

  return {
    ok: true,
    question,
  };
}

/**
 * Extract exercises & sub-parts from 1 or more textbook page images or pasted screenshots via agy
 */
export async function extractExercisesFromImagesWithAgy(params: {
  bookTitle: string;
  sectionTitle: string;
  imageDataUrls: string[];
  model: AgyModelOption;
  startingPageNumber?: number;
  onProgress?: (percent: number, logMessage: string) => void;
}): Promise<{
  ok: boolean;
  summaryMessage: string;
  questions: ExerciseQuestion[];
  error?: string;
}> {
  const {
    bookTitle,
    sectionTitle,
    imageDataUrls,
    model,
    startingPageNumber = 1,
    onProgress,
  } = params;

  const allQuestions: ExerciseQuestion[] = [];
  const totalImages = imageDataUrls.length;

  for (let imgIdx = 0; imgIdx < totalImages; imgIdx++) {
    const pageNum = startingPageNumber + imgIdx;
    const basePct = 20 + Math.round((imgIdx / Math.max(1, totalImages)) * 70);
    onProgress?.(
      basePct,
      `Sending page ${pageNum} (${imgIdx + 1}/${totalImages}) to Antigravity (${model})...`
    );

    const prompt = `You are initializing an interactive college mathematics problem set from a textbook page image.
Book: "${bookTitle}"
Section: "${sectionTitle}"
Page: ${pageNum}

Carefully read the attached image and extract every exercise question and its sub-parts (e.g., (a), (b), (c)...).
For every sub-part, also solve it and provide the clean LaTeX reference derivation, reference final answer, and a 1-sentence hint.

Return ONLY valid JSON with this exact structure (no markdown commentary outside the JSON):
{
  "summaryMessage": "e.g., Found 5 questions (18 total sub-problems)",
  "questions": [
    {
      "numberLabel": "1",
      "promptText": "Evaluate each expression without using a calculator.",
      "subParts": [
        {
          "partLabel": "a",
          "questionLatex": "(-3)^4",
          "referenceStepsLatex": "(-3)^4 = (-3)(-3)(-3)(-3) = 81",
          "referenceAnswerLatex": "81",
          "hintLatex": "Raise -3 to the 4th power."
        }
      ]
    }
  ]
}`;

    const res = await bridgeClient.runAgy({
      prompt,
      model,
      imageDataUrls: [imageDataUrls[imgIdx]],
    });

    if (!res.ok || !res.data || !Array.isArray(res.data.questions)) {
      onProgress?.(
        basePct + Math.round(70 / Math.max(1, totalImages)),
        `Warning on page ${pageNum}: ${res.error || 'No structured exercises detected on this page.'}`
      );
      continue;
    }

    const mapped: ExerciseQuestion[] = res.data.questions.map((q: any, qIdx: number) => {
      const qId = `q-${Date.now()}-${imgIdx}-${qIdx}`;
      const subParts: ExerciseSubPart[] =
        Array.isArray(q.subParts) && q.subParts.length > 0
          ? q.subParts.map((sp: any, spIdx: number) => ({
              id: `${qId}-sp-${spIdx}`,
              partLabel: sp.partLabel ? String(sp.partLabel).replace(/[()]/g, '') : '',
              questionLatex: String(sp.questionLatex || ''),
              scratchpadLatex: '',
              finalAnswerLatex: '',
              referenceStepsLatex: String(sp.referenceStepsLatex || ''),
              referenceAnswerLatex: String(sp.referenceAnswerLatex || ''),
              hintLatex: sp.hintLatex ? String(sp.hintLatex) : undefined,
              status: 'unstarted',
            }))
          : [
              {
                id: `${qId}-sp-0`,
                partLabel: '',
                questionLatex: String(q.questionLatex || q.promptText || ''),
                scratchpadLatex: '',
                finalAnswerLatex: '',
                referenceStepsLatex: String(q.referenceStepsLatex || ''),
                referenceAnswerLatex: String(q.referenceAnswerLatex || ''),
                hintLatex: q.hintLatex ? String(q.hintLatex) : undefined,
                status: 'unstarted',
              },
            ];

      return {
        id: qId,
        numberLabel: String(q.numberLabel || allQuestions.length + qIdx + 1),
        promptText: String(q.promptText || `Question ${qIdx + 1}`),
        snipImageDataUrl: totalImages === 1 ? imageDataUrls[0] : undefined,
        sourcePageNumber: pageNum,
        subParts,
      };
    });

    allQuestions.push(...mapped);
    const subCount = mapped.reduce((a, q) => a + q.subParts.length, 0);
    onProgress?.(
      20 + Math.round(((imgIdx + 1) / Math.max(1, totalImages)) * 70),
      `Page ${pageNum} complete: extracted ${mapped.length} question(s) (${subCount} sub-parts) and memorized reference solutions.`
    );
  }

  if (allQuestions.length === 0) {
    return {
      ok: false,
      summaryMessage: '',
      questions: [],
      error: 'Could not extract exercises from the selected page(s).',
    };
  }

  const totalSub = allQuestions.reduce((acc, q) => acc + q.subParts.length, 0);
  onProgress?.(100, `Initialization complete! Ready to solve ${allQuestions.length} questions (${totalSub} sub-problems).`);
  return {
    ok: true,
    summaryMessage: `Initialized ${allQuestions.length} questions (${totalSub} total sub-problems) for ${sectionTitle}.`,
    questions: allQuestions,
  };
}
