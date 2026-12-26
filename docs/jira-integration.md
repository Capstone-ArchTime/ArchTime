# Tích hợp Jira (F-13, WF-07, RF-07): nhập file và kết nối Jira Cloud

| | |
|---|---|
| Ngày soạn | 2026-11-27 |
| Viết dựa trên | code tại `4340900` (nhánh `feat/plans-payments`) |
| Liên quan | [thesis-evaluation-content.md](thesis-evaluation-content.md) §8, [report-5-test-plan-and-results.md](report-5-test-plan-and-results.md) §4, [review-preparation.md](review-preparation.md) §2, [implementation-audit.md](implementation-audit.md) |

ArchTime đưa task và sprint của Jira vào một workspace theo **hai cách**. Cả hai cùng đi qua một parser và một use case nhập, nên dùng chung mọi quy tắc:

1. **Nhập file**: maintainer tải lên file JSON export của Jira (UC-37).
2. **Kết nối Jira Cloud**: maintainer lưu site, e-mail, API token và một JQL. Nút *Sync from Jira* đọc thẳng các issue khớp JQL qua REST API v3 của Jira, rồi nhập như một file.

Sau mỗi lần nhập hoặc đồng bộ, mọi commit đã mine được liên kết lại với task theo khoá trong commit message (`ARCH-12`, `T22`, trailer `Task:`).

## 1. Sơ đồ chung

```
           Nhập file                                    Kết nối Jira Cloud
 POST /api/projects/{id}/tasks/import        POST /api/projects/{id}/tasks/jira/sync
   { file: "<JSON text>" } hoặc { export }          │
              │                                     ▼
              │                     JiraConnectionUseCases.sync
              │                       ├─ đọc kết nối + giải mã token (Mongo)
              │                       ├─ JiraCloudClient.searchIssues(JQL)
              │                       │    GET  /rest/api/3/field
              │                       │    POST /rest/api/3/search/jql  (phân trang)
              │                       └─ 0 issue → 400, không đổi gì
              ▼                                     ▼
          ImportTasksUseCase.execute(projectId, file | { issues, names })
              ├─ parseJiraExport      (domain/tasks/jiraExport.ts; sai là từ chối cả file)
              ├─ planImport           (domain/tasks/tasks.ts; tạo / cập nhật / removed / restored)
              ├─ applyImport          (MongoTaskRepository)
              └─ LinkCommitsToTasksUseCase.relinkAll
```

| Tầng | File |
|---|---|
| Domain (thuần, không I/O) | `BE/src/domain/tasks/jiraExport.ts` (parser), `BE/src/domain/tasks/jiraConnection.ts` (kiểm tra site, e-mail, JQL; chọn field), `BE/src/domain/tasks/tasks.ts` (kế hoạch nhập, tiến độ sprint) |
| Use case | `BE/src/application/use-cases/tasks/TaskUseCases.ts` (`ImportTasksUseCase`, `LinkCommitsToTasksUseCase`, `ClearTasksUseCase`), `BE/src/application/use-cases/tasks/JiraUseCases.ts` (`JiraConnectionUseCases`) |
| Hạ tầng | `BE/src/infrastructure/jira/JiraCloudClient.ts`, `BE/src/infrastructure/repositories/MongoJiraConnectionRepository.ts`, `BE/src/infrastructure/database/models/JiraConnectionModel.ts`, `BE/src/infrastructure/llm/secrets.ts` (mã hoá token) |
| Route | `BE/src/presentation/routes/task.routes.ts` (có Swagger); wiring ở `BE/src/container.ts` |
| FE | `FE/src/pages/developer-analyst/TasksSprints.tsx` (trang *Tasks & Sprints*, route `/tasks`), `FE/src/pages/developer-analyst/JiraSync.tsx` (nút và hộp thoại kết nối), `FE/src/features/tasks.ts`, `FE/src/features/jira.ts` |
| Công cụ | `npm run jira-preview -- <export.json>` (trong `BE/`): xem parser đọc file ra sao, không cần database |

## 2. API

Tất cả nằm dưới `/api/projects/{id}`, cần đăng nhập (Bearer JWT). Cột *Quyền* là hành động của `ProjectAccessPolicy`.

