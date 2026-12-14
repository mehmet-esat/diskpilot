import { forwardRef, useId, type ButtonHTMLAttributes, type ReactNode } from "react";
import { motion } from "motion/react";
import { Checkmark12Filled, Subtract12Filled } from "@fluentui/react-icons";

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

// ------------------------------------------------------------ Button

type Variant = "primary" | "secondary" | "subtle" | "danger" | "danger-subtle";
type Size = "sm" | "md" | "lg";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  busy?: boolean;
}

const variants: Record<Variant, string> = {
  primary: "btn-primary text-on-accent active:scale-[0.98] disabled:text-ink-3",
  secondary: "btn-glass text-ink active:scale-[0.98] disabled:text-ink-3",
  subtle: "text-ink hover:bg-hover active:bg-press disabled:text-ink-3",
  danger: "btn-danger text-white hover:brightness-110 active:scale-[0.98] disabled:text-ink-3",
  "danger-subtle": "text-danger hover:bg-danger-soft active:bg-danger-soft disabled:text-ink-3",
};

const sizes: Record<Size, string> = {
  sm: "h-7 px-3 text-[13px] gap-1.5 rounded-full",
  md: "h-8 px-3.5 text-sm gap-2 rounded-full",
  lg: "h-10 px-5 text-[15px] gap-2 rounded-full font-semibold",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", icon, busy, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      className={cx(
        "inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-[background,box-shadow,filter,transform,color] duration-150 select-none disabled:cursor-not-allowed",
        variants[variant],
        sizes[size],
        className,
      )}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy ? <Spinner size={14} /> : icon}
      {children}
    </button>
  );
});

export function IconButton({
  label,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={cx(
        "inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-hover hover:text-ink active:bg-press disabled:opacity-40",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

// ------------------------------------------------------------ Checkbox

export function Checkbox({
  checked,
  indeterminate,
  onChange,
  label,
  disabled,
  className,
  title,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (v: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  className?: string;
  title?: string;
}) {
  const on = checked || indeterminate;
  return (
    <label
      className={cx("inline-flex items-center gap-2.5", disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer", className)}
      title={title}
      onClick={(e) => e.stopPropagation()}
    >
      <span className="relative inline-flex">
        <input
          type="checkbox"
          className="peer absolute inset-0 m-0 cursor-[inherit] opacity-0"
          checked={checked}
          disabled={disabled}
          aria-checked={indeterminate ? "mixed" : checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span
          aria-hidden
          className={cx(
            "flex h-[18px] w-[18px] items-center justify-center rounded-[6px] border transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
            on
              ? "btn-primary border-transparent text-white"
              : "border-ink-3/70 bg-[color-mix(in_srgb,var(--raised),transparent_20%)] shadow-[inset_0_1px_2px_rgba(20,30,60,0.08)]",
          )}
        >
          {indeterminate ? <Subtract12Filled /> : checked ? <Checkmark12Filled /> : null}
        </span>
      </span>
      {label != null && <span className="text-sm">{label}</span>}
    </label>
  );
}

// ------------------------------------------------------------ Badge

type Tone = "neutral" | "accent" | "danger" | "warn" | "ok";
const tones: Record<Tone, string> = {
  neutral: "bg-sunken text-ink-2",
  accent: "bg-accent-soft text-accent",
  danger: "bg-danger-soft text-danger",
  warn: "bg-warn-soft text-warn",
  ok: "bg-ok-soft text-ok",
};

export function Badge({ tone = "neutral", children, icon, title }: { tone?: Tone; children: ReactNode; icon?: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={cx("inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap", tones[tone])}
    >
      {icon}
      {children}
    </span>
  );
}

// ------------------------------------------------------------ Progress & Spinner

export function ProgressBar({ value, indeterminate, tone = "accent", className }: { value?: number; indeterminate?: boolean; tone?: "accent" | "danger"; className?: string }) {
  const color = tone === "danger" ? "bg-danger" : "fill-accent";
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(value ?? 0)}
      className={cx("relative h-1.5 w-full overflow-hidden rounded-full bg-sunken", className)}
    >
      {indeterminate ? (
        <div className={cx("dp-indeterminate absolute inset-y-0 w-2/5 rounded-full", color)} />
      ) : (
        <div className={cx("h-full rounded-full transition-[width] duration-300", color)} style={{ width: `${Math.min(100, Math.max(0, value ?? 0))}%` }} />
      )}
    </div>
  );
}

export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" className={cx("dp-spin shrink-0", className)} aria-hidden>
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1.75" />
      <path d="M8 1.75a6.25 6.25 0 0 1 6.25 6.25" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

// ------------------------------------------------------------ Segmented

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; icon?: ReactNode }[];
  onChange: (v: T) => void;
  label: string;
}) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full bg-sunken p-[3px] shadow-[inset_0_1px_2px_rgba(20,30,60,0.08)]">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cx(
              "relative inline-flex h-7 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium whitespace-nowrap transition-colors",
              active ? "text-ink" : "text-ink-2 hover:text-ink",
            )}
          >
            {/* Seçimi taşıyan cam kabarcık sekmeler arasında akar */}
            {active && (
              <motion.span
                layoutId={`seg-${id}`}
                className="glass-bubble absolute inset-0 rounded-full"
                transition={{ type: "spring", stiffness: 480, damping: 34, mass: 0.8 }}
              />
            )}
            <span className="relative inline-flex items-center gap-1.5">
              {o.icon}
              {o.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------ Panel & EmptyState

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("glass-card rim rounded-xl", className)}>{children}</section>;
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="glass-card rim mb-5 flex h-14 w-14 items-center justify-center rounded-[18px] text-[26px] text-accent">{icon}</div>
      <h3 className="font-display text-base font-semibold">{title}</h3>
      {body && <p className="mt-1.5 max-w-[46ch] text-sm text-ink-2">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** Boyut çubuğu: satırlardaki yüzde göstergesi */
export function SizeBar({ pct, className }: { pct: number; className?: string }) {
  return (
    <div className={cx("h-1.5 w-full overflow-hidden rounded-full bg-sunken", className)} aria-hidden>
      <div className="fill-accent h-full rounded-full opacity-90" style={{ width: `${Math.max(pct > 0 ? 1.5 : 0, Math.min(100, pct))}%` }} />
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border border-line-strong bg-sunken px-1.5 py-px font-sans text-[11px] text-ink-2">{children}</kbd>;
}
