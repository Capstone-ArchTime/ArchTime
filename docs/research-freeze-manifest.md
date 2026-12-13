# Research freeze manifest (E0-F2)

> Sinh tự động bởi `node scripts/research/freeze-manifest.mjs`; **không sửa tay**. Kiểm tra lại: thêm `--check`.
> Ngày tạo: 2026-12-13

Phương pháp nghiên cứu đóng băng: `ARCHTIME_METHOD=v1`, tag `eval-frozen-v1` → commit `0c5e1f822e02bacaaa30404883f5cdb80e745a01`.
File trong repo được băm **tại tag** (không phải working tree). Thư mục ngoài repo được băm từ đĩa, đường dẫn tính từ thư mục Capstone;
hash tổng hợp = SHA-256 của danh sách `đường-dẫn NUL sha256 LF`, sắp xếp theo mã UTF-16 (không theo locale); bỏ qua `.git`, `node_modules` và file rác của hệ điều hành.
Thư mục lớn chỉ ghi hash tổng hợp (không liệt kê tên file, để không đưa nội dung ngoài repo vào repo).

## 1. File trong repository tại tag

Hash tổng hợp (42 file): `5fefe978d10d06a05c3eb7b78f51fec65f74d352f68d3151662ff828178f76d6`

| File | Git blob | SHA-256 |
|---|---|---|
| `BE/src/domain/architecture/anchored.ts` | `edec3ae03a0f` | `e2c9ed876db9351042582ceb63893ba8c64865359fece3d199f28b3105d55818` |
| `BE/src/domain/architecture/baseline.ts` | `94f14b6d666d` | `c7892dd76b590f134223998ec0230fa0ccc4c03c5b0ea514fb1c7648b848a6b0` |
| `BE/src/domain/architecture/bridge.ts` | `8efed44697fc` | `4d61ddc466832a1b96c038a150b051a16558ef330100ee61a71c5def15530afa` |
| `BE/src/domain/architecture/buildView.ts` | `a1897c309d36` | `d4264dda2a194fd295df3169f8ab5b736a5b7e0b3e68722d7a14b089cace26d0` |
| `BE/src/domain/architecture/canonical.ts` | `8c7ae92d61d0` | `b6ee043e0286b3a0f2f3143fb46d49cedea653f336633683e52b0e5f75d0f5e7` |
| `BE/src/domain/architecture/cluster.ts` | `bfbd80c1568b` | `4dd8f4650152364ba74ecb56518e0093a1fb4dffd72e727ad9c681bad6b6e946` |
| `BE/src/domain/architecture/commitConvention.ts` | `742005427f0b` | `0ed8495c1b639df577630ee99fdaced9ba35ec63614c2e341c0f522927c4341e` |
| `BE/src/domain/architecture/conformance.ts` | `19790381acee` | `a5074abcbe94edb1d28edfc75757583eb15a4023c74c8a9c93db9ed656dab847` |
| `BE/src/domain/architecture/derive.ts` | `ad682be76f0e` | `b9dbd49ce3108dc77321f4a398ed2806858405c51f111965558df697558bc9c6` |
| `BE/src/domain/architecture/evaluation.ts` | `4bc86f601940` | `a8a3d1015765de621104451c0fcb1ddbbc741f8dc401c29f19f79605cc53f973` |
| `BE/src/domain/architecture/llm/metrics.ts` | `7468ed311837` | `5ec0b2c0f4460235ad6e380fa4be102693701aae11633d4826547584ad5c9ce6` |
| `BE/src/domain/architecture/llm/prompt.ts` | `f0e70be012ff` | `3120e85a382b3d8c4acbf5e41660b5b7e82178eed5015f6a2d8d434a50795b78` |
| `BE/src/domain/architecture/llm/refine.ts` | `18e9b0f4147b` | `c09db3441522d08c9922f6fb991104db2880642e5efb4b1ed3399deea0a461a3` |
| `BE/src/domain/architecture/llm/types.ts` | `69dd2fa36ab3` | `d0f238ac15ce998725cdf147dae4748c40a7a9bf8cc0bbf5bc28fea42d7734d5` |
| `BE/src/domain/architecture/llm/verify.ts` | `0db1be1e66f7` | `bd27fb78af79fe7c46f6d69d0145792c929b2c8d1f17d6c102bd996c3b467d24` |
| `BE/src/domain/architecture/matching.ts` | `0c999ed046ec` | `307f59708cccb2f359fd0c454f36e363d400605b8a4ca5e8f4afecfe1a496878` |
| `BE/src/domain/architecture/mojo.ts` | `f19eb2255dcd` | `54d80ba33a8a8a455e531ffd1f0158980a6144c38ef384c1f8289cd79be623c5` |
| `BE/src/domain/architecture/naming.ts` | `4d403e00c507` | `eb7361ce83665ec93255f361b14d214facb63d262286b2a9c2419072fc10d348` |
| `BE/src/domain/architecture/paths.ts` | `dab8dac54c58` | `655083c991d8f792bccc6018caecf0a8aaf5e45955ace15e9edf8f360786ae67` |
| `BE/src/domain/architecture/quality.ts` | `ee3f2640ccc1` | `58f0489018b436deb147d5cb5368ae94038437a870c9526dee364a15959bf265` |
| `BE/src/domain/architecture/resolveImport.ts` | `0692e228dc35` | `dfd0356eab3959680a58c035033c68171d26e5842283bd2578b086b3ad1ffadf` |
| `BE/src/domain/architecture/types.ts` | `9ae4e4967e25` | `9f396e82ad3173c6e16ff50e98a3542f6bc9ddcb3c557924400f8b4c692998a1` |
| `BE/src/domain/architecture/validate.ts` | `710cc6598a68` | `89f7546efcb80d21002a913871192c27c952bebb9930620d28432b029b13fe5c` |
| `BE/src/domain/evaluation/extractor.ts` | `7717c544d31d` | `92866fe7cfc1b45e8625b9d155cd0489e11306836c5e1330a32cd9ed82791ca1` |
| `BE/src/domain/evaluation/referenceAgreement.ts` | `9389f2adfab8` | `62b77dadf7cf641b50f39130bb72f0ccf88c9b60531306f1dc973c110818f979` |
| `BE/src/domain/evaluation/referenceExport.ts` | `95ae0e6afd98` | `2c482c19714e09321048ee4214afe4ab2c53fa69c856113077d6c864bc2865c6` |
| `BE/src/domain/evaluation/rq1.ts` | `193e90133dd2` | `76f23eb605f9fd5a1c8d0c98fbc14a8dd0dc250093cc4e5b9f0af6a14bacbede` |
| `BE/src/domain/evaluation/rq2.ts` | `8643d29ac7df` | `4d1646a083292e117f68bdcbb03e500334493412401cbcf7f4d90d46c24598e2` |
| `BE/src/domain/evaluation/stats.ts` | `493a062e4131` | `31cc335c4fe96926d3b308d52698fb94f5568a73e4198935b3efb553de2921ef` |
| `BE/src/domain/mining/baseline.ts` | `cab804cbd776` | `e4a1a89abec1e511d4aa7735029ee3baabbeb9d760ddc9ac7f4e10dcad6046f1` |
| `BE/src/domain/mining/miningPlan.ts` | `3ad28e5cc95c` | `6adb9e7236c5c39ca7d7254e8b88f972c8b5bfd4757e8fd6b0e69bb3f40f1ad8` |
| `BE/src/domain/mining/repoUrl.ts` | `d1eb76ca9b19` | `b9defd75aabd32f2aef9af019be79ce85e13b8d8324680480e77f56b765f16c6` |
| `docs/architecture-reference-evaluation.md` | `1a7a918fccb6` | `5eed2745229521d0aaa1bb3dd64a1ef413c3a8e63bf3ce1f612ecd130addd924` |
| `docs/evaluation-protocol.md` | `5fd861f4ffde` | `dde29a97f32f28d983ec2f91803703ab8bfe022bda3a5b085f83a2955af01920` |
| `docs/extractor-evaluation-report.md` | `60c2c04332bd` | `486c4c600d1a28773980f2be5b16d69ed4ac6edd20c1f9294743e7259fa1a6ab` |
| `docs/methodology-decision.md` | `0b664a5b4d3b` | `ff6154b25b2cfa105264eaa59953f10acdb75af2124edf6531feec2cfb978df8` |
| `docs/repo-selection.md` | `e73135e99b4c` | `9f5deef470d9a079425ac1f211a8b4b847d1ddeea14252c47336cb7c7ce586a5` |
| `docs/rq1-labelling-guide.md` | `1ad5f8b7f4f1` | `f48d3e7fd5193c7d646f7f730379f7f6b2325a5320b45a630de7eb8c3c8de2da` |
| `docs/rq1-protocol.md` | `3c417eeaae68` | `e29b3db878ff3ebe049d1563b5af36783809ba8607155601439604d4863e9b27` |
| `docs/rq2-protocol.md` | `2decd03fa9dd` | `7d8b2ae024169342619a22eb9b15c36984551340aa893652ba850e704f09b8ef` |
| `docs/rq2/questions.json` | `f0e70fd81a03` | `587eeb87c69337f8d041cc0d4b93e839bf5313140a46c432bcf2659a284cd464` |
| `docs/thesis-evaluation-content.md` | `9b711dd4c0a9` | `79820a5dd31245bcdf1fb278829b4d00ed2d6e93a1d0eaf134d50ee60f935889` |

