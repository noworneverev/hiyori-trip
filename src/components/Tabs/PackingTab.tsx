import React, { useMemo, useState } from 'react';
import { Trip, TodoItem } from '../../types/itinerary';
import { Language } from '../../utils/i18n';
import { Copy, ListPlus, ChevronDown } from 'lucide-react';
import { RemindersTodoList } from '../Todos/RemindersTodoList';

interface PackingTabProps {
  trip: Trip;
  allTrips?: Trip[];
  lang: Language;
  canEdit?: boolean;
  onUpdateTrip: (updatedTrip: Trip) => void;
  onShowToast?: (message: string, options?: { undoLabel?: string; onUndo?: () => void }) => void;
  requireAuth?: (action: () => void, reason?: string) => boolean;
  externalAddTrigger?: number;
}

const DEFAULT_TODOS_ZH: Array<Omit<TodoItem, 'id'>> = [
  {
    title: '確認護照效期大於 6 個月並備妥數位電子截圖',
    category: 'preparation',
    completed: false,
    essential: true,
  },
  {
    title: '填寫入境審查與海關通關申報 (如 Visit Japan Web / 入境卡)',
    category: 'preparation',
    completed: false,
    essential: true,
  },
  {
    title: '開通海外刷卡與跨國提款功能',
    category: 'finance',
    completed: false,
    essential: true,
  },
  {
    title: '確認抵達目的地之上網卡 / eSIM 或漫遊方案',
    category: 'preparation',
    completed: false,
    essential: true,
  },
  {
    title: '投保海外旅平險與不便險並保存保單編號',
    category: 'booking',
    completed: false,
    essential: true,
  },
];

const DEFAULT_TODOS_EN: Array<Omit<TodoItem, 'id'>> = [
  {
    title: 'Check passport validity (>6 months) & save digital copy',
    category: 'preparation',
    completed: false,
    essential: true,
  },
  {
    title: 'Complete immigration & customs declaration (e.g. Visit Japan Web)',
    category: 'preparation',
    completed: false,
    essential: true,
  },
  {
    title: 'Enable international card payments & ATM withdrawals',
    category: 'finance',
    completed: false,
    essential: true,
  },
  {
    title: 'Set up travel SIM / eSIM or roaming plan',
    category: 'preparation',
    completed: false,
    essential: true,
  },
  {
    title: 'Purchase travel insurance & save policy number',
    category: 'booking',
    completed: false,
    essential: true,
  },
];

