# Softzeno KOT/BOT Send Probe 1G

Generated: 2026-06-28T13:26:08.450Z
Target table: T-11

> Mode: READ ONLY. This did not change code, database, orders, items, tickets, invoices, stock, or tables.

## 1. Frontend Send / Low Stock Markers

- Send confirmation modal exists: NO
- openSendOrderConfirm exists: NO
- sendKOT exists: NO
- sendKOT calls api.sendOrderToProduction: NO
- low-stock parser exists: NO
- posStockAlert state exists: NO
- low-stock modal render exists: NO
- send catch calls setPosStockAlert: NO
- generic KOT failure visible alert exists: NO

## 2. Draft Restore Markers

- api.tableDraftOrder exists: NO
- backend draft route exists: NO
- backend draft service exists: NO
- POS restore marker exists: NO

## 3. Target Table

- id: cmp9shno80001tup8b1b617dz
- name: T-11
- status: Free

## 4. OPEN Draft Orders For Table

- Count shown: 17

- #162 | id=cmqxnltbh012xtu5wiqkru2p4 | items=0 | pending=0 | sent=0 | created=2026-06-28T10:36:23.598Z | updated=2026-06-28T10:36:23.598Z
- #161 | id=cmqxnloak012vtu5wfziha0xy | items=0 | pending=0 | sent=0 | created=2026-06-28T10:36:17.084Z | updated=2026-06-28T10:36:17.084Z
- #160 | id=cmqxnlk6z012rtu5wvz4e0y1n | items=1 | pending=1 | sent=0 | created=2026-06-28T10:36:11.772Z | updated=2026-06-28T10:36:11.772Z
- #159 | id=cmqxn9xrx00q1tu5whmxh8tpn | items=0 | pending=0 | sent=0 | created=2026-06-28T10:27:09.501Z | updated=2026-06-28T10:27:09.501Z
- #158 | id=cmqxn9thh00pztu5we9lapr6d | items=0 | pending=0 | sent=0 | created=2026-06-28T10:27:03.941Z | updated=2026-06-28T10:27:03.941Z
- #157 | id=cmqxn9oqi00jjtu5w8yiselz9 | items=1 | pending=1 | sent=0 | created=2026-06-28T10:26:57.786Z | updated=2026-06-28T10:26:57.786Z
- #156 | id=cmqxn84la00jhtu5wb736anwp | items=0 | pending=0 | sent=0 | created=2026-06-28T10:25:45.023Z | updated=2026-06-28T10:25:45.023Z
- #155 | id=cmqxn7m5100jdtu5wdwjdq8y6 | items=1 | pending=1 | sent=0 | created=2026-06-28T10:25:21.109Z | updated=2026-06-28T10:25:21.109Z
- #154 | id=cmqxn79x300cxtu5waeauv6u8 | items=1 | pending=1 | sent=0 | created=2026-06-28T10:25:05.271Z | updated=2026-06-28T10:25:05.271Z
- #153 | id=cmqxmy7rg006jtu5wdl3j3wzd | items=0 | pending=0 | sent=0 | created=2026-06-28T10:18:02.572Z | updated=2026-06-28T10:18:02.572Z
- #152 | id=cmqxmxetd006dtu5w67k8mi9j | items=2 | pending=2 | sent=0 | created=2026-06-28T10:17:25.057Z | updated=2026-06-28T10:17:25.057Z
- #151 | id=cmqxmmhng00fqtuks4eceq2az | items=0 | pending=0 | sent=0 | created=2026-06-28T10:08:55.516Z | updated=2026-06-28T10:08:55.516Z
- #149 | id=cmqxj02t301lbtuc8ypu6iqsf | items=0 | pending=0 | sent=0 | created=2026-06-28T08:27:30.999Z | updated=2026-06-28T08:27:30.999Z
- #148 | id=cmqxizbzv01evtuc8fvuieq6y | items=1 | pending=1 | sent=0 | created=2026-06-28T08:26:56.251Z | updated=2026-06-28T08:26:56.251Z
- #147 | id=cmqxioa9q006ftuc8wj1jffe6 | items=0 | pending=0 | sent=0 | created=2026-06-28T08:18:20.798Z | updated=2026-06-28T08:18:20.798Z
- #140 | id=cmqxgs2sl00cptu2gehchuuzz | items=0 | pending=0 | sent=0 | created=2026-06-28T07:25:18.501Z | updated=2026-06-28T07:25:18.501Z
- #109 | id=cmqxenue90109tul0hed0bve8 | items=0 | pending=0 | sent=0 | created=2026-06-28T06:26:01.761Z | updated=2026-06-28T06:26:01.761Z

