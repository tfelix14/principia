import React, { useState } from 'react';
import {
  BookOpen,
  FolderOpen,
  Layers,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AgyModelOption,
  AgyUsageData,
  CourseTopic,
  SubjectTab,
  WorkbenchSettings,
} from '../types/workbench';
import { bridgeClient } from '../services/bridgeClient';
import { AgyQuotaPanel } from './AgyQuotaModal';

interface OrganizationModalProps {
  subjects: SubjectTab[];
  courses: CourseTopic[];
  settings: WorkbenchSettings;
  agyUsage?: AgyUsageData | null;
  agyUsageLoading?: boolean;
  onRefreshAgyUsage?: () => void;
  onUpdateSubjects: (subjects: SubjectTab[]) => void;
  onUpdateCourses: (courses: CourseTopic[]) => void;
  onUpdateSettings: (settings: WorkbenchSettings) => void;
  onRescanBooks: () => void;
  onClose: () => void;
  showToast: (msg: string) => void;
}

export const OrganizationModal: React.FC<OrganizationModalProps> = ({
  subjects,
  courses,
  settings,
  agyUsage = null,
  agyUsageLoading = false,
  onRefreshAgyUsage,
  onUpdateSubjects,
  onUpdateCourses,
  onUpdateSettings,
  onRescanBooks,
  onClose,
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState<'hierarchy' | 'paths' | 'ai'>('hierarchy');
  const [newSubjName, setNewSubjName] = useState('');
  const [newSubjCode, setNewSubjCode] = useState('');
  const [newCourseSubjectId, setNewCourseSubjectId] = useState(subjects[0]?.id || 'subj-math');
  const [newCourseName, setNewCourseName] = useState('');
  const [newCourseCode, setNewCourseCode] = useState('');
  const [newBookDir, setNewBookDir] = useState('');

  const handleAddSubject = () => {
    const trimmed = newSubjName.trim();
    if (!trimmed) return;
    const next: SubjectTab = {
      id: `subj-${Date.now()}`,
      name: trimmed,
      code: newSubjCode.trim() || trimmed.slice(0, 4).toUpperCase(),
      folderName: trimmed.replace(/[<>:"/\\|?*]/g, '-'),
    };
    onUpdateSubjects([...subjects, next]);
    setNewSubjName('');
    setNewSubjCode('');
    showToast(`Added subject "${trimmed}"`);
  };

  const handleDeleteSubject = (id: string) => {
    if (subjects.length <= 1) {
      showToast('At least one subject is required.');
      return;
    }
    const remaining = subjects.filter((s) => s.id !== id);
    const fallbackId = remaining[0].id;
    onUpdateSubjects(remaining);
    onUpdateCourses(
      courses.map((c) => (c.subjectId === id ? { ...c, subjectId: fallbackId } : c))
    );
    showToast('Removed subject');
  };

  const handleAddCourse = () => {
    const trimmed = newCourseName.trim();
    if (!trimmed) return;
    const next: CourseTopic = {
      id: `course-${Date.now()}`,
      subjectId: newCourseSubjectId || subjects[0]?.id,
      name: trimmed,
      courseCode: newCourseCode.trim() || undefined,
      folderName: trimmed.replace(/[<>:"/\\|?*]/g, '-'),
    };
    onUpdateCourses([...courses, next]);
    setNewCourseName('');
    setNewCourseCode('');
    showToast(`Added course "${trimmed}"`);
  };

  const handleDeleteCourse = (id: string) => {
    if (courses.length <= 1) {
      showToast('At least one course is required.');
      return;
    }
    onUpdateCourses(courses.filter((c) => c.id !== id));
    showToast('Removed course');
  };

  const handlePickOutputFolder = async () => {
    const picked = await bridgeClient.pickFolder(settings.outputRootDir);
    if (picked) {
      onUpdateSettings({ ...settings, outputRootDir: picked });
      showToast(`Output folder updated`);
    }
  };

  const handleAddBookDir = () => {
    const dir = newBookDir.trim();
    if (!dir || settings.bookSourceDirs.includes(dir)) return;
    onUpdateSettings({
      ...settings,
      bookSourceDirs: [...settings.bookSourceDirs, dir],
    });
    setNewBookDir('');
    showToast(`Added folder: ${dir}`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[86vh] bg-[#F5F5F7] rounded-3xl border border-black/[0.08] shadow-2xl flex flex-col overflow-hidden text-[#1D1D1F]">
        {/* Header */}
        <div className="px-6 py-4 bg-white/85 backdrop-blur-xl border-b border-black/[0.06] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Settings className="w-4 h-4 text-[#1D1D1F]" />
            <h2 className="text-sm font-semibold text-[#1D1D1F]">Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-black/[0.05] text-[#86868B] hover:text-[#1D1D1F] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-6 py-2.5 bg-white border-b border-black/[0.06] flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center p-1 rounded-full bg-[#E8E8ED]">
            <button
              type="button"
              onClick={() => setActiveTab('hierarchy')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition ${
                activeTab === 'hierarchy'
                  ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                  : 'text-[#86868B] hover:text-[#1D1D1F]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Subjects &amp; Courses</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('paths')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition ${
                activeTab === 'paths'
                  ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                  : 'text-[#86868B] hover:text-[#1D1D1F]'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Paths &amp; Author</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ai')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition ${
                activeTab === 'ai'
                  ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                  : 'text-[#86868B] hover:text-[#1D1D1F]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Model</span>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {activeTab === 'hierarchy' && (
            <>
              <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.02)] p-4 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#86868B]">
                  Subjects
                </h3>
                <div className="space-y-2">
                  {subjects.map((subj) => (
                    <div
                      key={subj.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#F5F5F7] border border-black/[0.05]"
                    >
                      <div className="flex items-center gap-2 flex-1">
                        <input
                          type="text"
                          value={subj.code || ''}
                          onChange={(e) =>
                            onUpdateSubjects(
                              subjects.map((s) =>
                                s.id === subj.id ? { ...s, code: e.target.value } : s
                              )
                            )
                          }
                          placeholder="CODE"
                          className="w-16 px-2 py-1 rounded-lg bg-white border border-black/[0.08] text-xs font-mono text-[#1D1D1F] text-center"
                        />
                        <input
                          type="text"
                          value={subj.name}
                          onChange={(e) =>
                            onUpdateSubjects(
                              subjects.map((s) =>
                                s.id === subj.id
                                  ? { ...s, name: e.target.value, folderName: e.target.value }
                                  : s
                              )
                            )
                          }
                          className="flex-1 px-2.5 py-1 rounded-lg bg-white border border-black/[0.08] text-xs text-[#1D1D1F]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteSubject(subj.id)}
                        className="p-1.5 rounded-lg text-[#86868B] hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newSubjCode}
                    onChange={(e) => setNewSubjCode(e.target.value)}
                    placeholder="Code"
                    className="w-24 px-2.5 py-1.5 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-xs font-mono text-[#1D1D1F]"
                  />
                  <input
                    type="text"
                    value={newSubjName}
                    onChange={(e) => setNewSubjName(e.target.value)}
                    placeholder="Subject name"
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-xs text-[#1D1D1F]"
                  />
                  <button
                    type="button"
                    onClick={handleAddSubject}
                    className="flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.02)] p-4 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#86868B]">
                  Courses
                </h3>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {courses.map((course) => (
                    <div
                      key={course.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#F5F5F7] border border-black/[0.05]"
                    >
                      <div className="flex items-center gap-2 flex-1">
                        <select
                          value={course.subjectId}
                          onChange={(e) =>
                            onUpdateCourses(
                              courses.map((c) =>
                                c.id === course.id ? { ...c, subjectId: e.target.value } : c
                              )
                            )
                          }
                          className="px-2 py-1 rounded-lg bg-white border border-black/[0.08] text-xs text-[#1D1D1F]"
                        >
                          {subjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={course.name}
                          onChange={(e) =>
                            onUpdateCourses(
                              courses.map((c) =>
                                c.id === course.id
                                  ? { ...c, name: e.target.value, folderName: e.target.value }
                                  : c
                              )
                            )
                          }
                          className="flex-1 px-2.5 py-1 rounded-lg bg-white border border-black/[0.08] text-xs text-[#1D1D1F]"
                        />
                        <input
                          type="text"
                          value={course.courseCode || ''}
                          onChange={(e) =>
                            onUpdateCourses(
                              courses.map((c) =>
                                c.id === course.id ? { ...c, courseCode: e.target.value } : c
                              )
                            )
                          }
                          placeholder="Code"
                          className="w-28 px-2 py-1 rounded-lg bg-white border border-black/[0.08] text-xs font-mono text-[#86868B]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteCourse(course.id)}
                        className="p-1.5 rounded-lg text-[#86868B] hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <select
                    value={newCourseSubjectId}
                    onChange={(e) => setNewCourseSubjectId(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-xs text-[#1D1D1F]"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={newCourseName}
                    onChange={(e) => setNewCourseName(e.target.value)}
                    placeholder="Course name"
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-xs text-[#1D1D1F]"
                  />
                  <input
                    type="text"
                    value={newCourseCode}
                    onChange={(e) => setNewCourseCode(e.target.value)}
                    placeholder="Code"
                    className="w-28 px-2.5 py-1.5 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-xs font-mono text-[#1D1D1F]"
                  />
                  <button
                    type="button"
                    onClick={handleAddCourse}
                    className="flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {activeTab === 'paths' && (
            <>
              <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.02)] p-4 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#86868B]">
                  Papers Output Directory
                </h3>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={settings.outputRootDir}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, outputRootDir: e.target.value })
                    }
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-xs font-mono text-[#1D1D1F]"
                  />
                  {bridgeClient.isElectron() && (
                    <button
                      type="button"
                      onClick={handlePickOutputFolder}
                      className="px-3 py-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-xs text-[#1D1D1F] font-medium"
                    >
                      Browse
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => bridgeClient.openInOS(settings.outputRootDir)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F] text-xs font-medium"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Open</span>
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.02)] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#86868B]">
                    Book Scan Directories
                  </h3>
                  <button
                    type="button"
                    onClick={onRescanBooks}
                    className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F] text-xs font-medium"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Rescan</span>
                  </button>
                </div>

                <div className="space-y-1.5">
                  {settings.bookSourceDirs.map((dir) => (
                    <div
                      key={dir}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#F5F5F7] border border-black/[0.05] text-xs font-mono text-[#1D1D1F]"
                    >
                      <span className="flex items-center gap-2">
                        <BookOpen className="w-3.5 h-3.5 text-[#86868B]" />
                        {dir}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            ...settings,
                            bookSourceDirs: settings.bookSourceDirs.filter((d) => d !== dir),
                          })
                        }
                        className="text-[#86868B] hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newBookDir}
                    onChange={(e) => setNewBookDir(e.target.value)}
                    placeholder="/home/felix/Book/..."
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-xs font-mono text-[#1D1D1F]"
                  />
                  <button
                    type="button"
                    onClick={handleAddBookDir}
                    className="px-3.5 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white text-xs font-semibold"
                  >
                    Add
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.02)] p-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[#86868B] mb-1">Author Name</label>
                  <input
                    type="text"
                    value={settings.authorName}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, authorName: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-[#1D1D1F]"
                  />
                </div>
                <div>
                  <label className="block text-[#86868B] mb-1">Institution Header</label>
                  <input
                    type="text"
                    value={settings.institutionHeader}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, institutionHeader: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-[#1D1D1F]"
                  />
                </div>
              </div>
            </>
          )}

          {activeTab === 'ai' && (
            <div className="space-y-4">
              {onRefreshAgyUsage && (
                <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.02)] p-4">
                  <AgyQuotaPanel
                    usage={agyUsage}
                    loading={agyUsageLoading}
                    activeModel={settings.agyModel}
                    onRefresh={onRefreshAgyUsage}
                    onSelectModel={(model) =>
                      onUpdateSettings({ ...settings, agyModel: model })
                    }
                  />
                </div>
              )}

              <div className="bg-white rounded-2xl border border-black/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.02)] p-4 space-y-2.5 text-xs">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#86868B] mb-2">
                  Antigravity Model
                </h3>
                {(
                  [
                    {
                      id: 'gemini-3.8-flash-medium',
                      label: 'Gemini 3.8 Flash (Medium) — Fastest & Lowest Quota',
                    },
                    {
                      id: 'gemini-3.8-flash-high',
                      label: 'Gemini 3.8 Flash (High)',
                    },
                    {
                      id: 'gemini-4-hydrogen-low',
                      label: 'Gemini 4 Hydrogen (Low)',
                    },
                    {
                      id: 'gemini-4-hydrogen-medium',
                      label: 'Gemini 4 Hydrogen (Medium) — Default',
                    },
                    {
                      id: 'gemini-4-hydrogen-high',
                      label: 'Gemini 4 Hydrogen (High)',
                    },
                    {
                      id: 'gemini-4-argon-medium',
                      label: 'Gemini 4 Argon (Medium)',
                    },
                  ] as Array<{ id: AgyModelOption; label: string }>
                ).map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition ${
                      settings.agyModel === opt.id
                        ? 'bg-[#F5F5F7] border-[#1D1D1F] text-[#1D1D1F] font-medium'
                        : 'bg-white border-black/[0.06] text-[#86868B] hover:border-black/15'
                    }`}
                  >
                    <input
                      type="radio"
                      name="agyModel"
                      checked={settings.agyModel === opt.id}
                      onChange={() => onUpdateSettings({ ...settings, agyModel: opt.id })}
                      className="accent-[#1D1D1F]"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
