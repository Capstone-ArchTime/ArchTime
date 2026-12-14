# Giao thức review

## 1. Bốn chế độ

| Chế độ | Khi nào | Trình tự | Codex nhận gì |
|---|---|---|---|
| **DESIGN** | Đề xuất thiết kế, kiến trúc, nghiệp vụ | Claude đề xuất → Codex đánh giá độc lập → Claude kiểm chứng phát hiện với source code → Claude viết khuyến nghị tổng hợp → PO quyết định | Đường dẫn tài liệu thiết kế + code liên quan |
| **DEVELOPMENT** (chỉ sau khi PO cho phép triển khai) | Một feature có phạm vi rõ | Claude implement → chạy test liên quan → Codex review **diff thật** (`git diff`, `git diff --staged`) + code liên quan → Claude kiểm chứng, sửa lỗi hợp lệ → chạy lại test → Codex review lần cuối nếu cần | Diff + file phụ thuộc trực tiếp + kết quả test |
| **RESEARCH** | Kiểm tra/cập nhật tài liệu nghiên cứu | Claude audit/cập nhật → Codex kiểm tra nhất quán: câu hỏi nghiên cứu, phiên bản dataset, script đánh giá, kết quả, khả năng tái lập, claim thống kê, giới hạn, tương ứng với code | Paper, protocol, script, file kết quả, commit đóng băng |
| **DOCUMENTATION** | Viết tài liệu | Claude viết → Codex kiểm tra nhất quán giữa code, business rule, database, API contract, diagram, report, paper | Tài liệu mới + nguồn đối chiếu |

## 2. Giới hạn

| Quy tắc | Giá trị |
|---|---|
| Sửa trình bày, lỗi chính tả, đổi tên nhỏ | **Không** gọi Codex |
| Task thông thường | Tối đa **1** review độc lập |
| Task phức tạp (nhiều module, thuật toán, bảo mật, migration, nghiên cứu) | Tối đa **2** review |
| Tuyệt đối | **3** chu kỳ cho một task (script chặn chu kỳ thứ 4) |
| Dừng sớm | Khi tiêu chí chấp nhận của task đã đạt |
| Ngữ cảnh | Dùng lại review trước (nêu id phát hiện cũ); chỉ chỉ ra file thay đổi + phụ thuộc trực tiếp; **không** phân tích lại toàn repo |
| Hạn mức | Tôn trọng giới hạn Claude Pro và ChatGPT Plus; nếu bị giới hạn thì dừng và báo, không thử lại vòng lặp |

## 3. Phân loại mỗi phát hiện của Codex (Claude làm, bắt buộc)

| Nhãn | Điều kiện | Hành động |
|---|---|---|
| **VERIFIED** | Claude tự tái hiện hoặc đọc thấy trong code/tài liệu, có `path:line` hoặc output test | Sửa (nếu thuộc phạm vi đã được phép) |
| **PARTIALLY VERIFIED** | Một phần đúng, phần còn lại sai hoặc đã được xử lý | Sửa phần đúng, ghi rõ phần bác |
| **REJECTED** | Bằng chứng mâu thuẫn với phát hiện | Ghi lý do + bằng chứng |
| **NEEDS BUSINESS DECISION** | Đúng về kỹ thuật nhưng lựa chọn thuộc nghiệp vụ | Đưa vào danh sách quyết định của PO (`27-product-owner-decisions.md`) |
| **NEEDS MORE EVIDENCE** | Không đủ dữ liệu để kết luận (ví dụ cần benchmark trên hạ tầng thật) | Ghi việc cần đo, ai đo, khi nào |

Mỗi phát hiện được chấp nhận phải có bằng chứng. **Không triển khai một gợi ý chỉ vì một AI khác đề xuất.**

## 4. Quy trình một lần review

1. Claude tạo `tasks/<TaskId>.md`: mục tiêu, phạm vi file, câu hỏi cụ thể, phát hiện cũ cần kiểm lại, tiêu chí chấp nhận.
2. `scripts/ai/invoke-codex-review.ps1 -TaskId <id> -Mode <mode> -Cycle <n> -PromptFile tasks/<id>.md -ContextFiles <paths>`.
3. Script ghi commit, nhánh, upstream, số file thay đổi; chạy Codex read-only; tách phản hồi cuối khỏi log chẩn đoán; tạo bản sanitized.
4. Claude đọc phản hồi **thật**. Nếu lệnh lỗi, báo đúng lỗi, không mô phỏng kết quả.
5. Claude kiểm chứng từng phát hiện (§3), viết `reviews/<TaskId>.md`, thêm một dòng vào `REVIEW-HISTORY.md`, cập nhật `STATUS.md`.
6. Chỉ bản sanitized được đưa vào `responses/` (`-Publish`). Log thô ở `%TEMP%\archtime-ai\<TaskId>` và không bao giờ được commit.

## 5. An toàn
- Sandbox luôn `read-only`; script không có cờ bypass hay cờ truyền thẳng tham số cho Codex.
- Script từ chối chạy khi đang ở trong sandbox Codex (`CODEX_SANDBOX*`) hoặc khi một lần review khác đang chạy (`ARCHTIME_AI_REVIEW_ACTIVE`). Vì vậy Codex không thể gọi lại Claude hoặc tự gọi chính nó.
- Prompt nhắc tới file xác thực sẽ bị từ chối. Script không đọc `auth.json`; chỉ đọc giá trị `slug` trong `models_cache.json` khi model lỗi.
- Không thay đổi `~/.codex/config.toml` hay bất kỳ cấu hình toàn cục nào; không đổi phương thức đăng nhập/thanh toán.