export const PackingTab: React.FC<PackingTabProps> = ({
  trip,
  allTrips = [],
  lang,
  canEdit = true,
  onUpdateTrip,
  onShowToast,
  requireAuth,
  externalAddTrigger = 0,
}) => {
  const isZh = lang === 'zh' || lang === 'zh-CN';
  const defaultTodos = isZh ? DEFAULT_TODOS_ZH : DEFAULT_TODOS_EN;
  const todos = trip.todos || [];
  const [showCopyPicker, setShowCopyPicker] = useState(false);

  const completedTodos = useMemo(() => todos.filter((t) => t.completed), [todos]);
  const progressPercent =
    todos.length > 0 ? Math.round((completedTodos.length / todos.length) * 100) : 0;

  const hasMissingDefaults = useMemo(() => {
    const existing = new Set(todos.map((t) => t.title));
    return defaultTodos.some((d) => !existing.has(d.title));
  }, [todos, defaultTodos]);

  const otherTripsWithTodos = useMemo(
    () =>
      allTrips.filter(
        (other) => other.id !== trip.id && Array.isArray(other.todos) && other.todos.length > 0
      ),
    [allTrips, trip.id]
  );

  const handleLoadRecommendedTodos = () => {
    if (!canEdit) return;
    if (
      requireAuth &&
      !requireAuth(handleLoadRecommendedTodos, isZh ? '載入建議清單' : 'Load default checklist')
    ) {
      return;
    }
    const existing = new Set(todos.map((t) => t.title));
    const additions: TodoItem[] = defaultTodos.filter((t) => !existing.has(t.title)).map((t, idx) => ({
      ...t,
      id: `todo-rec-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    }));
    if (additions.length === 0) return;
    onUpdateTrip({ ...trip, todos: [...todos, ...additions], updatedAt: Date.now() });
  };

  const handleCopyFromTrip = (sourceTrip: Trip) => {
    if (!canEdit) return;
    if (
      requireAuth &&
      !requireAuth(() => handleCopyFromTrip(sourceTrip), isZh ? '沿用其他旅程清單' : 'Copy checklist')
    ) {
      return;
    }
    const existing = new Set(todos.map((t) => t.title.trim().toLowerCase()));
    const additions: TodoItem[] = (sourceTrip.todos || [])
      .filter((t) => t.title.trim() && !existing.has(t.title.trim().toLowerCase()))
      .map((t, idx) => ({
        id: `todo-copy-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        title: t.title.trim(),
        category: t.category || 'preparation',
        completed: false,
        essential: t.essential,
        notes: t.notes,
      }));
    setShowCopyPicker(false);
    if (additions.length === 0) return;
    onUpdateTrip({ ...trip, todos: [...todos, ...additions], updatedAt: Date.now() });
  };

  return (
    <div className="relative pb-32 sm:pb-20 max-w-4xl">
      {/* Open Things 3 / Apple Reminders Editorial List (No outer card box, no icon square) */}
      <div className="space-y-4">
        <div className="flex items-end justify-between gap-3 pb-3 border-b border-zinc-200/80 dark:border-zinc-800/80 flex-wrap">
          <div className="min-w-0">
            <h3 className="text-xl font-semibold tracking-[-0.02em] text-zinc-950 dark:text-white leading-tight">
              {isZh ? '待辦清單' : 'To-Do List'}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums mt-1">
              {completedTodos.length} / {todos.length} {isZh ? '已完成' : 'done'} · {progressPercent}%
            </p>
          </div>

          {canEdit && (hasMissingDefaults || otherTripsWithTodos.length > 0) && (
            <div className="flex items-center gap-3.5 shrink-0 pb-0.5">
              {otherTripsWithTodos.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCopyPicker((v) => !v)}
                  className="text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white inline-flex items-center gap-1 transition cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{isZh ? '沿用舊清單' : 'Copy trip'}</span>
                  <ChevronDown className={`w-3 h-3 transition-transform ${showCopyPicker ? 'rotate-180' : ''}`} />
                </button>
              )}
              {hasMissingDefaults && (
                <button
                  type="button"
                  onClick={handleLoadRecommendedTodos}
                  className="text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <ListPlus className="w-3.5 h-3.5" />
                  <span>{isZh ? '載入常用清單' : 'Load Defaults'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {showCopyPicker && otherTripsWithTodos.length > 0 && (
          <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 divide-y divide-zinc-200/70 dark:divide-zinc-800 overflow-hidden animate-in fade-in duration-150">
            <div className="px-3.5 py-2 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 flex items-center justify-between">
              <span>{isZh ? '選擇要沿用的旅程待辦（自動去重並重設為未完成）' : 'Import unchecked items from a past trip'}</span>
            </div>
            {otherTripsWithTodos.map((other) => {
              const existing = new Set(todos.map((t) => t.title.trim().toLowerCase()));
              const newCount = (other.todos || []).filter(
                (t) => t.title.trim() && !existing.has(t.title.trim().toLowerCase())
              ).length;
              return (
                <button
                  key={other.id}
                  type="button"
                  disabled={newCount === 0}
                  onClick={() => handleCopyFromTrip(other)}
                  className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/60 disabled:opacity-45 transition cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {other.title}
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                      {other.destination} · {(other.todos || []).length} 項
                    </div>
                  </div>
                  <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300 shrink-0 font-mono tabular-nums">
                    {newCount > 0 ? `+${newCount}` : isZh ? '已全數包含' : 'Included'}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {todos.length > 0 && (
          <div className="w-full bg-zinc-100 dark:bg-zinc-900 h-0.5 overflow-hidden">
            <div
              className="bg-zinc-950 dark:bg-zinc-100 h-full transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        )}

        <div className="-mx-3 sm:-mx-5">
          <RemindersTodoList
            trip={trip}
            lang={lang}
            canEdit={canEdit}
            onUpdateTrip={onUpdateTrip}
            onShowToast={onShowToast}
            requireAuth={requireAuth}
            hideInlineAddRow
            externalAddTrigger={externalAddTrigger}
          />
        </div>
      </div>
    </div>
  );
};