| Method | Đường dẫn | Quyền | Việc |
|---|---|---|---|
| GET | `/tasks` | read | Bảng task, sprint kèm tiến độ, backlog, commit liên kết |
| POST | `/tasks/import` | write | Nhập file export. Body `{ file: "<chuỗi JSON>" }` hoặc `{ export: <object> }`; giới hạn body 25 MB (`app.ts`), nội dung file tối đa 20.000.000 ký tự |
| DELETE | `/tasks` | write | Xoá mọi task, sprint và liên kết commit của workspace (commit đã mine không bị ảnh hưởng) |
| POST | `/tasks/link` | write | Liên kết lại mọi commit đã mine |
| GET | `/tasks/jira` | write | Kết nối Jira hiện tại `{ site, email, jql, tokenLast4, lastSyncAt, updatedAt }`, hoặc `null` |
| PUT | `/tasks/jira` | write | Tạo hoặc sửa kết nối sau khi đã kiểm tra với Jira. Body `{ site, email, token?, jql }`; trả thêm `account` (tên tài khoản Jira) |
| DELETE | `/tasks/jira` | write | Ngắt kết nối, xoá token. Task đã đồng bộ vẫn giữ nguyên |
| POST | `/tasks/jira/sync` | write | Đồng bộ theo JQL đã lưu. Trả `{ issues, created, updated, unchanged, removed, restored, sprints, sprintsRemoved, links }` |

Quyền *write* thuộc về Project Maintainer và chủ workspace cá nhân. Organization Owner chỉ có khi được gán làm Project Maintainer (BR-ACC-12). Project Member chỉ có *read*: thấy bảng task nhưng không thấy, không sửa và không đồng bộ được kết nối (403). Người ngoài nhận 404, người chưa đăng nhập nhận 401. Ngay cả việc **đọc** kết nối cũng cần *write*, vì kết nối cho biết token thuộc tài khoản nào.

## 3. Luồng 1: nhập file JSON export

### 3.1 Định dạng được chấp nhận

`parseJiraExport` đọc ba dạng:

| Dạng | Ví dụ |
|---|---|
| Kết quả issue search của Jira (`GET /rest/api/{2,3}/search`, có thể kèm `expand=names`) | `{ "issues": [ { "key": "ARCH-12", "fields": { … } } ], "names": { "customfield_10016": "Story point estimate" } }` |
| Mảng issue trần | `[ { "key": "ARCH-12", "fields": { … } } ]` |
| Export của các tiện ích xuất board (Jira Software) | `{ "source", "columns", "issues": [ { "key", "summary", "status", …, "rawFields": { … } } ] }`: đọc `rawFields` trước, rồi đến các trường phẳng trên issue |

File mẫu (dữ liệu tổng hợp, không phải dữ liệu thật): `docs/samples/jira-export-sample.json` (hợp lệ) và `docs/samples/jira-export-msg22-sample.json` (task 3 thiếu key).

### 3.2 Các trường được đọc

| Trường của task | Lấy từ | Ghi chú |
|---|---|---|
| `key` | `issue.key` | Cắt khoảng trắng, viết hoa; phải khớp `^[A-Z][A-Z0-9_]*-?\d+$` (`ARCH-12`, `T22`). Thiếu thì **MSG22**; trùng trong cùng file thì từ chối |
| `summary` | `fields.summary` | Thiếu thì là chuỗi rỗng |
| `status` | `fields.status.name` hoặc chuỗi | Giữ nguyên tên trạng thái của Jira ("In Review") |
| `statusCategory` | xem §5 | `todo` / `in-progress` / `done` |
| `assignee` | `displayName`, rồi `name`, rồi `emailAddress`, hoặc chuỗi | `null` khi chưa giao |
| `storyPoints` | custom field, xem §6 | Số ≥ 0, hoặc `null` |
| `sprint` | custom field, xem §6 | `null` nghĩa là backlog |

### 3.3 Quy tắc nhập (BR-23, BR-25, UC-37)

