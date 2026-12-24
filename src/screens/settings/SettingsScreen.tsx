import { useEffect, useState, type ReactNode } from "react";
import type { SqlDriver } from "../../db/driver";
import { sessionApi, type SyncSession } from "../../domain/cloudsync/session";
import { deviceFetch } from "../../platform/device";
import { AdminSettings } from "../admin/AdminSettings";
import { FriendsSettings } from "../cloudsync/FriendsSettings";
import { SyncSettings } from "../cloudsync/SyncSettings";
import { type MenuItem } from "../../ui/layout";
import { Icon, type IconName } from "../../ui/icons";
import { fmtDM, Svg, Title } from "../../ui/kit";
import { storedTheme } from "../../ui/theme";
import { APP_VERSION } from "../../platform/buildInfo";
import { LogsScreen } from "../logs/LogsScreen";
import { Avatar } from "../me/avatar";
import { AboutSettings } from "./AboutSettings";
import { ConnectionSettings } from "./ConnectionSettings";
import { askBackUp, PrivacySettings } from "./PrivacySettings";
import { rememberAdmin, wasAdmin } from "../../domain/settings/adminFlag";
import { ProfileSettings } from "./ProfileSettings";
import { backupDue, useSettingsSummary } from "./summary";
import type { SecretStore } from "../../domain/settings/secrets";

export type SettingsPage = "targets" | "profile" | "sync" | "friends" | "connections" | "privacy" | "logs" | "about" | "admin";

/** Rows in Settings that open another section rather than a page of Settings: How I feel (2.0). */
export type YouLink = "feel";

interface Props {
  db: SqlDriver;
  secrets: SecretStore;
  isNative: boolean;
  /** The target's navigation already lists every section (the web), so the menu leaves out the links to them. */
  navListsAll?: boolean;
  /** The target has a tab bar (Android): About offers the choice of its fourth button. */
  tabBar?: boolean;
  /** Bumped when data changes, so the menu shows a new profile picture. */
  version: number;
  /** The open page, or null for the menu. Owned by the app shell, so other tabs can open a page (Edit profile, Connect Claude). */
  page: SettingsPage | null;
  onPage: (page: SettingsPage | null) => void;
  /** Called after credentials, transport or profile change, and after a restore. */
  onChanged: () => void;
  /** Sync now (after Garmin is connected, or from Settings > Sync); resolves when done. */
  onSync: () => Promise<void>;
  /** This device's sync connection, or null (docs/users.md). */
  session: SyncSession | null;
  onSession: (s: SyncSession | null) => void;
  /** Activity, Meal prep and Journal are sections of their own; their rows here open them. */
  onLink: (to: YouLink) => void;
  /** Back to Today, from the menu. */
  onBack?: () => void;
  /** The goals as You > Targets (MeScreen with only its goals). */
  targets: ReactNode;
  /** You > Connections' Coach switch changed: the shell shows or hides Coach. */
  onCoach: () => void;
}

export const SETTINGS_MENU: { title: string; items: MenuItem<SettingsPage | YouLink>[] }[] = [
  {
    title: "You",
    items: [
      { id: "profile", label: "Profile", description: "Picture, name, body, units", icon: "user" },
      { id: "targets", label: "Targets", description: "Calories, protein, steps, drinks and your other goals", icon: "flame" },
      { id: "feel", label: "How I feel", description: "Mood and energy, a month at a time", icon: "note" },
      { id: "friends", label: "Friends", description: "Who sees which daily numbers", icon: "user" },
    ],
  },
  {
    title: "Data",
    items: [
      { id: "connections", label: "Connections", description: "Garmin and Claude", icon: "link" },
      { id: "sync", label: "Sync and devices", description: "Account, phones, passphrase", icon: "sync" },
      { id: "privacy", label: "Privacy and data", description: "What Claude may see, backup", icon: "shield" },
    ],
  },
  {
    title: "App",
    items: [{ id: "about", label: "About", description: "Version and build", icon: "info" }],
  },
];

/**
 * Only for an admin account (docs/users.md section 2.6); the server checks it on every request too.
 * Debug logs are this install's own records, offered offline too once the account was seen as admin.
 */
