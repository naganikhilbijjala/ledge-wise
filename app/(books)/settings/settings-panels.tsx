"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createUser, setGstAccount, updateUser } from "@/lib/books/actions";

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

type U = { id: string; username: string; name: string; isAdmin: boolean; isActive: boolean };

export function UsersPanel({ users, me }: { users: U[]; me: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const [form, setForm] = useState({ username: "", name: "", password: "", isAdmin: false });
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? ok : (r as { error: string }).error);
      router.refresh();
    });

  return (
    <section className="card p-4 text-sm">
      <h2 className="mb-1 font-semibold">Logins</h2>
      <p className="mb-3 text-gray-500">Everyone signed in sees and edits the same books. Every change is recorded in Edit history with their name.</p>
      <table className="sheet mb-3 w-full">
        <thead>
          <tr>
            <th>Username</th>
            <th>Name</th>
            <th>Admin</th>
            <th>Active</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} className={u.isActive ? "" : "text-gray-400"}>
              <td>{u.username}</td>
              <td>{u.name}</td>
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
                  reset password
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          act(async () => {
            const r = await createUser(form);
            if (r.ok) setForm({ username: "", name: "", password: "", isAdmin: false });
            return r;
          }, `Added ${form.username}`);
        }}
      >
        <input className="field w-28" placeholder="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
        <input className="field w-36" placeholder="full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className="field w-32" type="password" placeholder="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={form.isAdmin} onChange={(e) => setForm({ ...form, isAdmin: e.target.checked })} /> admin
        </label>
        <button className="rounded bg-amber-500 px-3 py-1.5 text-white hover:bg-amber-600" disabled={pending}>
          Add login
        </button>
      </form>
      {msg && <p className="mt-2 text-xs text-gray-600">{msg}</p>}
    </section>
  );
}
