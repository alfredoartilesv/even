import { createContext, useContext, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";

/**
 * The frame every screen shares: the title row at the top of a tab, section headings, sub-tabs
 * between the views of a tab, the segmented control, quick actions and menu lists. Screens use
 * these instead of their own markup, so every tab looks and behaves the same.
 */

export interface Choice<T extends string> {
  id: T;
  label: string;
}

/**
 * A side menu's button, given by a target's frame (the web app's): PageHeader shows it at the top
 * of a tab, where a phone held upright keeps the menu out of sight. Without it (Android's tab bar)
 * the header has no menu button.
 */
/** Closes the sheet a screen is shown in (the phone's Add sheet), for its Done button; null outside one. */
export const SheetClose = createContext<(() => void) | null>(null);

export const NavMenu = createContext<{ open: boolean; onOpen: () => void } | null>(null);

/**
 * Title row: an optional back button ("‹ Dashboard") or leading element (the profile picture),
 * the title with an optional line under it, and actions on the right (sync, History, New).
 */
/** The side menu's button, at the top of a section on a narrow web screen (nothing without a frame's menu). */
function MenuButton() {
  const menu = useContext(NavMenu);
  if (!menu) return null;
  return (
    <button type="button" className="menu-button" aria-label="Menu" aria-controls="sidenav" aria-expanded={menu.open} onClick={menu.onOpen}>
      <Icon name="menu" />
    </button>
  );
}

export function PageHeader({
  title,
  subtitle,
  leading,
  actions,
  onBack,
  backLabel = "Back",
}: {
  title: string;
  subtitle?: ReactNode;
  leading?: ReactNode;
  actions?: ReactNode;
  onBack?: () => void;
  backLabel?: string;
}) {
  return (
    <header className="topbar">
      {/* A page with a way back keeps just that, so the corner holds one button. */}
      {!onBack && <MenuButton />}
      {onBack && (
        <button type="button" className="back-button" onClick={onBack} aria-label={`Back to ${backLabel}`}>
          <Icon name="back" size={20} />
          <span>{backLabel}</span>
        </button>
      )}
      {leading}
      <div className="grow topbar-title">
        <h1>{title}</h1>
        {subtitle && <div className="muted small">{subtitle}</div>}
      </div>
      {actions}
    </header>
  );
}

/** A section's heading, with an optional link on the right ("Open meal prep ›"). */
export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="section-head">
      <h2>{title}</h2>
      {action && onAction && (
        <button type="button" className="link accent small" onClick={onAction}>
          {action} ›
        </button>
      )}
    </div>
  );
}

/** One of a few equal options (Day / Week / Month), as a radio group in one bar. */
export function Segmented<T extends string>({ items, value, onChange, label }: { items: Choice<T>[]; value: T; onChange: (id: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          role="radio"
          aria-checked={value === it.id}
          className={value === it.id ? "active" : ""}
          onClick={() => onChange(it.id)}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

export interface MenuItem<T extends string> {
  id: T;
  label: string;
  description?: string;
  /** Where the page stands now, in a few words ("No backup yet"). */
  hint?: string;
  icon: IconName;
  /** Shown in place of the icon, e.g. the profile picture. */
  picture?: ReactNode;
}
