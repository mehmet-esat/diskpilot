import { AnimatePresence, motion } from "motion/react";
import {
  CheckmarkCircle20Filled,
  Dismiss16Regular,
  ErrorCircle20Regular,
  Info16Regular,
  Warning20Regular,
} from "@fluentui/react-icons";
import { useToasts } from "../store";
import { cx } from "./ui";

const icon = {
  success: <CheckmarkCircle20Filled className="text-ok" />,
  error: <ErrorCircle20Regular className="text-danger" />,
  warning: <Warning20Regular className="text-warn" />,
  info: <Info16Regular className="text-accent" />,
};

export function Toasts() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="pointer-events-none fixed right-5 bottom-5 z-[60] flex w-[380px] flex-col gap-2" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            role={t.kind === "error" ? "alert" : "status"}
            className={cx(
              "pointer-events-auto flex items-start gap-3 rounded-lg border border-line-strong bg-raised px-4 py-3 shadow-[var(--shadow-pop)]",
            )}
          >
            <span className="mt-0.5 text-[20px]">{icon[t.kind]}</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{t.title}</p>
              {t.detail && <p className="mt-0.5 text-[13px] break-words text-ink-2">{t.detail}</p>}
            </div>
            <button
              aria-label="Bildirimi kapat"
              onClick={() => dismiss(t.id)}
              className="-mr-1 rounded p-1 text-ink-3 hover:bg-hover hover:text-ink"
            >
              <Dismiss16Regular />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