- **Cả file hoặc không gì cả.** Một task thiếu key thì báo MSG22 (`error.fields.messageId = "MSG22"`). Một giá trị sai kiểu thì báo lỗi, nêu task và trường. Thông báo nêu cả **số dòng** trong file nơi task hỏng bắt đầu (DS-07b). Khi bị từ chối, server chưa ghi gì vào database.
- **Không bao giờ bỏ qua dữ liệu sai một cách lặng lẽ**, vì task bị bỏ qua sẽ bị đánh dấu removed ở lần nhập sau.
- **Export rỗng bị từ chối**, nếu không mọi task sẽ bị đánh dấu removed.
- **Nhập lại theo khoá**: task có sẵn được cập nhật, không bao giờ tạo bản thứ hai (có unique index). Task không còn trong file được đánh dấu `removed` (vẫn hiện khi bật *Show removed tasks*, vẫn giữ commit liên kết). Task removed xuất hiện lại thì được khôi phục (`restored`). Sprint không còn trong file cũng được đánh dấu removed.
- **Tiến độ sprint** = số task Done / tổng số task của sprint, không tính task removed. Sprint không có task hiện `n/a` (`percent: null`), không phải 0 %.

### 3.4 Trên giao diện

Trang *Tasks & Sprints*, chỉ maintainer thấy các nút:
- **Import Jira export**: chọn file `.json`. FE từ chối file lớn hơn 20 MB trước khi gửi. Nếu server từ chối, hộp đỏ *The export was not imported* hiện lý do.
- **Link commits again**: liên kết lại commit.
- **Delete imported tasks**: xoá task, sprint và liên kết (có hộp xác nhận).

## 4. Luồng 2: kết nối Jira Cloud qua API

### 4.1 Cấu hình (người dùng)

Trên trang *Tasks & Sprints*, maintainer bấm **Connect Jira**. Hộp thoại *Jira Cloud connection* có phần hướng dẫn *How to fill this in*:

| Ô | Điền gì | Server kiểm tra |
|---|---|---|
| Jira site | Dán địa chỉ một trang Jira bất kỳ (ví dụ trang board). FE chỉ giữ lại site; nếu địa chỉ có project (`/projects/KAN/…`, `/browse/KAN-12`, `?selectedIssue=KAN-2`) và ô JQL đang trống thì FE điền sẵn `project = KAN` | `normalizeJiraSite`: chỉ chấp nhận `https://<tên>.atlassian.net`. Nhận `archtime`, `archtime.atlassian.net` hoặc URL đầy đủ; từ chối mọi host khác, `http`, cổng riêng, và URL có user/password |
| Account e-mail | E-mail dùng để đăng nhập Atlassian | Định dạng e-mail, tối đa 254 ký tự |
| API token | Tạo tại id.atlassian.com → Security → API tokens → *Create API token*, rồi copy (token chỉ hiện một lần) | Tối đa 1000 ký tự. Lần kết nối đầu bắt buộc phải có. Khi sửa kết nối thì để trống để giữ token đã lưu |
| JQL | Thường là cả project: `project = KAN`, hoặc `project = KAN AND issuetype != Epic`. Bấm vào ví dụ trong hướng dẫn để điền | `normalizeJql`: cắt khoảng trắng, không rỗng, tối đa 2000 ký tự. Cú pháp do Jira kiểm tra |

Bấm **Save and sync**. Server gọi `GET /rest/api/3/myself` với e-mail và token. Chỉ khi Jira chấp nhận, server mới lưu kết nối và trả về tên tài khoản (*Connected as …*). Sau đó FE đồng bộ ngay một lần. Khi đã kết nối, toolbar có **Jira settings** (sửa hoặc ngắt kết nối) và **Sync from Jira**. Tooltip của nút Sync hiện site, JQL và thời điểm đồng bộ lần cuối.

Server không cần biến môi trường riêng cho Jira. Server chỉ cần `LLM_SECRET_KEY` (hoặc `JWT_SECRET` nếu không đặt) để mã hoá token, xem §4.3.

### 4.2 Quyền cần có

| Phía | Quyền |
|---|---|
| ArchTime | *write* trên workspace (Project Maintainer, chủ workspace cá nhân), xem §2 |
| Jira | Tài khoản của token phải **xem được** các issue mà JQL trả về (quyền *Browse projects* trên các project đó). Server chỉ đọc (`/myself`, `/field`, `/search/jql`) và không ghi gì lên Jira |

> **Cần nhóm xác nhận:** Jira không báo lỗi về những issue mà tài khoản không có quyền xem. Theo cách Jira tìm kiếm thông thường, các issue đó chỉ **vắng mặt** trong kết quả. Nếu vậy, lần đồng bộ sau sẽ đánh dấu chúng là removed. Code không xử lý riêng trường hợp này. Nhóm cần kiểm chứng trên một site thật trước khi ghi điều này vào tài liệu hướng dẫn người dùng.

