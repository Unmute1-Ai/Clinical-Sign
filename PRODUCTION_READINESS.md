# Production Readiness

**Current status: incubator.** A runnable local-first encounter client (live sign/text/speech channels, intake → communication → handoff), checksum-verified vendored models, and CI with lint are in place (see [README — Run](README.md#run)); there is still no deployable production artifact.

Required before production-candidate status:
- [x] Runnable application committed
- [x] CI/build pipeline
- [ ] Accessibility test plan
- [ ] ASL/communication benchmark with versioned evidence
- [ ] Privacy/data-flow model
- [x] Model/component provenance (pinned MediaPipe runtime + model, SHA-256 manifest, enforced by the invariant suite)
- [x] Human review for uncertainty (0.7 confidence gate; review queue with confirm/edit/discard; review items excluded from handoff exports)
- [x] Explicit health-domain authorization boundaries (`guardIntent` + prohibited-intent list + action allowlist + live scope banner, all test-enforced)
- [ ] Security policy and deployment guide
