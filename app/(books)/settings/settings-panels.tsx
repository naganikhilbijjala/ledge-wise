"use client";

import { useEffect, useState, useTransition } from "react";
import { fmtAt, INDIA, zoneAbbr } from "@/lib/books/dates";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { createUser, deleteUser, setGstAccount, setMyTimeZone, updateUser } from "@/lib/books/actions";

export function GstAccountPicker({ accounts, current }: { accounts: { id: string; name: string; group: string }[]; current: string | null }) {
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <section className="card p-4 text-sm">
      <h2 className="mb-1 font-semibold">GST account</h2>
      <p className="mb-3 text-gray-500">
        GST typed in the Daybook posts here automatically: GST on a sale is added to what the customer owes, GST on a purchase to what you
        owe. Its balance is what is still due to the government.
      </p>
      <select
        className="field w-full"
        defaultValue={current ?? ""}
        disabled={pending}
        onChange={(e) =>
          start(async () => {
            const r = await setGstAccount(e.target.value);
            setMsg(r.ok ? "Saved" : r.error);
            router.refresh();
          })
        }
      >
        <option value="" disabled>
          Pick the GST account
        </option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} ({a.group})
          </option>
        ))}
      </select>
      {msg && <p className="mt-2 text-xs text-gray-600">{msg}</p>}
    </section>
  );
}

type U = {
  id: string;
  username: string;
  name: string;
  email: string | null;
  isAdmin: boolean;
  isActive: boolean;
  hasPassword: boolean;
  lastLoginAt: string | null;
};


