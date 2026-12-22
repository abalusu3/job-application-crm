export async function api<T = void>(path: string, method = "GET", body?: object): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body && { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error ?? "Can't reach the server");
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export const fields = (form: HTMLFormElement) => Object.fromEntries(new FormData(form));

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const shortDate = (value: string) =>
  // A bare date is read as local midnight, so it doesn't shift a day.
  new Date(value.length === 10 ? `${value}T00:00` : value).toLocaleDateString("en-US", {
    month: "numeric",
    day: "numeric",
  });

// Today as YYYY-MM-DD in local time.
export const today = () => new Date().toLocaleDateString("en-CA");

export const confirmUnapply = (appliedOn: string) =>
  confirm(`Moving back to Saved clears the applied date (${shortDate(appliedOn)}). Continue?`);

export const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000));
