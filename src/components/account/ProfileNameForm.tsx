"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export default function ProfileNameForm({ fullName }: { fullName: string }) {
  const router = useRouter();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setMessage("");

    try {
      const response = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: draft ?? fullName }),
      });
      const data = await response.json();
      if (!response.ok) {
        setMessage(data.error ?? "Unable to save your name.");
        return;
      }

      setDraft(null);
      setMessage("Name saved.");
      router.refresh();
    } catch {
      setMessage("Unable to save your name.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="mt-6 max-w-md">
      <label htmlFor="profile-name" className="block text-sm font-semibold">
        Full name
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          id="profile-name"
          name="fullName"
          autoComplete="name"
          value={draft ?? fullName}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={120}
          disabled={saving}
          required
          className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2"
        />
        <button
          type="submit"
          disabled={saving || draft === null || draft.trim() === fullName}
          className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save name"}
        </button>
      </div>
      {message && <p role="status" className="mt-2 text-sm text-gray-600">{message}</p>}
    </form>
  );
}
