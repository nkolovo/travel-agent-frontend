"use client";

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";

const API = process.env.NEXT_PUBLIC_API_URL;
const MIN_PASSWORD_LENGTH = 8;

const inputClass =
  "w-full px-4 py-2 border rounded-lg text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-400";

export default function LoginPage() {
  const [username, setUsername] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [error, setError] = useState<string>("");
  // After signing in with a temporary password, the user chooses their own before going on
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  const signIn = async (user: string, pass: string) => {
    const response = await fetch(`${API}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: user, password: pass }),
    });

    if (response.status === 403) {
      setError("This account has been deactivated. Please contact your manager.");
      return;
    }
    if (!response.ok) throw new Error("Login failed");

    const data = await response.json();
    if (data.mustChangePassword === "true" || data.mustChangePassword === true) {
      setError("");
      setMustChangePassword(true);
      return;
    }
    localStorage.setItem("token", data.token);
    // New accounts may not have contact details yet; don't store "undefined"
    const remember = (key: string, value?: string | null) =>
      value ? localStorage.setItem(key, value) : localStorage.removeItem(key);
    remember("agentName", data.fullName);
    remember("agentEmail", data.email);
    remember("agentPhone", data.phoneNumber);

    router.push("/");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await signIn(username, password);
    } catch {
      setError("Invalid login credentials");
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(`Choose a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${API}/api/auth/change-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, currentPassword: password, newPassword }),
      });
      if (!response.ok) {
        let reason = "Your password could not be changed. Please try again.";
        try { reason = (await response.json())?.message || reason; } catch { /* keep the default */ }
        setError(reason);
        return;
      }
      setPassword(newPassword);
      setMustChangePassword(false);
      await signIn(username, newPassword);
    } catch {
      setError("Your password could not be changed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center justify-center min-h-screen bg-gray-100">
      <div className="w-full max-w-md bg-white shadow-md rounded-lg p-8">
        <h1 className="text-2xl font-bold text-center text-gray-900 mb-6">
          {mustChangePassword ? "Choose your password" : "Login"}
        </h1>
        {error && <p className="text-red-500 text-center mb-2">{error}</p>}
        {mustChangePassword ? (
          <form onSubmit={handleChangePassword} className="space-y-4">
            <p className="text-sm text-gray-600">
              You signed in with a temporary password. Choose your own to continue (at least {MIN_PASSWORD_LENGTH} characters).
            </p>
            <div>
              <label className="block text-gray-700 font-medium">New password</label>
              <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
                required autoFocus autoComplete="new-password" className={inputClass} />
            </div>
            <div>
              <label className="block text-gray-700 font-medium">Confirm new password</label>
              <input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}
                required autoComplete="new-password" className={inputClass} />
            </div>
            <button type="submit" disabled={busy}
              className="w-full bg-blue-500 text-white font-medium py-2 rounded-lg hover:bg-blue-600 transition disabled:bg-gray-400">
              {busy ? "Saving…" : "Save password and sign in"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-gray-700 font-medium">Username</label>
              <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} required className={inputClass} />
            </div>
            <div>
              <label className="block text-gray-700 font-medium">Password</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required className={inputClass} />
            </div>
            <button type="submit"
              className="w-full bg-blue-500 text-white font-medium py-2 rounded-lg hover:bg-blue-600 transition">
              Login
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
