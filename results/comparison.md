# Kết quả benchmark Hybrid Graph-RAG — so sánh 3 giai đoạn

Index: `benchmark/sample-app` · 12 truy vấn có nhãn · K = 10

Cả 3 giai đoạn truy vấn trên **cùng một index CodeGraph**; khác biệt duy nhất là *phương pháp truy hồi*.

## Tổng hợp (trung bình trên toàn bộ truy vấn)

| Giai đoạn | Recall@10 | Recall@5 | Precision@10 | MRR | Context (tokens) | Files chạm tới |
|---|---|---|---|---|---|---|
| Phase 1 — no CodeGraph (grep) | 66.7% | 45.8% | 27.2% | 0.56 | 142.5 | 13.0 |
| Phase 2 — CodeGraph | 75.8% | 69.7% | 31.1% | 0.66 | 464.6 | 3.9 |
| Phase 3 — Hybrid Graph-RAG | 97.2% | 86.7% | 18.3% | 0.76 | 873.7 | 4.8 |

## Recall@10 theo loại truy vấn

| Loại | P1 no-CG | P2 CodeGraph | P3 Hybrid |
|---|---|---|---|
| name | 100.0% | 100.0% | 100.0% |
| intent | 73.3% | 70.0% | 93.3% |
| relational | 11.1% | 53.3% | 100.0% |

## Chi tiết từng truy vấn (Recall@10)

| ID | Loại | Truy vấn | P1 | P2 | P3 |
|---|---|---|---|---|---|
| n1 | name | getUser | 100.0% | 100.0% | 100.0% |
| n2 | name | reserveStock function | 100.0% | 100.0% | 100.0% |
| n3 | name | formatMoney helper | 100.0% | 100.0% | 100.0% |
| n4 | name | cancelOrder | 100.0% | 100.0% | 100.0% |
| i1 | intent | where do we charge a customer's credit card? | 100.0% | 33.3% | 100.0% |
| i2 | intent | how is a new account registered? | 0.0% | 100.0% | 100.0% |
| i3 | intent | notify the shopper that their order went through | 100.0% | 100.0% | 100.0% |
| i4 | intent | put the items back on the shelf after a refund | 66.7% | 66.7% | 66.7% |
| i5 | intent | fetch a user record by its id | 100.0% | 50.0% | 100.0% |
| r1 | relational | what is affected if I change validateOrder? | 33.3% | 100.0% | 100.0% |
| r2 | relational | who calls chargeCard? | 0.0% | 0.0% | 100.0% |
| r3 | relational | what does placeOrder call? | 0.0% | 60.0% | 100.0% |

## Ghi chú nổi bật

- **i1** "where do we charge a customer's credit card?" — P2 missed `authorize, capture`; P3 found `chargecard, authorize, capture`. chargeCard is lexical-easy; the gateway steps authorize/capture have no name overlap and are only reachable via the call graph (chargeCard -> stripeGateway).
- **i5** "fetch a user record by its id" — P2 missed `findbyid`; P3 found `getuser, findbyid`. fetch~get/find; findById has no 'fetch/get' overlap — recovered semantically (find) and via the repository call edge.
- **r2** "who calls chargeCard?" — P2 missed `placeorder`; P3 found `placeorder`. Instance-method call site. Plain CodeGraph getCallers(chargeCard) is EMPTY (resolves onto the singleton constant); only the bridged hybrid expansion recovers placeOrder.
- **r3** "what does placeOrder call?" — P2 missed `chargecard, getuser`; P3 found `validateorder, reservestock, sendorderconfirmation, chargecard, getuser`. Callees, several through singleton services (chargeCard via paymentService, getUser via userService) that only the bridged expansion resolves.
