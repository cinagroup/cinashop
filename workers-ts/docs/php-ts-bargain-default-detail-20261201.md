# Default bargain detail public fields

The existing `GET /api/bargain/detail/:id` default view now returns only the activity display fields selected by `safeActivityRow`. It rejects missing, disabled (`status !== 1`) and deleted (`isDel !== 0`) activities, and invalid numeric IDs before reading the DAO. Every bargain detail branch sends `Cache-Control: private, no-store`.

The default response keeps the current flat display shape, including `id`, `productId`, `title`, `price`, `minPrice`, stock and dates. Cost, internal form definitions, form IDs, rules and future DAO columns are excluded by the explicit allowlist. This intentionally narrows the former whole-row response and its disabled/deleted-item behavior.

The explicit `view=skus` and `view=help` branches retain their existing services, principal arguments and validation. Current PC and UniApp purchase/invitation consumers use those branches. The PC default-detail API wrapper still exists; a bounded tracked-source search found no current caller, which does not establish absence of legacy or external callers.

This change does not implement PHP's complete default detail envelope (`bargain`, `userInfo`, participation/order counts, attribute data, configuration and visit jobs), nor add base-product/VIP visibility checks to this default branch. It does not establish production SQL, authentication, deployment or full migration acceptance.

Validation: `test/bargain-default-detail.test.ts` runs the actual Hono handler and ActivityService with an explicit DAO/auth substitute. Its 15 cases cover field exclusion, active/deleted states, missing and invalid IDs, cache headers and delegation to the two explicit views. No database or provider is used by this fixture.

Three new source-binding cases verify the exact inverse to commit `fbabf56ac3af969154406e73d5cfe4eb9f3ef5ea` and reject drift. A controlled run of seven existing regression files at that commit reports 87 failing and 611 passing tests; with this patch and the new binding suite, the result is 87 failing and 614 passing tests. All 89 failure reports, including two suite-import failures, have identical identities and error headlines. The existing historical gate remains failing; no old proof or hash pin was changed.
