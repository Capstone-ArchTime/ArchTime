# 11 — So sánh Option A / B / C và khuyến nghị (mục 19, 20)

> Effort tính bằng **person-day (pd)**; giả định ở `12-backlog-roadmap-risks.md` §22.1. Con số là **ước lượng của nhóm phân tích**, không phải cam kết.

## 19. Ba phương án

### Option A — Thay đổi tối thiểu (~32 pd)
Sửa trình bày và các điểm rẻ: số trang; Scrum/Process; Use Case tổng; Conceptual; C4 + Deployment; đổi nhãn PM/Platform Admin/Project; Folder view toggle; header view; Compare mặc định theo tag + component diff trước; suitability check; bộ repo demo chuẩn mine sẵn; K17; giảm rủi ro K16 bằng cấu hình (`MINING_MAX_CONCURRENT=1`, batch nhỏ, mine theo tag); RCR/R7 bổ sung depth-2 và thống nhất RQ; đổi tên Learning Path → Onboarding Plan (chỉ nhãn).

### Option B — Cân bằng (~78 pd) = A + 
Org Admin; mời tạo tài khoản pending; Admin gán PM; project switcher + E2E đa project; OrgUnit tùy chọn (không quyền); Onboarding Plan mở rộng (doc/checklist/task, ngưỡng, nộp/duyệt) + mentor chế độ onboarding (cờ); Component Diagram import/generate/template/kéo node + export Mermaid/C4; pattern detection có confidence; **mining worker tách** (DB queue); audit bổ sung; bản đánh giá đóng băng (tag + `--frozen`).

### Option C — Tái thiết kế enterprise đầy đủ (~190+ pd) = B +
SSO/SAML/SCIM; phân quyền kế thừa theo OrgUnit (Unit Manager); sprint planning nội bộ + dependency + CPM; trình vẽ diagram kéo-thả đầy đủ; import Mermaid/PlantUML/draw.io; assessment engine (ngân hàng câu hỏi, chấm điểm, chứng chỉ); extractor đa ngôn ngữ tree-sitter + alias resolution + đánh giá lại toàn bộ RQ; nhận dạng microservices; invoice/VAT, auto-renew; Redis queue + autoscale worker.

## So sánh

| Tiêu chí | A — Tối thiểu | B — Cân bằng | C — Enterprise đầy đủ |
|---|---|---|---|
| Bao phủ 18 điểm hội đồng | ~11/18 đầy đủ, 5 một phần (CF-05, 06, 09, 10 mỏng) | 16/18 đầy đủ; CF-08 tối thiểu có chủ đích; CF-18 chờ xác nhận | 18/18 (nhưng CF-08 trái Scrum) |
| Giá trị sản phẩm | Trung bình — dễ hiểu hơn, chưa "enterprise" | **Cao** — câu chuyện onboarding doanh nghiệp hoàn chỉnh | Rất cao trên giấy, phân tán khỏi lõi |
| Độ phức tạp / effort | ~32 pd | ~78 pd | ~190+ pd |
| Tái sử dụng code | ~95% | ~85% (mở rộng, không viết lại) | ~55% (nhiều module mới) |
| Migration DB | Không | Additive (enum + field + 1 collection) | Lớn (quyền kế thừa, sprint model, assessment) |
| Tác động nghiên cứu | Không (chỉ sửa trình bày) | Không, nếu giữ bản đóng băng; mentor cờ tắt | **Phải chạy lại mọi RQ** (extractor/clustering đổi) |
| Rủi ro regression | Thấp | Trung bình (Org Admin, worker) — giảm bằng flag + test ma trận | Cao |
| Sẵn sàng demo/bảo vệ | Nhanh nhất | Tốt nếu chia pha (P0 = A trước) | Không kịp |
| Tiềm năng thương mại | Thấp–TB | **Cao** | Cao nhưng chi phí vận hành lớn |
| Thời gian & người (4 người) | ~1.5–2 tuần | ~4–5 tuần (P0 1.5–2 tuần + P1 2.5–3 tuần) | ≥ 10–12 tuần |

## 20. Khuyến nghị

**Chọn Option B, thực hiện theo pha: P0 (≈ Option A) trước, P1 phần còn lại của B; Option C chỉ để làm Future Work.**

Lý do:
1. **Đáp ứng thực chất hội đồng** mà không chạy theo từng câu chữ: những điểm hội đồng thấy thiếu (Compare kiến trúc, onboarding do PM soạn) phần lớn **đã có trong code** → B tập trung *làm lộ ra* và *hoàn thiện* thay vì xây lại.
2. **Có bằng chứng định lượng** ủng hộ hướng Folder view (paper tự khuyến nghị) → thay đổi visualization vừa đúng góp ý vừa nhất quán với nghiên cứu.
3. **Không phá kết quả nghiên cứu:** mọi thay đổi B dùng nguyên thuật toán đã đánh giá; phần đổi mentor nằm sau cờ; có bản đóng băng.
4. **Giải quyết rủi ro lớn nhất (K16)** — điều kiện để demo trực tiếp trên staging; A chỉ giảm nhẹ bằng cấu hình.
5. **Tránh scope creep có chủ đích:** từ chối có lý do CPM/sprint planning, LMS, quản lý quyền GitHub, trình vẽ đầy đủ.
6. **Khả thi với 4 người** nếu chia pha và chạy song song (xem roadmap).

Điều kiện để B thành công: PO xác nhận các quyết định ở `13-demo-defense-decisions.md` §26 (đặc biệt: hạn bảo vệ tiếp theo, chi phí Render worker, ai là Product Owner/Scrum Master, thuật ngữ đơn vị tổ chức).
