import { useCallback, useState } from 'react';
import type { ServiceHistoryEntry, ServiceSegment } from '../types';

const MAX_HISTORY_ENTRIES = 40;

function cloneSegments(list: ServiceSegment[]): ServiceSegment[] {
  return list.map((seg) => ({
    ...seg,
    slides: seg.slides.map((sl) => ({ ...sl })),
  }));
}

function makeHistoryId(): string {
  return `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

interface UseUndoClipboardOptions {
  segments: ServiceSegment[];
  replaceSegments: (next: ServiceSegment[]) => Promise<void>;
  onNotify: (msg: string) => void;
}

export function useUndoClipboard({
  segments,
  replaceSegments,
  onNotify,
}: UseUndoClipboardOptions) {
  const [undoStack, setUndoStack] = useState<ServiceHistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<ServiceHistoryEntry[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [clipboard, setClipboard] = useState<ServiceSegment[]>([]);

  const recordMutation = useCallback(
    (label: string, before: ServiceSegment[], after: ServiceSegment[]) => {
      const entry: ServiceHistoryEntry = {
        id: makeHistoryId(),
        label,
        timestamp: Date.now(),
        segmentCountBefore: before.length,
        segmentCountAfter: after.length,
        before: cloneSegments(before),
        after: cloneSegments(after),
      };
      setUndoStack((prev) => [entry, ...prev].slice(0, MAX_HISTORY_ENTRIES));
      setRedoStack([]);
    },
    [],
  );

  const commitWithHistory = useCallback(
    async (label: string, next: ServiceSegment[]) => {
      const before = cloneSegments(segments);
      const normalized = next.map((seg, idx) => ({ ...seg, orderIndex: idx }));
      recordMutation(label, before, normalized);
      await replaceSegments(normalized);
    },
    [segments, replaceSegments, recordMutation],
  );

  const undo = useCallback(async () => {
    const [latest, ...rest] = undoStack;
    if (!latest) {
      onNotify('Nothing to undo');
      return;
    }
    setUndoStack(rest);
    setRedoStack((prev) => [latest, ...prev].slice(0, MAX_HISTORY_ENTRIES));
    await replaceSegments(cloneSegments(latest.before));
    onNotify(`Undid: ${latest.label}`);
  }, [undoStack, replaceSegments, onNotify]);

  const redo = useCallback(async () => {
    const [latest, ...rest] = redoStack;
    if (!latest) {
      onNotify('Nothing to redo');
      return;
    }
    setRedoStack(rest);
    setUndoStack((prev) => [latest, ...prev].slice(0, MAX_HISTORY_ENTRIES));
    await replaceSegments(cloneSegments(latest.after));
    onNotify(`Redid: ${latest.label}`);
  }, [redoStack, replaceSegments, onNotify]);

  const toggleSelect = useCallback((segmentId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(segmentId)) next.delete(segmentId);
      else next.add(segmentId);
      return next;
    });
  }, []);

  const selectAll = useCallback(() => {
    if (segments.length === 0) return;
    setSelectedIds(new Set(segments.map((s) => s.id)));
    onNotify(`Selected ${segments.length} segment${segments.length === 1 ? '' : 's'}`);
  }, [segments, onNotify]);

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  const resolveTargets = useCallback(
    (fallbackSegmentId?: string): ServiceSegment[] => {
      if (selectedIds.size > 0) {
        const matched = segments.filter((s) => selectedIds.has(s.id));
        if (matched.length > 0) return matched;
      }
      if (fallbackSegmentId) {
        const found = segments.find((s) => s.id === fallbackSegmentId);
        if (found) return [found];
      }
      return [];
    },
    [segments, selectedIds],
  );

  const copySegments = useCallback(
    (fallbackSegmentId?: string) => {
      const targets = resolveTargets(fallbackSegmentId);
      if (targets.length === 0) {
        onNotify('No segment selected to copy');
        return;
      }
      const cloned = cloneSegments(targets);
      setClipboard(cloned);
      const plainText = cloned
        .map(
          (seg) =>
            `# ${seg.title}\n${seg.slides.map((sl) => `[${sl.label}]\n${sl.body}`).join('\n\n')}`,
        )
        .join('\n\n---\n\n');
      void navigator.clipboard?.writeText?.(plainText).catch(() => {});
      onNotify(`Copied ${cloned.length} segment${cloned.length === 1 ? '' : 's'}`);
    },
    [resolveTargets, onNotify],
  );

  const cutSegments = useCallback(
    async (fallbackSegmentId?: string) => {
      const targets = resolveTargets(fallbackSegmentId);
      if (targets.length === 0) {
        onNotify('No segment selected to cut');
        return;
      }
      const targetIds = new Set(targets.map((t) => t.id));
      const cloned = cloneSegments(targets);
      setClipboard(cloned);
      const next = segments.filter((s) => !targetIds.has(s.id));
      await commitWithHistory(
        `Cut ${cloned.length} segment${cloned.length === 1 ? '' : 's'}`,
        next,
      );
      setSelectedIds(new Set());
      onNotify(`Cut ${cloned.length} segment${cloned.length === 1 ? '' : 's'} (Ctrl+Z to undo)`);
    },
    [resolveTargets, segments, commitWithHistory, onNotify],
  );

  const pasteSegments = useCallback(
    async (afterSegmentId?: string) => {
      if (clipboard.length === 0) {
        onNotify('Clipboard is empty');
        return;
      }
      const freshCopies = clipboard.map((seg, idx) => ({
        ...seg,
        id: `seg-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        slides: seg.slides.map((sl, si) => ({
          ...sl,
          id: `sl-${Date.now()}-${idx}-${si}`,
        })),
      }));
      const insertAt = afterSegmentId
        ? Math.max(
            0,
            segments.findIndex((s) => s.id === afterSegmentId) + 1,
          )
        : segments.length;
      const next = [...segments];
      next.splice(insertAt > 0 ? insertAt : segments.length, 0, ...freshCopies);
      await commitWithHistory(
        `Paste ${freshCopies.length} segment${freshCopies.length === 1 ? '' : 's'}`,
        next,
      );
      setSelectedIds(new Set(freshCopies.map((s) => s.id)));
      onNotify(`Pasted ${freshCopies.length} segment${freshCopies.length === 1 ? '' : 's'}`);
    },
    [clipboard, segments, commitWithHistory, onNotify],
  );

  const duplicateSegments = useCallback(
    async (fallbackSegmentId?: string) => {
      const targets = resolveTargets(fallbackSegmentId);
      if (targets.length === 0) {
        onNotify('No segment selected to duplicate');
        return;
      }
      const freshCopies = targets.map((seg, idx) => ({
        ...seg,
        id: `seg-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        title: `${seg.title} (Copy)`,
        slides: seg.slides.map((sl, si) => ({
          ...sl,
          id: `sl-${Date.now()}-${idx}-${si}`,
        })),
      }));
      const lastTargetIdx = segments.reduce(
        (max, seg, i) => (targets.some((t) => t.id === seg.id) ? i : max),
        segments.length - 1,
      );
      const next = [...segments];
      next.splice(lastTargetIdx + 1, 0, ...freshCopies);
      await commitWithHistory(
        `Duplicate ${freshCopies.length} segment${freshCopies.length === 1 ? '' : 's'}`,
        next,
      );
      setSelectedIds(new Set(freshCopies.map((s) => s.id)));
      onNotify(`Duplicated ${freshCopies.length} segment${freshCopies.length === 1 ? '' : 's'}`);
    },
    [resolveTargets, segments, commitWithHistory, onNotify],
  );

  const deleteSelectedSegments = useCallback(
    async (fallbackSegmentId?: string) => {
      const targets = resolveTargets(fallbackSegmentId);
      if (targets.length === 0) return;
      const targetIds = new Set(targets.map((t) => t.id));
      const next = segments.filter((s) => !targetIds.has(s.id));
      await commitWithHistory(
        `Delete ${targets.length} segment${targets.length === 1 ? '' : 's'}`,
        next,
      );
      setSelectedIds(new Set());
      onNotify(`Deleted ${targets.length} segment${targets.length === 1 ? '' : 's'} (undo available)`);
    },
    [resolveTargets, segments, commitWithHistory, onNotify],
  );

  return {
    undoStack,
    redoStack,
    selectedIds,
    clipboardCount: clipboard.length,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    recordMutation,
    commitWithHistory,
    undo,
    redo,
    toggleSelect,
    selectAll,
    clearSelection,
    copySegments,
    cutSegments,
    pasteSegments,
    duplicateSegments,
    deleteSelectedSegments,
  };
}
