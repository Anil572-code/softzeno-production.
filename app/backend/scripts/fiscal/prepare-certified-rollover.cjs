#!/usr/bin/env node
'use strict';

/*
 * Manual fiscal-year preparation is intentionally disabled.
 *
 * Fiscal-year authority is now system-managed by the Backend runtime. Every
 * fiscal invoice finalization resolves Nepal fiscal authority in
 * Asia/Kathmandu, ensures the current and next fiscal year/sequence
 * idempotently, and fails closed on any integrity mismatch.
 *
 * This legacy command is retained only so old operational documentation cannot
 * accidentally invoke the former year-specific mutating workflow.
 */

console.error('');
console.error('Manual fiscal-year rollover is disabled.');
console.error(
  'Fiscal-year authority is system managed and switches automatically on Shrawan 1.',
);
console.error(
  'Do not create, activate, or repair fiscal-year records with this legacy command.',
);
console.error('');
process.exitCode = 2;
