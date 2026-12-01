import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode,
  FileText,
  FolderOpen,
  Printer,
  Save,
  X,
} from 'lucide-react';
import {
  CourseTopic,
  ExerciseSection,
  ShowcasePaper,
  SubjectTab,
  TextbookItem,
  WorkbenchSettings,
} from '../types/workbench';
import { compileAcademicPaperSources } from '../services/paperCompiler';
import { MathDisplay, unwrapFinalAnswerLatex } from './MathDisplay';
import { bridgeClient } from '../services/bridgeClient';

interface PaperPreviewModalProps {
  section: ExerciseSection;
  book?: TextbookItem;
  subjects: SubjectTab[];
  courses: CourseTopic[];
  settings: WorkbenchSettings;
  existingPaper?: ShowcasePaper;
  onClose: () => void;
  onSavePaperRecord: (
    paper: ShowcasePaper,
    updatedSubjectId: string,
    updatedCourseId: string
  ) => void;
  showToast: (msg: string) => void;
}

export const PaperPreviewModal: React.FC<PaperPreviewModalProps> = ({
  section,
  book,
  subjects,
  courses,
  settings,
  existingPaper,
  onClose,
  onSavePaperRecord,
  showToast,
}) => {
  const [selectedSubjectId, setSelectedSubjectId] = useState(
    existingPaper?.subjectId || section.subjectId || subjects[0]?.id || 'subj-math'
  );
  const availableCourses = useMemo(
    () => courses.filter((c) => c.subjectId === selectedSubjectId),
    [courses, selectedSubjectId]
  );
  const [selectedCourseId, setSelectedCourseId] = useState(
    existingPaper?.courseId ||
      section.courseId ||
      availableCourses[0]?.id ||
      courses[0]?.id ||
      'course-calculus'
  );

  const activeSubject = subjects.find((s) => s.id === selectedSubjectId) || subjects[0];
  const activeCourse =
    courses.find((c) => c.id === selectedCourseId) || availableCourses[0] || courses[0];

  const defaultTitle =
    existingPaper?.title ||
    `Solutions to ${section.title.replace(/^[A-Z0-9.]+:\s*/i, '')}`;
  const [customTitle, setCustomTitle] = useState(defaultTitle);
  const [viewTab, setViewTab] = useState<'paper' | 'latex' | 'markdown'>('paper');
  const [includeUnansweredWithRef, setIncludeUnansweredWithRef] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [savedPathInfo, setSavedPathInfo] = useState<string | null>(
    existingPaper?.savedDirectory || null
  );
  const [copiedTab, setCopiedTab] = useState(false);

  const compiled = useMemo(() => {
    return compileAcademicPaperSources({
      section,
      book,
      subject: activeSubject,
      course: activeCourse,
      settings,
      customPaperTitle: customTitle,
      includeUnansweredWithRef,
    });
  }, [section, book, activeSubject, activeCourse, settings, customTitle, includeUnansweredWithRef]);

  const handleSaveToDiskAndShowcase = async () => {
    setIsSaving(true);
    try {
      const res = await bridgeClient.savePaper({
        outputRootDir: settings.outputRootDir,
        subjectName: activeSubject?.folderName || activeSubject?.name || 'Mathematics',
        courseName: activeCourse?.folderName || activeCourse?.name || 'Calculus',
        paperTitle: customTitle,
        latexSource: compiled.latexSource,
        markdownSource: compiled.markdownSource,
        htmlSource: compiled.htmlSource,
      });

      if (res.canceled) {
        return;
      }
      if (!res.ok) {
        showToast(res.error || 'Failed to save PDF');
        return;
      }

      const finalPaper: ShowcasePaper = {
        ...compiled.paperMeta,
        id: existingPaper?.id || compiled.paperMeta.id,
        title: customTitle,
        subjectId: selectedSubjectId,
        courseId: selectedCourseId,
        savedDirectory: res.directory || `${settings.outputRootDir}/ShowcasePaper`,
        texPath: undefined,
        mdPath: undefined,
        htmlPath: undefined,
        pdfPath: res.pdfPath,
      };

      setSavedPathInfo(finalPaper.pdfPath || finalPaper.savedDirectory || null);
      onSavePaperRecord(finalPaper, selectedSubjectId, selectedCourseId);
      showToast(`Saved PDF to ${finalPaper.pdfPath || finalPaper.savedDirectory}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handlePrintOrDownloadHtml = () => {
    const printWin = window.open('', '_blank', 'width=920,height=1050');
    if (printWin) {
      printWin.document.write(compiled.htmlSource);
      printWin.document.close();
      setTimeout(() => {
        printWin.focus();
        printWin.print();
      }, 500);
    } else {
      const blob = new Blob([compiled.htmlSource], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${customTitle}.html`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const handleDownloadSource = (ext: 'tex' | 'md') => {
    const content = ext === 'tex' ? compiled.latexSource : compiled.markdownSource;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${customTitle}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Downloaded ${customTitle}.${ext}`);
  };

  const nowDate = new Date(existingPaper?.updatedAt || Date.now());
  const dateStr = nowDate.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const termStr = `${nowDate.getMonth() >= 7 ? 'Fall' : 'Spring'} ${nowDate.getFullYear()}`;
  const courseCode = activeCourse?.courseCode || '18.01';
  const courseName = activeCourse?.name || 'Calculus';

  return (
    <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-md flex items-center justify-center p-4 md:p-6">
      <div className="w-full max-w-6xl h-[92vh] bg-[#F5F5F7] rounded-3xl border border-black/[0.08] shadow-2xl flex flex-col overflow-hidden text-[#1D1D1F]">
        {/* Top Control Bar */}
        <div className="px-6 py-3.5 bg-white/85 backdrop-blur-xl border-b border-black/[0.06] flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-[#1D1D1F] text-white flex items-center justify-center font-serif font-semibold text-sm">
              P
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#1D1D1F]">Paper Studio</h2>
              <p className="text-[11px] text-[#86868B]">
                {activeSubject?.name} / {courseName}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-full bg-[#E8E8ED] p-1">
              <button
                type="button"
                onClick={() => setViewTab('paper')}
                className={`px-3 py-1 rounded-full text-xs font-medium transition ${
                  viewTab === 'paper'
                    ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                    : 'text-[#86868B] hover:text-[#1D1D1F]'
                }`}
              >
                Paper
              </button>
              <button
                type="button"
                onClick={() => setViewTab('latex')}
                className={`px-3 py-1 rounded-full text-xs font-medium transition flex items-center gap-1 ${
                  viewTab === 'latex'
                    ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                    : 'text-[#86868B] hover:text-[#1D1D1F]'
                }`}
              >
                <FileCode className="w-3.5 h-3.5" />
                LaTeX
              </button>
              <button
                type="button"
                onClick={() => setViewTab('markdown')}
                className={`px-3 py-1 rounded-full text-xs font-medium transition flex items-center gap-1 ${
                  viewTab === 'markdown'
                    ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                    : 'text-[#86868B] hover:text-[#1D1D1F]'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                Markdown
              </button>
            </div>

            <button
              type="button"
              onClick={handlePrintOrDownloadHtml}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F] text-xs font-medium transition"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Export PDF</span>
            </button>

            <button
              type="button"
              onClick={handleSaveToDiskAndShowcase}
              disabled={isSaving}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white text-xs font-semibold transition disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Saving...' : 'Save Paper'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full hover:bg-black/[0.05] text-[#86868B] hover:text-[#1D1D1F] transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Customization & Filing Strip */}
        <div className="px-6 py-2.5 bg-white border-b border-black/[0.06] flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-[#86868B]">Title</span>
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                className="px-3 py-1 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-[#1D1D1F] font-medium w-64 focus:outline-none focus:border-black/25"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[#86868B]">Subject</span>
              <select
                value={selectedSubjectId}
                onChange={(e) => {
                  const nextSubj = e.target.value;
                  setSelectedSubjectId(nextSubj);
                  const firstCourse = courses.find((c) => c.subjectId === nextSubj);
                  if (firstCourse) setSelectedCourseId(firstCourse.id);
                }}
                className="px-2.5 py-1 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-[#1D1D1F]"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[#86868B]">Course</span>
              <select
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                className="px-2.5 py-1 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-[#1D1D1F]"
              >
                {availableCourses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-1.5 cursor-pointer select-none text-[#86868B] ml-2">
              <input
                type="checkbox"
                checked={includeUnansweredWithRef}
                onChange={(e) => setIncludeUnansweredWithRef(e.target.checked)}
                className="rounded accent-[#1D1D1F]"
              />
              <span>Include reference solutions</span>
            </label>
          </div>

          {savedPathInfo && (
            <div className="flex items-center gap-2 text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
              <FolderOpen className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono truncate max-w-xs" title={savedPathInfo}>
                {savedPathInfo}
              </span>
              <button
                type="button"
                onClick={() => bridgeClient.openInOS(savedPathInfo)}
                className="underline font-semibold hover:text-emerald-900"
              >
                Open
              </button>
            </div>
          )}
        </div>

        {/* Main Content Viewport */}
        <div className="flex-1 overflow-y-auto p-6 md:p-10 flex justify-center bg-[#F5F5F7]">
          {viewTab === 'paper' ? (
            /* Crisp White Solution Sheet */
            <div
              style={{
                fontFamily: "'KaTeX_Main', 'Newsreader', 'Times New Roman', Georgia, serif",
              }}
              className="w-full max-w-[816px] bg-white text-[#111111] shadow-[0_10px_40px_rgba(0,0,0,0.06)] border border-black/[0.08] px-12 py-12 md:px-16 md:py-14 h-fit leading-[1.58]"
            >
              {/* Black & White Running Header + Thin Rule */}
              <div className="flex items-end justify-between text-[#111111] font-bold text-[14px] leading-[1.35] pb-2 border-b-[1.25px] border-[#111111] mb-7">
                <div>
                  <div>
                    {courseCode} {courseName}
                  </div>
                  <div>{section.sectionCode}</div>
                  <div>{dateStr}</div>
                </div>
                <div className="text-right">
                  <div>{settings.authorName}</div>
                  <div>{termStr}</div>
                  <div className="font-medium text-[12px]">
                    {activeSubject?.name} &bull; {compiled.paperMeta.correctSubParts}/
                    {compiled.paperMeta.totalSubParts}
                  </div>
                </div>
              </div>

              {/* Centered Black Title */}
              <h1 className="text-center text-[#111111] font-bold text-[24px] tracking-tight mb-7 pb-3 border-b border-black/15">
                {customTitle}
              </h1>

              {/* Problems & Solutions Body */}
              <div className="space-y-5 text-[15px]">
                {section.questions.map((q) => {
                  const rawPrompt = (q.promptText || '').trim();
                  const cleanPrompt =
                    rawPrompt && !/^(Question|Problem)\s*\d+$/i.test(rawPrompt)
                      ? rawPrompt
                      : '';

                  return (
                    <div key={q.id} className="space-y-3">
                      {/* Problem Header */}
                      <div className="flex items-baseline gap-2">
                        <span className="font-bold shrink-0">Problem {q.numberLabel}</span>
                        {cleanPrompt && (
                          <div className="flex-1 min-w-0">
                            <MathDisplay latex={cleanPrompt} mixedTextMode={true} />
                          </div>
                        )}
                      </div>

                      {/* Sub-parts & Solution Labels */}
                      <div className="space-y-4">
                        {q.subParts.map((sp) => {
                          const userScratch = sp.scratchpadLatex.trim();
                          const userFinal = sp.finalAnswerLatex.trim();
                          const scratchToRender =
                            userScratch ||
                            (includeUnansweredWithRef ? sp.referenceStepsLatex.trim() : '');
                          const finalToRender =
                            userFinal ||
                            (includeUnansweredWithRef ? sp.referenceAnswerLatex.trim() : '');
                          const cleanFinal = unwrapFinalAnswerLatex(finalToRender);
                          const solTarget = sp.partLabel
                            ? `(${sp.partLabel})`
                            : `Problem ${q.numberLabel}`;
                          const trimmedSpQuestion = sp.questionLatex.trim();
                          const showSpQuestion =
                            Boolean(trimmedSpQuestion) &&
                            !(
                              q.subParts.length === 1 &&
                              !sp.partLabel &&
                              Boolean(cleanPrompt) &&
                              trimmedSpQuestion.toLowerCase() === cleanPrompt.toLowerCase()
                            );

                          return (
                            <div key={sp.id} className="space-y-2">
                              {/* Sub-part question statement if present */}
                              {(sp.partLabel || showSpQuestion) && (
                                <div className="flex items-baseline gap-2">
                                  {sp.partLabel && (
                                    <span className="font-bold shrink-0">({sp.partLabel})</span>
                                  )}
                                  {showSpQuestion && (
                                    <div className="flex-1 min-w-0">
                                      <MathDisplay
                                        latex={trimmedSpQuestion}
                                        mixedTextMode={true}
                                      />
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Monochrome Solution Label + Typeset Derivation */}
                              <div className="space-y-1.5">
                                <div className="text-[#111111] font-bold">
                                  Solution to {solTarget}
                                </div>
                                {scratchToRender ? (
                                  <MathDisplay
                                    latex={scratchToRender}
                                    block={true}
                                    mixedTextMode={true}
                                    className="text-[15px] text-[#111111]"
                                  />
                                ) : (
                                  !sp.answerGraphDataUrl && (
                                    <span className="italic text-[#6B7280]">
                                      (Derivation pending)
                                    </span>
                                  )
                                )}
                              </div>

                              {/* Optional Coordinate Graph Sketch */}
                              {sp.answerGraphDataUrl && (
                                <div className="my-3 text-center">
                                  <img
                                    src={sp.answerGraphDataUrl}
                                    alt="Coordinate Graph Sketch"
                                    className="max-w-sm mx-auto border border-[#D1D5DB] bg-white"
                                  />
                                  <div className="text-[12px] italic text-[#444444] mt-1">
                                    Figure {q.numberLabel}
                                    {sp.partLabel ? `(${sp.partLabel})` : ''}
                                  </div>
                                </div>
                              )}

                              {/* Black-Framed White Box Final Answer */}
                              {cleanFinal && (
                                <div className="flex justify-center py-2">
                                  <div
                                    style={{
                                      backgroundColor: '#FFFFFF',
                                      border: '1.5px solid #111111',
                                    }}
                                    className="inline-block w-fit max-w-full px-5 py-2.5 rounded-[2px] text-[#111111] text-center break-words leading-relaxed"
                                  >
                                    <MathDisplay latex={cleanFinal} mixedTextMode={true} />
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Centered Page Number Footer */}
              <div className="text-center mt-10 text-[13px] text-[#222222]">1</div>
            </div>
          ) : (
            <div className="w-full max-w-4xl bg-white rounded-2xl border border-black/[0.08] shadow-[0_2px_10px_rgba(0,0,0,0.02)] overflow-hidden flex flex-col h-fit">
              <div className="px-5 py-3 bg-[#F5F5F7] border-b border-black/[0.06] flex items-center justify-between">
                <span className="font-mono text-xs font-medium text-[#1D1D1F]">
                  {customTitle}.{viewTab === 'latex' ? 'tex' : 'md'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(
                        viewTab === 'latex' ? compiled.latexSource : compiled.markdownSource
                      );
                      setCopiedTab(true);
                      setTimeout(() => setCopiedTab(false), 1800);
                    }}
                    className="flex items-center gap-1 px-3 py-1 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-xs text-[#1D1D1F] font-medium"
                  >
                    {copiedTab ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedTab ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadSource(viewTab === 'latex' ? 'tex' : 'md')}
                    className="flex items-center gap-1 px-3.5 py-1 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .{viewTab === 'latex' ? 'tex' : 'md'}</span>
                  </button>
                </div>
              </div>
              <pre className="p-6 text-xs font-mono text-[#1D1D1F] overflow-x-auto leading-relaxed whitespace-pre-wrap">
                {viewTab === 'latex' ? compiled.latexSource : compiled.markdownSource}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
