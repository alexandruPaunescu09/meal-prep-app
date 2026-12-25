"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, Wrench } from "lucide-react";

export interface ToolsMenuItem {
  label: string;
  icon?: React.ReactNode;
  /** Navigates when set. */
  href?: string;
  /** Runs when set (and no href). */
  onClick?: () => void;
}

const subscribeNoop = () => () => {};
const getSupportsPopover = () =>
  typeof HTMLElement !== "undefined" && Object.hasOwn(HTMLElement.prototype, "popover");

/** Small "Tools" popover menu using the native Popover API with keyboard navigation and clear focus rings. */
export function ToolsMenu({ items, label = "Tools" }: { items: ToolsMenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const [fallbackPos, setFallbackPos] = useState<{ top: number; right: number } | null>(null);
  const supportsPopover = useSyncExternalStore(subscribeNoop, getSupportsPopover, () => false);

  const hideMenu = useCallback(() => {
    const menu = menuRef.current;
    if (supportsPopover && menu && typeof menu.hidePopover === "function" && menu.matches(":popover-open")) {
      menu.hidePopover();
    } else {
      setOpen(false);
    }
  }, [supportsPopover]);

  useEffect(() => {
    const menu = menuRef.current;
    if (!menu || !supportsPopover) return;
    const onToggle = (e: Event) => {
      const nextOpen = (e as ToggleEvent).newState === "open";
      setOpen(nextOpen);
      if (nextOpen) {
        if (!CSS.supports?.("position-area", "block-end") && buttonRef.current) {
          const rect = buttonRef.current.getBoundingClientRect();
          setFallbackPos({
            top: Math.round(rect.bottom + 4),
            right: Math.max(8, Math.round(window.innerWidth - rect.right)),
          });
        } else {
          setFallbackPos(null);
        }
        menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
      }
    };
    menu.addEventListener("toggle", onToggle);
    return () => menu.removeEventListener("toggle", onToggle);
  }, [supportsPopover]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        hideMenu();
        buttonRef.current?.focus();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const els = Array.from(
          menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
        );
        if (els.length === 0) return;
        e.preventDefault();
        const i = els.indexOf(document.activeElement as HTMLElement);
        const next = e.key === "ArrowDown" ? (i + 1) % els.length : (i - 1 + els.length) % els.length;
        els[next].focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!supportsPopover && !rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onReposition = () => {
      if (supportsPopover && !CSS.supports?.("position-area", "block-end") && buttonRef.current) {
        const rect = buttonRef.current.getBoundingClientRect();
        setFallbackPos({
          top: Math.round(rect.bottom + 4),
          right: Math.max(8, Math.round(window.innerWidth - rect.right)),
        });
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, supportsPopover, hideMenu]);

  const itemCls =
    "flex w-full items-center gap-2 px-3 py-2 text-sm text-left text-stone-700 hover:bg-stone-50 focus-visible:bg-emerald-50 focus-visible:text-emerald-900 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-700";

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        {...(supportsPopover ? ({ popovertarget: menuId } as React.ButtonHTMLAttributes<HTMLButtonElement>) : {})}
        onClick={
          supportsPopover
            ? undefined
            : () => {
                setOpen((o) => {
                  const next = !o;
                  if (next) {
                    requestAnimationFrame(() =>
                      menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
                    );
                  }
                  return next;
                });
              }
        }
        className="flex items-center gap-2 px-3 py-2 bg-white border border-stone-300 text-stone-700 font-medium rounded-lg hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-emerald-700 text-sm"
      >
        <Wrench className="w-4 h-4" aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <div
        ref={menuRef}
        id={menuId}
        role="menu"
        aria-label={label}
        {...(supportsPopover ? ({ popover: "auto" } as React.HTMLAttributes<HTMLDivElement>) : {})}
        style={
          supportsPopover && fallbackPos
            ? { position: "fixed", inset: "auto", margin: 0, top: fallbackPos.top, right: fallbackPos.right }
            : undefined
        }
        className={
          supportsPopover
            ? "ui-anchored-menu w-56 rounded-lg border border-stone-200 bg-white py-1 shadow-lg"
            : open
              ? "absolute right-0 z-30 mt-1 w-56 rounded-lg border border-stone-200 bg-white py-1 shadow-lg"
              : "hidden"
        }
      >
        {items.map((item) =>
          item.href ? (
            <Link
              key={item.label}
              href={item.href}
              role="menuitem"
              onClick={hideMenu}
              className={itemCls}
            >
              {item.icon}
              {item.label}
            </Link>
          ) : (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                hideMenu();
                buttonRef.current?.focus();
                item.onClick?.();
              }}
              className={itemCls}
            >
              {item.icon}
              {item.label}
            </button>
          ),
        )}
      </div>
    </div>
  );
}
