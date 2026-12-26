import { useEffect, useRef, useState } from 'react';

interface ModalLayerEntry {
  id: string;
  onClose: () => void;
  disableEscape?: boolean;
  pushedHistory: boolean;
}

const modalStack: ModalLayerEntry[] = [];
const stackSubscribers = new Set<() => void>();
let globalListenersAttached = false;
// Deterministic set of history-back modal IDs currently unwinding (replaces racy numeric counter + 160ms timeout)
const pendingSyntheticBackIds = new Set<string>();
const pendingSyntheticBackTimers = new Map<string, number>();

function notifyStackSubscribers() {
  stackSubscribers.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  });
}

function handleGlobalKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return;
  if (modalStack.length === 0) return;
  const top = modalStack[modalStack.length - 1];
  if (top.disableEscape) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  top.onClose();
}

function handleGlobalPopState() {
  if (pendingSyntheticBackIds.size > 0) {
    // Consume exactly one expected synthetic history.back() event
    const oldestId = pendingSyntheticBackIds.values().next().value;
    if (oldestId !== undefined) {
      pendingSyntheticBackIds.delete(oldestId);
      const timer = pendingSyntheticBackTimers.get(oldestId);
      if (timer !== undefined) {
        window.clearTimeout(timer);
        pendingSyntheticBackTimers.delete(oldestId);
      }
    }
    return;
  }
  if (modalStack.length === 0) return;
  const top = modalStack[modalStack.length - 1];
  if (top.pushedHistory) {
    top.pushedHistory = false;
  }
  if (!top.disableEscape) {
    top.onClose();
  }
}

function ensureGlobalListeners() {
  if (globalListenersAttached || typeof window === 'undefined') return;
  globalListenersAttached = true;
  window.addEventListener('keydown', handleGlobalKeyDown);
  window.addEventListener('popstate', handleGlobalPopState);
}

/**
 * Reactive hook returning true whenever ANY modal, bottom sheet, action sheet, or lightbox
 * is registered on the global modal stack. Used to cleanly unmount portaled + FABs!
 */
export function useHasActiveModalLayer(): boolean {
  const [hasModal, setHasModal] = useState<boolean>(() => modalStack.length > 0);
  useEffect(() => {
    const sync = () => setHasModal(modalStack.length > 0);
    sync();
    stackSubscribers.add(sync);
    return () => {
      stackSubscribers.delete(sync);
    };
  }, []);
  return hasModal;
}

/**
 * Registers an open modal/sheet onto a LIFO stack so:
 * 1. Pressing Escape ONLY closes the topmost modal (never cascades through stacked modals).
 * 2. Mobile hardware Back / iOS edge-swipe Back dismisses the topmost sheet instead of exiting the PWA.
 * 3. Modal-to-Modal handoffs & simultaneous unmounts unwind history cleanly without racing pops.
 */
export function useModalLayer(
  isOpen: boolean,
  onClose: () => void,
  options?: { disableEscape?: boolean; enableHistoryBack?: boolean }
) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const disableEscape = Boolean(options?.disableEscape);
  const enableHistoryBack = options?.enableHistoryBack !== false && !disableEscape;

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    ensureGlobalListeners();

    const id = `modal-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let pushedHistory = false;

    if (enableHistoryBack && typeof window.history?.pushState === 'function') {
      try {
        if (modalStack.length === 0 && window.history.state?.__hiyoriModalId) {
          window.history.replaceState({ ...(window.history.state || {}), __hiyoriModalId: id }, '');
        } else {
          window.history.pushState({ ...(window.history.state || {}), __hiyoriModalId: id }, '');
        }
        pushedHistory = true;
      } catch {
        pushedHistory = false;
      }
    }

    const entry: ModalLayerEntry = {
      id,
      onClose: () => onCloseRef.current(),
      disableEscape,
      pushedHistory,
    };

    modalStack.push(entry);
    notifyStackSubscribers();

    return () => {
      const idx = modalStack.findIndex((m) => m.id === id);
      if (idx !== -1) {
        const [removed] = modalStack.splice(idx, 1);
        notifyStackSubscribers();

        if (removed.pushedHistory) {
          window.setTimeout(() => {
            if (window.history.state && window.history.state.__hiyoriModalId === id) {
              pendingSyntheticBackIds.add(id);
              const safetyTimer = window.setTimeout(() => {
                pendingSyntheticBackIds.delete(id);
                pendingSyntheticBackTimers.delete(id);
              }, 500);
              pendingSyntheticBackTimers.set(id, safetyTimer);
              try {
                window.history.back();
              } catch {
                pendingSyntheticBackIds.delete(id);
                window.clearTimeout(safetyTimer);
                pendingSyntheticBackTimers.delete(id);
              }
            }
          }, 0);
        }
      }
    };
  }, [isOpen, disableEscape, enableHistoryBack]);
}
