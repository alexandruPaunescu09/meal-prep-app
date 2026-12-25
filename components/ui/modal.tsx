"use client";

import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { ConfirmContext } from "./confirm-context";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  /** Rendered as <h2>, wired to aria-labelledby. */
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  /** Rendered in a sticky footer (buttons). */
  footer?: React.ReactNode;
  /** sm 24rem | md 32rem (default) | lg 42rem | xl 56rem */
  size?: "sm" | "md" | "lg" | "xl";
  /** 'sheet' = bottom sheet on mobile, centered on md+ (customer portal). */
  variant?: "center" | "sheet";
  /** Click on the dimmed backdrop closes (default true). */
  closeOnBackdrop?: boolean;
  /** When true, Escape/backdrop/X ask "Discard unsaved changes?" first. */
  dirty?: boolean;
  /** Element to focus on open; default = first focusable in body/footer. */
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  /** Internal: stacking layer. Only ConfirmProvider uses 'confirm'. */
  layer?: "modal" | "confirm";
}

const SIZE: Record<NonNullable<ModalProps["size"]>, string> = {
  sm: "md:max-w-sm",
  md: "md:max-w-lg",
  lg: "md:max-w-2xl",
  xl: "md:max-w-4xl",
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const subscribeNoop = () => () => {};

function visible(el: HTMLElement) {
  return el.getClientRects().length > 0;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  variant = "center",
  closeOnBackdrop = true,
  dirty = false,
  initialFocusRef,
  layer = "modal",
}: ModalProps) {
  // true on the client, false during SSR -> portal only after hydration.
  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const id = useId();
  const titleId = `${id}-title`;
  const descId = `${id}-desc`;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const confirmApi = useContext(ConfirmContext);

  // Keep latest props in refs so dialog event handlers stay stable.
  const onCloseRef = useRef(onClose);
  const dirtyRef = useRef(dirty);
  const backdropRef = useRef(closeOnBackdrop);
  const initialFocusRefRef = useRef(initialFocusRef);
  const confirmRef = useRef(confirmApi);
  useEffect(() => {
    onCloseRef.current = onClose;
    dirtyRef.current = dirty;
    backdropRef.current = closeOnBackdrop;
    initialFocusRefRef.current = initialFocusRef;
    confirmRef.current = confirmApi;
  });

  const asking = useRef(false);
  const closingIntentionally = useRef(false);
  const requestClose = useCallback(async () => {
    if (asking.current) return;
    if (dirtyRef.current && confirmRef.current) {
      asking.current = true;
      const ok = await confirmRef.current.confirm({
        title: "Discard unsaved changes?",
        message: "Your changes will be lost.",
        confirmLabel: "Discard",
        cancelLabel: "Keep editing",
        tone: "danger",
      });
      asking.current = false;
      if (!ok) return;
    }
    closingIntentionally.current = true;
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    onCloseRef.current();
  }, []);

  useEffect(() => {
    if (!open || !mounted) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    closingIntentionally.current = false;
    if (!dialog.open) {
      dialog.showModal();
    }

    // Focus the requested control (e.g. Cancel on destructive confirms) or the first body control.
    const focusInitial = () => {
      const explicit = initialFocusRefRef.current?.current;
      if (explicit) {
        explicit.focus();
        return;
      }
      const pick = (root: HTMLElement | null) =>
        root
          ? Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).find(visible)
          : undefined;
      (
        pick(bodyRef.current) ||
        pick(footerRef.current) ||
        dialog
      ).focus();
    };
    focusInitial();
    const raf = requestAnimationFrame(focusInitial);
    const retry = setTimeout(() => {
      if (dialog.open && !dialog.contains(document.activeElement)) focusInitial();
    }, 250);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(retry);
      if (dialog.open) dialog.close();
    };
  }, [open, mounted]);

  if (!open || !mounted) return null;

  const sheet = variant === "sheet";
  const z = layer === "confirm" ? "z-[60]" : "z-50";
  // Keep Escape routed through onCancel for dirty/non-dirty dialogs, and disable
  // direct UA light-dismiss on dirty modals so our backdrop handler prompts first.
  const closedBy = dirty ? "none" : closeOnBackdrop ? "any" : "closerequest";

  return createPortal(
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      {...({ closedby: closedBy } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      onCancel={(e) => {
        e.preventDefault();
        void requestClose();
      }}
      onClose={() => {
        if (!closingIntentionally.current) {
          onCloseRef.current();
        }
      }}
      onKeyDown={(e) => {
        if (dirty && e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault();
          e.stopPropagation();
          void requestClose();
        }
      }}
      onMouseDown={(e) => {
        if (!backdropRef.current || e.target !== e.currentTarget) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const outside =
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom;
        if (outside) {
          e.preventDefault();
          void requestClose();
        }
      }}
      className={`ui-modal ${z} flex-col border-0 bg-white p-0 shadow-xl outline-none w-full ${
        SIZE[size]
      } ${
        sheet
          ? "mt-auto mb-0 mx-auto max-w-full max-h-[90dvh] rounded-t-2xl md:my-auto md:max-h-[90vh] md:rounded-xl ui-sheet-up"
          : "m-auto max-h-[90vh] w-[calc(100%-2rem)] rounded-xl ui-pop-in"
      }`}
    >
      {sheet && (
        <div
          aria-hidden="true"
          className="mx-auto mt-2.5 -mb-1 h-1 w-10 shrink-0 rounded-full bg-stone-300 md:hidden"
        />
      )}
      <div className="flex items-start justify-between gap-3 border-b border-stone-200 px-5 py-4">
        <div className="min-w-0">
          <h2 id={titleId} className="text-lg font-semibold text-stone-900">
            {title}
          </h2>
          {description && (
            <p id={descId} className="mt-0.5 text-sm text-stone-500">
              {description}
            </p>
          )}
        </div>
        <button
          type="button"
          aria-label="Close"
          title="Close"
          onClick={() => void requestClose()}
          className="-mr-2 -mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-2 focus-visible:outline-emerald-700 md:h-8 md:w-8"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div
        ref={bodyRef}
        className={`flex-1 overflow-y-auto overscroll-contain px-5 py-4 ${
          footer ? "" : sheet ? "pb-[max(1rem,env(safe-area-inset-bottom))]" : ""
        }`}
      >
        {children}
      </div>
      {footer && (
        <div
          ref={footerRef}
          className={`sticky bottom-0 flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-stone-200 bg-white px-5 py-3 ${
            sheet ? "pb-[max(0.75rem,env(safe-area-inset-bottom))]" : ""
          }`}
        >
          {footer}
        </div>
      )}
    </dialog>,
    document.body
  );
}
