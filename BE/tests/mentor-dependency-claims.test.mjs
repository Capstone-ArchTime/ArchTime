// What a FACT says of a commit's dependencies is compared with the record of the commit: numbers in digits and in words, and denials,
// in English and Vietnamese. What the record does not show is no FACT.
import test from "node:test";
import assert from "node:assert/strict";
import { enforceClaimLabels, minedCommitMatcher } from "../src/domain/mentor/claimLabels.ts";

const K = { hash: "a1b2c3d", date: "2026-01-05", resolvedAdded: 5, resolvedRemoved: 2, depAdded: 9, depRemoved: 3, files: 20, title: "Do not cache tokens" };
const Z = { ...K, resolvedAdded: 0, resolvedRemoved: 0, depAdded: 0, depRemoved: 0 }, A = { ...K, resolvedRemoved: 0, depRemoved: 0 }, T = { ...K, resolvedAdded: 25, resolvedRemoved: 21 };
const C = { hash: "c3d4e5f", date: "2026-02-05", added: 5, removed: 2 }, H = { basis: "resolved", total: 1, removing: 1, newest: [{ ...C, hash: "a1b2c3d" }], oldest: C, largest: { ...C, hash: "a1b2c3d" }, lastRemoval: { ...C, hash: "a1b2c3d" }, head: null, start: null };
const fact = (claim, commits, history = H) => enforceClaimLabels(`[FACT] ${claim}`, minedCommitMatcher(commits), "names-apart", commits, history).check.labels.FACT === 1;
const all = (shown, commit, claims, history) => { for (const c of claims) assert.equal(fact(c, [commit], history), shown, c); };

test("what the record shows stays a FACT, in digits, in words and as a denial", () => {
  all(true, K, ["`a1b2c3d` added five dependencies and removed two.", "`a1b2c3d` added 5 file dependencies.", "`a1b2c3d` thêm năm phụ thuộc và bỏ hai phụ thuộc.", "`a1b2c3d` thêm năm phụ thuộc, bỏ hai.", "`a1b2c3d` changed seven dependencies.", "Do not cache tokens (`a1b2c3d`).", "`a1b2c3d` changed dependencies.", "`a1b2c3d` not only added five dependencies but also removed two.", "Năm 2026, `a1b2c3d` thêm 5 phụ thuộc giữa các tệp."]);
  all(true, Z, ["`a1b2c3d` did not change any dependency.", "`a1b2c3d` changed no file dependencies.", "`a1b2c3d` không thay đổi phụ thuộc nào.", "`a1b2c3d` left the dependencies unchanged.", "`a1b2c3d` neither added nor removed dependencies.", "`a1b2c3d` giữ nguyên các phụ thuộc.", "No dependencies were added or removed in `a1b2c3d`.", "`a1b2c3d` didn't add or remove any dependencies.", "`a1b2c3d` added zero dependencies.", "`a1b2c3d` không thêm hay bỏ phụ thuộc nào."]);
  all(true, A, ["`a1b2c3d` added five dependencies and removed none.", "`a1b2c3d` added 5 dependencies without removing any.", "`a1b2c3d` thêm năm phụ thuộc và không bỏ phụ thuộc nào.", "`a1b2c3d` added 5 dependencies, none were removed."]);
  all(true, T, ["`a1b2c3d` added twenty-five dependencies and removed twenty one.", "`a1b2c3d` thêm hai mươi lăm phụ thuộc và xóa hai mươi mốt phụ thuộc."]);
  all(true, K, ["The most recent mined commit that changed file dependencies is `a1b2c3d`: +5/-2.", "Commit thay đổi phụ thuộc giữa các tệp gần nhất là `a1b2c3d`.", "`a1b2c3d` changed the most dependencies."]);
  all(true, A, ["`a1b2c3d` only added dependencies.", "`a1b2c3d` chỉ thêm phụ thuộc."]);
});

