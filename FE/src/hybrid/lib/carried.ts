/** The question taken along to the journey, so it is there before the flow is read; kept only for the language it is in. */
export const carried = (text: string, language: string) => ({ asked: { text, language } });
export function carriedBy(state: unknown, language: string): string | undefined {
  const asked = (state as Partial<ReturnType<typeof carried>> | null)?.asked;
  return asked && asked.language === language && typeof asked.text === 'string' ? asked.text : undefined;
}
