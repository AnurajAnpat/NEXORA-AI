import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type { MemoryCategory, MemoryRecord } from '../shared/types';
import { formatTimestamp } from './StatusText';

interface MemoryViewProps {
  memories: MemoryRecord[];
  persistent: boolean;
  loading: boolean;
  onRefresh: (
    query?: string,
    category?: MemoryCategory | 'all',
    tag?: string,
  ) => Promise<void>;
  onCreateMemory: (payload: {
    title: string;
    content: string;
    category: MemoryCategory;
    tags: string[];
  }) => Promise<void>;
  onUpdateMemory: (
    id: string,
    payload: {
      title?: string;
      content?: string;
      category?: MemoryCategory;
      tags?: string[];
    },
  ) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  onUploadMemoryToIrys: (id: string) => Promise<void>;
}

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  task_context: 'Task Context',
  research_finding: 'Research Finding',
  analysis_insight: 'Analysis Insight',
  evaluation_note: 'Evaluation Note',
};

export const MemoryView: React.FC<MemoryViewProps> = ({
  memories,
  persistent,
  loading,
  onRefresh,
  onCreateMemory,
  onUpdateMemory,
  onDeleteMemory,
  onUploadMemoryToIrys,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<MemoryCategory | 'all'>(
    'all',
  );
  const [tagFilter, setTagFilter] = useState('');

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('task_context');
  const [tagsInput, setTagsInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] =
    useState<MemoryCategory>('task_context');
  const [editTags, setEditTags] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [irysFeedback, setIrysFeedback] = useState<string | null>(null);

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const m of memories) {
      for (const t of m.tags) set.add(t);
    }
    return Array.from(set).sort();
  }, [memories]);

  const handleFilterChange = async (
    nextQuery: string,
    nextCategory: MemoryCategory | 'all',
    nextTag: string,
  ) => {
    setSearchQuery(nextQuery);
    setCategoryFilter(nextCategory);
    setTagFilter(nextTag);
    await onRefresh(nextQuery, nextCategory, nextTag);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (title.trim().length < 3) {
      setFormError('Title must be at least 3 characters.');
      return;
    }
    if (content.trim().length < 8) {
      setFormError('Content must be at least 8 characters.');
      return;
    }

    const tags = tagsInput
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    setSubmitting(true);
    try {
      await onCreateMemory({
        title: title.trim(),
        content: content.trim(),
        category,
        tags,
      });
      setTitle('');
      setContent('');
      setTagsInput('');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to store memory record.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (mem: MemoryRecord) => {
    setEditingId(mem.id);
    setEditTitle(mem.title);
    setEditContent(mem.content);
    setEditCategory(mem.category);
    setEditTags(mem.tags.join(', '));
    setEditError(null);
  };

  const handleSaveEdit = async (id: string) => {
    setEditError(null);
    if (editTitle.trim().length < 3 || editContent.trim().length < 8) {
      setEditError('Title (>= 3 chars) and content (>= 8 chars) are required.');
      return;
    }
    setSavingEdit(true);
    try {
      await onUpdateMemory(id, {
        title: editTitle.trim(),
        content: editContent.trim(),
        category: editCategory,
        tags: editTags
          .split(',')
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
      });
      setEditingId(null);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Failed to update memory record.',
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleUploadIrys = async (id: string) => {
    setIrysFeedback(null);
    setUploadingId(id);
    try {
      await onUploadMemoryToIrys(id);
      setIrysFeedback(`Uploaded memory ${id} to Irys successfully.`);
    } catch (err) {
      setIrysFeedback(
        err instanceof Error ? err.message : 'Irys upload failed.',
      );
    } finally {
      setUploadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Persistence Status Banner */}
      {persistent ? (
        <div className="nexus-surface rounded-xl p-4 flex items-start gap-3 border-emerald-500/30">
          <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="text-xs text-zinc-300 space-y-1">
            <p className="font-medium text-emerald-300">
              Persistent Firestore Memory Engine Connected
            </p>
            <p className="text-zinc-400">
              Records are persisted in Firebase Firestore scoped to your
              verified account and scored by keyword, stem, and semantic bigram
              similarity when launching NEXUS tasks.
            </p>
          </div>
        </div>
      ) : (
        <div className="nexus-surface rounded-xl p-4 flex items-start gap-3 border-amber-500/35">
          <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs text-zinc-300 space-y-1">
            <p className="font-medium text-amber-300">
              Session In-Memory Storage Active (Non-Persistent)
            </p>
            <p className="text-zinc-400">
              Running in isolated Dev Preview memory or without Firestore credentials.
              Records are searchable for this session; sign in with Google for persistent Firestore storage.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Add Memory Form */}
        <form
          onSubmit={handleCreate}
          className="xl:col-span-4 nexus-surface rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-red-500" />
            <h2 className="font-display text-sm font-semibold text-white">
              Store Persistent Memory
            </h2>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="memory-title"
              className="block text-xs font-medium text-zinc-300"
            >
              Record Title
            </label>
            <input
              id="memory-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={140}
              placeholder="e.g., Irys Datachain Constraints"
              className="w-full rounded-lg bg-[#09090B] border border-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-red-500"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="memory-category"
              className="block text-xs font-medium text-zinc-300"
            >
              Category
            </label>
            <select
              id="memory-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as MemoryCategory)}
              className="w-full rounded-lg bg-[#09090B] border border-zinc-800 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
            >
              {Object.entries(CATEGORY_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="memory-content"
              className="block text-xs font-medium text-zinc-300"
            >
              Memory Content
            </label>
            <textarea
              id="memory-content"
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              maxLength={4000}
              placeholder="Facts, decisions, or context to retrieve for future NEXUS tasks..."
              className="w-full rounded-lg bg-[#09090B] border border-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-red-500"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="memory-tags"
              className="block text-xs font-medium text-zinc-300"
            >
              Tags (Comma-separated, max 8)
            </label>
            <input
              id="memory-tags"
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="architecture, constraints, irys"
              className="w-full rounded-lg bg-[#09090B] border border-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-red-500"
            />
          </div>

          {formError && (
            <p role="alert" className="text-xs text-red-400">
              {formError}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg transition-colors"
          >
            <Plus className="h-4 w-4" />
            <span>{submitting ? 'Saving...' : 'Add Memory Record'}</span>
          </button>
        </form>

        {/* Right: Search, Filter, Edit & Records List */}
        <section className="xl:col-span-8 nexus-surface rounded-xl overflow-hidden">
          <div className="p-5 border-b border-zinc-800 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) =>
                  handleFilterChange(e.target.value, categoryFilter, tagFilter)
                }
                placeholder="Search memory titles, content, or tags..."
                className="w-full rounded-lg bg-[#09090B] border border-zinc-800 pl-9 pr-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-red-500"
              />
            </div>

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) =>
                handleFilterChange(
                  searchQuery,
                  e.target.value as MemoryCategory | 'all',
                  tagFilter,
                )
              }
              className="rounded-lg bg-[#09090B] border border-zinc-800 px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-red-500"
            >
              <option value="all">All Categories</option>
              {Object.entries(CATEGORY_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by tag"
              value={tagFilter}
              onChange={(e) =>
                handleFilterChange(searchQuery, categoryFilter, e.target.value)
              }
              className="rounded-lg bg-[#09090B] border border-zinc-800 px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-red-500"
            >
              <option value="">All Tags</option>
              {availableTags.map((tag) => (
                <option key={tag} value={tag}>
                  #{tag}
                </option>
              ))}
            </select>
          </div>

          {irysFeedback && (
            <div className="px-5 py-2.5 border-b border-zinc-800 text-xs text-zinc-300 bg-zinc-900/50">
              {irysFeedback}
            </div>
          )}

          {loading ? (
            <div className="p-6 space-y-3">
              <div className="h-16 rounded-lg bg-zinc-900 animate-pulse" />
              <div className="h-16 rounded-lg bg-zinc-900 animate-pulse" />
            </div>
          ) : memories.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm text-zinc-300">No matching memory records.</p>
              <p className="text-xs text-zinc-500">
                Add a record on the left or adjust your search/category/tag filters.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/80">
              {memories.map((mem) => {
                const isEditing = editingId === mem.id;
                return (
                  <article key={mem.id} className="p-5 space-y-2.5">
                    {isEditing ? (
                      <div className="space-y-3 bg-[#09090B] border border-zinc-800 rounded-lg p-4">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-zinc-300">
                            Edit Memory ({mem.id})
                          </span>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="text-zinc-500 hover:text-white"
                            aria-label="Cancel editing"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          maxLength={140}
                          className="w-full rounded-lg bg-[#111114] border border-zinc-800 px-3 py-1.5 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
                        />
                        <select
                          value={editCategory}
                          onChange={(e) =>
                            setEditCategory(e.target.value as MemoryCategory)
                          }
                          className="w-full rounded-lg bg-[#111114] border border-zinc-800 px-3 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-red-500"
                        >
                          {Object.entries(CATEGORY_LABELS).map(([val, label]) => (
                            <option key={val} value={val}>
                              {label}
                            </option>
                          ))}
                        </select>
                        <textarea
                          rows={3}
                          value={editContent}
                          onChange={(e) => setEditContent(e.target.value)}
                          maxLength={4000}
                          className="w-full rounded-lg bg-[#111114] border border-zinc-800 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
                        />
                        <input
                          type="text"
                          value={editTags}
                          onChange={(e) => setEditTags(e.target.value)}
                          placeholder="Comma-separated tags"
                          className="w-full rounded-lg bg-[#111114] border border-zinc-800 px-3 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-red-500"
                        />
                        {editError && (
                          <p className="text-xs text-red-400">{editError}</p>
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() => handleSaveEdit(mem.id)}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md"
                          >
                            {savingEdit ? 'Saving...' : 'Save Changes'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-3 py-1.5 text-xs font-medium text-zinc-300 bg-zinc-900 hover:bg-zinc-800 rounded-md"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-4">
                          <div className="space-y-1 min-w-0">
                            <h3 className="text-sm font-semibold text-white">
                              {mem.title}
                            </h3>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 tabular-nums">
                              <span className="font-mono text-zinc-400">
                                {mem.id}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{CATEGORY_LABELS[mem.category]}</span>
                              <span aria-hidden="true">·</span>
                              <span>{formatTimestamp(mem.createdAt)}</span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  mem.persistenceMode === 'firestore_persistent'
                                    ? 'text-emerald-400'
                                    : 'text-amber-400'
                                }
                              >
                                {mem.persistenceMode === 'firestore_persistent'
                                  ? 'Firestore Persistent'
                                  : 'Session Memory'}
                              </span>
                              {mem.taskId && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono text-zinc-400">
                                    Task: {mem.taskId}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleUploadIrys(mem.id)}
                              disabled={uploadingId === mem.id}
                              title="Upload memory record to Irys"
                              aria-label={`Upload memory ${mem.title} to Irys`}
                              className="p-1.5 text-zinc-400 hover:text-white rounded-md transition-colors"
                            >
                              <UploadCloud className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => startEdit(mem)}
                              aria-label={`Edit memory ${mem.title}`}
                              className="p-1.5 text-zinc-400 hover:text-white rounded-md transition-colors"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteMemory(mem.id)}
                              aria-label={`Delete memory ${mem.title}`}
                              className="p-1.5 text-zinc-500 hover:text-red-400 rounded-md transition-colors"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        <p className="text-sm text-zinc-300 leading-relaxed">
                          {mem.content}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2 text-zinc-500">
                            {mem.tags.length > 0 && (
                              <span className="font-mono">
                                Tags: {mem.tags.join(' · ')}
                              </span>
                            )}
                            {mem.provenance && (
                              <span>
                                {mem.tags.length > 0 ? '· ' : ''}Provenance:{' '}
                                {mem.provenance}
                              </span>
                            )}
                          </div>

                          {mem.irysTxId && (
                            <a
                              href={`https://gateway.irys.xyz/${mem.irysTxId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-emerald-400 hover:underline font-mono"
                            >
                              <span>Irys Tx: {mem.irysTxId.slice(0, 14)}...</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
