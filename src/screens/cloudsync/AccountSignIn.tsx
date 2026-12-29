import { useState, type FormEvent, type ReactNode } from "react";
import type { SecretStore } from "../../core/secretStore";
import { changeEmail, changePassphrase, deleteAccount, disconnect, type SyncSession } from "../../domain/cloudsync/session";
import { deviceFetch, isNative } from "../../platform/device";
import { failed, MsgLine, type Msg } from "../../ui/common";
import { SecretInput } from "../../ui/controls";

/** One of the account's sign-in details: its name, a word on what it is, and Change opening its form. */
function SignInRow({ title, note, open, onToggle, children }: { title: string; note: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  // Profile's rows (as on Targets): the name with its note on the left, Change on the right.
  return (
    <li>
      <div className="v-target-row">
        <span>
          {title}
          <span className="v-muted v-row-sub">{note}</span>
        </span>
        <button type="button" className="v-btn-2" aria-expanded={open} aria-label={title} onClick={onToggle}>
          Change
        </button>
      </div>
      {open && children}
    </li>
  );
}

/** Change email, then Change password: in Profile, under Account (the owner's ask, 29 Dec 2026). */
export function AccountSignIn({ secrets, session, onSession }: { secrets: SecretStore; session: SyncSession; onSession: (s: SyncSession | null) => void }) {
  const fetchFn = deviceFetch({ connectTimeoutMs: 15_000, readTimeoutMs: 30_000 });
  const [open, setOpen] = useState<"email" | "password" | null>(null);
  const [email, setEmail] = useState("");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const toggle = (which: "email" | "password") => {
    setOpen(open === which ? null : which);
    setMsg(null);
  };

  async function run(fn: () => Promise<string>) {
    setBusy(true);
    try {
      setMsg({ kind: "ok", text: await fn() });
      setOpen(null);
      setEmail("");
      setCurrent("");
      setNext("");
    } catch (err) {
      setMsg(failed(err, "cloudsync"));
    } finally {
      setBusy(false);
    }
  }
  const submitEmail = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      onSession(await changeEmail(secrets, session, email, current, { fetchFn }));
      return "Your email is changed. Log in with it from now on.";
    });
  };
  const submitPassword = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await changePassphrase(session, next, { fetchFn });
      return "The new password works from now on; the old one does not.";
    });
  };

  return (
    <>
      <ul className="v-list" aria-label="Account">
        <SignInRow title="Change email" note={session.email} open={open === "email"} onToggle={() => toggle("email")}>
          <form onSubmit={submitEmail} className="stack fade-in">
            <label>
              New email
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </label>
            <label>
              Your password
              <SecretInput value={current} onChange={setCurrent} noun="password" autoComplete="current-password" required />
            </label>
            <button type="submit" disabled={busy || !email || !current}>
              {busy ? "Changing…" : "Change email"}
            </button>
          </form>
        </SignInRow>
        <SignInRow
          title="Change password"
          note="Logs in on a new phone or browser, and gets your data back if you lose every device."
          open={open === "password"}
          onToggle={() => toggle("password")}
        >
          <form onSubmit={submitPassword} className="stack fade-in">
            <label>
              New password
              <SecretInput value={next} onChange={setNext} noun="password" autoComplete="new-password" required />
            </label>
            <button type="submit" disabled={busy || !next}>
              {busy ? "Sealing…" : "Change password"}
            </button>
          </form>
        </SignInRow>
      </ul>
      <MsgLine msg={msg} />
    </>
  );
}

/**
 * Log out and Delete account, side by side under the account in Profile (the owner's ask, 29 Dec
 * 2026); Delete asks to type the email first. On the web leaving also forgets the browser's copy.
 */
export function AccountLeave({ secrets, session, onSession }: { secrets: SecretStore; session: SyncSession; onSession: (s: SyncSession | null) => void }) {
  const fetchFn = deviceFetch({ connectTimeoutMs: 15_000, readTimeoutMs: 30_000 });
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  async function leave(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
      if (!isNative) await (await import("../../platform/webDatabase")).forgetWebData();
      else onSession(null);
    } catch (err) {
      setMsg(failed(err, "cloudsync"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack tight">
      <div className="actions two">
        <button type="button" className="secondary" disabled={busy} onClick={() => void leave(() => disconnect(secrets, session, { fetchFn }))}>
          Log out
        </button>
        <button type="button" className="secondary danger" aria-expanded={confirming} onClick={() => setConfirming(!confirming)}>
          Delete account
        </button>
      </div>
      {confirming && (
        <div className="stack tight fade-in">
          <label>
            Type {session.email} to confirm
            <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </label>
          <button
            type="button"
            className="danger"
            disabled={busy || typed.trim().toLowerCase() !== session.email}
            onClick={() => void leave(() => deleteAccount(secrets, session, { fetchFn }))}
          >
            Delete everything on the server
          </button>
        </div>
      )}
      <MsgLine msg={msg} />
    </div>
  );
}
