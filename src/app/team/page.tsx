"use client"

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CurrentUser,
  ROLE_LABELS,
  RoleName,
  assignableRoles,
  authHeaders,
  canManageAccount,
  fetchCurrentUser,
  isManager,
  normalizeRole,
} from "../lib/roles";

const API = process.env.NEXT_PUBLIC_API_URL;

const EMPTY_FORM = {
  username: "", fullName: "", email: "", phoneNumber: "",
  role: "PLANNER" as RoleName, countries: [] as string[],
};

// A dropdown of checkboxes for picking countries
function CountryPicker({ all, selected, onChange, disabled }: {
  all: string[];
  selected: string[];
  onChange: (countries: string[]) => void;
  disabled?: boolean;
}) {
  const label = selected.length ? [...selected].sort().join(", ") : "No countries";
  if (disabled) return <span>{label}</span>;
  const toggle = (country: string) =>
    onChange(selected.includes(country) ? selected.filter((c) => c !== country) : [...selected, country]);
  return (
    <details className="relative">
      <summary className="cursor-pointer text-sm">{label}</summary>
      <div className="absolute z-10 mt-1 bg-white border border-gray-300 rounded shadow-lg p-2 max-h-60 overflow-y-auto min-w-[12rem] text-left">
        {all.map((country) => (
          <label key={country} className="flex items-center gap-2 py-0.5 text-sm">
            <input type="checkbox" checked={selected.includes(country)} onChange={() => toggle(country)} />
            {country}
          </label>
        ))}
        {all.length === 0 && <p className="text-gray-500 text-sm">No countries yet</p>}
      </div>
    </details>
  );
}

// Reads the reason the backend gave, so the alert says why (e.g. "That username is taken")
const errorText = async (res: Response) => {
  try {
    const body = await res.json();
    return body?.message || body?.error || `error ${res.status}`;
  } catch {
    return `error ${res.status}`;
  }
};