### 4.3 Token được lưu như thế nào

- Collection `project_jira_connections`, mỗi workspace một bản ghi (`projectId` unique). Các trường: `site`, `email`, `jql`, `tokenSecret`, `tokenLast4`, `lastSyncAt`, `createdAt`, `updatedAt`.
- `tokenSecret = { ciphertext, iv, tag }`: token được mã hoá **AES-256-GCM** trước khi vào database (`infrastructure/llm/secrets.ts`, cùng cơ chế với API key của model AI). Khoá là SHA-256 của `LLM_SECRET_KEY`, hoặc của `JWT_SECRET` khi không đặt `LLM_SECRET_KEY`. Mỗi lần lưu dùng một IV ngẫu nhiên 12 byte.
- `tokenSecret` có `select: false`. Repository chỉ lấy nó ra khi cần gọi Jira (khi lưu mà không gửi token mới, và khi đồng bộ).
- API **không bao giờ trả token**, chỉ trả `tokenLast4`. FE hiện `••••abcd` và không có token để gửi lại. Vì vậy, gửi `token` rỗng hoặc bỏ trống có nghĩa là "giữ token cũ".
- Ngắt kết nối thì xoá cả bản ghi, gồm token.
- Đổi `LLM_SECRET_KEY` (hoặc `JWT_SECRET` khi không có `LLM_SECRET_KEY`) làm token đã lưu **không giải mã được nữa**. Lúc đó phải nhập lại token.

### 4.4 Cách gọi Jira

`JiraCloudClient`:
- Xác thực Basic với `email:token` (base64), header `Accept: application/json`.
- `redirect: "error"`, timeout 30 giây cho mỗi request.
- Đồng bộ:
  1. `GET /rest/api/3/field` để tìm id của các custom field story points và sprint (§6).
  2. `POST /rest/api/3/search/jql` với `{ jql, fields: ["summary", "status", "assignee", <story points>, <sprint>], maxResults: 100 }`, phân trang bằng `nextPageToken` tới khi `isLast`. Khi gặp lại token đã dùng, client dừng để không lặp mãi.
  3. Kết quả `{ issues, names }` có đúng dạng mà parser đọc, nên `ImportTasksUseCase` nhập như một file đã parse.
- Giới hạn: quá **20.000 issue** thì client dừng và báo lỗi, yêu cầu thu hẹp JQL. FE chờ tối đa 180 giây cho một lần đồng bộ, và 30 giây cho thao tác lưu kết nối.
- Chỉ gọi tới `https://<tên>.atlassian.net`, vì server gửi token tới địa chỉ này. Ràng buộc này chặn việc dùng site như một URL tuỳ ý để gọi vào mạng nội bộ (SSRF).

### 4.5 Quy tắc riêng của đồng bộ

- Mọi quy tắc của nhập file (§3.3) đều áp dụng: cập nhật theo key, đánh dấu removed, khôi phục, từ chối cả lô khi có issue sai.
- **JQL không khớp issue nào thì không thay đổi gì** (400 *The JQL matches no issue in Jira. Nothing was changed.*). Nếu nhập kết quả rỗng thì mọi task sẽ bị đánh dấu removed, và kết quả rỗng gần như luôn do JQL sai.
- Đồng bộ thành công thì ghi `lastSyncAt`.
- Đồng bộ chỉ chạy khi maintainer bấm. Server **không có lịch đồng bộ tự động** và không nhận webhook từ Jira.
- Thông báo lỗi khi đồng bộ không có số dòng, vì dữ liệu đến từ API chứ không phải từ một file văn bản.

## 5. Ánh xạ trạng thái

`statusCategory` quyết định tiến độ sprint: chỉ task `done` mới được tính là xong. Thứ tự xét:

| Ưu tiên | Nguồn | `done` | `in-progress` | `todo` |
|---|---|---|---|---|
| 1 | `status.statusCategory.key` (Jira API và export issue search) | `done` | `indeterminate` | `new` |
| 2 | `status.category` (export board) | `Done` | `In Progress` | `To Do`, `Todo` |
| 3 | Tên trạng thái, khi không có category | `done`, `closed`, `resolved`, `complete`, `completed` (khớp cả tên) | tên có `progress`, `review`, `testing`, `qa` | còn lại, kể cả không có trạng thái |

