# Softzeno Hidden Open Orders Visibility Audit 1U-FIX

Generated: 2026-06-28T05:47:34.702Z

## Purpose

Find why Operations counts orders 107 and 108, but Table Service / Take-away does not visibly show them.

## Target Hidden Orders

### Order 107
- id: cmqtyznys00x3tux0z0ch06zu
- status: SENT_TO_KITCHEN
- tableId: cmpasm46s0005tu9o9a6c55lx
- tableName: T-5
- tableStatus: Occupied
- businessDayId: cmqp5wigo01w4tut0ubks3sfz
- businessDayStatus: OPEN
- businessDate: Mon Jun 22 2026 05:45:00 GMT+0545 (Nepal Time)
- createdAt: 2026-06-25T20:44:00.916Z
- updatedAt: 2026-06-25T20:44:10.151Z
- subTotal: Rs. 0.00
- netTotal: Rs. 0.00
- grandTotal: Rs. 0.00
- invoice: -
- invoiceFinalizedAt: -
- paymentReceipts: 0
- productionTickets: 1
- itemRows: 2

Items:
- id: cmqtyzt1o00x5tux0yeg6b4v6
  - menuItemId: cmqgmydpl000btutgl2oqc51z
  - name/itemName: -
  - status: CANCELLED
  - quantity: 1
  - rate/unitPrice: Rs. 400.00
  - total/lineTotal: Rs. 0.00
- id: cmquxy6c700zztutczc95c4pr
  - menuItemId: cmp9vli1k0001tugsmwq6m1ex
  - name/itemName: -
  - status: PENDING
  - quantity: 1
  - rate/unitPrice: Rs. 450.00
  - total/lineTotal: Rs. 0.00

Production tickets:
- id: cmqtyzv2q00x7tux098qo32le
  - ticketNo/code: -
  - status: PENDING
  - createdAt: 2026-06-25T20:44:10.130Z

### Order 108
- id: cmquxpnzg00altutc13s8at4u
- status: OPEN
- tableId: cmq7pciz5000ntu0ord9hj3b2
- tableName: T-3 Copy 3
- tableStatus: Reserved
- businessDayId: cmqp5wigo01w4tut0ubks3sfz
- businessDayStatus: OPEN
- businessDate: Mon Jun 22 2026 05:45:00 GMT+0545 (Nepal Time)
- createdAt: 2026-06-26T12:56:00.941Z
- updatedAt: 2026-06-26T12:56:00.941Z
- subTotal: Rs. 0.00
- netTotal: Rs. 0.00
- grandTotal: Rs. 0.00
- invoice: -
- invoiceFinalizedAt: -
- paymentReceipts: 0
- productionTickets: 0
- itemRows: 0

## Frontend / API Filter Markers

### app/frontend/src/app/operations/page.tsx
- File not found.

### app/frontend/src/app/orders/page.tsx
- File not found.

### app/frontend/src/app/pos/pos-workspace-client.tsx
- File not found.

### app/frontend/src/app/pos/components/takeaway-front-page.tsx
- File not found.

### app/frontend/src/services/api.ts
- File not found.

### app/backend/src/modules/orders/services/orders.service.ts
- File not found.

### app/backend/src/modules/orders/controllers/orders.controller.ts
- File not found.
