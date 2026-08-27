# Research: Japanese Recurring-Purchase Deadline Patterns

**Date**: 2026-08-27  
**Purpose**: define what the MVP can calculate honestly and what it must refuse.

## Product evidence

- Japan's National Consumer Affairs Center advises preserving call logs, email, and other contact evidence when cancellation phone lines do not connect. This supports making proof an output of every action trace: <https://www.faq.kokusen.go.jp/faq/show/109?site_domain=default>
- The Consumer Affairs Agency requires final confirmation screens to make recurring totals and important conditions clear. This supports intervention at final confirmation, before the purchase is submitted: <https://www.no-trouble.caa.go.jp/qa/advertising.html>
- The Cabinet Office publishes the official 2026 public-holiday dates and statutory substitute-holiday rules. The engine uses this set only when a merchant rule explicitly treats holidays as closed days: <https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html>

## Clause set used for the calculation contract

| # | Current merchant wording/pattern | Normalized semantics | Expected engine behavior |
| --- | --- | --- | --- |
| 1 | Rohto: `次回お届け予定日の7日前まで`; phone Mon–Sat 9–21, Sun/holidays 9–18, plus form | next delivery − 7 calendar days; multiple channels | date-only unless the chosen channel and cutoff semantics are explicit |
| 2 | Ajinomoto Direct: `お届け予定日の7日前まで`; online cancellation unavailable after cutoff | next delivery − 7 calendar days | exact date, no invented time |
| 3 | est: `次回注文確定日の前日まで` | next order confirmation − 1 calendar day | exact date, no invented time |
| 4 | LOHACO: `お届け予定日の11日前まで` | next delivery − 11 calendar days | exact date, no invented time |
| 5 | Dr. Hauschka: `商品到着予定日の10営業日前まで`; four receipts required | arrival − 10 merchant business days, after receipt 4 | needs merchant business calendar; minimum receipt can postpone eligible exit |
| 6 | DANKATSU: `次回発送予定日の7日前（該当日が土日祝日の場合は前営業日）まで` | shipment − 7 calendar days, then explicit previous-business-day roll | roll only with a usable calendar; remain date-only without cutoff time |
| 7 | MIRANEST: `次回お届け予定日の10日前まで`; phone 9–18, Sundays/holidays excluded | delivery − 10 calendar days; required phone availability | show contractual date and earlier reachable close separately when needed |
| 8 | Japan Post / Shiseido: cancellation button disappears after preparation starts | dynamic fulfillment state, no numeric calendar rule | not computable from the screenshot; name the missing operational trigger |

## Primary merchant sources

- Rohto Pharmaceutical subscription guide: <https://www.shop.rohto.co.jp/guide/subscription.html>
- Ajinomoto Direct FAQ: <https://direct.ajinomoto.co.jp/sp/faq/detail/?faq_id=regular02&faq_seq=15810>
- est official FAQ: <https://onlineshop.est-online.com/ja/lp/onlineshop_faq>
- LOHACO subscription guide: <https://lohaco.yahoo.co.jp/help/subscription/>
- Dr. Hauschka official subscription page: <https://www.drhauschka.jp/teikibin/>
- DANKATSU legal information: <https://dankatsu-official.jp/info/law_info>
- MIRANEST subscription rules: <https://www.miranest.jp/repeat_guide/>
- Japan Post subscription guide: <https://www.shop.post.japanpost.jp/shop/pages/teiki.aspx>
- Shiseido support: <https://faq.wp.shiseido.co.jp/faq/show/32731>

## Failure taxonomy

1. **Missing reference date** — the clause says “next delivery” but the screenshot contains no next-delivery date.
2. **Undefined business calendar** — `営業日前` appears without merchant working days/holiday policy.
3. **Approximate offset** — `約7日前` or `5〜10日前` cannot yield a single contractual date.
4. **Dynamic trigger** — `発送準備に入る前` depends on a backend state rather than a calendar instant.
5. **Missing cutoff time** — a valid date can be shown, but `23:59` cannot be inferred.
6. **Channel conflict** — contract date lands while a phone-only channel is closed; show an operationally reachable earlier time without rewriting the contractual date.
7. **Eligibility gate** — minimum receipt count has not been satisfied, so the date rule applies only to a later delivery.
8. **Holiday ambiguity** — national holiday is known but merchant holiday closure is not; do not assume closure.

## Decision

The demo should prove breadth by showing correct results and correct refusals. A smaller engine that refuses false precision is more defensible than a larger “AI agent” that silently invents a cancellation deadline.