## 2. Dữ liệu và kết quả ngoài repository

| Thư mục | Nội dung | Số file | Dung lượng | Hash tổng hợp |
|---|---|---|---|---|
| `Dataset` | Bộ dữ liệu 20 repository | 1 | 35.8 KiB | `be685e5057c68149b1dab71793dc3d6f07bb598e6e79793f5d413937cf12c09e` |
| `my-rq1-labels` | Nhãn RQ1 | 6 | 1.2 MiB | `19f3637e17de40e30ef3267d9c1c2e5ca8ceec8c8d46f164aa7095fd03e05ad2` |
| `my-rq1-labels-devset` | Nhãn RQ1 (dev set) | 3 | 180.9 KiB | `dd7a4ef39be393d01e061722527584ef16741f7506a0303d11dd716f37c3e68f` |
| `truong-rq1-labels` | Nhãn RQ1 (người gán thứ hai) | 7 | 1.1 MiB | `a0b930605b88c2aa6fe78ca8a0a9cae44b3e8534269646304aa4020d984ae3eb` |
| `research-backups/extractor-agreement` | Đối chiếu extractor | 5 | 3.3 KiB | `ff694e82732e9259151b212786fac592a0b9319303f68b7e9be2651500b5178b` |
| `research-backups/extractor-final` | Kết quả extractor (bản cuối) | 5 | 92.8 KiB | `78393d9033df07cef90a91cd1b915639bc1c528742a40a5e51e5c3bffeaf47b9` |
| `research-backups/extractor-results-2026-11-28` | Kết quả extractor 28/11 | 16 | 411.6 KiB | `ba750beb00af4ad06bc976ce00aeb814465f115a1c3459090c5aa747a1905109` |
| `research-backups/reference-agreement` | Đối chiếu kiến trúc tham chiếu | 26 | 52.3 KiB | `0301a917822d3ad1d3ec6ad865e583cd7dca2566bba0503db5aad98f81dddcd9` |
| `research-backups/replication-package` | Gói tái lập | 1134 | 26.4 MiB | `0c5d067953cd8e7aa4bb6358eba1651fc5086f7ca8d7ec9c25e47702c2b1f404` |
| `research-backups/rq2-annotation` | Gán nhãn RQ2 | 7 | 1.6 MiB | `0b2ea543ce8e8aa4d1f518647e5956ef94c937f5cf686903d8406322c05adf71` |
| `research-backups/rq2-final-2026-11-28` | Kết quả RQ2 28/11 | 4 | 120.7 KiB | `d4910e1e88ba400d79e47ad3ddc49d9fe675c9b91b48e1cb8a411ac7b569c14e` |
| `research-backups/rq2-repos` | Bản clone repository dùng cho RQ2 (bỏ .git) | 1166 | 1.86 GiB | `7cbb3aedf9e4b371f3adec0648d2f0855324d2c682730bead4ff491bafbe8cee` |
| `Document/Paper` | Paper (bản ngoài repo, RI-04) | 8339 | 22.1 MiB | `e050712082dd50289aabce8d19181b2bab4b6023d6cab6d25e397b27415ddb49` |

