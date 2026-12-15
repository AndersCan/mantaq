/** What a thrown value says: `<name>: <message>` for an Error, else its string form. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