export const ADMIN_MENU: { title: string; items: MenuItem<SettingsPage | YouLink>[] } = {
  title: "Admin",
  items: [
    { id: "admin", label: "Invite someone", description: "Send an invite to Even", icon: "settings" },
    { id: "logs", label: "Debug logs", description: "What the app did on this device, kept across runs, export them for Claude", icon: "bug" },
  ],
};

const LABEL = Object.fromEntries([...SETTINGS_MENU, ADMIN_MENU].flatMap((g) => g.items.map((i) => [i.id, i.label]))) as Record<SettingsPage | YouLink, string>;
const isLink = (id: SettingsPage | YouLink): id is YouLink => id === "feel";

/** Whether Settings lists a row: every row, on every target, since 2.0 (How I feel opens only from here). */
export const youLinkShown = (_id: SettingsPage | YouLink, _navListsAll?: boolean, _slot?: unknown): boolean => true;

/**
 * A menu of pages: who you are, where data comes from and goes, what is kept and shared, the app
 * version, and for an admin, Admin and the debug logs. Each row says where its page stands, and a
 * missing backup gets a nudge. A phone shows the menu or one page; a wide screen keeps the menu on
 * the left, with the open page, or an overview of them all, beside it.
 */
export function SettingsScreen({
  db,
  secrets,
  isNative,
  navListsAll: _navListsAll = false,
  tabBar = false,
  version,
  page,
  onPage,
  onChanged,
  onSync,
  session,
  onSession,
  onLink,
  targets,
  onCoach,
  onBack,
}: Props) {
  const summary = useSettingsSummary(db, secrets, version);
  const [admin, setAdmin] = useState(false);

  // Whether to offer Admin: asked of the server once per connection and remembered, so offline the
  // menu shows what the server said last. Not connected, it is never shown.
  useEffect(() => {
    setAdmin(false);
    if (!session) return;
    let live = true;
    void wasAdmin(db, session.accountId).then((was) => live && was && setAdmin(true));
    void sessionApi(session, deviceFetch({ connectTimeoutMs: 10_000, readTimeoutMs: 15_000 }))
      .me()
      .then(
        async (me) => {
          await rememberAdmin(db, session.accountId, me.account.isAdmin);
          if (live) setAdmin(me.account.isAdmin);
        },
        () => {},
      );
    return () => void (live = false);
  }, [db, session]);

  const theme = storedTheme();
  const row = (id: SettingsPage | YouLink): string | undefined => {
    if (!summary) return undefined;
    const sm = summary;
    switch (id) {
      case "profile":
        return [sm.name?.split(" ")[0], sm.heightCm !== null && `${Math.round(sm.heightCm)} cm`].filter(Boolean).join(", ") || "Name, body, units";
      case "targets":
        return sm.calorieTarget !== null ? `${Math.round(sm.calorieTarget).toLocaleString("en-GB")} kcal a day` : "Calories and your goals";
      case "feel":
        return sm.lastCheckIn ? `Last check-in ${fmtDM(sm.lastCheckIn)}` : "No check-in yet";
      case "friends":
        return session ? "Who sees your days" : "Needs an Even account";
      case "connections":
        return sm.garmin === "connected" ? "Garmin connected" : sm.garmin === "needs_attention" ? "Garmin did not sync" : "Garmin not connected";
      case "sync":
        return session ? "Signed in" : "Not signed in";
      case "privacy":
        return sm.lastBackupMs
          ? new Date(sm.lastBackupMs).toLocaleDateString("en-CA") === new Date().toLocaleDateString("en-CA")
            ? "Backed up today"
            : `Backed up ${fmtDM(new Date(sm.lastBackupMs).toLocaleDateString("en-CA"))}`
          : "No backup yet";
      case "about":
        return `Version ${APP_VERSION}, ${theme === "system" ? "auto" : theme} theme`;
      case "admin":
        return "Invites and logs";
      default:
        return undefined;
    }
  };
  const ICON: Record<string, IconName> = {
    profile: "user",
    targets: "flame",
    feel: "note",
    friends: "user",
    connections: "link",
    sync: "sync",
    privacy: "shield",
    about: "info",
    admin: "settings",
  };
  const v2groups: { title: string; ids: (SettingsPage | YouLink)[] }[] = [
    { title: "Your health", ids: ["profile", "targets", "feel", "friends"] },
    { title: "Data", ids: ["connections", "sync", "privacy"] },
    { title: "App", ids: admin ? ["about", "admin"] : ["about"] },
  ];
  const v2menu = (
    <div className="v-settings-menu">
      <div className="v-head">
        {onBack && (
          <button type="button" className="v-icon-btn narrow-only" aria-label="Back to Today" onClick={onBack} style={{ marginLeft: -10 }}>
            {Svg.back}
          </button>
        )}
        <Title>Settings</Title>
      </div>
      {summary && backupDue(summary) && (
        <div className="v-backup-banner">
          <b>{summary.lastBackupMs ? "Last backup over a month ago" : "No backup yet"}</b>
          <button
            type="button"
            className="v-btn"
            onClick={() => {
              // Privacy and data opens with the backup already started (story O09).
              askBackUp();
              onPage("privacy");
            }}
          >
            Back up
          </button>
        </div>
      )}
      {v2groups.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h2 className="v-settings-title">{g.title}</h2>
          <ul className="v-list">
            {g.ids.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  className="v-settings-row"
                  aria-current={id === page ? "page" : undefined}
                  onClick={() => (isLink(id) ? onLink(id) : onPage(id))}
                >
                  <span className="v-settings-icon">
                    {id === "profile" && summary?.photo ? <Avatar photo={summary.photo} name={summary.name} size={36} /> : <Icon name={ICON[id]} size={18} />}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block" }}>{id === "admin" ? "Admin" : LABEL[id]}</span>
                    <span className="v-muted v-ellipsis" style={{ display: "block", fontSize: 12 }}>
                      {row(id)}
                    </span>
                  </span>
                  <span className="v-chev">{Svg.chev}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
  return (
    <section className="settings-layout">
      <div className={page === null ? "settings-menu" : "settings-menu wide-only"}>{v2menu}</div>
      <div className={page === null ? "settings-page wide-only" : "settings-page"}>
        {page === null ? (
          // A wide screen opens Targets beside the menu; each row of the menu already says how its page stands.
          <>
            <h2 className="settings-page-title">Targets</h2>
            {targets}
          </>
        ) : (
          <>
            <div className="narrow-only v-head">
              <button type="button" className="v-icon-btn" aria-label="Back to Settings" onClick={() => onPage(null)} style={{ marginLeft: -10 }}>
                {Svg.back}
              </button>
              <Title>{page === "admin" || page === "logs" ? "Admin" : LABEL[page]}</Title>
            </div>
            <h2 className="settings-page-title wide-only">{LABEL[page]}</h2>
            {page === "admin" && admin && (
              <button type="button" className="v-row-btn" style={{ marginBottom: 12 }} onClick={() => onPage("logs")}>
                <span className="v-grow">Debug logs</span>
                <span className="v-chev">{Svg.chev}</span>
              </button>
            )}
            {pageBody()}
          </>
        )}
      </div>
    </section>
  );

  // A plain function, not a component: a component declared here would remount the page on every render.
  function pageBody() {
    return page === "targets" ? (
      targets
    ) : page === "profile" ? (
      <ProfileSettings db={db} onChanged={onChanged} connected={session !== null} onOpenSync={() => onPage("sync")} />
    ) : page === "sync" ? (
      <SyncSettings db={db} secrets={secrets} isNative={isNative} session={session} onSession={onSession} onSync={onSync} version={version} />
    ) : page === "friends" ? (
      <FriendsSettings session={session} onConnect={() => onPage("sync")} onSync={onSync} />
    ) : page === "connections" ? (
      <ConnectionSettings
        db={db}
        secrets={secrets}
        isNative={isNative}
        session={session}
        onChanged={onChanged}
        onConnected={() => void onSync()}
        onSync={onSync}
        onOpenSync={() => onPage("sync")}
        onCoach={onCoach}
        version={version}
      />
    ) : page === "privacy" ? (
      <PrivacySettings db={db} secrets={secrets} onChanged={onChanged} session={session} />
    ) : page === "logs" ? (
      admin && <LogsScreen db={db} />
    ) : page === "admin" ? (
      admin && session && <AdminSettings session={session} />
    ) : (
      <AboutSettings db={db} onPrivacy={() => onPage("privacy")} tabBar={tabBar} />
    );
  }
}