export default function TeamPage() {
  const router = useRouter();
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [users, setUsers] = useState<CurrentUser[]>([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");
  const [allCountries, setAllCountries] = useState<string[]>([]);
  // Sign-in details to share, shown once after creating an account or resetting a password
  const [credentials, setCredentials] = useState<{ username: string; temporaryPassword: string; isNew: boolean } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      router.push("/login");
      return;
    }
    fetchCurrentUser().then((user) => {
      if (!user || !isManager(user.role)) {
        router.push("/dashboard");
        return;
      }
      setMe(user);
      loadUsers();
      fetch(`${API}/api/items/countries`, { headers: authHeaders() })
        .then((res) => (res.ok ? res.json() : []))
        .then(setAllCountries)
        .catch(() => setAllCountries([]));
    });
  }, [router]);

  const flash = (message: string) => {
    setToast(message);
    setTimeout(() => setToast(""), 3000);
  };

  const loadUsers = async () => {
    const res = await fetch(`${API}/api/users`, { headers: authHeaders() });
    if (res.ok) setUsers(await res.json());
  };

  const myRole = me?.role;
  const roleChoices = assignableRoles(myRole);
  const isDeveloper = normalizeRole(myRole) === "DEVELOPER";

  const addAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.username.trim()) {
      window.alert("Please enter a username.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`${API}/api/auth/register`, {
        method: "POST",
        headers: authHeaders(),
        // Only planners are assigned countries; managers and developers cover all of them
        body: JSON.stringify({ ...form, countries: form.role === "PLANNER" ? form.countries : [] }),
      });
      if (!res.ok) throw new Error(await errorText(res));
      const created = await res.json();
      setCopied(false);
      setCredentials({ username: created.username, temporaryPassword: created.temporaryPassword, isNew: true });
      flash(`Added ${form.fullName || form.username}`);
      setForm(EMPTY_FORM);
      loadUsers();
    } catch (error) {
      window.alert(`The account was not added: ${error instanceof Error ? error.message : error}`);
    } finally {
      setSaving(false);
    }
  };

  const patchUser = async (user: CurrentUser, path: string, body: object, success: string) => {
    const res = await fetch(`${API}/api/users/${encodeURIComponent(user.username)}/${path}`, {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      window.alert(`That change was not saved: ${await errorText(res)}`);
      return;
    }
    const updated: CurrentUser = await res.json();
    setUsers((prev) => prev.map((u) => (u.username === updated.username ? updated : u)));
    flash(success);
  };

  const resetPassword = async (user: CurrentUser) => {
    if (!window.confirm(`Reset the password for ${user.fullName || user.username}? They'll be signed out and get a temporary password to replace at their next sign-in.`)) return;
    const res = await fetch(`${API}/api/auth/update`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ username: user.username }),
    });
    if (!res.ok) {
      window.alert(`The password was not reset: ${await errorText(res)}`);
      return;
    }
    const reset = await res.json();
    setCopied(false);
    setCredentials({ username: reset.username, temporaryPassword: reset.temporaryPassword, isNew: false });
  };

  const credentialsText = credentials
    ? `Travel Personally planner app\nSign in at: ${window.location.origin}/login\nUsername: ${credentials.username}\nTemporary password: ${credentials.temporaryPassword}\nYou'll be asked to choose your own password when you first sign in.`
    : "";

  const copyCredentials = async () => {
    try {
      await navigator.clipboard.writeText(credentialsText);
      setCopied(true);
    } catch {
      window.alert("Couldn't copy automatically. Please select the details and copy them.");
    }
  };

  const deleteAccount = async (user: CurrentUser) => {
    if (!window.confirm(`Permanently delete ${user.fullName || user.username}? This can't be undone.`)) return;
    const res = await fetch(`${API}/api/auth/delete`, {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "text/plain" },
      body: user.username,
    });
    if (!res.ok) {
      window.alert(`The account was not deleted: ${await errorText(res)}`);
      return;
    }
    setUsers((prev) => prev.filter((u) => u.username !== user.username));
    flash(`Deleted ${user.fullName || user.username}`);
  };

  if (!me) return <p className="p-8">Loading…</p>;

  return (
    <div className="container mx-auto p-8">
      <div className="flex items-center justify-between mb-6">
        <button className="text-blue-600 hover:text-blue-800" onClick={() => router.push("/dashboard")}>← Dashboard</button>
        <h1 className="text-3xl sm:text-4xl font-semibold text-gray-900 tracking-tight">Team</h1>
        <span className="text-sm text-gray-500">Signed in as {ROLE_LABELS[normalizeRole(myRole) as RoleName] ?? myRole}</span>
      </div>

      <form onSubmit={addAccount} className="mb-8 p-4 bg-gray-100 rounded-lg shadow-md">
        <h2 className="text-lg font-semibold text-gray-800 mb-3">Add an account</h2>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <input className="p-2 border rounded" placeholder="Username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
          <input className="p-2 border rounded" placeholder="Full name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          <input className="p-2 border rounded" placeholder="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <input className="p-2 border rounded" placeholder="Phone" value={form.phoneNumber} onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })} />
          <select className="p-2 border rounded bg-white" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as RoleName })}>
            {roleChoices.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
        </div>
        {form.role === "PLANNER" ? (
          <div className="mt-3 flex items-center gap-2">
            <span className="text-sm text-gray-700">Countries they cover:</span>
            <CountryPicker all={allCountries} selected={form.countries} onChange={(countries) => setForm({ ...form, countries })} />
          </div>
        ) : (
          <p className="mt-3 text-sm text-gray-600">Managers and Developers work in every country.</p>
        )}
        <button type="submit" disabled={saving} className="mt-3 bg-blue-500 text-white px-4 py-2 rounded hover:bg-blue-600 disabled:bg-gray-400">
          {saving ? "Adding…" : "Add account"}
        </button>
      </form>

      {credentials && (
        <div className="mb-8 p-4 border border-emerald-300 bg-emerald-50 rounded-lg shadow-md">
          <h2 className="text-lg font-semibold text-gray-800 mb-1">
            {credentials.isNew ? "Account created" : "Password reset"}: share these sign-in details
          </h2>
          <p className="text-sm text-gray-600 mb-3">
            The temporary password is only shown now. They&apos;ll choose their own the first time they sign in.
          </p>
          <pre className="bg-white border rounded p-3 text-sm whitespace-pre-wrap select-all">{credentialsText}</pre>
          <div className="mt-3 flex gap-3">
            <button className="bg-emerald-600 text-white px-4 py-2 rounded hover:bg-emerald-700" onClick={copyCredentials}>
              {copied ? "Copied ✓" : "Copy details"}
            </button>
            <button className="px-4 py-2 rounded border border-gray-300 hover:bg-gray-100" onClick={() => setCredentials(null)}>Done</button>
          </div>
        </div>
      )}

      <table className="w-full border-collapse border border-gray-300 shadow-md">
        <thead className="bg-gray-200">
          <tr>
            {["Name", "Username", "Email", "Phone", "Role", "Countries", "Status", "Actions"].map((h) => (
              <th key={h} className="p-2 border text-sm">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {users.map((user) => {
            const isSelf = user.username === me.username;
            const canChange = !isSelf && canManageAccount(myRole, user.role);
            const role = normalizeRole(user.role);
            return (
              <tr key={user.username} className={user.active ? "" : "bg-gray-50 text-gray-500"}>
                <td className="p-2 border text-sm">{user.fullName || "—"}{isSelf && <span className="text-gray-500"> (you)</span>}</td>
                <td className="p-2 border text-sm">{user.username}</td>
                <td className="p-2 border text-sm">{user.email || "—"}</td>
                <td className="p-2 border text-sm">{user.phoneNumber || "—"}</td>
                <td className="p-2 border text-sm text-center">
                  {canChange ? (
                    <select
                      value={role}
                      onChange={(e) => patchUser(user, "role", { role: e.target.value }, `${user.username} is now a ${ROLE_LABELS[e.target.value as RoleName]}`)}
                      className="px-2 py-1 rounded border border-gray-300 bg-white text-sm"
                    >
                      {(roleChoices.includes(role as RoleName) ? roleChoices : [role as RoleName, ...roleChoices]).map((r) => (
                        <option key={r} value={r}>{ROLE_LABELS[r] ?? r}</option>
                      ))}
                    </select>
                  ) : (
                    ROLE_LABELS[role as RoleName] ?? user.role
                  )}
                </td>
                <td className="p-2 border text-sm">
                  {role === "PLANNER" ? (
                    <CountryPicker
                      all={allCountries}
                      selected={user.countries ?? []}
                      disabled={!canChange}
                      onChange={(countries) => patchUser(user, "countries", { countries }, `Countries updated for ${user.fullName || user.username}`)}
                    />
                  ) : (
                    <span className="text-gray-500">All countries</span>
                  )}
                </td>
                <td className="p-2 border text-sm text-center">{user.active ? "Active" : "Deactivated"}</td>
                <td className="p-2 border text-sm text-center whitespace-nowrap">
                  {canChange && (
                    <>
                      <button className="text-blue-600 hover:text-blue-800 font-semibold" onClick={() => resetPassword(user)}>Reset password</button>
                      <button
                        className={`ml-3 font-semibold ${user.active ? "text-orange-600 hover:text-orange-800" : "text-green-600 hover:text-green-800"}`}
                        onClick={() => patchUser(user, "active", { active: !user.active }, `${user.username} ${user.active ? "deactivated" : "reactivated"}`)}
                      >
                        {user.active ? "Deactivate" : "Reactivate"}
                      </button>
                      {isDeveloper && (
                        <button className="ml-3 text-red-600 hover:text-red-800 font-semibold" onClick={() => deleteAccount(user)}>Delete</button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-gray-500">
        Planners only see the countries they cover (none until you assign some), with those countries&apos; items, suppliers, templates and locations, and can only change the ones they added.
        Deactivated accounts can&apos;t sign in and keep their itineraries. An account that still has itineraries can&apos;t be deleted; reassign them from the dashboard first.
      </p>

      {toast && (
        <div className="toast-notification">
          <span>✓ {toast}</span>
        </div>
      )}
    </div>
  );
}
