// What breaks in a feature's part is written to the console, for whoever looks into it. An error can quote the address
// that was asked, and with it the user's key, so it goes through the same redaction as the messages on the screen.

/** `what` says which part it was: `panel "x"`. */
export type Reporter = (what: string, e: unknown) => void;

/** `clean` takes the keys out of a text. */
export function createReporter(clean: (text: string) => string = (t) => t): Reporter {
  return (what, e) => {
    let text: string;
    try {
      text = describe(e);
    } catch {
      text = "an error that cannot be shown"; // even reading it throws
    }
    // One text, not the error itself: the console would show all that hangs on it as it is.
    console.error(clean(`${what} broke: ${text}`));
  };
}

/** Everything an error says: its name, text and stack, and the same of what caused it. */
function describe(e: unknown, seen: unknown[] = []): string {
  if (typeof e !== "object" || e === null) return String(e);
  if (seen.includes(e)) return "(the same again)";
  const { name = "Error", message, stack, cause, errors } = e as Partial<AggregateError>;
  const head = message === undefined ? String(e) : `${name}: ${message}`;
  // Some browsers start the stack with the text, others have only the places in it.
  const lines = [!stack ? head : message && stack.includes(message) ? stack : `${head}\n${stack}`];
  const more = Array.isArray(errors) ? (errors as unknown[]) : [];
  for (const one of more) lines.push(`One of them: ${describe(one, [...seen, e])}`);
  if (cause !== undefined) lines.push(`Caused by: ${describe(cause, [...seen, e])}`);
  return lines.join("\n");
}
