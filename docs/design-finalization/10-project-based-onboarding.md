# 10 — Project-based Onboarding (P0)

> As-Is (origin/Develop): `OnboardingPath` (projectId, title, description, status `draft|published`, `steps[]` kind `component|commit|adr|question`, `revision` đếm lần lưu, step `revision{commit, snapshotId, workspaceRevision, pinnedAt, fingerprint}`) · `OnboardingAssignment` (pathId, userId, assignedBy, `progress{stepId:{attempts,lastChoice,completedAt}}`, unique pathId+userId) · `stepForLearner()` giấu `correctIndex`/`explanation` tới khi trả lời đúng · `StepRevisionService` cảnh báo step lỗi thời · trang `PathEditor`, `LearningPath`, `OnboardingProgressTab`.
>
> **Lỗ hổng cần sửa:** không có passing score; trả lời sai được thử lại không giới hạn và step chỉ "xong" khi chọn đúng → đoán lần lượt là qua; không có trạng thái nộp/duyệt; không có step tài liệu/checklist/task.

Mục tiêu sản phẩm: **rút ngắn thời gian tới First Accepted Contribution (FAC)**. Không phải "đổi tên Learning Path".

## 1. Onboarding Plan Builder

| Khả năng | Thiết kế | Dựa trên |
|---|---|---|
| Plan theo project | `OnboardingPath` giữ collection, nhãn UI "Onboarding Plan" | có |
| Nhiều plan theo vị trí | trường `targetRole?: string` tự do ("Backend", "Frontend", "QA") | mới |
| Template | plan `isTemplate: true` trong project; **"Create from template"** = clone | mới |
| Clone plan | sao chép steps (step id mới, `revision` pin lại theo snapshot hiện tại) | mới |
| Prerequisite | `step.prerequisites: stepId[]` (DAG, kiểm tra chu trình bằng cùng hàm của task — [13](13-critical-path-and-realtime.md)) | mới |
| Required / optional | `step.required: boolean` (mặc định true); hoàn thành plan chỉ cần mọi step required | mới |
| Deadline | `dueInDays` trên plan (tính `dueAt` khi giao) + override theo assignment | mới |
| Passing score, retry policy | trên step `quiz`: `passingScore` (%), `maxAttempts`, `cooldownMinutes`, `revealAnswers` | mới |
| Reviewer | `reviewerId` mặc định trên plan (PM hoặc Member được chỉ định), override theo assignment | mới |
| Publish & versioning | Publish tạo bản bất biến `plan_versions{planId, version, steps}`; assignment **ghim** `planVersion` | mới (revision hiện có giữ cho OCC) |
| Giao cho 1 hoặc nhiều người | `POST …/assignments {userIds[]}`; chỉ ProjectMember active | mở rộng |
| Theo dõi tiến độ | bảng assignment + trạng thái + overdue + blocked | mở rộng `OnboardingProgressTab` |
| Yêu cầu học lại nội dung lỗi thời | PM chọn step lỗi thời (fingerprint đổi) → **Request re-learn**: reset progress step đó, assignment về `IN_PROGRESS`, ghi lý do | dựa trên `StepRevisionService` |

## 2. Step types

