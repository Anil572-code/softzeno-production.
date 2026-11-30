# Softzeno Operations Open Orders Audit V2

Generated: 2026-06-28T05:26:20.278Z

## Detected Tables

- Order table: public.Order
- BusinessDay table: public.BusinessDay
- Invoice table: public.TaxInvoice
- Payment table: public.PaymentReceipt
- Item table: public.OrderItem

## Recent Business Days

- id: cmqp5wigo01w4tut0ubks3sfz
  - status: OPEN
  - businessDate: Mon Jun 22 2026 05:45:00 GMT+0545 (Nepal Time)
  - openedAt: 2026-06-22T11:58:40.248Z
  - closedAt: -
- id: cmqnppax001zttu58pcef3zcr
  - status: CLOSED
  - businessDate: Sun Jun 21 2026 05:45:00 GMT+0545 (Nepal Time)
  - openedAt: 2026-06-21T11:37:23.845Z
  - closedAt: 2026-06-22T07:22:55.605Z
- id: cmqltouge0013tufc2f6822xk
  - status: CLOSED
  - businessDate: Sat Jun 20 2026 05:45:00 GMT+0545 (Nepal Time)
  - openedAt: 2026-06-20T03:53:28.623Z
  - closedAt: 2026-06-20T06:26:10.301Z
- id: cmqkuvn4o0001tuuk1wksyf2j
  - status: CLOSED
  - businessDate: Fri Jun 19 2026 05:45:00 GMT+0545 (Nepal Time)
  - openedAt: 2026-06-19T11:38:59.160Z
  - closedAt: 2026-06-19T11:43:15.681Z

## Operations KPI Source Candidates

- Orders not in closed status: 7
- Billed/invoiced but not closed: 0
- Fully paid but still not closed: 0
- Open business days: 1

## Orders Not In Closed Status

Count: 7

### 108
- id: cmquxpnzg00altutc13s8at4u
- status: OPEN
- orderType: -
- tableId: cmq7pciz5000ntu0ord9hj3b2
- businessDayId: cmqp5wigo01w4tut0ubks3sfz
- createdAt: 2026-06-26T12:56:00.941Z
- updatedAt: 2026-06-26T12:56:00.941Z
- invoice: -
- invoiceFinalizedAt: -
- grandTotal: Rs. 0.00
- paidTotal: Rs. 0.00
- paymentRows: 0
- itemRows: 0

### 107
- id: cmqtyznys00x3tux0z0ch06zu
- status: SENT_TO_KITCHEN
- orderType: -
- tableId: cmpasm46s0005tu9o9a6c55lx
- businessDayId: cmqp5wigo01w4tut0ubks3sfz
- createdAt: 2026-06-25T20:44:00.916Z
- updatedAt: 2026-06-25T20:44:10.151Z
- invoice: -
- invoiceFinalizedAt: -
- grandTotal: Rs. 0.00
- paidTotal: Rs. 0.00
- paymentRows: 0
- itemRows: 2

### 37
- id: cmq89exey000ytul8zbhvweyo
- status: OPEN
- orderType: -
- tableId: cmq88326p000qtul8kp30gp6s
- businessDayId: -
- createdAt: 2026-06-10T16:04:53.291Z
- updatedAt: 2026-06-10T16:04:53.291Z
- invoice: -
- invoiceFinalizedAt: -
- grandTotal: Rs. 0.00
- paidTotal: Rs. 0.00
- paymentRows: 0
- itemRows: 0

### 36
- id: cmq7th0yx0001tubcmzeg930v
- status: OPEN
- orderType: -
- tableId: cmpbcffgz0005tumwj3httleg
- businessDayId: -
- createdAt: 2026-06-10T08:38:37.353Z
- updatedAt: 2026-06-10T08:38:37.353Z
- invoice: -
- invoiceFinalizedAt: -
- grandTotal: Rs. 0.00
- paidTotal: Rs. 0.00
- paymentRows: 0
- itemRows: 0

### 35
- id: cmq7pjnqu000ttu0orcxbxw26
- status: OPEN
- orderType: -
- tableId: cmq7pbewk0007tu0oxrw56fyy
- businessDayId: -
- createdAt: 2026-06-10T06:48:41.718Z
- updatedAt: 2026-06-10T06:48:41.718Z
- invoice: -
- invoiceFinalizedAt: -
- grandTotal: Rs. 0.00
- paidTotal: Rs. 0.00
- paymentRows: 0
- itemRows: 0

### 34
- id: cmq70c5r80003tuacjnaqd15p
- status: OPEN
- orderType: -
- tableId: cmpbf51dr000dtumw9c38cztb
- businessDayId: -
- createdAt: 2026-06-09T19:03:01.412Z
- updatedAt: 2026-06-09T19:03:01.412Z
- invoice: -
- invoiceFinalizedAt: -
- grandTotal: Rs. 0.00
- paidTotal: Rs. 0.00
- paymentRows: 0
- itemRows: 0

### 33
- id: cmq70bbh30001tuacp66l950w
- status: OPEN
- orderType: -
- tableId: cmpbckwxu0007tumwkzw6ycd7
- businessDayId: -
- createdAt: 2026-06-09T19:02:22.167Z
- updatedAt: 2026-06-09T19:02:22.167Z
- invoice: -
- invoiceFinalizedAt: -
- grandTotal: Rs. 0.00
- paidTotal: Rs. 0.00
- paymentRows: 0
- itemRows: 0

## Billed/Invoice Orders Still Not Closed

Count: 0

## Suspicious: Fully Paid But Status Still Open

Count: 0