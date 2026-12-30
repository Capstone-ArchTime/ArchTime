/** The name of an account, from the people of the workspace; its id when nobody there has it (someone who left). */
export function personName(id: string | undefined, people: readonly { userId: string; name: string; email?: string }[] | null): string {
  const person = id ? people?.find(p => p.userId === id) : undefined;
  return person?.name.trim() || person?.email?.trim() || id || '';
}
