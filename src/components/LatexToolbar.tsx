import React from 'react';

interface LatexToolbarProps {
  onInsertSnippet: (snippet: string, targetBox?: 'scratchpad' | 'final') => void;
}

const QUICK_BUTTONS = [
  { label: 'a/b', title: 'Fraction', snippet: '\\frac{}{}' },
  { label: 'xⁿ', title: 'Exponent', snippet: '^{}' },
  { label: '√x', title: 'Square Root', snippet: '\\sqrt{}' },
  { label: 'ⁿ√x', title: 'Nth Root', snippet: '\\sqrt[]{}' },
  {
    label: 'aligned',
    title: 'Aligned Steps',
    snippet: '\\begin{aligned}\n &= \\\\\n &= \n\\end{aligned}',
  },
  { label: '( )', title: 'Parentheses', snippet: '\\left(  \\right)' },
  { label: 'lim', title: 'Limit', snippet: '\\lim_{x \\to 0} ' },
  { label: 'd/dx', title: 'Derivative', snippet: '\\frac{d}{dx}\\left[  \\right]' },
  { label: '∫', title: 'Integral', snippet: '\\int_{a}^{b}  \\, dx' },
  { label: '±', title: 'Plus-Minus', snippet: '\\pm ' },
  { label: '∞', title: 'Infinity', snippet: '\\infty' },
  { label: '≤', title: 'Less or equal', snippet: '\\le ' },
  { label: '≥', title: 'Greater or equal', snippet: '\\ge ' },
  { label: '≠', title: 'Not equal', snippet: '\\neq ' },
  { label: '⟹', title: 'Implies', snippet: '\\implies ' },
  { label: '∪', title: 'Union', snippet: '\\cup ' },
];

export const LatexToolbar: React.FC<LatexToolbarProps> = ({ onInsertSnippet }) => {
  return (
    <div className="flex flex-wrap items-center gap-1 bg-[#F5F5F7] border border-black/[0.06] rounded-xl px-2.5 py-1.5">
      {QUICK_BUTTONS.map((btn) => (
        <button
          key={btn.label}
          type="button"
          title={btn.title}
          onClick={() => onInsertSnippet(btn.snippet)}
          className="px-2 py-1 rounded-lg bg-white hover:bg-[#1D1D1F] hover:text-white text-[#1D1D1F] border border-black/[0.08] text-xs font-mono transition"
        >
          {btn.label}
        </button>
      ))}
    </div>
  );
};