Với luồng API, Jira luôn trả `statusCategory`, nên một workflow tuỳ chỉnh (ví dụ "Ready for QA" thuộc category Done) vẫn được ánh xạ theo category mà Jira gán, không theo tên.

## 6. Story points và sprint

Đây là custom field, và id của chúng khác nhau giữa các site Jira.

| | Nhập file | Đồng bộ API |
|---|---|---|
| Story points | Tìm theo tên trong `names`: khớp `story point(s)` hoặc `story point estimate`, không phân biệt hoa thường. Nếu file không có `names`: `storyPoints`, `customfield_10016`, `…10026`, `…10028`, `…10002` | Từ `/rest/api/3/field`, tìm theo cùng mẫu tên |
| Sprint | Tìm theo tên `sprint(s)` trong `names`. Nếu không có: `sprint`, `customfield_10020`, `customfield_10010` | Từ `/rest/api/3/field`, tìm theo **kiểu** `com.pyxis.greenhopper.jira:gh-sprint`, nên vẫn nhận đúng khi site đã đổi tên hoặc dịch tên field |

Cách đọc sprint:
- Mỗi sprint lấy `id`, `name`, `state` (`active` / `future` / `closed`), `startDate`, `endDate`. Id được lưu dạng `jira:<id>`, hoặc `name:<tên>` khi export không có id. Sprint không có tên thì từ chối.
- Hỗ trợ cả chuỗi kiểu Jira Server / Data Center: `com.atlassian.greenhopper.service.sprint.Sprint@…[id=1,state=ACTIVE,name=…]`.
- **Task có nhiều sprint** (bị chuyển sang sprint sau): task thuộc sprint đang `active`, nếu không có thì sprint cuối trong danh sách. Mọi sprint xuất hiện đều được lưu.
- Task không có sprint thuộc **Backlog**.

## 7. Lỗi thường gặp

| Tình huống | Mã HTTP | Thông báo (tiếng Anh, từ server) | Xử lý |
|---|---|---|---|
| File có task thiếu key | 400, `fields.messageId = MSG22` | `MSG22: task N (line L) in the file has no key. …` | Thêm key cho task, rồi xuất lại |
| File không phải JSON, không có `issues`, hoặc rỗng | 400 | `The file is not valid JSON.` / `…has no "issues" list.` / `The export has no tasks.` | Xuất lại từ Jira theo định dạng JSON |
| Trường sai kiểu, key trùng | 400 | nêu task và trường | Sửa file |
| File lớn hơn 20 MB | FE chặn trước khi gửi; server trả 400 khi quá 20.000.000 ký tự | `The export is larger than 20 MB…` | Xuất ít issue hơn mỗi lần |
| Nhập file mà server báo *Attach the Jira export file* | 400 | | Lỗi K9 cũ: request không có `Content-Type: application/json`. Đã sửa ở `FE/src/features/tasks.ts` |
| Site không phải `*.atlassian.net` | 400, `fields.site` | `Enter the Jira Cloud site, such as your-team.atlassian.net.` | Dùng Jira Cloud. **Jira Server / Data Center chỉ nhập được qua file** |
| Sai e-mail hoặc token | **400** (không phải 401, vì 401 sẽ đăng xuất người dùng ArchTime) | `Jira refused the e-mail or API token.` | Tạo token mới; e-mail phải là e-mail của tài khoản sở hữu token. Kết nối không được lưu |
| Lần kết nối đầu không có token | 400, `fields.token = "required"` | `Enter the API token of the Jira account.` | |
| Tài khoản không đủ quyền | 400 | `This Jira account is not allowed to do this…` | Cấp quyền xem project trên Jira |
| Site không tồn tại | 400 | `No Jira site answers at …` | Kiểm tra tên site |
| JQL sai cú pháp | 400 | `Jira refused the JQL: <lý do của Jira>` | Sửa JQL |
| JQL không khớp issue nào | 400 | `The JQL matches no issue in Jira. Nothing was changed.` | Sửa JQL; dữ liệu không bị đổi |
| Quá 20.000 issue | 400 | `The JQL matches more than 20000 issues. Narrow it down.` | Thu hẹp JQL |
| Không tới được Jira, hết thời gian chờ | 503 | `Could not reach Jira at …` | Thử lại; kiểm tra mạng hoặc proxy của server |
| Jira giới hạn tần suất | 503 | `Jira is limiting requests. Try again in a minute.` | Chờ một phút |
| Đồng bộ hoặc ngắt khi chưa kết nối | 404 | `This workspace is not connected to Jira.` | |
| Đã đổi `LLM_SECRET_KEY` / `JWT_SECRET` | 500 (`Internal server error.`); log server ghi `The stored API key could not be decrypted…` | | Mở *Jira settings*, nhập lại token. **Cần nhóm xác nhận** thông báo 500 chung này có chấp nhận được không, hay nên đổi thành thông báo rõ hơn |
| Member bấm vào API kết nối | 403 | `Forbidden: only project maintainers can perform this action.` | FE vốn không hiện nút cho Member |