### Dataset

| File | SHA-256 |
|---|---|
| `ArchTime_Tong_Hop_20_Dataset.xlsx` | `8ec6e6f5f1db90bd86d7eb8ce6cc8257791f46eb10ba609e36113694098e5e56` |

### my-rq1-labels

| File | SHA-256 |
|---|---|
| `actual-c11-test-set-893f56.cong.json` | `1be140c2e5bdbaf232af0a643548395df492f159edf02c7ec5c4890d34ba3284` |
| `docusaurus-c11-test-set-893f4a.cong.json` | `3f454dfb7247321873bd4215a09340afd5ceca4cb1a96ab3f3c5e4cb21314260` |
| `outline-c11-test-set-893f5c.cong.json` | `45d1bb11bb33716ffcf020fcd47755285fd2deda3e2c5e50152f974ec9f2d5d2` |
| `react-admin-c11-test-set-893f50.cong.json` | `b16ef0456f540ad465b940447409df507a343073ce8d68a16cfcb498b6203cdc` |
| `react-router-c11-test-set-893f2f.cong.json` | `c14eb96618ac02b1e7b462c8b12016f88889d5b18077918e2512fc4270f0b42c` |
| `rq1-labelling-guide.md` | `c060da242b00045ed8c11927c2f120248a043fcd67e029b4516c9fc9cb3dec23` |

