"use client";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowUpRight,
  Check,
  Copy,
  Inbox,
  RefreshCw,
  X,
  AlertTriangle,
  LoaderCircle,
} from "lucide-react";
import { useState, type ReactNode, type ComponentPropsWithRef } from "react";
export function Button({
  children,
  className = "",
  busy = false,
  ...props
}: ComponentPropsWithRef<"button"> & { busy?: boolean }) {
  return (
    <button
      {...props}
      disabled={busy || props.disabled}
      aria-busy={busy}
      className={`button ${className}`}
    >
      {busy && <LoaderCircle size={16} className="spin" />}
      {children}
    </button>
  );
}
export function Pill({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return <span className={`pill ${tone}`}>{children}</span>;
}
export function PageTitle({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-title">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="lede">{description}</p>
      </div>
      {action}
    </header>
  );
}
export function Panel({
  children,
  className = "",
  title,
  action,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
  action?: ReactNode;
}) {
  return (
    <section className={`panel ${className}`}>
      {title && (
        <div className="panel-heading">
          <h2>{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export function Empty({
  title,
  children,
  href,
  label,
}: {
  title: string;
  children: ReactNode;
  href?: string;
  label?: string;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Inbox />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
      {href && (
        <Link className="button secondary" href={href}>
          {label}
          <ArrowUpRight size={16} />
        </Link>
      )}
    </div>
  );
}
export function ErrorBox({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  return (
    <div role="alert" className="notice danger">
      <AlertTriangle size={18} />
      <div>
        <strong>We couldn’t complete that request</strong>
        <p>{error instanceof Error ? error.message : String(error)}</p>
        {retry && (
          <Button className="secondary" onClick={retry}>
            <RefreshCw size={15} />
            Try again
          </Button>
        )}
      </div>
    </div>
  );
}
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div
      className="skeleton-grid"
      role="status"
      aria-label="Loading content"
      aria-busy="true"
    >
      {Array.from({ length: rows }, (_, i) => (
        <div className="skeleton" key={i}>
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}
export function CopyButton({
  value,
  label = "Copy",
}: {
  value: string;
  label?: string;
}) {
  const [state, setState] = useState("");
  return (
    <Button
      className="icon-button ghost"
      aria-label={`${label}: ${value}`}
      title={state || label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setState("Copied");
          setTimeout(() => setState(""), 2000);
        } catch {
          setState("Copy failed");
        }
      }}
    >
      {state === "Copied" ? <Check size={16} /> : <Copy size={16} />}
      <span className="sr-only" role="status">
        {state}
      </span>
    </Button>
  );
}
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-overlay" />
        <Dialog.Content className="modal">
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description>{description}</Dialog.Description>
          <Dialog.Close
            className="modal-close icon-button"
            aria-label="Close dialog"
          >
            <X size={20} />
          </Dialog.Close>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Field({
  label,
  hint,
  children,
  error,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  error?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
      {error && (
        <small role="alert" className="error-text">
          {error}
        </small>
      )}
    </label>
  );
}
export function Stat({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </div>
  );
}
export function Details({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="details">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function IndexStatus({
  data,
}: {
  data?: { asOfLedger: number; stale: boolean; coverageGap: boolean };
}) {
  return data ? (
    <p className="index-status">
      <span className={`status-dot ${data.stale ? "warning" : ""}`} />
      Indexed through ledger {data.asOfLedger.toLocaleString()}
      {data.stale ? " · Catching up — signing uses fresh chain state" : ""}
      {data.coverageGap ? " · Partial event history" : ""}
    </p>
  ) : null;
}
