# Kiểm tra hồi cứu: ArchTime trên lịch sử của ArchTime

Ngày 2026-12-30, nhánh `Develop` tại `0337b37`, 520 commit.

**Tại `b60b1fc`, ArchTime chỉ ra 82 cặp file mà tầng Application import từ tầng Infrastructure, trùng từng cặp với
`git grep`. Commit kế tiếp, `c15e342`, hết các cặp này, và 47 commit sau trên nhánh chính không tái phạm.**

**Đây là kiểm tra hồi cứu.** Luật được khai báo ngày 2026-12-30, sau khi các commit đã viết xong. Kết quả không cho thấy
ArchTime đã báo lỗi vào thời điểm đó, và không cho thấy nhóm sửa nhờ ArchTime.

## Cách làm

1. Tạo workspace trên một cơ sở dữ liệu tạm, trỏ tới repo này, nhánh `Develop`.
2. Khai báo 5 thành phần theo thư mục của `BE/src` và luật `application` không được phụ thuộc `infrastructure`.
3. Kiểm tra 482 commit, đọc kết quả qua API và so với số đếm độc lập bằng `git grep`.

## Kết quả

| Commit | Ngày | File / cặp | Lệch so với `git grep` | ArchTime ghi |
|---|---|---:|---:|---|
| `d42bfa3` | 2026-09-22 | 4 / 5 | 0 | Vi phạm (lần đầu) |
| `010674b` | 2026-10-30 | 36 / 73 | 0 | Vi phạm |
| `b60b1fc` | 2026-12-15 | 38 / 82 | 0 | Vi phạm |
| `c15e342` | 2026-12-15 | 0 / 0 | 0 | Resolved |
| 47 commit sau, tới `0337b37` | tới 2026-12-27 | 0 / 0 | 0 | Không tái phạm |

Ở `b60b1fc` có 84 dòng import, nhưng hai dòng lặp lại cùng một cặp file nên còn 82 cặp. 13 cặp trong đó chỉ dùng kiểu.

Đếm lại không cần ArchTime (ra 84 dòng):

```
git grep -nE "from ['\"][^'\"]*infrastructure/" b60b1fc -- BE/src/application | wc -l
```

## Giới hạn

- Việc theo dõi đi theo cha thứ nhất của commit. 157 lần ghi nhận trên nhánh chính đều đã Resolved, nhưng 272 lần ghi nhận ở
  commit thuộc nhánh phụ vẫn mang trạng thái Open. Đó là bản ghi lịch sử, không phải lỗi hiện tại: tại `0337b37` luật này
  có 0 vi phạm. Tab Open và sức khỏe thành phần trên C4 chỉ đọc bản ghi của commit đang xem. API danh sách với
  `status=open` mà không nêu commit thì trả cả các bản ghi này. Email báo vi phạm luật
  kiến trúc **không** lấy chúng: email chỉ nói về vi phạm còn ở commit mới nhất của nhánh chính. Đã chạy thử trên dữ liệu dựng
  riêng với 272 bản ghi Open ở nhánh phụ và nhánh chính sạch: 0 email.
- API trả 100 lần kiểm tra mới nhất, nên số tổng được đếm trong cơ sở dữ liệu.
- Phép kiểm tra chỉ đọc import. Nó không cho biết phần mềm chạy đúng hay sai.
- Sơ đồ 5 thành phần do nhóm đặt cho phép thử này, chưa phải kiến trúc đã được duyệt.
