"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  ArrowUpRight,
  Bell,
  BookOpen,
  Boxes,
  ChevronRight,
  Compass,
  HelpCircle,
  LayoutDashboard,
  Menu,
  Radio,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Wallet,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useWallet } from "./session";
import { Button, CopyButton } from "./ui";
import { short } from "@/lib/api";
import manifest from "../../../deployments/testnet.json";
const links = [
  ["Discover", "/marketplace", Compass],
  ["My queries", "/jobs", Activity],
  ["Agent vaults", "/agents", ShieldCheck],
  ["Provider studio", "/provider", Boxes],
  ["Network explorer", "/explorer", Radio],
] as const;
export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname(),
    w = useWallet(),
    [open, setOpen] = useState(false),
    [publicOpen, setPublicOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const publicMenuRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const publicRef = useRef<HTMLElement>(null);
  const landing = path === "/";
  const transactionView = path === "/onboarding" || path === "/demo" ||
    path.startsWith("/marketplace/") || path.startsWith("/jobs/") ||
    path.startsWith("/receipts/") || path.startsWith("/agents") ||
    path.startsWith("/provider");
  useEffect(() => {setPublicOpen(false);}, [path]);
  useEffect(() => {
    if (!publicOpen) return;
    publicRef.current?.querySelector<HTMLAnchorElement>("a")?.focus();
    const escape = (event: globalThis.KeyboardEvent) => {if (event.key === "Escape") {setPublicOpen(false);publicMenuRef.current?.focus();}};
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [publicOpen]);
  useEffect(() => {
    if (!open || !window.matchMedia("(max-width: 900px)").matches) return;
    sidebarRef.current?.querySelector<HTMLAnchorElement>("a")?.focus();
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        menuRef.current?.focus();
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [open]);
  const keepFocusInSidebar = (event: KeyboardEvent<HTMLElement>) => {
    if (!open || event.key !== "Tab") return;
    const links = sidebarRef.current?.querySelectorAll<HTMLAnchorElement>("a");
    if (!links?.length) return;
    if (event.shiftKey && document.activeElement === links[0]) {
      event.preventDefault();
      links[links.length - 1].focus();
    } else if (!event.shiftKey && document.activeElement === links[links.length - 1]) {
      event.preventDefault();
      links[0].focus();
    }
  };
  return (
    <div className={landing ? "site-shell" : "app-shell"}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      {!landing && (
        <>
          <button
            className={`drawer-scrim ${open ? "visible" : ""}`}
            aria-label="Close navigation"
            onClick={() => {setOpen(false);menuRef.current?.focus();}}
          />
          <aside id="workspace-navigation" ref={sidebarRef} onKeyDown={keepFocusInSidebar} className={`sidebar ${open ? "open" : ""}`}>
            <Link href="/" className="brand">
              <span className="brand-symbol">
                <img src="/icon.svg" alt="" width={28} height={28} />
              </span>
              blind<span>signal</span>
            </Link>
            <span className="nav-label">WORKSPACE</span>
            <nav aria-label="Main navigation">
              {links.map(([label, href, Icon]) => (
                <Link
                  onClick={() => setOpen(false)}
                  key={href}
                  href={href}
                  className={path.startsWith(href) ? "active" : ""}
                >
                  <Icon size={19} />
                  {label}
                  {path.startsWith(href) && <span className="nav-active-dot" />}
                </Link>
              ))}
            </nav>
            <div className="sidebar-bottom">
              <Link href="/demo" className="demo-card">
                <span className="pill proof">LIVE TESTNET</span>
                <strong>See proof become payment.</strong>
                <span>
                  Run the guided demo <ArrowUpRight size={14} />
                </span>
              </Link>
              <nav aria-label="Resources">
                <Link onClick={() => setOpen(false)} href="/docs">
                  <BookOpen size={18} />
                  Documentation
                </Link>
                <Link onClick={() => setOpen(false)} href="/support">
                  <HelpCircle size={18} />
                  Help & support
                </Link>
                <Link onClick={() => setOpen(false)} href="/settings">
                  <Settings size={18} />
                  Settings
                </Link>
              </nav>
              <div className="sidebar-foot">
                <span className="status-dot" />
                Stellar Testnet<span>v0.1</span>
              </div>
            </div>
          </aside>
        </>
      )}
      <div className="workspace">
        <header className="topbar">
          {landing ? (
            <Link href="/" className="brand">
              <span className="brand-symbol">
                <img src="/icon.svg" alt="" width={28} height={28} />
              </span>
              blind<span>signal</span>
            </Link>
          ) : (
            <div className="breadcrumb">
              <Button
                ref={menuRef}
                className="icon-button ghost mobile-menu"
                aria-label="Open navigation"
                aria-controls="workspace-navigation"
                aria-expanded={open}
                onClick={() => setOpen(true)}
              >
                <Menu size={20} />
              </Button>
              <span>Workspace</span>
              <ChevronRight size={14} />
              <strong>{path.split("/")[1].replaceAll("-", " ")}</strong>
            </div>
          )}
          <div className="topbar-actions">
            {landing && <Button ref={publicMenuRef} className="icon-button ghost public-menu-toggle" aria-label="Open site navigation" aria-controls="site-navigation-mobile" aria-expanded={publicOpen} onClick={() => setPublicOpen(!publicOpen)}>{publicOpen?<X size={19}/>:<Menu size={19}/>}</Button>}
            {landing && (
              <nav className="public-nav">
                <Link href="/marketplace">Marketplace</Link>
                <Link href="/docs">Developers</Link>
                <Link href="/demo">Live demo</Link>
              </nav>
            )}
            <span className="network-chip">
              <span className="status-dot" />
              TESTNET
            </span>
            <Link
              href="/notifications"
              className="icon-button"
              aria-label="Notifications"
            >
              <Bell size={18} />
            </Link>
            {w.address ? (
              <Link href="/profile" className="wallet-chip">
                <span className="avatar-dot" />
                {short(w.address, 4)}
              </Link>
            ) : (
              <Button className="secondary" onClick={() => void w.connect()}>
                <Wallet size={16} />
                Connect wallet
              </Button>
            )}
          </div>
        </header>
        {landing && publicOpen && <nav id="site-navigation-mobile" ref={publicRef} className="public-menu-panel" aria-label="Mobile site navigation">
          <Link href="/marketplace" onClick={() => setPublicOpen(false)}>Marketplace <ArrowUpRight size={16}/></Link>
          <Link href="/docs" onClick={() => setPublicOpen(false)}>Developers <ArrowUpRight size={16}/></Link>
          <Link href="/demo" onClick={() => setPublicOpen(false)}>Live demo <ArrowUpRight size={16}/></Link>
          <Link href="/support" onClick={() => setPublicOpen(false)}>Support <ArrowUpRight size={16}/></Link>
        </nav>}
        {transactionView && <div className="transaction-context" aria-label="Transaction network and contract deployment">
          <span><span className="status-dot" /> Stellar Testnet <small>· Test assets only</small></span>
          <span className="transaction-deployment">Contract deployment <code>{short(manifest.deploymentId, 8)}</code><CopyButton value={manifest.deploymentId} label="Copy contract deployment ID" /></span>
        </div>}
        <main id="main-content" className={landing ? "landing" : "content"}>
          {children}
        </main>
        <footer className="workspace-footer">
          <span>Test assets have no monetary value.</span>
          <div>
            <Link href="/docs/privacy">Privacy & trust</Link>
            <a
              href="https://github.com/zoefunds/Blind-Signal"
              target="_blank"
              rel="noreferrer"
            >
              Source ↗
            </a>
            <Link href="/support">Support</Link>
          </div>
        </footer>
      </div>
    </div>
  );
}
