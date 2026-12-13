import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { cx } from "./ui";

/**
 * Kipli pencere. Odak içeride tutulur, Esc ile kapanır (closeOnEscape false değilse),
 * açılışta initialFocus öğesine odaklanır (silme akışında "Vazgeç").
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  width = 560,
  initialFocus,
  closeOnEscape = true,
  tone = "default",
  labelledBy = "dp-dialog-title",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  initialFocus?: RefObject<HTMLElement | null>;
  closeOnEscape?: boolean;
  tone?: "default" | "danger";
  labelledBy?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    restoreRef.current = document.activeElement as HTMLElement | null;
    const t = window.setTimeout(() => {
      (initialFocus?.current ?? boxRef.current)?.focus();
    }, 30);
    return () => {
      window.clearTimeout(t);
      restoreRef.current?.focus?.();
    };
  }, [open, initialFocus]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape" && closeOnEscape) {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !boxRef.current) return;
    const f = boxRef.current.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    if (f.length === 0) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onKeyDown={onKeyDown}
        >
          <div className="absolute inset-0 bg-black/30 dark:bg-black/50" onClick={closeOnEscape ? onClose : undefined} />
          <motion.div
            ref={boxRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={labelledBy}
            tabIndex={-1}
            className={cx(
              "relative flex max-h-full flex-col overflow-hidden rounded-xl border bg-raised shadow-[var(--shadow-pop)] outline-none",
              tone === "danger" ? "border-danger/40" : "border-line-strong",
            )}
            style={{ width }}
            initial={{ opacity: 0, scale: 0.97, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 4 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="px-6 pt-5 pb-2">
              <h2 id={labelledBy} className="font-display text-[19px] leading-7 font-semibold">
                {title}
              </h2>
            </div>
            <div className="min-h-0 flex-1 overflow-auto px-6 pb-5">{children}</div>
            {footer && <div className="flex items-center justify-end gap-2 border-t border-line bg-sunken px-6 py-3.5">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
