// The search of the FAQ page (pages/Faq.tsx): every word must appear in the question or its answer, without regard to
// case or Vietnamese marks.

export type FaqQuestion = { id: string; q: string; a: string };
export type FaqGroup = { id: string; title: string; items: readonly FaqQuestion[] };

/** Lower case without Vietnamese marks, so "mat khau" finds "mật khẩu". */
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();

/** The groups with only the questions whose question or answer holds every word of the query; empty groups are left out. */
export function filterFaq(groups: readonly FaqGroup[], query: string): FaqGroup[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...groups];
  return groups
    .map(g => ({ ...g, items: g.items.filter(i => { const text = fold(`${i.q} ${i.a}`); return words.every(w => text.includes(w)); }) }))
    .filter(g => g.items.length > 0);
}
