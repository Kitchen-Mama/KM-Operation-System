# AI Plan Readback Recovery

## Evidence

Owner reported All stopping after one confirmed scope with the next scope labeled DONE. Owner's read-only status shows the next job completed with regenerated drafts, only NO_ACTION non-order rows, and no conflicts or failures. A subsequent read-only scope readback returns all persisted drafts, no conflicts, and valid same-run calculation lineage.

The batch coordinator requires both job completion and applied canonical draft readback. It previously used the outcome action as the stop code, producing DONE when readback was unconfirmed. A synthetic integration using the real canonical loader reproduces a global hydration sequence change discarding that scope's late readback. The original incident did not retain enough diagnostics to distinguish this race from a failed or expired read; the historical cause is not declared proven.

## Release Package

- For an explicit All subjob only, an unconfirmed post-DONE readback can perform one additional canonical scope read. It never repeats START, CONTINUE, draft generation, Send, or cancellation.
- The existing canonical loader's sequence and scope fences, transport retry bound, and map adoption rules remain unchanged. The extra read is prohibited after cancellation, context replacement, or calculation generation change.
- A second unconfirmed result stops the batch with DRAFT_READBACK_SUPERSEDED or DRAFT_READBACK_FAILED and a clear explanation, rather than DONE. Later sites do not start.
- A bounded in-memory diagnostic records scope, run ID, attempt codes, and timestamp, not payloads, tokens, draft quantities, or secret values.
- A single manual job and background resume do not opt into the batch-specific extra read. Existing popup ownership and hint retirement remain intact.

This package is separate from the published incoming-destination display feature. Owner separately authorized its commit and main push, excluding all business actions. It requires no GS deployment. No Live business action is executed as part of verification.

Focused Node tests pass 144/144. Offline desktop/mobile checks verify the stop message fits, can be dismissed, and leaves edited input unchanged. Four existing manual-popup suite assertions fail identically on the baseline; this is not a full-repository pass.
