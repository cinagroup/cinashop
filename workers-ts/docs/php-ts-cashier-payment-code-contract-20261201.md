# Cashier payment-code migration contract

This source review corrects the assumption that a six-digit code must identify a user globally. The readable PHP balance-consumption method already has an order and uses that order's buyer UID to load the code. A complete TS consumer remains unimplemented.

## Confirmed source behavior

- PHP `UserServices::getRandCode` requests a 600-second cached value under `user_rand_code<uid>`. The TS member endpoint validates the live user, generates a cryptographic six-digit candidate and issues Redis SET NX EX, GET and PTTL together in one transaction against the buyer-specific key. It returns the winning value as a six-character string, including when the Upstash client decodes it as a number. Its deadline uses the remaining milliseconds and it validates the user again before responding.
- PHP `CashierOrderServices::paySuccess` loads an existing order, rejects paid/deleted orders, and requires a buyer UID for balance payment. Its `is_cashier_yue_pay_verify` branch requires the submitted `userCode` and compares it to that buyer's cached value before calling `YuePayServices::yueOrderPay`.
- That PHP method performs separate GET and DELETE calls, deleting before the user/code checks and before settlement. Its loose comparison, actual configuration value, runtime cache semantics and failure behavior are not established as a reliable atomic protocol.
- The PHP member UI uses different platform branches: non-WeChat H5/App use the random code, while MP/WeChat H5 request an `activityCodeApi(90, 0)` image. This review does not establish that image's decoded payload as the same six-digit contract.
- Current TS delivery/writeoff reads use the persistent `user.barCode` to find scoped orders. Assisted cashier generates a third-party payment QR for an existing order. Neither path is a consumer of `user_rand_code<uid>`.

The registered assisted payment status route has a separate completion flow. The legacy mobile cashier polls `admin/order/pay/status` every two seconds after obtaining a QR and passes its expiry time. The TS mobile cashier now checks that same read-only endpoint for the displayed order while the QR is active. A confirmed paid status clears the QR. Expiry leaves the result open for manual status recovery. The Admin records, detail, payment and status paths exclude orders with a customer-work ordinary or second-card creation audit on the root order, including when the Admin ID matches the customer actor's numeric ID.

## Existing TS components and missing composition

`applyStoreOrderBalancePayment` locks the order and performs guarded buyer-balance debit, accounting, paid transition and outbox work in its transaction. Its buyer-order input does not grant staff authority or bind a payment-code claim and cashier operation receipt.

The authenticated buyer endpoint `POST /api/order/pay` now compares the order row ID, price in cents and required points it read before settlement with the locked row. A zero-price decision therefore cannot debit a subsequently increased price. If a concurrent payment wins the order lock, the balance path accepts a replay only for a balance-paid order with an empty external transaction number. An empty paid-state update aborts the transaction, including any staged points, balance or ledger changes. Focused tests exercise repricing, conflicting payments and rollback with a transaction double. PostgreSQL concurrency and the staff code-consumption protocol require separate verification.

The PHP buyer controller defaults an omitted `paytype` to WeChat. Its zero-price branch passes the chosen method to `StoreOrderSuccessServices::zeroYuanPayment`. The registered Worker handler now uses the same default. An explicit balance request is required to debit a positive order through this endpoint. For a zero-price order the Worker records the selected method under the existing order lock, checks points and external initiation evidence, and retains an empty trade number. A same-method retry after a lost response can recover the committed outcome. A competing method cannot rewrite it.

The ordinary customer-work cashier has explicit current actor, order/buyer/amount binding and a durable cash-operation receipt. Its typed outcome and catalog permissions describe cash/zero payments. A balance consumer requires corresponding operation evidence and permission changes; changing a payment-type string does not supply them.

A complete implementation must bind a registered authorized cashier action, the actual order buyer, current amount/order state, the configured verification policy, the exact issued code generation, and one durable operation identity. Code admission, guarded balance settlement and the operation receipt must remain safe under concurrent requests, retries, reissuance, database rollback, expired claims, lost acknowledgements and a process crash between Redis and SQL. Redis compare-and-delete alone does not establish this cross-system result.

## Authority still missing

The bounded review did not find a registered caller of PHP `CashierOrderServices::paySuccess`; it does not prove the method is unreachable. `CreateOrder::pay` is a separate WeChat/Alipay/cash path. The readonly `order/pay_cashier` query is not a six-digit consumer.

The generic PHP customer middleware accepts several staff/customer/delivery cases and does not itself prove that a cashier may debit this order's buyer. One legacy pending-order DAO accepts a store ID without applying it in the observed WHERE clause; that omission is not a scope policy to port. Current TS customer-work access is an explicit global mobile-management grant, whose relationship to the intended legacy cashier action still needs confirmation.

The registered legacy submit path, its effective actor/order scope, configuration source and cross-system recovery contract must be resolved before exposing a complete staff balance-payment action. No payment, provider call, database query or production acceptance was performed in this review.

## Staff recovery and buyer debit checks, December 3

The Admin-assisted payment and status routes correspond to private PHP `route/api.php` lines 776–777. The submit controller rejects an already-paid order and accepts WeChat, Alipay and cash (`app/controller/api/admin/order/CreateOrder.php` lines 234–251). The separate six-digit comparison still appears in `CashierOrderServices.php` lines 501–538.

The Worker checks the authenticated Admin, buyer, assisted channel, original order number and SQL price again under the order lock before accepting a cash or zero-price action. The new audit message records the buyer, selected method and SQL amount along with the Admin and order number. A local retry requires one matching audit at the recorded payment time, the same settled method and an empty trade number. An older or conflicting audit, an orphaned audit on an unpaid order, or an order paid by the buyer's wallet cannot establish that the staff action succeeded. Staff can still read the order's paid status through `GET /api/admin/order/pay/status`. Positive QR initiation also directs staff to status if another payment won.

Positive wallet settlement now tests the same active-account fields as code issuance in the guarded SQL debit. A disabled or deletion-marked buyer cannot be debited after that account change commits. Suppression of the wallet bill insert or staff audit insert aborts the enclosing payment transaction. The current wallet path writes its existing `user_bill` evidence using the order number. PHP `YuePayServices.php` lines 52–92 records the member money history against the physical order ID. Member `user_money` history parity remains open.

No registered staff wallet debit or Redis claim/SQL receipt protocol was established by these changes. The hosted PG16 suite exercises assisted receipt recovery, a buyer account revocation race and rollback after a suppressed evidence insert in an isolated database. Its handler harness supplies the authenticated principal, and the route permission mapping has separate focused coverage.
