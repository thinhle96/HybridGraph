# Hybrid Graph-RAG cho code (xây trên CodeGraph)

Hiện thực hóa **Mục 5** của báo cáo CodeGraph: biến kiến trúc *Hybrid Graph-RAG*
(đang là pseudo-code trong báo cáo) thành một thư viện TypeScript chạy được, rồi
**đo thực nghiệm** lợi ích qua 3 giai đoạn:

1. **Không có CodeGraph** — agent chỉ có `grep` + `Read` (baseline).
2. **Dùng CodeGraph** — tìm theo tên (lexical) + đi call-graph (callers/callees/impact).
3. **Hybrid Graph-RAG** — seed *ngữ nghĩa* + seed *lexical* + **lan truyền độ liên
   quan trên đồ thị** (có *bắc cầu instance-method*) + xếp hạng lai.

> 100% local: lớp embedding mặc định chạy offline, không cần API key. Bước sinh
> câu trả lời bằng Claude (`claude-opus-4-8`) là **tùy chọn**, chỉ bật khi có
> `ANTHROPIC_API_KEY`. Toàn bộ benchmark so sánh đo *chất lượng truy hồi*, chạy
> hoàn toàn offline.

---

## Kết quả (12 truy vấn có nhãn trên app mẫu — `npm run bench`)

| Giai đoạn | Recall@10 | Recall@5 | MRR | name | intent | relational | Files chạm |
|---|---|---|---|---|---|---|---|
| 1 — không CodeGraph | 66.7% | 45.8% | 0.56 | 100% | 73% | 11% | 13.0 |
| 2 — CodeGraph | 75.8% | 69.7% | 0.66 | 100% | 70% | 53% | 3.9 |
| **3 — Hybrid Graph-RAG** | **97.2%** | **86.7%** | **0.76** | 100% | **93%** | **100%** | 4.8 |

Đọc kỹ trong [results/comparison.md](results/comparison.md) (sinh tự động).

**Điểm rút ra:**
- **Relational** (`who calls X`, `what is affected by X`): không có graph thì gần
  như bất lực (11%); CodeGraph nâng lên 53%; Hybrid đạt **100%** nhờ *precise
  instance-method bridge*.
- **Intent** (mô tả ý định, không trùng tên symbol): lớp semantic đưa Hybrid lên
  **93%** so với 70% của CodeGraph thuần.
- **Đánh đổi trung thực:** Hybrid có recall cao nhất nhưng *precision@10 thấp hơn*
  (18% vs 31% của CodeGraph) — nó "quăng lưới rộng hơn", context lớn hơn. Phase 1
  phải quét **cả 13 file** để discovery (cột *Files chạm*), trong khi Phase 2/3
  chỉ truy vấn index.

---

## Kiến trúc (ánh xạ tới sơ đồ §5.3 của báo cáo)

```
            Câu hỏi (ngôn ngữ tự nhiên)
                       │
        ┌──────────────┴───────────────┐   queryRouter.ts
        │  (router) phân loại intent &  │   → descriptive | relational
        │  hướng đi đồ thị (up/down)    │   → trọng số kênh
        └──────────────┬───────────────┘
            ┌───────────┴───────────┐
            ▼                       ▼
   (A) SEMANTIC SEED        (B) LEXICAL SEED
   Embedder (offline        CodeGraphStore.searchNodes
   TF-IDF + synonyms)       (tên/qualified/sig/docstring)
            └───────────┬───────────┘
                        ▼
         (C) GRAPH DIFFUSION  ← điểm cốt lõi
         diffuse.ts: lan truyền "mass" theo callers/callees,
         có decay theo khoảng cách, + bắc cầu instance-method
                        ▼
         (D) RANK & ASSEMBLE
         ranker.ts (semantic + lexical + graph + centrality)
         assemble.ts → context markdown kèm trích dẫn file:line
                        ▼
         (E) LLM sinh câu trả lời (tùy chọn — generate/claude.ts)
```

