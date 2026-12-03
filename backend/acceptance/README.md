# Real AI acceptance (50 scenarios)

`scenarios.mjs` contains exactly the owner's distribution: 8 Arabic, 8 conversation, 6 skin, 6 hair/scalp, 5 ingredients, 5 critical safety, 5 comparison, 4 memory, 3 hallucination.

`node backend/acceptance/run.mjs` performs readiness checks only. It reads a manager session from the local process environment `MH_ACCEPTANCE_SESSION`; never put the session in source, shell arguments, reports or chat. Missing authorization is BLOCKED, never a successful AI test.

Actual paid inference requires `--execute`, an enabled real runtime and verified local/provider non-resetting USD1 budget limits. The runner rechecks remaining budget before every turn, stops on transport/budget failure and never substitutes generated fallback content. It does not purchase services or increase limits. Anonymous synthetic consultations are retained by the server for authorized review.

Memory scenarios stay BLOCKED until isolated synthetic customer fixtures, corrections and deletions are independently established. The runner never attaches arbitrary real customers or grants consent for them. General responses may be reviewed without selecting catalog products; product-comparison acceptance requires a separately verified product fixture set and additional catalog-specific checks.

Responses require human scientific review. HTTP200 is not quality PASS; no response grades itself. The target90% general/100% critical safety results must not be reported before review. Output defaults to `/tmp/mh-real-ai-acceptance.json` with restrictive permissions; do not commit run outputs or credentials.

No APK is built or needed by this integration harness. The owner's APK freeze remains in force.
