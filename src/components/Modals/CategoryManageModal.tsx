import React, { useState } from 'react';
import {
  IosModalSheet,
  IosNavBar,
  IosInsetGroup,
} from '../UI/IosPrimitives';
import { DEFAULT_EXPENSE_CATEGORIES } from '../Expenses/expenseMeta';
import { Plus, Pencil, Trash2, Check, X, Tag, RotateCcw } from 'lucide-react';

interface CategoryManageModalProps {
  customCategories: string[];
  customCategoryLabels?: Record<string, string>;
  categoryUsageCounts?: Record<string, number>;
  onAddCategory: (categoryName: string) => void;
  onRenameCategory: (oldKey: string, newName: string) => void;
  onDeleteCategory: (categoryKey: string) => void;
  onClose: () => void;
}

const QUICK_CUSTOM_CATEGORY_SUGGESTIONS = [
  '溫泉',
  '藥妝',
  '扭蛋',
  '居酒屋',
  '代購',
  '御守',
];

export const CategoryManageModal: React.FC<CategoryManageModalProps> = ({
  customCategories,
  customCategoryLabels = {},
  categoryUsageCounts = {},
  onAddCategory,
  onRenameCategory,
  onDeleteCategory,
  onClose,
}) => {
  const [newCatName, setNewCatName] = useState('');
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [deleteConfirmKey, setDeleteConfirmKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const defaultEntries = Object.entries(DEFAULT_EXPENSE_CATEGORIES);

  const isDuplicateName = (candidate: string, excludeKey?: string): boolean => {
    const normalized = candidate.trim().toLowerCase();
    if (!normalized) return false;
    if (
      defaultEntries.some(
        ([k, meta]) =>
          k !== excludeKey &&
          (k.toLowerCase() === normalized ||
            (customCategoryLabels[k] || meta.label).trim().toLowerCase() === normalized)
      )
    ) {
      return true;
    }
    return customCategories.some(
      (k) =>
        k !== excludeKey &&
        (k.toLowerCase() === normalized ||
          (customCategoryLabels[k] || k).trim().toLowerCase() === normalized)
    );
  };

  const handleCreateName = (rawName: string) => {
    const trimmed = rawName.trim();
    if (!trimmed) return;
    if (isDuplicateName(trimmed)) {
      setErrorMessage(`「${trimmed}」已存在`);
      return;
    }
    setErrorMessage(null);
    onAddCategory(trimmed);
    setNewCatName('');
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    handleCreateName(newCatName);
  };

  const handleStartEdit = (key: string, currentLabel: string) => {
    setEditingKey(key);
    setEditingName(currentLabel);
    setDeleteConfirmKey(null);
    setErrorMessage(null);
  };

  const handleSaveEdit = (key: string) => {
    const trimmed = editingName.trim();
    const defaultMeta = DEFAULT_EXPENSE_CATEGORIES[key];

    if (!trimmed) {
      if (defaultMeta) {
        // Clearing a default category name restores its original built-in label
        onRenameCategory(key, defaultMeta.label);
      }
      setEditingKey(null);
      setErrorMessage(null);
      return;
    }

    if (isDuplicateName(trimmed, key)) {
      setErrorMessage(`「${trimmed}」已被其他類別使用`);
      return;
    }

    setErrorMessage(null);
    onRenameCategory(key, trimmed);
    setEditingKey(null);
  };

  const availableSuggestions = QUICK_CUSTOM_CATEGORY_SUGGESTIONS.filter(
    (label) => !isDuplicateName(label)
  );

  return (
    <IosModalSheet
      onClose={onClose}
      maxWidthClass="sm:max-w-lg"
      zIndexClass="z-[80]"
      variant="grouped"
      ariaLabel="管理記帳類別"
    >
      <IosNavBar
        title="管理記帳類別"
        leftLabel="關閉"
        onLeftClick={onClose}
        rightLabel="完成"
        onRightClick={onClose}
      />

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-4 sm:p-5 space-y-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
        {errorMessage && (
          <div className="px-3.5 py-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="p-1 text-amber-600 hover:text-amber-800 cursor-pointer"
              aria-label="關閉提示"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 1. Add New Category Group */}
        <IosInsetGroup header="新增類別">
          <form onSubmit={handleCreate} className="px-4 py-2.5 flex items-center gap-2.5 min-h-[52px]">
            <input
              type="text"
              value={newCatName}
              onChange={(e) => {
                setNewCatName(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="新類別名稱"
              className="min-w-0 flex-1 bg-transparent text-[16px] sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none"
            />
            <button
              type="submit"
              disabled={!newCatName.trim()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white disabled:opacity-40 text-white dark:text-zinc-950 font-semibold text-xs flex items-center gap-1 shrink-0 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新增</span>
            </button>
          </form>

          {availableSuggestions.length > 0 && (
            <div className="px-4 py-2.5 flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-semibold text-slate-400 mr-0.5">建議：</span>
              {availableSuggestions.map((label) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => handleCreateName(label)}
                  className="px-2.5 py-1 rounded-full bg-[#FAFAFA] dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/50 border border-[#E4E4E7] dark:border-slate-700 hover:border-teal-500/60 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-300 transition cursor-pointer"
                >
                  + {label}
                </button>
              ))}
            </div>
          )}
        </IosInsetGroup>

        {/* 2. Existing Custom Categories List */}
        <IosInsetGroup
          header={`自訂類別 (${customCategories.length})`}
          footer="改名會更新既有支出；刪除後原支出將歸入「其他」。"
        >
          {customCategories.length === 0 ? (
            <div className="py-7 px-4 text-center text-xs text-slate-400 space-y-1.5">
              <Tag className="w-5 h-5 mx-auto text-slate-300 dark:text-slate-600" />
              <p>尚無自訂類別</p>
            </div>
          ) : (
            customCategories.map((key) => {
              const displayName = customCategoryLabels[key] || key;
              const usageCount = categoryUsageCounts[key] || 0;
              const isEditingThis = editingKey === key;
              const isDeletingThis = deleteConfirmKey === key;

              if (isEditingThis) {
                return (
                  <div
                    key={key}
                    className="px-4 py-2.5 min-h-[52px] bg-amber-50/70 dark:bg-amber-950/30 flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={editingName}
                      onChange={(e) => {
                        setEditingName(e.target.value);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      autoFocus
                      className="min-w-0 flex-1 bg-transparent text-[16px] sm:text-xs font-bold text-slate-900 dark:text-slate-100 outline-none"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveEdit(key);
                        } else if (e.key === 'Escape') {
                          e.stopPropagation();
                          setEditingKey(null);
                          setErrorMessage(null);
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(key)}
                      className="min-h-[38px] px-3 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>儲存</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingKey(null);
                        setErrorMessage(null);
                      }}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                      aria-label="取消編輯"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                );
              }

              if (isDeletingThis) {
                return (
                  <div
                    key={key}
                    className="px-4 py-3 min-h-[52px] bg-rose-50/80 dark:bg-rose-950/35 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="text-rose-800 dark:text-rose-200 font-semibold block truncate">
                        刪除「{displayName}」？
                      </span>
                      {usageCount > 0 && (
                        <span className="text-[11px] text-rose-700/80 dark:text-rose-300/80 block mt-0.5">
                          原 {usageCount} 筆支出將歸入「其他」
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteCategory(key);
                          setDeleteConfirmKey(null);
                        }}
                        className="min-h-[38px] px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer"
                      >
                        刪除
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmKey(null)}
                        className="min-h-[38px] px-2.5 rounded-lg text-slate-600 dark:text-slate-300 font-semibold text-xs hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={key}
                  className="px-4 py-2 min-h-[48px] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <Tag className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                    <span className="text-sm sm:text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {displayName}
                    </span>
                    {usageCount > 0 && (
                      <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0">
                        {usageCount} 筆
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStartEdit(key, displayName)}
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-[#FAFAFA] dark:hover:bg-slate-800 transition cursor-pointer"
                      title="重新命名"
                      aria-label={`重新命名 ${displayName}`}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingKey(null);
                        setDeleteConfirmKey(key);
                      }}
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                      title="刪除類別"
                      aria-label={`刪除 ${displayName}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </IosInsetGroup>

        {/* 3. Built-in Default Categories (All Editable / Renameable + 1-Tap Restore) */}
        <IosInsetGroup
          header={`預設類別 (${defaultEntries.length})`}
          footer="可改名或還原預設名稱。"
        >
          {defaultEntries.map(([key, meta]) => {
            const customLabel = customCategoryLabels[key];
            const displayName = customLabel || meta.label;
            const isCustomized = Boolean(customLabel && customLabel !== meta.label);
            const usageCount = categoryUsageCounts[key] || 0;
            const isEditingThis = editingKey === key;

            if (isEditingThis) {
              return (
                <div
                  key={key}
                  className="px-4 py-2.5 min-h-[52px] bg-amber-50/70 dark:bg-amber-950/30 flex items-center gap-2"
                >
                  <span className={`w-7 h-7 rounded-lg ${meta.bg} flex items-center justify-center shrink-0`}>
                    <meta.Icon className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="text"
                    value={editingName}
                    onChange={(e) => {
                      setEditingName(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder={meta.label}
                    autoFocus
                    className="min-w-0 flex-1 bg-transparent text-[16px] sm:text-xs font-bold text-slate-900 dark:text-slate-100 outline-none"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveEdit(key);
                      } else if (e.key === 'Escape') {
                        e.stopPropagation();
                        setEditingKey(null);
                        setErrorMessage(null);
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => handleSaveEdit(key)}
                    className="min-h-[38px] px-3 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>儲存</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingKey(null);
                      setErrorMessage(null);
                    }}
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                    aria-label="取消編輯"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              );
            }

            return (
              <div
                key={key}
                className="px-4 py-2 min-h-[48px] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className={`w-7 h-7 rounded-lg ${meta.bg} flex items-center justify-center shrink-0`}>
                    <meta.Icon className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="text-sm sm:text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {displayName}
                    </span>
                    {isCustomized && (
                      <span className="text-[10px] text-slate-400 truncate hidden sm:inline">
                        (原：{meta.label})
                      </span>
                    )}
                    {usageCount > 0 && (
                      <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0">
                        {usageCount} 筆
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {isCustomized && (
                    <button
                      type="button"
                      onClick={() => onRenameCategory(key, meta.label)}
                      className="min-h-[36px] px-2 rounded-xl text-[11px] font-semibold text-slate-500 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 flex items-center gap-1 transition cursor-pointer"
                      title={`還原為「${meta.label}」`}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>還原</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleStartEdit(key, displayName)}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-[#FAFAFA] dark:hover:bg-slate-800 transition cursor-pointer"
                    title="修改名稱"
                    aria-label={`修改 ${displayName} 名稱`}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </IosInsetGroup>
      </div>
    </IosModalSheet>
  );
};
