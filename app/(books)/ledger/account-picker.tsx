"use client";

import { useState } from "react";

/** Group first, then only that group's accounts (cascading). Lives inside the page's AutoForm. */
export function AccountPicker({
  accounts,
  groups,
  value,
}: {
  accounts: { id: string; name: string; group: string; isActive: boolean }[];
  groups: readonly string[];
  value: string | undefined;
}) {
  const current = accounts.find((a) => a.id === value);
  const [group, setGroup] = useState(current?.group ?? "");
  const list = accounts.filter((a) => !group || a.group === group);
  const used = groups.filter((g) => accounts.some((a) => a.group === g));
  return (
    <>
      <select data-noauto className="field" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Account group">
        <option value="">All groups</option>
        {used.map((g) => (
          <option key={g}>{g}</option>
        ))}
      </select>
      <select
        key={group}
        name="account"
        defaultValue={list.some((a) => a.id === value) ? value : ""}
        className="field max-w-xs"
        aria-label="Account"
      >
        {!list.some((a) => a.id === value) && (
          <option value="" disabled>
            Choose {group ? `a ${group} account` : "an account"}...
          </option>
        )}
        {list.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
            {!group ? ` (${a.group})` : ""}
            {a.isActive ? "" : " (inactive)"}
          </option>
        ))}
      </select>
    </>
  );
}