### my-rq1-labels-devset

| File | SHA-256 |
|---|---|
| `archtime-0eba04.cong.json` | `a780c1b6d8f8305857a8305393cca90bc81e52b2d534662449cdcc6cedace2d9` |
| `archtime-1f8c4f.cong.json` | `5c7415f8e60d76f41686d341fff2d47132d43036e86af00e24060c103debcb35` |
| `hackathon-741beb.cong.json` | `58cca4775546cd30892bf4b8c2ed0850b5b8abbdb010c8246b495de59aa26add` |

### truong-rq1-labels

| File | SHA-256 |
|---|---|
| `DOC-TRUOC.md` | `7b7b52837bf10d7f44f9de518bd7cd2775729d97b969d34ba5d081f16208f73f` |
| `actual-c11-test-set-893f56.truong.json` | `60276e53b2e75985066d2eb74ddcd75805a8aa4dd434a790d9c0585fa661045a` |
| `docusaurus-c11-test-set-893f4a.truong.json` | `070e16e34833a94a73451ab2a52d1e040ba1bae5e9f3aae75e0cf364a0d29c9b` |
| `outline-c11-test-set-893f5c.truong.json` | `fd0ceba7ac2287f5c06a3b47a821ee53c1433e036916b4eafd33aaa8795ee044` |
| `react-admin-c11-test-set-893f50.truong.json` | `985deb57d827ab09d4bf5d97d073cd489034ff019e3420676d02a5788f5a2f4b` |
| `react-router-c11-test-set-893f2f.truong.json` | `d52fbbbe34aced9ee8ef0c264cf284bf7e72679684c60e5043c245aa3fb9a22f` |
| `rq1-labelling-guide.md` | `746e9d0b9bf0559749949ed3916fdb38e859c03e3c1ba3c593a53a42375281f8` |

## 3. Chưa có trong manifest này

- F3 (so `graphHash` của extractor ở `0c5e1f8` và ở `origin/Develop` trên 7 repo) chưa chạy; kết quả sẽ được thêm khi có.
- Tag chưa được đẩy lên remote (chờ PO cho phép).
