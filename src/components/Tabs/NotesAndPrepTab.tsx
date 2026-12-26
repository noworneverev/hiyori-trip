import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Trip } from '../../types/itinerary';
import { Language } from '../../utils/i18n';
import { PackingTab } from './PackingTab';
import { BookingVaultView } from '../Vault/BookingVaultView';
import { triggerHaptic } from '../../utils/pwaUpdater';
import { useHasActiveModalLayer } from '../../hooks/useModalHistory';
import { CheckSquare, Ticket, Plus } from 'lucide-react';

interface NotesAndPrepTabProps {
  trip: Trip;
  allTrips?: Trip[];
  lang: Language;
  canEdit?: boolean;
  onUpdateTrip: (updatedTrip: Trip) => void;
  onShowToast?: (message: string, options?: { undoLabel?: string; onUndo?: () => void }) => void;
  requireAuth?: (action: () => void, reason?: string) => boolean;
  onJumpToDay?: (dayNumber: number) => void;
  requestedSubTab?: { tab: 'checklist' | 'bookings'; nonce: number } | null;
}

export const NotesAndPrepTab: React.FC<NotesAndPrepTabProps> = ({
  trip,
  allTrips,
  lang,
  canEdit = true,
  onUpdateTrip,
  onShowToast,
  requireAuth,
  onJumpToDay,
  requestedSubTab = null,
}) => {
  const [subTab, setSubTab] = useState<'checklist' | 'bookings'>(requestedSubTab?.tab || 'checklist');

  useEffect(() => {
    if (requestedSubTab?.tab) {
      setSubTab(requestedSubTab.tab);
    }
  }, [requestedSubTab?.tab, requestedSubTab?.nonce]);
  const [addTodoTrigger, setAddTodoTrigger] = useState(0);
  const [addBookingTrigger, setAddBookingTrigger] = useState(0);
  const hasActiveModal = useHasActiveModalLayer();
  const isZh = lang === 'zh' || lang === 'zh-CN';

  const pendingTodosCount = useMemo(
    () => (trip.todos || []).filter((t) => !t.completed).length,
    [trip.todos]
  );

  const totalBookingCount = useMemo(() => {
    const voucherCodes = new Set<string>();
    const standalone = (trip.bookings || []).length;
    (trip.bookings || []).forEach((b) => {
      const code = (b.bookingCode || '').trim().toUpperCase();
      if (code) voucherCodes.add(code);
    });
    const seenItinCodes = new Set<string>();
    let inDays = 0;
    (trip.days || []).forEach((d) => {
      (d.items || []).forEach((it) => {
        const code = (it.bookingCode || '').trim().toUpperCase();
        if (!code || voucherCodes.has(code) || seenItinCodes.has(code)) return;
        seenItinCodes.add(code);
        inDays += 1;
      });
    });
    return standalone + inDays;
  }, [trip.bookings, trip.days]);

  const handleFabClick = () => {
    if (!canEdit) return;
    triggerHaptic(10);
    if (subTab === 'checklist') {
      setAddTodoTrigger((n) => n + 1);
    } else {
      setAddBookingTrigger((n) => n + 1);
    }
  };

  return (
    <div className="space-y-6">
      {/* Clean Underline Sub-Tabs: 待辦清單 / 預約憑證 + Desktop Primary CTA */}
      <div className="flex items-center justify-between gap-3 border-b border-zinc-200/80 dark:border-zinc-800/80">
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => setSubTab('checklist')}
            className={`relative pb-2.5 text-sm transition whitespace-nowrap cursor-pointer ${
              subTab === 'checklist'
                ? 'text-zinc-950 dark:text-white font-semibold'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 font-medium'
            }`}
          >
            <span>{isZh ? '待辦清單' : 'To-Do List'}</span>
            {pendingTodosCount > 0 && (
              <span className="ml-1.5 font-mono tabular-nums text-xs text-zinc-400 dark:text-zinc-500">
                {pendingTodosCount}
              </span>
            )}
            {subTab === 'checklist' && (
              <span className="absolute inset-x-0 bottom-[-1px] h-[2px] bg-zinc-950 dark:bg-white rounded-full" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('bookings')}
            className={`relative pb-2.5 text-sm transition whitespace-nowrap cursor-pointer ${
              subTab === 'bookings'
                ? 'text-zinc-950 dark:text-white font-semibold'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 font-medium'
            }`}
          >
            <span>{isZh ? '預約憑證' : 'Vault'}</span>
            {totalBookingCount > 0 && (
              <span className="ml-1.5 font-mono tabular-nums text-xs text-zinc-400 dark:text-zinc-500">
                {totalBookingCount}
              </span>
            )}
            {subTab === 'bookings' && (
              <span className="absolute inset-x-0 bottom-[-1px] h-[2px] bg-zinc-950 dark:bg-white rounded-full" />
            )}
          </button>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={handleFabClick}
            className="hidden sm:inline-flex min-h-[34px] px-3.5 py-1.5 mb-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold items-center gap-1.5 transition cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>
              {subTab === 'checklist'
                ? isZh ? '新增待辦' : 'Add To-Do'
                : isZh ? '新增憑證' : 'Add Voucher'}
            </span>
          </button>
        )}
      </div>

      {subTab === 'checklist' ? (
        <PackingTab
          trip={trip}
          allTrips={allTrips}
          lang={lang}
          canEdit={canEdit}
          onUpdateTrip={onUpdateTrip}
          onShowToast={onShowToast}
          requireAuth={requireAuth}
          externalAddTrigger={addTodoTrigger}
        />
      ) : (
        <BookingVaultView
          trip={trip}
          lang={lang}
          canEdit={canEdit}
          onUpdateTrip={onUpdateTrip}
          onShowToast={onShowToast}
          requireAuth={requireAuth}
          onJumpToDay={onJumpToDay}
          hideInlineAddButton
          externalAddTrigger={addBookingTrigger}
        />
      )}

      {/* Bottom-Right Floating Action Button (+) for Adding Todo / Booking Voucher */}
      {canEdit &&
        !hasActiveModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <button
            type="button"
            onClick={handleFabClick}
            aria-label={
              subTab === 'checklist'
                ? isZh ? '新增待辦事項' : 'Add to-do'
                : isZh ? '新增預約憑證' : 'Add voucher'
            }
            title={
              subTab === 'checklist'
                ? isZh ? '新增待辦' : 'Add to-do'
                : isZh ? '新增預約憑證' : 'Add voucher'
            }
            className="sm:hidden fixed right-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] z-40 w-13 h-13 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 shadow-lg flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
          >
            <Plus className="w-6 h-6 stroke-[2.5]" />
          </button>,
          document.body
        )}
    </div>
  );
};
