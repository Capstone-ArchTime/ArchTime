import { defineMessages } from '@/i18n/define';

export const READER_MSG = defineMessages({
  title: 'Document reader', documents: 'Documents of this learning path', close: 'Close the document', download: 'Download the original', downloadFailed: 'Could not download the file.',
  pages: 'Pages of {name}', page: 'Page {n}', of: 'of {n}', goTo: 'Page number', previous: 'Previous page', next: 'Next page', pageFailed: 'This page could not be drawn.',
  zoomIn: 'Zoom in', zoomOut: 'Zoom out', fit: 'Fit the width', full: 'Full screen', leaveFull: 'Leave full screen', ask: 'AI Mentor', askTip: 'Ask the AI mentor beside the document',
  find: 'Search the document', findIn: 'Search all {n} pages…', previousHit: 'Previous result', nextHit: 'Next result', closeFind: 'Close the search', hits: '{i} of {n}', noHits: 'No results', noText: 'This document has no text to search: its pages are pictures.', reading: 'Reading page {i} of {n}…',
  loading: 'Opening the document…', converting: 'Turning the {type} file into pages. The first time can take a minute; after that it opens at once.',
  failed: 'The document could not be opened', notPdf: 'The server did not send pages that can be read here.', damaged: 'The file is damaged or is not a readable PDF.', locked: 'The file is protected by a password.', retry: 'Try again',
  fromAnswer: 'From the AI answer', locating: 'Looking for the quoted passage…', locatingPage: 'Looking for the quoted passage… page {i} of {n}', found: 'Highlighted on page {n}', foundPages: 'Highlighted on pages {n}', partly: 'Only part of the passage matches; that part is highlighted on page {n}',
  area: 'The area read from the picture (OCR) is marked on page {n}', missingOnPage: 'The passage was not found word for word on page {n}, so nothing is highlighted.', missing: 'The passage was not found in this document, so nothing is highlighted.',
  pageOnly: 'The answer names page {n} without a passage, so nothing is highlighted.', noPlace: 'The answer names this document without a place in it, so nothing is highlighted.', noPage: 'The answer names page {n}, but this document has {count} pages.',
  back: 'Back to the passage', hide: 'Hide this note',
  sources: 'Documents', open: 'Open {name}, {ref}', openPlain: 'Open {name}', read: 'Read here',
}, {
  title: 'Trình đọc tài liệu', documents: 'Tài liệu của lộ trình này', close: 'Đóng tài liệu', download: 'Tải tệp gốc', downloadFailed: 'Không tải được tệp.',
  pages: 'Các trang của {name}', page: 'Trang {n}', of: '/ {n}', goTo: 'Số trang', previous: 'Trang trước', next: 'Trang sau', pageFailed: 'Không vẽ được trang này.',
  zoomIn: 'Phóng to', zoomOut: 'Thu nhỏ', fit: 'Vừa chiều ngang', full: 'Toàn màn hình', leaveFull: 'Thoát toàn màn hình', ask: 'AI Mentor', askTip: 'Hỏi mentor AI ngay bên cạnh tài liệu',
  find: 'Tìm trong tài liệu', findIn: 'Tìm trong cả {n} trang…', previousHit: 'Kết quả trước', nextHit: 'Kết quả sau', closeFind: 'Đóng tìm kiếm', hits: '{i} / {n}', noHits: 'Không có kết quả', noText: 'Tài liệu này không có chữ để tìm: các trang là ảnh.', reading: 'Đang đọc trang {i} / {n}…',
  loading: 'Đang mở tài liệu…', converting: 'Đang chuyển tệp {type} thành các trang. Lần đầu có thể mất khoảng một phút; các lần sau mở ngay.',
  failed: 'Không mở được tài liệu', notPdf: 'Máy chủ không gửi về các trang đọc được tại đây.', damaged: 'Tệp bị hỏng hoặc không phải PDF đọc được.', locked: 'Tệp được bảo vệ bằng mật khẩu.', retry: 'Thử lại',
  fromAnswer: 'Từ câu trả lời của AI', locating: 'Đang tìm đoạn trích…', locatingPage: 'Đang tìm đoạn trích… trang {i} / {n}', found: 'Đã tô sáng ở trang {n}', foundPages: 'Đã tô sáng ở các trang {n}', partly: 'Chỉ khớp một phần đoạn trích; phần khớp được tô sáng ở trang {n}',
  area: 'Vùng đọc từ ảnh (OCR) được đánh dấu ở trang {n}', missingOnPage: 'Không tìm thấy đúng đoạn trích ở trang {n} nên không tô sáng.', missing: 'Không tìm thấy đoạn trích trong tài liệu này nên không tô sáng.',
  pageOnly: 'Câu trả lời chỉ nêu trang {n}, không kèm đoạn trích, nên không tô sáng.', noPlace: 'Câu trả lời chỉ nêu tài liệu này, không nêu vị trí, nên không tô sáng.', noPage: 'Câu trả lời nêu trang {n}, nhưng tài liệu này có {count} trang.',
  back: 'Về đoạn trích', hide: 'Ẩn ghi chú này',
  sources: 'Tài liệu nguồn', open: 'Mở {name}, {ref}', openPlain: 'Mở {name}', read: 'Đọc tại đây',
});