## 8. Test bao phủ

| File | Số test | Bao phủ |
|---|---:|---|
| `BE/tests/jira-export-parser.test.mjs` | 14 | Parser: export hợp lệ, nhiều task, MSG22, JSON hỏng, trường tuỳ chọn thiếu, export rỗng, sai kiểu, sprint (active / cuối / chuỗi Server), tìm field theo `names`, khoá `T22`, object đã parse, số dòng (DS-07b), bộ quét dòng bỏ qua ngoặc trong chuỗi, export board (`rawFields`) |
| `BE/tests/jira-connection.test.mjs` | 10 | 5 test đơn vị: `normalizeJiraSite` từ chối host khác, scheme, cổng, credential; `issueFields` tìm story points theo tên và sprint theo kiểu; client gửi Basic auth đúng và phân trang; client diễn đạt các lỗi của Jira; JQL bị từ chối kèm lý do của Jira. 5 test qua HTTP (router, xác thực và `ProjectAccessPolicy` thật; Jira giả lập): **JIRA-01** kết nối, đồng bộ, đồng bộ lại không đổi, issue mất thì removed, token không bao giờ trả về; **JIRA-02** Jira từ chối thì không lưu, trả 400 chứ không phải 401, trường sai được nêu tên; **JIRA-03** sửa JQL giữ token cũ, JQL rỗng kết quả không đổi gì; **JIRA-04** chỉ maintainer (Member 403, người ngoài 404, ẩn danh 401), ngắt kết nối giữ task; **JIRA-05** Jira không tới được thì 503, bảng không đổi |
| `FE/tests/jira.test.mjs` | 4 | `fetchJiraConnection` (null, kiểm tra dạng dữ liệu), `saveJiraConnection` chỉ gửi token khi có nhập, `syncJira` / `removeJiraConnection` gọi đúng route, `readJiraUrl` tách site và project key |
| `BE/tests/wf07-task-tracking.test.mjs`, `BE/tests/wf07-state-transitions.test.mjs` | 11, 6 | WF-07 qua HTTP với nhập file (WF07-01…10, E2E, SM-09, SM-10); xem [report-5-test-plan-and-results.md](report-5-test-plan-and-results.md) §4 |
| `BE/tests/task-tracking.test.mjs`, `BE/tests/task-repository.test.mjs`, `BE/tests/task-impact.test.mjs` | 12, 4, 5 | Kế hoạch nhập, liên kết commit; MongoDB thật; tác động kiến trúc của task (DS-07a) |

Số test ở bảng trên được đếm từ code ngày 2026-11-27. Code Jira API (commit `ddf3bd8`, 21/11/2026) đã nằm trong `Develop`. CI của `Develop` tại `875cb09` (run `45616731037`, 25/11/2026) **thành công**. CI chạy mọi file `*.test.mjs` của BE và FE, và job BE fail nếu có test bị bỏ qua, nên các test trên đều nằm trong lần chạy đó. **Trong đợt rà soát tài liệu này, chưa chạy lại test nào trên máy** (worktree không có `node_modules`).

**Chưa có:**
- test với một site Jira Cloud thật: mọi test đều giả lập `fetch`;
- test giao diện tự động cho hộp thoại kết nối;
- UAT ghi lại cho luồng đồng bộ API (Report 5 §5 chỉ có UAT cho luồng nhập file).
