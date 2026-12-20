// The words of the architecture pages a newcomer may not know, each with a one-sentence definition in both languages.
// One list for the whole app: a <Term> (components/Term.tsx) underlines the word with dots and shows the sentence on
// hover or focus, so the pages can keep their words short without leaving anyone behind.

export const TERMS = {
  snapshot: {
    en: ['Snapshot', 'The architecture as it was at one commit: everything on the page is read from that point in the history.'],
    vi: ['Snapshot', 'Kiến trúc tại một commit: mọi thứ trên trang đều được đọc từ thời điểm đó trong lịch sử.'],
  },
  commit: {
    en: ['Commit', 'One saved change in the Git history of the repository.'],
    vi: ['Commit', 'Một lần lưu thay đổi trong lịch sử Git của repository.'],
  },
  container: {
    en: ['Container (C2)', 'Something that runs or stores data on its own: a web app, an API, a database, an external service.'],
    vi: ['Container (C2)', 'Một thứ chạy hoặc lưu dữ liệu độc lập: ứng dụng web, API, cơ sở dữ liệu, dịch vụ bên ngoài.'],
  },
  component: {
    en: ['Component (C3)', 'A group of files inside a container that do one job together.'],
    vi: ['Thành phần (C3)', 'Một nhóm tệp trong một container cùng làm một việc.'],
  },
  fact: {
    en: ['FACT', 'Read directly from the code or the Git history.'],
    vi: ['FACT', 'Đọc trực tiếp từ mã nguồn hoặc lịch sử Git.'],
  },
  inference: {
    en: ['INFERENCE', 'Concluded from the facts (by rules or an AI): likely, but worth checking.'],
    vi: ['INFERENCE', 'Suy ra từ các dữ kiện (bằng quy tắc hoặc AI): có khả năng đúng nhưng nên kiểm tra.'],
  },
  unknown: {
    en: ['UNKNOWN', 'Not enough evidence to say either way.'],
    vi: ['UNKNOWN', 'Chưa đủ bằng chứng để khẳng định.'],
  },
  coverage: {
    en: ['Coverage', 'The share of files whose dependencies could be read: the lower it is, the more of the map is missing.'],
    vi: ['Độ phủ', 'Tỉ lệ tệp đọc được phụ thuộc: càng thấp thì bản đồ càng thiếu.'],
  },
  dependency: {
    en: ['Dependency', 'One part uses another (it imports or calls it), so a change in the second can affect the first.'],
    vi: ['Phụ thuộc', 'Một phần dùng phần khác (import hoặc gọi nó), nên sửa phần sau có thể ảnh hưởng phần trước.'],
  },
  cycle: {
    en: ['Cycle', 'Parts that depend on each other in a loop, so none of them can be changed or read alone.'],
    vi: ['Vòng lặp', 'Các phần phụ thuộc lẫn nhau thành vòng, nên không sửa hay đọc riêng được phần nào.'],
  },
  hotspot: {
    en: ['Changes often', 'Among the parts changed in the most commits lately: read carefully and ask before editing.'],
    vi: ['Hay thay đổi', 'Thuộc nhóm có nhiều commit nhất gần đây: đọc kỹ và hỏi trước khi sửa.'],
  },
  fanInOut: {
    en: ['In / out', 'How many other parts use this one (in), and how many it uses (out).'],
    vi: ['Vào / ra', 'Bao nhiêu phần khác dùng phần này (vào), và nó dùng bao nhiêu phần (ra).'],
  },
  broad: {
    en: ['Broad scope', 'Many files and many kinds of work in one part: it may do too much (a suggestion, not a rule).'],
    vi: ['Phạm vi rộng', 'Nhiều tệp và nhiều loại việc trong một phần: có thể nó gánh quá nhiều (gợi ý, không phải quy tắc).'],
  },
  mining: {
    en: ['Mining', 'Reading the repository and its history to build the architecture shown here.'],
    vi: ['Mine', 'Đọc repository và lịch sử của nó để dựng kiến trúc hiển thị ở đây.'],
  },
} as const satisfies Record<string, Record<'en' | 'vi', readonly [string, string]>>;

export type TermId = keyof typeof TERMS;

/** The word and its sentence in a language. */
export function term(id: TermId, language: 'en' | 'vi'): { word: string; definition: string } {
  const [word, definition] = TERMS[id][language];
  return { word, definition };
}
