/** A failed request, with a message that can be shown to the user. */
export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message);
  }
}

/** Calls the app's own API and returns the JSON answer. Throws RequestError for every kind of failure. */
export async function api<T = Record<string, unknown>>(
  url: string,
  { method, body, signal }: { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown; signal?: AbortSignal } = {}
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      signal,
      cache: "no-store",
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new RequestError("The server could not be reached. Check that the app is running.", 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.success === false) {
    throw new RequestError(data?.message || `The request failed (HTTP ${res.status}).`, res.status, data?.code);
  }
  return data as T;
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.");
