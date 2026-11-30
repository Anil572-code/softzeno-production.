# CALC C6.1 Automated Calculation Certification Suite

Run from `app/backend`:

```text
npm run verify:calculations
```

The suite executes the installed C1–C5 calculation authorities in memory and verifies their production-service wiring. It performs no database write, migration, Prisma generation, network request, or service start/stop.

A successful run writes:

```text
certification-output/calculation-integrity/C6.1-AUTOMATED-SUITE-LATEST.json
```

Passing this suite does not by itself certify production data. Full C6 certification still requires a controlled transaction chain in a non-production database and a repeated read-only reconciliation.