| Kind | Data structure (ngoài `id, kind, title, body, required, prerequisites, revision`) | Completion rule | Verification | Evidence | Tự động / thủ công | Failure & retry | UI |
|---|---|---|---|---|---|---|---|
| `document` | `url?` hoặc `markdown?` (nội bộ, ≤ 50 KB), `estimatedMinutes?` | Learner bấm "Đã đọc" sau khi mở | Ghi `openedAt` trước `completedAt` (chặn bấm khi chưa mở) | mở/đọc timestamp | Tự động (self-attest) | — | Viewer markdown / link ngoài |
| `checklist` | `items[{id, text, required}]` | Mọi item required được tick | Server lưu từng item | danh sách tick + thời điểm | Self-attest | — | Checkbox list |
| `component` (có) | `componentId` (designed hoặc recovered key + version) | Mở Inspector component ≥ 1 lần rồi xác nhận | `openedAt` | — | Self-attest | Step lỗi thời khi fingerprint đổi | Link sang Explorer focus mode |
| `architecture` | `lens`, `source`, `versionId?`, `focus?: componentIds[]` | Mở view được chỉ định rồi xác nhận | `openedAt` | — | Self-attest | — | Nhúng Explorer |
| `commit` (có) | `commitTitle` + hash trong `revision` | Mở evidence commit rồi xác nhận | `openedAt` | — | Self-attest | — | Evidence panel |
| `adr` (có) | `adrId` | Mở ADR rồi xác nhận | `openedAt` | — | Self-attest | ADR bị sửa → lỗi thời | ADR viewer |
| `quiz` (**mới**, thay `question` cho nội dung mới) | `questions[{id, type, prompt, options?, answerKey (server-only), points, explanation}]`, `passingScore`, `maxAttempts`, `cooldownMinutes`, `revealAnswers: after-pass|after-exhausted|never`, `shuffle` | Điểm attempt ≥ `passingScore` | **Chấm ở server** (§3) | `assessment_attempts` | Tự động (trắc nghiệm) / thủ công (short answer) | Hết lượt → `FAILED`, PM có thể cấp thêm lượt | Quiz player |
| `question` (legacy) | như hiện tại | như hiện tại | — | — | — | Giữ đọc được; editor đề xuất "Convert to quiz" | Như hiện tại |
| `task` | `taskId` (task native hoặc Jira key), `acceptance?: string` | Contribution liên kết task được reviewer **Approve** | [§4](#4-first-contribution) | `contributions` | Thủ công (reviewer) + kiểm tra tự động (PR/commit tồn tại) | Changes requested → nộp lại | Task Detail ([14](14-task-driven-architecture-onboarding.md)) |
| `review` | `instructions`, `reviewerId?` | Reviewer đánh dấu **Pass** (buổi trao đổi, demo code…) | Reviewer ghi chú | ghi chú + thời điểm | Thủ công | Fail → nhắc lại | Nút cho reviewer |

Quy tắc chung: step bị khóa khi prerequisite chưa xong (server kiểm tra, trả 409 `STEP_LOCKED`); hoàn thành plan = mọi step required `completed` → assignment chuyển `PENDING_REVIEW` (nếu plan có reviewer) hoặc `COMPLETED`.

## 3. Assessment

| Loại câu | Chấm | Phạm vi |
|---|---|---|
| Single choice | tự động | P0 |
| Multiple choice (chọn nhiều, đúng khi tập chọn = tập đáp án) | tự động | P0 |
| True/False | tự động (single choice 2 phương án) | P0 |
| Short answer | **reviewer chấm** (pass/fail + ghi chú); không tự chấm bằng AI | P1 |
| Practical task | qua step `task` | P0 |
| Manual review | qua step `review` | P0 |

**Chống lộ đáp án (bắt buộc):**
1. `answerKey` và `explanation` **không bao giờ** nằm trong payload gửi learner trước khi `revealAnswers` thỏa (test RB-N07).
2. Server tạo attempt khi learner bấm "Start" (lưu thứ tự phương án đã xáo); learner nộp **một lần** toàn bộ câu trả lời; server chấm, lưu, trả `{score, passed, perQuestion:[correct?]}` — không trả đáp án đúng nếu chưa đạt.
3. `maxAttempts` (mặc định 3), `cooldownMinutes` (mặc định 0 khi demo) chặn đoán lần lượt.
4. **Question versioning:** sửa câu hỏi sau khi publish tạo plan version mới; attempt lưu `planVersion` + `questionId` → lịch sử không bị nghĩa lại.
5. AI Mentor ở protect mode khi learner có quiz đang mở ([11 §5](11-ai-mentor-design.md#5-bảo-vệ-tính-toàn-vẹn-assessment)).
6. Attempt history hiển thị cho learner (điểm, thời gian) và PM (chi tiết từng câu).

## 4. First Contribution

```mermaid
sequenceDiagram
  actor PM
  actor N as Newcomer
  participant AT as ArchTime
  participant GH as Git host
  PM->>AT: Giao plan có step task (vd. "Implement VNPay Refund")
  N->>AT: Mở Task Detail: component liên quan, tài liệu, ADR, commit tham chiếu
  N->>AT: Hoàn thành step document / architecture / quiz (đạt)
  N->>GH: Code, mở Pull Request "PAY-12 VNPay refund"
  N->>AT: Submit contribution {prUrl | commitHash | link | note}, taskIds
  AT->>GH: (nếu có token) kiểm tra PR tồn tại, trạng thái, commit
  AT-->>PM: Notification + SSE ONBOARDING_REVIEW_REQUESTED
  PM->>AT: Review: xem diff summary, component impact, conformance
  alt Cần sửa
    PM->>AT: Request changes + ghi chú
    AT-->>N: Assignment CHANGES_REQUESTED
    N->>AT: Nộp lại
  else Đạt
    PM->>AT: Approve
    AT->>AT: contribution ACCEPTED, step task completed, FAC ghi nhận
    AT->>AT: Mọi step required xong → assignment COMPLETED
  end
```

| Câu hỏi | Quy tắc |
|---|---|
| Ai xác nhận? | Reviewer của assignment (mặc định PM; Member được chỉ định nếu có `reviewerId`). Không tự duyệt (RB-N09). |
| Khi nào "accepted"? | Reviewer **Approve** một contribution có ít nhất một bằng chứng kỹ thuật kiểm chứng được (PR URL, commit hash có trong repo đã mine, hoặc link MR) **hoặc** bằng chứng mô tả nếu project không dùng PR (reviewer chịu trách nhiệm). `mergedAt` được ghi nếu kiểm tra được nhưng **không bắt buộc** để accepted. |
| PR bị đóng/từ chối/chưa merge | Đóng không merge → hiển thị cảnh báo cho reviewer; reviewer quyết định (thường Request changes). Chưa merge → được approve nếu reviewer chấp nhận; metric "Time to First Merged Contribution" tính riêng khi có `mergedAt`. |
| Project không dùng GitHub PR | Evidence `commitHash` (đối chiếu `task_commits`/snapshot khi được mine) hoặc `link` (GitLab MR, Bitbucket PR) hoặc `note`. |
| Một contribution nhiều task | `taskIds[]`; approve một lần hoàn thành mọi step task tương ứng; FAC tính một lần (thời điểm approve sớm nhất). |
| Tài liệu/kiến trúc đổi giữa chừng | Assignment ghim `planVersion`; step lỗi thời (fingerprint) hiện cảnh báo; PM chọn giữ, Request re-learn, hoặc chuyển assignment sang version mới theo workflow §5.1 (preview, OCC, giữ progress các step không đổi id). |

## 5. Trạng thái assignment

```mermaid
stateDiagram-v2
  [*] --> ASSIGNED: PM giao
  ASSIGNED --> IN_PROGRESS: learner mở step đầu tiên
  IN_PROGRESS --> PENDING_REVIEW: mọi step required xong (plan có reviewer)
  IN_PROGRESS --> COMPLETED: mọi step required xong (không reviewer)
  PENDING_REVIEW --> CHANGES_REQUESTED: reviewer yêu cầu sửa
  CHANGES_REQUESTED --> IN_PROGRESS: learner tiếp tục
  PENDING_REVIEW --> COMPLETED: reviewer approve
  ASSIGNED --> CANCELLED
  IN_PROGRESS --> CANCELLED: PM hủy / mất quyền / project archive
  CHANGES_REQUESTED --> CANCELLED
  COMPLETED --> IN_PROGRESS: PM Request re-learn (ghi lý do)
```

"Not Assigned" = không có bản ghi. `Overdue` và `Blocked` là **cờ suy ra** (quá `dueAt` khi chưa terminal; step task đang bị dependency chặn hoặc learner bấm "I'm blocked"), không phải trạng thái.

### 5.1 Ghim phiên bản kế hoạch (bắt buộc, sửa đổi 13/12/2026)

**As-Is đã xác minh:** `OnboardingLearningUseCases.ts:53-89` (origin/Develop) đọc `path.steps` của **plan hiện hành** khi hiển thị, đánh dấu xong, trả lời câu hỏi và chấm điểm. Assignment hiện chỉ có `pathId`, không có `planVersion` (`OnboardingAssignmentModel.ts`). Hệ quả: PM sửa plan sau khi giao thì learner bị chấm theo nội dung khác với lúc được giao. Chỉ thêm `planVersion` vào schema là không đủ.

**Quy tắc:** mọi thao tác gắn với assignment đọc steps từ `plan_versions{planId, version = assignment.planVersion}`, **không bao giờ** đọc từ `onboardingpaths.steps` (đó là bản nháp đang soạn). `plan_versions` ghim **title, description, steps (kèm `answerKey`, `passingScore`, `maxAttempts`, `revealAnswers`), reviewer policy**; trạng thái "plan đã bị gỡ publish" **không** đóng assignment đang mở (chỉ chặn giao mới).

**Checklist chuyển đổi code hiện có** (đọc plan hiện hành ở origin, `OnboardingLearningUseCases.ts`; review cuối mục H): `mine()` dòng 20–23 (kiểm tra plan còn published), `myPaths()` 29–45 (title/description/progress/next step), `view()` 51–59 (fingerprint + steps), `complete()` 64–71, `reopen()` 78–83, `answer()` 87–104. Cả sáu phải đọc từ version ghim; test OB-PIN-06 bao phủ từng hàm.

| Thao tác | Nguồn dữ liệu bắt buộc | Kiểm tra |
|---|---|---|
| Hiển thị step cho learner | `plan_versions[assignment.planVersion].steps` | step id phải thuộc version đó, nếu không thì 404 |
| Đánh dấu xong / checklist | như trên | `progress[stepId]` chỉ nhận step của version |
| Chấm quiz | `answerKey`, `passingScore`, `maxAttempts` của version ghim; `assessment_attempts.planVersion` = version ghim | attempt khác version thì 409 `PLAN_VERSION_MISMATCH` |
| Mentor guidance | ngữ cảnh plan = version ghim; chế độ bảo vệ dựa trên quiz của version đó | — |
| Nộp evidence (step task) | `taskId`, `acceptance` của version ghim | — |
| Review / approve | reviewer xem step + acceptance của version ghim; `contributions.planVersion` | — |
| Tính tiến độ / hoàn thành | "mọi step required" của version ghim | — |

**Publish version mới:** tạo `plan_versions{version+1}` và **không chạm** assignment đang mở. Assignment mới mặc định dùng version mới nhất.

**Chuyển assignment sang version mới (migration workflow, chỉ PM, `admin`):**
1. `POST /projects/:id/assignments/:aid/migrate {toVersion, expectedVersion}` → server trả **preview**: step giữ nguyên id (progress giữ), step mới (chưa làm), step bị bỏ (progress lưu vào `migratedFrom` để audit), quiz đổi đáp án (attempt cũ **không** tính, mở lượt mới).
2. PM xác nhận → OCC trên `assignment.version`; ghi `statusHistory {reason:'PLAN_MIGRATED', from:v, to:v'}`; notification cho learner.
3. Cấm migrate khi assignment `PENDING_REVIEW` (phải review xong hoặc request changes trước), để review luôn ứng với một version. Migrate chạy trong **một transaction**: đổi `planVersion`, chuyển progress, đặt `void` cho attempt đang `started` của version cũ ([16 §4](16-database-design.md)); `attemptNo` và `maxAttempts` đếm theo version (N-06).
4. Hàng loạt: "Migrate all open assignments" = lặp từng assignment, mỗi assignment một OCC; báo cáo kết quả từng cái.

## 6. Metrics (sửa đổi 13/12/2026)

**Mốc thời gian (lưu trong `statusHistory`/`contributions`, UTC):** `assignedAt` · `startedAt` = lần chuyển ASSIGNED→IN_PROGRESS đầu tiên · `submittedAt` của từng contribution · `reviewedAt` + quyết định của từng lượt review · `completedAt` · `cancelledAt` · thời điểm `PLAN_MIGRATED` / reassignment.

| Metric | Công thức | Thiếu dữ liệu / ngoại lệ |
|---|---|---|
| **Time to First Submission (TTFS)** | `min(contributions.submittedAt) − assignedAt` | Chưa nộp → loại khỏi trung vị, đếm vào "chưa nộp" |
| **Time Waiting for Review (TWR)** | Σ qua các lượt review của assignment: `reviewedAt − submittedAt` của lượt đó; lượt đang chờ tính tới `now` và gắn cờ `open` | Reviewer chưa xử lý → hiện "đang chờ X giờ"; không tính vào trung vị đã đóng |
| **Time to First Accepted Contribution (TTFAC)** | `min(reviewedAt where decision = ACCEPTED) − assignedAt` | Chưa có ACCEPTED → loại khỏi trung vị |
| **Active onboarding duration (AOD)** | `TTFAC − TWR₁`, trong đó TWR₁ = **độ dài hợp các khoảng chờ review** (không cộng chồng) của các lượt kết thúc **trước hoặc tại** lần ACCEPTED đầu tiên. Bất biến "mỗi assignment tối đa một contribution đang chờ" ([16 §4](16-database-design.md)) làm các khoảng này không chồng nhau; phép hợp là lớp bảo vệ thứ hai cho dữ liệu cũ (N-10). AOD luôn ≥ 0. Nghĩa là thời gian onboarding không tính phần chờ reviewer. Đây là thời gian theo lịch, không phải giờ làm việc thực | Không có ACCEPTED → `now − assignedAt − U`, với U = độ dài **hợp** các khoảng chờ review đã cắt vào `[assignedAt, now]` (không dùng tổng TWR), gắn cờ `ongoing`; luôn ≥ 0 |
| **Review cycles** | số lượt review có quyết định CHANGES_REQUESTED trước lượt ACCEPTED đầu tiên | — |

Quy tắc chung: (1) hiển thị **trung vị** và số mẫu n (mẫu nhỏ); (2) assignment **CANCELLED** không tính vào thời gian, chỉ đếm riêng; (3) **reassignment** (giao lại cho người khác) = assignment mới, đồng hồ bắt đầu lại; **migrate version** không reset đồng hồ nhưng gắn cờ `migrated` để lọc; (4) evidence loại `note` (không có PR/commit) gắn cờ `evidence:'manual'`, dashboard tách riêng vì khó so sánh; (5) TTFAC không bị trừ thời gian chờ review, nên **luôn hiện TTFAC cùng TWR**.

Các metric vận hành khác:

| Metric | Công thức | Nguồn |
|---|---|---|
| Time to First Pull Request | `first contribution có prUrl .submittedAt − assignedAt` (hoặc `prCreatedAt` nếu lấy được từ Git host) | `contributions` |
| Onboarding Completion Rate | COMPLETED / (assignment không CANCELLED đã quá `dueAt` hoặc terminal) trong kỳ | assignments |
| Assessment Pass Rate | attempt đạt / attempt; first-attempt pass rate riêng | `assessment_attempts` |
| Average Onboarding Duration | trung vị `completedAt − assignedAt` (dùng **trung vị**, mẫu nhỏ) | assignments |
| Overdue Assignments | số assignment overdue hiện tại | assignments |
| Blocked Newcomers | số người có ≥ 1 assignment blocked | assignments + tasks |
| Mentor Support Effort | số câu hỏi mentor + số lần reviewer review / assignment; credit AI dùng | `LlmRun`, chat, reviews |

**Phân biệt:** các metric trên là **số đo vận hành** của từng tổ chức. Không được dùng để kết luận "ArchTime giảm thời gian onboarding" — kết luận đó cần nghiên cứu có nhóm đối chứng (RQ3 gốc, Future Work, [19](19-research-protection.md)). Dashboard ghi chú: "Operational metrics, not a controlled comparison."

## 7. Migration (không phá dữ liệu cũ)
- `ONBOARDING_STEP_KINDS` thêm `document, checklist, architecture, quiz, task, review`; `question` giữ.
- Assignment thiếu `status` → suy ra: có progress = `IN_PROGRESS`, đủ step = `COMPLETED`, còn lại `ASSIGNED`; script idempotent khi khởi động (mẫu `migrateLegacyRoles`).
- Plan đã publish chưa có `plan_versions` → tạo version 1 từ steps hiện tại khi đọc lần đầu. Version 1 này là **baseline tại thời điểm migration**, không phải bản khôi phục nội dung lúc assignment được giao (không có dữ liệu lịch sử để khôi phục); UI và báo cáo ghi rõ điều này.
Chi tiết: [16](16-database-design.md). API: [17 §6](17-api-and-event-contracts.md).