test("what the record does not show is no FACT", () => {
  all(false, K, ["`a1b2c3d` added five dependencies and removed none.", "`a1b2c3d` did not change any dependency.", "`a1b2c3d` added six dependencies.", "`a1b2c3d` thêm sáu phụ thuộc.", "`a1b2c3d` không thay đổi phụ thuộc nào.", "`a1b2c3d` chưa xóa phụ thuộc nào.", "`a1b2c3d` giữ nguyên phụ thuộc.", "`a1b2c3d` left all dependencies untouched.", "The dependencies stayed the same in `a1b2c3d`.", "`a1b2c3d` added dependencies without removing any.", "No dependency was removed in `a1b2c3d`.", "`a1b2c3d` added about five dependencies.", "`a1b2c3d` added several dependencies.", "`a1b2c3d` did not touch the login page.", "`a1b2c3d` không sửa trang đăng nhập.", "Năm phụ thuộc được thêm và không phụ thuộc nào bị bỏ trong `a1b2c3d`.", "`a1b2c3d` had zero dependency changes.", "`a1b2c3d` thêm hai mươi phụ thuộc.", "`a1b2c3d` added one hundred dependencies.", "`a1b2c3d` removed 20 dependencies", "`a1b2c3d` had 21 source files", "Three dependencies were added in `a1b2c3d`.", "Dependencies: six added, two removed (`a1b2c3d`).", "`a1b2c3d` made no dependency changes."]);
  all(false, Z, ["`a1b2c3d` added dependencies.", "`a1b2c3d` thêm phụ thuộc mới.", "`a1b2c3d` added a new dependency."]);
  all(false, K, ["`a1b2c3d` only added dependencies.", "`a1b2c3d` chỉ thêm phụ thuộc.", "`a1b2c3d` added a single dependency.", "`a1b2c3d` removed all dependencies."]);
});

test("a commit without counts shows none, and several commits each have to show a denial", () => {
  all(false, { hash: "a1b2c3d" }, ["`a1b2c3d` added five dependencies.", "`a1b2c3d` changed no dependency."]);
  const two = [K, { ...Z, hash: "b2c3d4e" }], check = t => enforceClaimLabels(t, minedCommitMatcher(two), "names-apart", two).check;
  assert.deepEqual([check("[FACT] `a1b2c3d` and `b2c3d4e` changed no dependency.").mismatched, check("[FACT] `a1b2c3d` and `b2c3d4e` touched the router.").mismatched], [1, 1]);
  assert.equal(enforceClaimLabels("[FACT] `a1b2c3d` changed no dependency.", minedCommitMatcher(two), "any-hex-word", two).check.labels.FACT, 1, "the rule of the published answers is as it was");
});