## 5. Restore Candidate Analysis

- Latest OPEN draft by timestamp: #162
- Latest OPEN draft has pending items: NO
- First OPEN draft with pending items: #160

## 6. Pending Items In Candidate Order #160

- cmqgmydpl000btutgl2oqc51z | qty=1 | price=400 | status=PENDING | id=cmqxt0hpa01t2tu5450allv6k

## 7. Operational Orders For Same Table

- No SENT_TO_KITCHEN/BILLED operational orders found for this table.

## 8. Recent Production Tickets For Table

- ticket=cmqgs5b3e001otua0n70qj6l9 | order=#94 | status=PENDING | created=2026-06-16T15:11:26.570Z
- ticket=cmqgs5b39001ktua0p7ya5xqo | order=#94 | status=PENDING | created=2026-06-16T15:11:26.566Z
- ticket=cmqgruvnc0019tua0uoqbp7tu | order=#94 | status=PENDING | created=2026-06-16T15:03:19.992Z
- ticket=cmqgrropn000btua0c95sl5rl | order=#93 | status=PENDING | created=2026-06-16T15:00:51.035Z
- ticket=cmqgrrop70007tua0mbgdxw3y | order=#93 | status=PENDING | created=2026-06-16T15:00:51.019Z
- ticket=cmqdvtvsg0015tupwvdbdz6qo | order=#92 | status=PENDING | created=2026-06-14T14:31:13.456Z
- ticket=cmqdvtvn60009tupwg2v9enbc | order=#91 | status=PENDING | created=2026-06-14T14:31:13.267Z
- ticket=cmqdvb39r0015tu4o0r0kt3il | order=#90 | status=PENDING | created=2026-06-14T14:16:36.687Z
- ticket=cmqdvb34q0009tu4ox4jzn9mi | order=#89 | status=PENDING | created=2026-06-14T14:16:36.507Z
- ticket=cmqdv6bv20015tuc49zhtl1o2 | order=#88 | status=PENDING | created=2026-06-14T14:12:54.542Z
- ticket=cmqdv6bom0009tuc4btl2tmb1 | order=#87 | status=PENDING | created=2026-06-14T14:12:54.310Z
- ticket=cmpzoc6g30006tukge39e8gui | order=#29 | status=PENDING | created=2026-06-04T15:52:43.683Z
- ticket=cmpwjfa16000xtuu4y0tyw12f | order=#26 | status=PENDING | created=2026-06-02T11:11:51.690Z
- ticket=cmpwbuiyz0006tus4p2vk7x93 | order=#25 | status=PENDING | created=2026-06-02T07:39:46.187Z
- ticket=cmpglrc6w000btudk9xnoi4v3 | order=#5 | status=CANCELLED | created=2026-05-22T07:32:54.776Z
- ticket=cmpfx3mb7000htuhkftlcezkx | order=#5 | status=CANCELLED | created=2026-05-21T20:02:37.364Z
- ticket=cmpfvw60k0007tuhk2detmvlu | order=#5 | status=CANCELLED | created=2026-05-21T19:28:50.036Z
- ticket=cmpfrddk40005tukc6qe3qqr2 | order=#5 | status=CANCELLED | created=2026-05-21T17:22:14.884Z

## 9. Diagnosis

- Low-stock modal wiring is missing/broken in sendKOT catch.
- Generic send failure is not visibly shown. If backend error text does not match low-stock parser, user sees nothing except admin log.
- Latest OPEN draft is empty while an older OPEN draft has pending items. Restore flow must select the draft with pending items, not the newest empty draft.
