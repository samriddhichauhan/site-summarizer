/**
 * Errors whose message is safe to show to API clients.
 *
 * Anything thrown that is NOT an ApiError is treated as an internal failure:
 * the client gets a generic message and the details go to the server log only.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new ApiError(400, "bad_request", message, details);
export const unauthorized = (message = "Authentication required.") =>
  new ApiError(401, "unauthorized", message);
export const forbidden = (message = "You do not have permission to perform this action.") =>
  new ApiError(403, "forbidden", message);
export const notFound = (message = "Resource not found.") => new ApiError(404, "not_found", message);
export const conflict = (message: string) => new ApiError(409, "conflict", message);
export const payloadTooLarge = (message = "Request body is too large.") =>
  new ApiError(413, "payload_too_large", message);
export const unprocessable = (message: string) => new ApiError(422, "unprocessable", message);
export const tooManyRequests = (message = "Too many requests. Please slow down.") =>
  new ApiError(429, "rate_limited", message);
export const badGateway = (message: string) => new ApiError(502, "bad_gateway", message);
export const serviceUnavailable = (message: string) =>
  new ApiError(503, "service_unavailable", message);

/** Message that may be shown to a client for any thrown value. */
export function publicMessage(err: unknown, fallback = "An unexpected error occurred."): string {
  return err instanceof ApiError ? err.message : fallback;
}