| Stage | File | Vai trò |
|---|---|---|
| Store | [src/store/CodeGraphStore.ts](src/store/CodeGraphStore.ts) | Mở `.codegraph/codegraph.db` (sql.js), wrap API CodeGraph + **bridge** |
| Router | [src/retrieval/queryRouter.ts](src/retrieval/queryRouter.ts) | Phân loại câu hỏi → hướng đồ thị + trọng số |
| A | [src/embed/Embedder.ts](src/embed/Embedder.ts) | Lớp embedding (mặc định offline, *pluggable* sang model thật) |
| B | `CodeGraphStore.searchNodes` | Tìm lexical (tương đương FTS5 `search`) |
| C | [src/retrieval/diffuse.ts](src/retrieval/diffuse.ts) | Lan truyền độ liên quan trên call graph |
| D | [src/rank/ranker.ts](src/rank/ranker.ts) · [src/context/assemble.ts](src/context/assemble.ts) | Chấm điểm lai + dựng context |
| E | [src/generate/claude.ts](src/generate/claude.ts) | Sinh câu trả lời grounded (tùy chọn) |
| Baseline | [src/baselines/grepBaseline.ts](src/baselines/grepBaseline.ts) | Phase 1 — không CodeGraph |

### Đóng góp kỹ thuật cốt lõi: *precise instance-method bridge*

CodeGraph phân giải lời gọi `obj.method(...)` về **constant singleton**
(`placeOrder → paymentService`) chứ không về method, nên `codegraph callers
chargeCard` trả về **rỗng** (xem `npm run validate:store`). Lớp Hybrid đọc lại
`line/col` của cạnh `calls`, lấy `.member` tại call site, và phân giải về đúng
method — khôi phục cạnh method-level mà *không* over-expand "mọi method của
class". Đây cũng là một đề xuất cải tiến gửi ngược cho CodeGraph (xem
`../codegraph-contrib/`).

---

## Chạy thử

```bash
# (1) cài deps
npm install

# (2) index app mẫu bằng CodeGraph (nếu chưa có .codegraph/)
codegraph init benchmark/sample-app

# (3) benchmark 3 giai đoạn → results/comparison.md + .json
npm run bench

# (4) kiểm chứng store khớp CLI + minh họa bridge
npm run validate:store

# (5) demo end-to-end (offline; bật Claude nếu có key)
npm run demo:answer "what is affected if I change validateOrder?"
ANTHROPIC_API_KEY=sk-... npm run demo:answer "where do we charge a card?"
```

## Dùng như thư viện (the "wrap")

```ts
import { HybridGraphRag } from "hybrid-graph-rag";

const rag = await HybridGraphRag.open("./my-repo"); // repo đã `codegraph init`

const r = rag.retrieveHybrid("what is affected if I change validateOrder?");
console.log(r.nodes.map((n) => `${n.node.name} @ ${n.node.filePath}:${n.node.startLine}`));
console.log(r.contextMarkdown); // context kèm trích dẫn, sẵn sàng đưa cho LLM

// hoặc lấy luôn câu trả lời (cần ANTHROPIC_API_KEY cho bước sinh)
const { answer, retrieval } = await rag.answer("how is a new account registered?");
```

`HybridGraphRag` lộ ra cả 3 chiến lược trên **cùng một index** để so sánh công bằng:
`retrieveBaseline()` · `retrieveCodegraph()` · `retrieveHybrid()`.

Đổi lớp embedding sang model thật (giữ nguyên phần còn lại):

```ts
const rag = await HybridGraphRag.open("./my-repo", { embedder: myRealEmbedder });
// myRealEmbedder implements { fit(docs), search(text, topK) }
```

---

## Hạn chế (trung thực)

- **Lớp "semantic" mặc định không phải embedding nơ-ron.** Nó là vector-space
  TF-IDF + mở rộng từ đồng nghĩa theo domain — đủ để bắt *ý định* khi không trùng
  tên, nhưng để đạt chất lượng cao hơn cần cắm một model embedding code thật vào
  interface `Embedder`. Đây đúng là phần báo cáo (§5.4) gọi là `embed()` cần bổ sung.
- **Bridge phụ thuộc đọc được source tại `line/col`.** Đúng cho call-site dạng
  `const.method(...)` trên một dòng; các dạng động/phản xạ vẫn là ranh giới của
  phân tích tĩnh.
- **Benchmark nhỏ, do nhóm tự nhãn.** 12 truy vấn / 1 app mẫu — minh họa xu hướng
  và cơ chế, không phải con số tuyệt đối. App mẫu có docstring giàu nên lexical của
  CodeGraph đã bắt được một phần intent (xem i2/i3) — chính vì vậy khoảng cách
  semantic ở intent là *khiêm tốn nhưng thật*.
- **Precision/recall đánh đổi:** Hybrid tối ưu recall, precision thấp hơn.
```