test("a right number does not carry what is said beside it: a FACT stands only when the records show all of it", () => {
  const D = { hash: "bbbb222", date: "2025-02-10", title: "auth: split the store", author: "contributor-ab12cd", resolvedAdded: 1, resolvedRemoved: 4, depAdded: 1, depRemoved: 4, files: 5 }, at = "`bbbb222` (2025-02-10) ";
  all(false, D, ["removed the login check.", "đã xóa lớp thanh toán.", "added 5 services.", "added five modules.", "changed 99 files.", "did not touch the login code.", "added 1 dependency and removed 4, which broke the build.", "+1/-4 dependencies: OrderService now depends on PaymentGateway.",
    "+1/-4 file dependencies in the payment module.", "thêm 1 phụ thuộc và xóa 4 phụ thuộc, làm hỏng bản build.", "+1/-4 file dependencies after the release.", "added 1 dependency, removed 4 dependencies and changed the auth store.", "changed `src/auth.ts`.", "+1/-4 lines.", "has the title \"remove the login check\".",
    "was made by contributor-999999.", "was made by An.", "do An thực hiện.", "was reviewed by contributor-ab12cd.", "added 1.", "removed 4 dependencies, 7 added.", "+1/-4 file dependencies, 9 source files.", "is a major architectural change.", "only changed dependencies.", "+1/-4 file dependencies and +3/-3.", "was released on 2026-02-10.", "した変更は認証を削除", "added 1 dependency 🎉 to Redis."].map(x => at + x), null);
  all(true, D, ["added one dependency and removed four.", "changed file dependencies: +1/-4.", "has the title \"auth: split the store\".", "split the store.", "split the store: +1/-4 file dependencies, 5 source files.", "was made by contributor-ab12cd.", "do contributor-ab12cd thực hiện, thêm 1 phụ thuộc và xóa 4 phụ thuộc.", "is an architectural change.", "**+1/-4** file dependencies."].map(x => at + x), null);
  assert.ok(!fact("`bbbb222` removed 4 dependencies.", [{ ...D, resolvedRemoved: null, depRemoved: undefined }]), "a record without counts shows none");
  assert.ok(!fact("`bbbb222` is a commit.", [{ ...D }, { ...D, fullHash: "bbbb222aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }]), "one of two records of that name");
});

test("several commits: each date and pair belongs to its own commit", () => {
  const X = { hash: "aaaa111", date: "2025-01-10", resolvedAdded: 9, resolvedRemoved: 0, title: "first parts" }, Y = { hash: "bbbb222", date: "2025-02-10", resolvedAdded: 1, resolvedRemoved: 4, title: "split the store" };
  assert.ok(fact("`aaaa111` 2025-01-10: +9/-0, `bbbb222` 2025-02-10: +1/-4 file dependencies.", [X, Y])); assert.ok(fact("`bbbb222` (+1/-4) and `aaaa111` (+9/-0) changed file dependencies.", [X, Y]));
  assert.ok(!fact("`aaaa111`: +1/-4, `bbbb222`: +9/-0 file dependencies.", [X, Y])); assert.ok(!fact("`aaaa111` and `bbbb222` changed +9/-0 file dependencies.", [X, Y])); assert.ok(!fact("`aaaa111` and `bbbb222` split the auth module.", [X, Y]));
});

test("which change is the latest, first or largest is a FACT only as the whole history has it", () => {
  const c = (hash, date, added, removed) => ({ hash, date, added, removed }), A1 = c("aaaa111", "2025-01-10", 9, 0), B2 = c("bbbb222", "2025-02-10", 1, 4), C3 = c("cccc333", "2025-03-10", 2, 0), D4 = c("dddd444", "2025-04-10", 0, 0);
  const h = { basis: "resolved", total: 3, removing: 1, newest: [C3, B2, A1], oldest: A1, largest: A1, lastRemoval: B2, head: D4, start: A1 }, records = [A1, B2, C3, D4].map(x => ({ hash: x.hash, date: x.date, resolvedAdded: x.added, resolvedRemoved: x.removed }));
  const says = (claim, history = h) => fact(claim, records.filter(r => claim.includes(r.hash)), history);
  for (const s of ["The latest architectural change is `cccc333`.", "The most recent change that removed dependencies is `bbbb222`.", "The largest dependency change was `aaaa111`, which added 9 dependencies and removed none.", "The first dependency change is `aaaa111` (2025-01-10).", "The newest commit is `dddd444`.",
    "Thay đổi kiến trúc gần nhất là `cccc333`, ngày 2025-03-10.", "Commit bỏ phụ thuộc giữa các tệp gần nhất trong lịch sử đã mine là `bbbb222`, ngày 2025-02-10: +1/-4.", "The most recent mined commit that changed file dependencies is `cccc333`, 2025-03-10: +2/-0."]) { assert.ok(says(s), s); assert.ok(!says(s, null), `no history: ${s}`); }
  for (const s of ["The latest architectural change is `bbbb222`.", "The latest architectural change is `bbbb222`, which removed 4 dependencies.", "The latest architectural change in the auth module is `cccc333`.", "The newest commit is `cccc333`.", "The largest dependency change is `cccc333`.", "Thay đổi kiến trúc gần nhất là `aaaa111`.", "`cccc333` and `bbbb222` are the latest architectural changes.", "The largest removal of dependencies is `aaaa111`."]) assert.ok(!says(s), s);
});
