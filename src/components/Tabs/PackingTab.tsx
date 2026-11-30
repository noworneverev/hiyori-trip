import React, { useMemo } from 'react';
import { Trip, TodoItem } from '../../types/itinerary';
import { Language } from '../../utils/i18n';
import { CheckSquare, ListPlus } from 'lucide-react';
import { RemindersTodoList } from '../Todos/RemindersTodoList';

interface PackingTabProps {
  trip: Trip;
  lang: Language;
  canEdit?: boolean;
  onUpdateTrip: (updatedTrip: Trip) => void;
  requireAuth?: (action: () => void, reason?: string) => boolean;
  externalAddTrigger?: number;
}

const DEFAULT_TODOS: Array<Omit<TodoItem, 'id'>> = [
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

export const PackingTab: React.FC<PackingTabProps> = ({
  trip,
  lang,
  canEdit = true,
  onUpdateTrip,
  requireAuth,
  externalAddTrigger = 0,
}) => {
  const isZh = lang === 'zh' || lang === 'zh-CN';
  const todos = trip.todos || [];

  const completedTodos = useMemo(() => todos.filter((t) => t.completed), [todos]);
  const progressPercent =
    todos.length > 0 ? Math.round((completedTodos.length / todos.length) * 100) : 0;

  const hasMissingDefaults = useMemo(() => {
    const existing = new Set(todos.map((t) => t.title));
    return DEFAULT_TODOS.some((d) => !existing.has(d.title));
  }, [todos]);

  const handleLoadRecommendedTodos = () => {
    if (!canEdit) return;
    if (
      requireAuth &&
      !requireAuth(handleLoadRecommendedTodos, isZh ? '載入建議清單' : 'Load default checklist')
    ) {
      return;
    }
    const existing = new Set(todos.map((t) => t.title));
    const additions: TodoItem[] = DEFAULT_TODOS.filter((t) => !existing.has(t.title)).map((t, idx) => ({
      ...t,
      id: `todo-rec-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    }));
    if (additions.length === 0) return;
    onUpdateTrip({ ...trip, todos: [...todos, ...additions], updatedAt: Date.now() });
  };

  return (
    <div className="relative pb-24 max-w-2xl">
      {/* Open Things 3 / Apple Reminders Editorial List (No outer card box, no icon square) */}
      <div className="space-y-4">
        <div className="flex items-end justify-between gap-3 pb-3 border-b border-zinc-200/80 dark:border-zinc-800/80">
          <div className="min-w-0">
            <h3 className="text-xl font-semibold tracking-[-0.02em] text-zinc-950 dark:text-white leading-tight">
              {isZh ? '待辦清單' : 'To-Do List'}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums mt-1">
              {completedTodos.length} / {todos.length} {isZh ? '已完成' : 'done'} · {progressPercent}%
            </p>
          </div>

          {canEdit && hasMissingDefaults && (
            <button
              type="button"
              onClick={handleLoadRecommendedTodos}
              className="text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 pb-0.5"
            >
              <ListPlus className="w-3.5 h-3.5" />
              <span>{isZh ? '載入常用清單' : 'Load Defaults'}</span>
            </button>
          )}
        </div>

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
            requireAuth={requireAuth}
            hideInlineAddRow
            externalAddTrigger={externalAddTrigger}
          />
        </div>
      </div>
    </div>
  );
};
