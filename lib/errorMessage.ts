// Turns an error into a short message a person can act on.
//
// Technical failures (no connection, timeouts, a server page that isn't
// JSON) get plain-language text; any other error keeps its own message, and
// `fallback` covers errors without one.

const OFFLINE = "You're offline. Check your connection and try again.";
const TIMEOUT = 'This is taking too long. Please try again.';
const UNREACHABLE =
  "We couldn't reach ParkCity right now. Please try again in a moment.";

// Connection failures as reported by Android (Java exceptions), iOS
// (NSURLError) and fetch itself.
const OFFLINE_PATTERN =
  /network request failed|fetch failed|failed to fetch|network error|UnknownHostException|Unable to resolve host|ConnectException|Failed to connect|NoRouteToHost|SSLException|connection abort|appears to be offline|NSURLErrorDomain|not connected to the internet|could not connect to the server/i;

const TIMEOUT_PATTERN = /SocketTimeoutException|timed out|timeout/i;

export function getErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;

  if (error.name === 'AbortError' || error.name === 'TimeoutError') {
    return TIMEOUT;
  }

  const message = error.message.trim();

  // Checked before the offline pattern: a timeout also reads "fetch failed".
  if (TIMEOUT_PATTERN.test(message)) {
    return TIMEOUT;
  }

  if (OFFLINE_PATTERN.test(message)) {
    return OFFLINE;
  }

  // The server answered with an HTML error page (e.g. while it restarts).
  if (/JSON Parse error|Unexpected token .* JSON|is not valid JSON/i.test(message)) {
    return UNREACHABLE;
  }

  return message || fallback;
}
