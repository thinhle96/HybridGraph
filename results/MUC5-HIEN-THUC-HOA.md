# Mục 5 (bổ sung) — Hiện thực hóa & đo thực nghiệm Hybrid Graph-RAG

> Phần này nâng Mục 5 từ **đề xuất (pseudo-code)** lên **bản hiện thực chạy được +
> đo thực nghiệm**. Toàn bộ mã nguồn ở `hybrid-graph-rag/`, viết bằng TypeScript
> (đúng ngôn ngữ của thư viện CodeGraph và của code mẫu §5.4), chạy 100% local.

## 5.8. Đã xây những gì

Một thư viện gói gọn (`HybridGraphRag`) lộ ra **ba chiến lược truy hồi trên cùng
một index CodeGraph**, để so sánh công bằng (khác biệt duy nhất là *phương pháp*):

- `retrieveBaseline()` — Giai đoạn 1: **không CodeGraph** (mô phỏng agent chỉ có
  `grep`+`Read`: quét text thô, tự dò symbol bằng regex, không có đồ thị).
- `retrieveCodegraph()` — Giai đoạn 2: **CodeGraph** (tìm lexical theo
  tên/qualified/signature/docstring + đi call-graph callers/callees/impact).
- `retrieveHybrid()` — Giai đoạn 3: **Hybrid Graph-RAG** đầy đủ theo sơ đồ §5.3:
  seed semantic (A) + seed lexical (B) + **lan truyền độ liên quan trên đồ thị
  (C)** + xếp hạng lai (D), kèm bước sinh câu trả lời bằng Claude tùy chọn (E).

Các thành phần được hiện thực đúng theo các stage A–E của báo cáo; điểm khác so với
pseudo-code §5.4 là **graph expansion** được nâng thành **relevance diffusion**
(kiểu personalized-PageRank/heat-kernel): mỗi seed bơm "khối lượng độ liên quan" =
độ tin cậy của nó, lan ra hàng xóm với hệ số suy giảm theo khoảng cách — nhờ vậy
hàng xóm của một seed *mạnh* sẽ vượt lên trên một symbol chỉ "na ná" về chủ đề.

**Lớp embedding (A) để 100% local:** mặc định là một retriever vector-space
(TF-IDF trên token đã tách identifier + mở rộng từ đồng nghĩa theo domain). Nó là
*chỗ cắm* (interface `Embedder`) — thay bằng model embedding code thật chỉ cần đổi
một object, đúng như §5.4 mô tả `embed()`/`vectorSearch()` cần bổ sung.

## 5.9. Dữ liệu & cách đo

- **App mẫu** `benchmark/sample-app/`: backend thương mại điện tử 13 file (users,
  orders, payments, inventory, notifications, routes Express, tests) — index ra
  **80 node, 174 cạnh** (kèm 3 node `route` — phần §3.16 chưa tái lập được nay
  chạy tốt). Có **phân kỳ ý-định ↔ tên** chủ ý (vd. "nạp tiền thẻ" ↔ `chargeCard`,
  "đăng ký tài khoản" ↔ `createUser`) để kiểm tra lớp semantic.
- **Bộ truy vấn vàng** 12 câu có nhãn, 3 loại: *name* (đúng tên), *intent* (mô tả
  ý định), *relational* (hỏi quan hệ). Nhãn = tập symbol đúng đã biết.
- **Chỉ số:** Recall@10, Recall@5, Precision@10, MRR; thêm *kích thước context* và
  *số file phải chạm tới* (ánh xạ "tiết kiệm token/tool-call" của báo cáo).

## 5.10. Kết quả

| Giai đoạn | Recall@10 | Recall@5 | Precision@10 | MRR | Files chạm |
|---|---|---|---|---|---|
| 1 — không CodeGraph | 66.7% | 45.8% | 27.2% | 0.56 | **13.0** |
| 2 — CodeGraph | 75.8% | 69.7% | **31.1%** | 0.66 | 3.9 |
| **3 — Hybrid Graph-RAG** | **97.2%** | **86.7%** | 18.3% | **0.76** | 4.8 |

Recall@10 **theo loại truy vấn**:

| Loại | 1 — không CG | 2 — CodeGraph | 3 — Hybrid |
|---|---|---|---|
| name | 100% | 100% | 100% |
| intent | 73% | 70% | **93%** |
| relational | 11% | 53% | **100%** |

## 5.11. Phân tích

1. **Relational là nơi đồ thị thắng tuyệt đối.** Không có đồ thị, câu hỏi "đổi
   `validateOrder` thì ảnh hưởng đâu?" / "ai gọi `chargeCard`?" gần như bất lực
   (11%). CodeGraph nâng lên 53% nhưng vẫn hụt ở các lời gọi *qua instance*. Hybrid
   đạt **100%** nhờ **precise instance-method bridge** (xem 5.12).
2. **Intent là nơi lớp semantic thắng.** Câu mô tả ý định không trùng tên symbol
   ("đăng ký tài khoản mới") khiến lexical của CodeGraph hụt; semantic + đồng nghĩa
   kéo Hybrid lên **93%**. Khoảng cách *khiêm tốn nhưng thật*: app mẫu có docstring
   giàu nên FTS của CodeGraph đã bắt được một phần ý định — đúng như báo cáo lưu ý,
   lớp semantic chỉ cần thiết cho phần *dư* mà tên/docstring không phủ.
3. **Đánh đổi precision/recall (trung thực).** Hybrid recall cao nhất nhưng
   precision@10 thấp nhất (18% vs 31%): nó quăng lưới rộng hơn, context lớn hơn
   (~874 vs ~465 token). Đây là đánh đổi có chủ đích — với code-RAG, *bỏ sót* mắt
   xích thật (recall thấp) tệ hơn *dư* vài symbol mà LLM dễ bỏ qua.
4. **Chi phí discovery.** Giai đoạn 1 phải quét **cả 13 file** để dò (cột *Files
   chạm*), trong khi 2 và 3 chỉ truy vấn index (~4 file) — tái khẳng định luận điểm
   token/tool-call của báo cáo: *index một lần, truy vấn nhiều lần*.

## 5.12. Đóng góp kỹ thuật: precise instance-method bridge

Khi phân giải `obj.method(...)`, CodeGraph neo cạnh `calls` vào **constant
singleton** (`placeOrder → paymentService`) chứ không vào method, nên `codegraph
callers chargeCard` trả về **rỗng** (kiểm chứng bằng `npm run validate:store`).
Lớp Hybrid khôi phục cạnh method-level bằng cách đọc lại `line/col` của cạnh
`calls`, trích `.member` ngay tại call site, rồi phân giải về đúng method — *không*
over-expand kiểu "thêm mọi method của class". Đây vừa là chìa khóa cho 100%
relational, vừa là **đề xuất cải tiến gửi ngược cho CodeGraph** (mã ở thư mục
`codegraph-contrib/`).

## 5.13. Kết luận của phần hiện thực hóa

Thực nghiệm xác nhận luận điểm Mục 5: **CodeGraph là nền gần như lý tưởng cho code
RAG**, và một lớp mỏng (semantic seed + diffusion trên đồ thị + bridge) đủ để biến
nó thành một hệ Graph-RAG vượt trội — đặc biệt ở đúng hai chỗ RAG-vector thuần và
CodeGraph thuần lần lượt yếu: câu hỏi *quan hệ* và câu hỏi *mô tả ý định*. Phần
"khó" (đồ thị quan hệ, độ cập nhật, trích dẫn `file:line`) thì CodeGraph đã lo; ta
chỉ thêm lớp ý nghĩa và một cầu nối phân giải chính xác.
