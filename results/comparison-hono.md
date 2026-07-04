# Benchmark Hybrid Graph-RAG trên repo thật — honojs/hono @ 82b321b

Repo: `honojs/hono @ 82b321b` · 12 truy vấn có nhãn · K = 10

Cả 3 cấu hình truy vấn trên **cùng một index CodeGraph**; khác biệt duy nhất là *phương pháp truy hồi*.

## Tổng hợp (trung bình toàn bộ truy vấn)

| Cấu hình | Recall@10 | Recall@5 | Precision@10 | MRR | Context (tokens) | Files chạm |
|---|---|---|---|---|---|---|
| Không CodeGraph (grep) | 29.2% | 16.7% | 3.3% | 0.09 | 236.3 | 367.0 |
| CodeGraph | 66.7% | 40.3% | 10.0% | 0.40 | 1203.4 | 6.5 |
| Hybrid Graph-RAG | 70.8% | 48.6% | 10.8% | 0.37 | 1176.3 | 6.9 |

## Recall@10 theo loại truy vấn

| Loại | Không CG | CodeGraph | Hybrid |
|---|---|---|---|
| name | 75.0% | 100.0% | 100.0% |
| intent | 12.5% | 37.5% | 50.0% |
| relational | 0.0% | 62.5% | 62.5% |

## Chi tiết từng truy vấn (Recall@10)

| ID | Loại | Truy vấn | P1 | P2 | P3 |
|---|---|---|---|---|---|
| n1 | name | compose | 100.0% | 100.0% | 100.0% |
| n2 | name | mergePath | 100.0% | 100.0% | 100.0% |
| n3 | name | getPath function | 0.0% | 100.0% | 100.0% |
| n4 | name | parseBody | 100.0% | 100.0% | 100.0% |
| i1 | intent | customize the response returned when no route matches the request | 0.0% | 0.0% | 0.0% |
| i2 | intent | turn an incoming form submission into structured fields | 50.0% | 100.0% | 100.0% |
| i3 | intent | handle a thrown error and return a customized response | 0.0% | 50.0% | 100.0% |
| i4 | intent | safely decode a percent-encoded URL, skipping malformed escapes | 0.0% | 0.0% | 0.0% |
| r1 | relational | what does the Hono app fetch entry point call? | 0.0% | 100.0% | 100.0% |
| r2 | relational | who calls compose? | 0.0% | 100.0% | 100.0% |
| r3 | relational | what does the route() grouping method call? | 0.0% | 0.0% | 0.0% |
| r4 | relational | what does #addRoute call when registering a route? | 0.0% | 50.0% | 50.0% |

## Ghi chú nổi bật

- **n3** "getPath function" — P2 thiếu `—`; P3 thấy `getpath`. Name + keyword (utils/url.ts).
- **i2** "turn an incoming form submission into structured fields" — P2 thiếu `—`; P3 thấy `parseformdata, convertformdatatobodydata`. Docstrings describe form parsing; query avoids the exact symbol names.
- **i3** "handle a thrown error and return a customized response" — P2 thiếu `onerror`; P3 thấy `onerror, errorhandler`. onError docstring: 'handles an error and returns a customized Response'.
- **r1** "what does the Hono app fetch entry point call?" — P2 thiếu `—`; P3 thấy `#dispatch`. callees(fetch@hono-base) = #dispatch.
- **r2** "who calls compose?" — P2 thiếu `—`; P3 thấy `#dispatch, route, every`. callers(compose) = #dispatch, route, every (verified from edges).
- **r4** "what does #addRoute call when registering a route?" — P2 thiếu `add`; P3 thấy `mergepath`. callees(#addRoute) = router.add + mergePath (verified from edges).