export function TimeZonePicker({ zone }: { zone: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const [here, setHere] = useState<string | null>(null);
  useEffect(() => setHere(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  const local = zone !== INDIA;
  const pick = (z: string | null) =>
    start(async () => {
      const r = await setMyTimeZone(z);
      setMsg(r.ok ? "Saved" : r.error);
      router.refresh();
    });
  return (
    <section className="card p-4 text-sm">
      <h2 className="mb-1 font-semibold">Show times in</h2>
      <p className="mb-3 text-gray-500">
        Only for you: the times in Edit history and logins. Dates of entries and &quot;today&quot; always follow India, where the business is.
      </p>
      <label className="flex items-center gap-2 py-1">
        <input type="radio" name="tz" checked={!local} disabled={pending} onChange={() => pick(null)} /> India time (IST)
      </label>
      <label className="flex items-center gap-2 py-1">
        <input type="radio" name="tz" checked={local} disabled={pending || !here || here === INDIA} onChange={() => here && pick(here)} />
        My local time
        {local ? (
          <span className="text-gray-500">
            - {zone.replace(/_/g, " ")} ({zoneAbbr(zone)}){here && here !== zone && <button className="ml-2 text-amber-700 underline" onClick={() => pick(here)}>use {here.replace(/_/g, " ")} instead</button>}
          </span>
        ) : here && here !== INDIA ? (
          <span className="text-gray-500">- {here.replace(/_/g, " ")} ({zoneAbbr(here)})</span>
        ) : here === INDIA ? (
          <span className="text-gray-500">- you are on India time already</span>
        ) : null}
      </label>
      <p className="mt-2 text-xs text-gray-600">
        Now: {fmtAt(new Date(), zone)}
        {msg && <span className="ml-2">{msg}</span>}
      </p>
    </section>
  );
}

export function UsersPanel({ users, me, googleEnabled, zone }: { users: U[]; me: string; googleEnabled: boolean; zone: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const [form, setForm] = useState({ username: "", name: "", email: "", password: "", isAdmin: false });
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? ok : (r as { error: string }).error);
      router.refresh();
    });
  const active = users.filter((u) => u.isActive).length;

  return (
    <section className="card p-4 text-sm lg:col-span-2">
      <h2 className="mb-1 font-semibold">Who has access</h2>
      <p className="mb-3 text-gray-500">
        {active} active login(s). Only the people listed here can open the books - everyone sees and edits the same books, and every change is
        recorded in Edit history with their name. Untick <b>Active</b> to take someone&apos;s access away; it ends at their next click.
        {googleEnabled
          ? " To let someone use “Sign in with Google”, put their Google email on their login."
          : " (Sign in with Google is not switched on yet - see Help.)"}
      </p>
      <div className="mb-3 overflow-auto">
        <table className="sheet w-full">
          <thead>
            <tr>
              <th>Username</th>
              <th>Name</th>
              <th>Google email</th>
              <th>Signs in with</th>
              <th>Last signed in</th>
              <th>Admin</th>
              <th>Active</th>
              <th />
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className={u.isActive ? "" : "text-gray-400"}>
                <td>{u.username}</td>
                <td>{u.name}</td>
                <td>
                  <button
                    className="text-left hover:text-amber-700 hover:underline"
                    disabled={pending}
                    title="Set the Google email this person signs in with"
                    onClick={() => {
                      const e = window.prompt(`Google email for ${u.username} (leave empty to remove)`, u.email ?? "");
                      if (e !== null) act(() => updateUser(u.id, { email: e }), `Saved email for ${u.username}`);
                    }}
                  >
                    {u.email ?? <span className="text-gray-400">+ add email</span>}
                  </button>
                </td>
                <td className="text-gray-600">{[u.hasPassword && "password", u.email && "Google"].filter(Boolean).join(" + ") || "-"}</td>
                <td className="text-gray-600">{u.lastLoginAt ? fmtAt(new Date(u.lastLoginAt), zone) : "never"}</td>
                <td>
                  <input type="checkbox" checked={u.isAdmin} disabled={pending || u.id === me} onChange={(e) => act(() => updateUser(u.id, { isAdmin: e.target.checked }), "Saved")} />
                </td>
                <td>
                  <input type="checkbox" checked={u.isActive} disabled={pending || u.id === me} onChange={(e) => act(() => updateUser(u.id, { isActive: e.target.checked }), "Saved")} />
                </td>
                <td>
                  <button
                    className="text-amber-700 hover:underline"
                    disabled={pending}
                    onClick={() => {
                      const p = window.prompt(`New password for ${u.username} (at least 6 characters)`);
                      if (p) act(() => updateUser(u.id, { password: p }), `Password changed for ${u.username}`);
                    }}
                  >
                    {u.hasPassword ? "reset password" : "set password"}
                  </button>
                </td>
                <td className="text-center">
                  {u.id !== me && (
                    <button
                      className="text-gray-400 hover:text-red-600"
                      disabled={pending}
                      title={`Delete ${u.username}`}
                      aria-label={`Delete ${u.username}`}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Delete the login "${u.username}" (${u.name})?\n\nThey will not be able to sign in any more. Their past changes stay in Edit history.\nTo stop someone only for a while, untick Active instead.`,
                          )
                        )
                          act(() => deleteUser(u.id), `Deleted ${u.username}`);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          act(async () => {
            const r = await createUser(form);
            if (r.ok) setForm({ username: "", name: "", email: "", password: "", isAdmin: false });
            return r;
          }, `Added ${form.username || form.email}`);
        }}
      >
        <input className="field w-28" placeholder="username" autoComplete="off" name="new-login-username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
        <input className="field w-36" placeholder="full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className="field w-52" type="email" placeholder="Google email (optional)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input className="field w-36" type="password" autoComplete="new-password" name="new-login-password" placeholder={form.email ? "password (optional)" : "password"} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={form.isAdmin} onChange={(e) => setForm({ ...form, isAdmin: e.target.checked })} /> admin
        </label>
        <button className="rounded bg-amber-500 px-3 py-1.5 text-white hover:bg-amber-600" disabled={pending}>
          Add login
        </button>
      </form>
      <p className="mt-1 text-xs text-gray-500">Give a password, a Google email, or both. With only an email, the person signs in with Google.</p>
      {msg && <p className="mt-2 text-xs text-gray-600">{msg}</p>}
    </section>
  );
}
