/**
 * Log the raw error on the server and hand the client a generic, user-safe message
 * (no Postgres messages, column names or stack traces).
 */
export function safeError(err: unknown, userMessage: string): Error {
  console.error("[server-error]", userMessage, err);
  return new Error(userMessage);
}
