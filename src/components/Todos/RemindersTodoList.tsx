import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Plus,
  Check,
  Info,
  Calendar,
  Trash2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Trip, TodoItem } from '../../types/itinerary';
import { Language } from '../../utils/i18n';
import { getTodayLocal, addDaysLocal, normalizeDateKey } from '../../utils/date';
import { SwipeableActionRow } from '../UI/SwipeableExpenseRow';
import {
  IosModalSheet,
  IosNavBar,
  IosInsetGroup,
  IosToggleRow,
  IosRow,
  IosActionSheet,
} from '../UI/IosPrimitives';

interface RemindersTodoListProps {
  trip: Trip;
  lang: Language;
  canEdit: boolean;
  onUpdateTrip: (updatedTrip: Trip) => void;
  requireAuth?: (action: () => void, reason?: string) => boolean;
  onShowToast?: (msg: string, options?: { undoLabel?: string; onUndo?: () => void }) => void;
  compact?: boolean;
  hideInlineAddRow?: boolean;
  externalAddTrigger?: number;
}

interface AutoGrowTitleInputProps {
  value: string;
  disabled?: boolean;
  completed?: boolean;
  placeholder?: string;
  onFocusRow?: () => void;
  onCommit: (nextTitle: string) => void;
}

export const AutoGrowTitleInput: React.FC<AutoGrowTitleInputProps> = ({
  value,
  disabled = false,
  completed = false,
  placeholder = '提醒事項...',
  onFocusRow,
  onCommit,
}) => {
  const [draft, setDraft] = useState(value);
  const [isFocused, setIsFocused] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!isFocused) {
      setDraft(value);
    }
  }, [value, isFocused]);

  const resize = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };

  useEffect(() => {
    resize();
  }, [draft]);

  useEffect(() => {
    const handleResize = () => resize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  if (disabled) {
    return (
      <div
        className={`w-full text-base sm:text-[15px] leading-snug break-words py-0.5 ${
          completed
            ? 'line-through text-slate-400 dark:text-slate-500'
            : 'text-slate-900 dark:text-slate-100'
        }`}
      >
        {value}
      </div>
    );
  }

  return (
    <textarea
      ref={textareaRef}
      rows={1}
      value={draft}
      placeholder={placeholder}
      enterKeyHint="done"
      onFocus={() => {
        setIsFocused(true);
        onFocusRow?.();
      }}
      onChange={(e) => {
        setDraft(e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(value);
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        setIsFocused(false);
        const trimmed = draft.trim();
        if (!trimmed) {
          setDraft(value);
          return;
        }
        if (trimmed !== value) {
          onCommit(trimmed);
        } else {
          setDraft(value);
        }
      }}
      onClick={(e) => e.stopPropagation()}
      className={`w-full bg-transparent border-0 p-0 m-0 text-base sm:text-[15px] leading-snug resize-none overflow-hidden focus:outline-hidden focus:ring-0 placeholder:text-slate-400 dark:placeholder:text-slate-500 ${
        completed
          ? 'line-through text-slate-400 dark:text-slate-500'
          : 'text-slate-900 dark:text-slate-100 font-normal'
      }`}
    />
  );
};

export const RemindersTodoList: React.FC<RemindersTodoListProps> = ({
  trip,
  lang,
  canEdit,
  onUpdateTrip,
  requireAuth,
  onShowToast,
  compact = false,
  hideInlineAddRow = false,
  externalAddTrigger = 0,
}) => {
  const todos = trip.todos || [];
  const pendingTodos = todos.filter((t) => !t.completed);
  const completedTodos = todos.filter((t) => t.completed);

  const [newTitle, setNewTitle] = useState('');
  const [focusedTodoId, setFocusedTodoId] = useState<string | null>(null);
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const [showCompleted, setShowCompleted] = useState(false);
  const [confirmClearCompleted, setConfirmClearCompleted] = useState(false);

  // Quick-Add Sheet State (triggered by bottom-right + FAB)
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [addSheetTitle, setAddSheetTitle] = useState('');
  const [addSheetNotes, setAddSheetNotes] = useState('');
  const [addSheetHasDate, setAddSheetHasDate] = useState(false);
  const [addSheetDueDate, setAddSheetDueDate] = useState('');
  const addSheetInputRef = useRef<HTMLInputElement | null>(null);
  const lastExternalTriggerRef = useRef(externalAddTrigger);

  useEffect(() => {
    if (externalAddTrigger > 0 && externalAddTrigger !== lastExternalTriggerRef.current) {
      lastExternalTriggerRef.current = externalAddTrigger;
      if (canEdit) {
        setAddSheetTitle('');
        setAddSheetNotes('');
        setAddSheetHasDate(false);
        setAddSheetDueDate(getTodayLocal());
        setShowAddSheet(true);
        requestAnimationFrame(() => {
          setTimeout(() => addSheetInputRef.current?.focus({ preventScroll: true }), 80);
        });
      }
    }
  }, [externalAddTrigger, canEdit]);

  const handleCommitAddSheet = () => {
    if (!canEdit) return;
    const trimmed = addSheetTitle.trim();
    if (!trimmed) return;
    const doAdd = () => {
      const newTodo: TodoItem = {
        id: `todo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: trimmed,
        category: 'preparation',
        completed: false,
        notes: addSheetNotes.trim() || undefined,
        dueDate: addSheetHasDate && addSheetDueDate ? addSheetDueDate : undefined,
      };
      onUpdateTrip({
        ...trip,
        todos: [newTodo, ...todos],
        updatedAt: Date.now(),
      });
      setShowAddSheet(false);
      setAddSheetTitle('');
      setAddSheetNotes('');
    };
    if (requireAuth && !requireAuth(doAdd, isZh ? '新增待辦事項' : 'Add reminder')) {
      return;
    }
    doAdd();
  };

  // iOS Reminders "(i)" Details Sheet State
  const [detailTodo, setDetailTodo] = useState<TodoItem | null>(null);
  const [detailTitle, setDetailTitle] = useState('');
  const [detailNotes, setDetailNotes] = useState('');
  const [detailHasDate, setDetailHasDate] = useState(false);
  const [detailDueDate, setDetailDueDate] = useState('');

  const newInputRef = useRef<HTMLInputElement | null>(null);
  const isZh = lang === 'zh' || lang === 'zh-CN';

  const handleToggleTodo = (id: string) => {
    if (!canEdit) return;
    if (requireAuth && !requireAuth(() => handleToggleTodo(id), isZh ? '勾選待辦事項' : 'Toggle reminder')) {
      return;
    }
    const updated = todos.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t));
    onUpdateTrip({ ...trip, todos: updated, updatedAt: Date.now() });
    if (focusedTodoId === id) setFocusedTodoId(null);
  };

  const handleCommitInlineTitle = (id: string, nextTitle: string) => {
    if (!canEdit) return;
    if (requireAuth && !requireAuth(() => handleCommitInlineTitle(id, nextTitle), isZh ? '編輯待辦事項' : 'Edit reminder')) {
      return;
    }
    const updated = todos.map((t) => (t.id === id ? { ...t, title: nextTitle } : t));
    onUpdateTrip({ ...trip, todos: updated, updatedAt: Date.now() });
  };

  const handleDeleteTodo = (id: string) => {
    if (!canEdit) return;
    if (requireAuth && !requireAuth(() => handleDeleteTodo(id), isZh ? '刪除待辦事項' : 'Delete reminder')) {
      return;
    }
    const targetTodo = todos.find((t) => t.id === id);
    if (!targetTodo) return;
    const prevTripSnapshot = trip;
    const updated = todos.filter((t) => t.id !== id);
    onUpdateTrip({
      ...trip,
      todos: updated,
      deletedItemIds: { ...(trip.deletedItemIds || {}), [id]: Date.now() },
      updatedAt: Date.now(),
    });
    if (detailTodo?.id === id) setDetailTodo(null);
    if (focusedTodoId === id) setFocusedTodoId(null);
    onShowToast?.(
      isZh ? `已刪除「${targetTodo.title}」` : `Deleted "${targetTodo.title}"`,
      {
        onUndo: () => {
          const restoredDeleted = { ...(prevTripSnapshot.deletedItemIds || {}) };
          delete restoredDeleted[id];
          onUpdateTrip({
            ...prevTripSnapshot,
            deletedItemIds: Object.keys(restoredDeleted).length > 0 ? restoredDeleted : undefined,
            updatedAt: Date.now(),
          });
          onShowToast?.(isZh ? '已復原待辦事項' : 'Reminder restored');
        },
      }
    );
  };

  const executeClearCompleted = () => {
    if (!canEdit || completedTodos.length === 0) {
      setConfirmClearCompleted(false);
      return;
    }
    const prevTripSnapshot = trip;
    const removedIds = completedTodos.map((t) => t.id);
    const now = Date.now();
    const deletedMap = { ...(trip.deletedItemIds || {}) };
    removedIds.forEach((id) => {
      deletedMap[id] = now;
    });
    onUpdateTrip({
      ...trip,
      todos: pendingTodos,
      deletedItemIds: deletedMap,
      updatedAt: now,
    });
    setConfirmClearCompleted(false);
    onShowToast?.(
      isZh ? `已清除 ${removedIds.length} 項已完成待辦` : `Cleared ${removedIds.length} completed item(s)`,
      {
        onUndo: () => {
          const restoredDeleted = { ...(prevTripSnapshot.deletedItemIds || {}) };
          removedIds.forEach((id) => delete restoredDeleted[id]);
          onUpdateTrip({
            ...prevTripSnapshot,
            deletedItemIds: Object.keys(restoredDeleted).length > 0 ? restoredDeleted : undefined,
            updatedAt: Date.now(),
          });
          onShowToast?.(isZh ? '已復原已完成待辦' : 'Completed items restored');
        },
      }
    );
  };

  const commitNewReminder = (keepFocus: boolean) => {
    if (!canEdit) return;
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    if (requireAuth && !requireAuth(() => commitNewReminder(false), isZh ? '新增待辦事項' : 'Add reminder')) {
      return;
    }

    const newTodo: TodoItem = {
      id: `todo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: trimmed,
      category: 'preparation',
      completed: false,
    };
    onUpdateTrip({
      ...trip,
      todos: [newTodo, ...todos],
      updatedAt: Date.now(),
    });
    setNewTitle('');
    if (keepFocus) {
      requestAnimationFrame(() => {
        newInputRef.current?.focus({ preventScroll: true });
      });
    }
  };

  const openDetailsSheet = (todo: TodoItem) => {
    if (!canEdit) return;
    setOpenSwipeId(null);
    setDetailTodo(todo);
    setDetailTitle(todo.title);
    setDetailNotes(todo.notes || '');
    setDetailHasDate(Boolean(todo.dueDate));
    setDetailDueDate(todo.dueDate || getTodayLocal());
  };

  const handleSaveDetails = () => {
    if (!canEdit || !detailTodo) return;
    const trimmedTitle = detailTitle.trim() || detailTodo.title;
    const doSave = () => {
      const updated = todos.map((t) =>
        t.id === detailTodo.id
          ? {
              ...t,
              title: trimmedTitle,
              notes: detailNotes.trim() || undefined,
              dueDate: detailHasDate && detailDueDate ? detailDueDate : undefined,
            }
          : t
      );
      onUpdateTrip({ ...trip, todos: updated, updatedAt: Date.now() });
      setDetailTodo(null);
    };
    if (requireAuth && !requireAuth(doSave, isZh ? '更新待辦詳情' : 'Update reminder details')) {
      return;
    }
    doSave();
  };

  const todayStr = getTodayLocal();
  const tomorrowStr = addDaysLocal(todayStr, 1);
  const dayBeforeTripStr = useMemo(() => {
    const startKey = normalizeDateKey(trip.startDate);
    return startKey ? addDaysLocal(startKey, -1) : '';
  }, [trip.startDate]);

  const renderReminderRow = (todo: TodoItem, allowSwipe: boolean) => {
    const isFocused = focusedTodoId === todo.id;

    const rowInner = (
      <div
        className={`group/row flex items-start gap-1.5 ${
          compact ? 'px-3 py-2.5' : 'px-3.5 sm:px-5 py-3'
        } transition-colors ${
          isFocused
            ? 'bg-zinc-50 dark:bg-zinc-900/60'
            : 'md:hover:bg-zinc-50/80 md:dark:hover:bg-zinc-900/40'
        }`}
      >
        {/* Left Circular Reminder Checkbox (44px touch target) */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleToggleTodo(todo.id);
          }}
          className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] -ml-2 -mt-1.5 flex items-center justify-center rounded-full shrink-0 cursor-pointer group/chk"
          aria-label={todo.completed ? '恢復為未完成' : '標記完成'}
        >
          <span
            className={`w-[22px] h-[22px] rounded-full border-2 flex items-center justify-center transition-all ${
              todo.completed
                ? 'bg-zinc-900 dark:bg-zinc-100 border-zinc-900 dark:border-zinc-100 text-white dark:text-zinc-950'
                : 'border-zinc-300 dark:border-zinc-600 group-hover/chk:border-zinc-700 dark:group-hover/chk:border-zinc-300'
            }`}
          >
            {todo.completed && <Check className="w-3.5 h-3.5 stroke-[2.75]" />}
          </span>
        </button>

        {/* Middle Seamless In-Place Editable Title + Quiet Subtitle */}
        <div className="flex-1 min-w-0 pt-0.5">
          <AutoGrowTitleInput
            value={todo.title}
            disabled={!canEdit}
            completed={todo.completed}
            onFocusRow={() => {
              setOpenSwipeId(null);
              setFocusedTodoId(todo.id);
            }}
            onCommit={(nextTitle) => {
              setFocusedTodoId((prev) => (prev === todo.id ? null : prev));
              handleCommitInlineTitle(todo.id, nextTitle);
            }}
          />

          {(todo.dueDate || todo.notes) && (
            <button
              type="button"
              onClick={() => canEdit && openDetailsSheet(todo)}
              className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-left text-xs text-slate-500 dark:text-zinc-400 hover:text-slate-700 dark:hover:text-zinc-200 transition cursor-pointer"
            >
              {todo.dueDate && (
                <span
                  className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                    !todo.completed && todo.dueDate < todayStr
                      ? 'text-rose-600 dark:text-rose-300 font-semibold'
                      : ''
                  }`}
                >
                  <Calendar className="w-3 h-3" />
                  <span>{todo.dueDate.replace(/-/g, '/')}</span>
                </span>
              )}
              {todo.notes && (
                <span className="line-clamp-1 max-w-full">
                  {todo.dueDate ? `· ${todo.notes}` : todo.notes}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Right Actions: Desktop Delete + iPhone-style (i) Details Button */}
        {canEdit && (
          <div className="flex items-center gap-0.5 -mr-2 -mt-1.5 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleDeleteTodo(todo.id);
              }}
              className="hidden md:flex min-w-[34px] min-h-[34px] items-center justify-center rounded-full text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 opacity-55 group-hover/row:opacity-100 group-focus-within/row:opacity-100 transition cursor-pointer"
              title={isZh ? '刪除' : 'Delete'}
              aria-label={isZh ? '刪除待辦' : 'Delete reminder'}
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                openDetailsSheet(todo);
              }}
              className={`min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center rounded-full transition cursor-pointer ${
                isFocused
                  ? 'text-zinc-950 dark:text-white bg-zinc-100 dark:bg-zinc-800 opacity-100'
                  : 'text-zinc-400 dark:text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800/70 opacity-75 sm:opacity-65 group-hover/row:opacity-100 hover:opacity-100'
              }`}
              title={isZh ? '詳細資訊' : 'Details'}
              aria-label={isZh ? '詳細資訊' : 'Reminder details'}
            >
              <Info className="w-[18px] h-[18px]" />
            </button>
          </div>
        )}
      </div>
    );

    if (allowSwipe && canEdit) {
      return (
        <SwipeableActionRow
          key={todo.id}
          id={todo.id}
          isOpen={openSwipeId === todo.id}
          canEdit={canEdit}
          onOpenChange={setOpenSwipeId}
          onDelete={() => handleDeleteTodo(todo.id)}
          containerClassName="bg-white dark:bg-[#0A0A0B]"
        >
          {rowInner}
        </SwipeableActionRow>
      );
    }

    return <div key={todo.id}>{rowInner}</div>;
  };

  return (
    <div className="flex flex-col">
      {/* Borderless Quick-Add Row — always shown on desktop (sm:flex) for instant typing + Enter */}
      {canEdit && (
        <div
          className={`${hideInlineAddRow ? 'hidden sm:flex' : 'flex'} items-center gap-1.5 ${
            compact ? 'px-3 py-2' : 'px-3.5 sm:px-5 py-2.5'
          } border-b border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/30`}
        >
          <div className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] -ml-2 flex items-center justify-center shrink-0">
            <span className="w-[22px] h-[22px] rounded-full bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center">
              <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
            </span>
          </div>
          <input
            ref={newInputRef}
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                commitNewReminder(true);
              }
            }}
            enterKeyHint="done"
            placeholder={isZh ? '新增待辦...' : 'New Reminder...'}
            aria-label={isZh ? '新增提醒事項' : 'New reminder'}
            className="flex-1 min-h-[44px] sm:min-h-[36px] bg-transparent border-0 p-0 text-base sm:text-[15px] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-hidden focus:ring-0"
          />
          {newTitle.trim() && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => commitNewReminder(true)}
              className="min-h-[38px] px-3.5 rounded-xl text-xs font-bold bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 transition cursor-pointer shrink-0"
            >
              {isZh ? '加入' : 'Add'}
            </button>
          )}
        </div>
      )}

      {/* Pending Reminders List */}
      {pendingTodos.length === 0 ? (
        <div className={compact ? 'py-10 text-center px-4' : 'py-14 text-center px-4'}>
          <div className="w-11 h-11 rounded-full bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 flex items-center justify-center mx-auto mb-3">
            <Check className="w-5 h-5 stroke-[2.5]" />
          </div>
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            {todos.length === 0
              ? isZh ? '尚無待辦' : 'No Reminders'
              : isZh ? '全部完成' : 'All Completed'}
          </p>
          <p className="text-xs text-zinc-400 dark:text-zinc-500 mt-1">
            {todos.length === 0
              ? isZh ? '在上方輸入待辦並按 Enter，或點右上角新增' : 'Type above and press Enter, or click Add'
              : isZh ? '點文字可直接修改，點 (i) 設定到期日與備註' : 'Click text to edit inline, click (i) for notes & date'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#E4E4E7]/70 dark:divide-slate-800/80">
          {pendingTodos.map((todo) => renderReminderRow(todo, true))}
        </div>
      )}

      {/* Collapsible Completed Section */}
      {completedTodos.length > 0 && (
        <div className="border-t border-[#E4E4E7] dark:border-slate-800 bg-[#FAFAFA]/70 dark:bg-slate-900/40">
          <div className="px-4 sm:px-5 min-h-[44px] flex items-center justify-between">
            <button
              type="button"
              onClick={() => setShowCompleted((v) => !v)}
              className="flex items-center gap-1.5 py-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition cursor-pointer select-none"
            >
              {showCompleted ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <span className="tabular-nums">
                {isZh ? `已完成 (${completedTodos.length})` : `Completed (${completedTodos.length})`}
              </span>
            </button>

            {showCompleted && canEdit && (
              <button
                type="button"
                onClick={() => setConfirmClearCompleted(true)}
                className="min-h-[36px] px-2 text-xs font-semibold text-rose-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
              >
                {isZh ? '清除全部' : 'Clear'}
              </button>
            )}
          </div>

          {showCompleted && (
            <div className="divide-y divide-[#E4E4E7]/60 dark:divide-slate-800/60 border-t border-[#E4E4E7]/60 dark:border-slate-800/60 opacity-75">
              {completedTodos.map((todo) => renderReminderRow(todo, false))}
            </div>
          )}
        </div>
      )}

      {/* Confirm Clear Completed Action Sheet */}
      {confirmClearCompleted && (
        <IosActionSheet
          title={isZh ? `清除 ${completedTodos.length} 筆已完成待辦？` : `Clear ${completedTodos.length} completed items?`}
          message={isZh ? '清除後無法復原。' : 'This action cannot be undone.'}
          options={[
            {
              label: isZh ? '清除' : 'Clear Completed',
              tone: 'destructive',
              onClick: executeClearCompleted,
            },
          ]}
          onClose={() => setConfirmClearCompleted(false)}
        />
      )}

      {/* iOS Reminders-style "(i)" Details Sheet Modal */}
      {detailTodo && (
        <IosModalSheet
          onClose={() => setDetailTodo(null)}
          variant="grouped"
          maxWidthClass="sm:max-w-md"
          zIndexClass="z-[80]"
          ariaLabel={isZh ? '詳細資訊' : 'Details'}
        >
          <IosNavBar
            title={isZh ? '詳細資訊' : 'Details'}
            leftLabel={isZh ? '取消' : 'Cancel'}
            onLeftClick={() => setDetailTodo(null)}
            rightLabel={isZh ? '完成' : 'Done'}
            onRightClick={handleSaveDetails}
            rightTone="done"
          />

          <div className="p-4 space-y-4 overflow-y-auto overscroll-contain touch-pan-y flex-1 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
            <IosInsetGroup>
              <div className="px-4 py-2.5">
                <input
                  type="text"
                  value={detailTitle}
                  onChange={(e) => setDetailTitle(e.target.value)}
                  placeholder={isZh ? '標題' : 'Title'}
                  className="w-full min-h-[40px] bg-transparent text-[16px] sm:text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-hidden"
                />
              </div>
              <div className="px-4 py-2.5">
                <textarea
                  rows={3}
                  value={detailNotes}
                  onChange={(e) => setDetailNotes(e.target.value)}
                  placeholder={isZh ? '備註' : 'Notes'}
                  className="w-full bg-transparent text-[16px] sm:text-sm text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-hidden resize-none"
                />
              </div>
            </IosInsetGroup>

            {/* Date Toggle + Date Picker */}
            <IosInsetGroup>
              <IosToggleRow
                icon={<Calendar className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />}
                label={isZh ? '到期日' : 'Due Date'}
                subtitle={detailHasDate && detailDueDate ? detailDueDate.replace(/-/g, '/') : undefined}
                checked={detailHasDate}
                onChange={(next) => {
                  setDetailHasDate(next);
                  if (next && !detailDueDate) {
                    setDetailDueDate(todayStr);
                  }
                }}
              />

              {detailHasDate && (
                <div className="px-4 py-3 space-y-2.5 bg-[#FAFAFA]/65 dark:bg-slate-900/40 animate-in fade-in duration-150">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setDetailDueDate(todayStr)}
                      className={`min-h-[38px] sm:min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        detailDueDate === todayStr
                          ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-950 dark:border-zinc-100'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-[#E4E4E7] dark:border-slate-700'
                      }`}
                    >
                      今天
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailDueDate(tomorrowStr)}
                      className={`min-h-[38px] sm:min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        detailDueDate === tomorrowStr
                          ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-950 dark:border-zinc-100'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-[#E4E4E7] dark:border-slate-700'
                      }`}
                    >
                      明天
                    </button>
                    {dayBeforeTripStr && (
                      <button
                        type="button"
                        onClick={() => setDetailDueDate(dayBeforeTripStr)}
                        className={`min-h-[38px] sm:min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                          detailDueDate === dayBeforeTripStr
                            ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-950 dark:border-zinc-100'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-[#E4E4E7] dark:border-slate-700'
                        }`}
                      >
                        出發前 1 天
                      </button>
                    )}
                  </div>
                  <input
                    type="date"
                    value={detailDueDate}
                    onChange={(e) => setDetailDueDate(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#E4E4E7] dark:border-slate-700 text-[16px] sm:text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              )}
            </IosInsetGroup>

            <IosInsetGroup divided={false}>
              <IosRow
                icon={<Trash2 className="w-4 h-4 text-rose-600 dark:text-rose-400" />}
                label={isZh ? '刪除' : 'Delete Reminder'}
                destructive
                onClick={() => handleDeleteTodo(detailTodo.id)}
              />
            </IosInsetGroup>
          </div>
        </IosModalSheet>
      )}

      {/* iOS Quick-Add Todo Sheet (opened by bottom-right + FAB) */}
      {showAddSheet && (
        <IosModalSheet
          onClose={() => setShowAddSheet(false)}
          maxWidthClass="sm:max-w-md"
          zIndexClass="z-[72]"
          variant="grouped"
          ariaLabel={isZh ? '新增待辦事項' : 'New To-Do'}
        >
          <IosNavBar
            title={isZh ? '新增待辦' : 'New To-Do'}
            leftLabel={isZh ? '取消' : 'Cancel'}
            onLeftClick={() => setShowAddSheet(false)}
            rightLabel={isZh ? '加入' : 'Add'}
            rightDisabled={!addSheetTitle.trim()}
            onRightClick={handleCommitAddSheet}
          />
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-4 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
            <IosInsetGroup>
              <div className="px-4 py-3">
                <input
                  ref={addSheetInputRef}
                  type="text"
                  value={addSheetTitle}
                  onChange={(e) => setAddSheetTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && addSheetTitle.trim()) {
                      e.preventDefault();
                      handleCommitAddSheet();
                    }
                  }}
                  placeholder={isZh ? '輸入待辦事項...' : 'What needs to be done?'}
                  className="w-full bg-transparent text-[16px] font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 outline-none"
                />
              </div>
              <div className="px-4 py-3">
                <textarea
                  rows={3}
                  value={addSheetNotes}
                  onChange={(e) => setAddSheetNotes(e.target.value)}
                  placeholder={isZh ? '備註（選填）' : 'Notes (optional)'}
                  className="w-full bg-transparent text-[16px] sm:text-sm text-slate-700 dark:text-slate-200 placeholder:text-slate-400 outline-none resize-none"
                />
              </div>
            </IosInsetGroup>

            <IosInsetGroup>
              <IosToggleRow
                icon={<Calendar className="w-4 h-4 text-teal-700 dark:text-teal-400" />}
                label={isZh ? '到期日' : 'Due Date'}
                checked={addSheetHasDate}
                onChange={(checked) => {
                  setAddSheetHasDate(checked);
                  if (checked && !addSheetDueDate) setAddSheetDueDate(todayStr);
                }}
              />
              {addSheetHasDate && (
                <div className="px-4 py-3 space-y-2.5 bg-[#FAFAFA]/70 dark:bg-slate-900/40 animate-in fade-in duration-150">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setAddSheetDueDate(todayStr)}
                      className={`min-h-[38px] sm:min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        addSheetDueDate === todayStr
                          ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-950 dark:border-zinc-100'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-[#E4E4E7] dark:border-slate-700'
                      }`}
                    >
                      今天
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddSheetDueDate(tomorrowStr)}
                      className={`min-h-[38px] sm:min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        addSheetDueDate === tomorrowStr
                          ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-950 dark:border-zinc-100'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-[#E4E4E7] dark:border-slate-700'
                      }`}
                    >
                      明天
                    </button>
                    {dayBeforeTripStr && (
                      <button
                        type="button"
                        onClick={() => setAddSheetDueDate(dayBeforeTripStr)}
                        className={`min-h-[38px] sm:min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                          addSheetDueDate === dayBeforeTripStr
                            ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-950 dark:border-zinc-100'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-[#E4E4E7] dark:border-slate-700'
                        }`}
                      >
                        出發前 1 天
                      </button>
                    )}
                  </div>
                  <input
                    type="date"
                    value={addSheetDueDate}
                    onChange={(e) => setAddSheetDueDate(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#E4E4E7] dark:border-slate-700 text-[16px] sm:text-sm font-mono tabular-nums text-slate-900 dark:text-white outline-none focus:border-teal-600"
                  />
                </div>
              )}
            </IosInsetGroup>
          </div>
        </IosModalSheet>
      )}
    </div>
  );
};
