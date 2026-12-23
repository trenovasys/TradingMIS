# Portside backend (NestJS): stage 3 of 5

Done: stage 1 (setup, login, roles), stage 2 (masters, stock receiving) and stage 3 (sales, returns, payments, stock adjustments, expenses, cash and bank, settings).
Not yet ported: reports and ledgers, dashboard, attachments, search and the sample data.

## Run
    npm ci
    cp .env.example .env    # fill in the values
    npm run build
    node --env-file=.env dist/main.js

## Test
Run the server against an empty test database, then: `SEED_PASSWORD=... node --test --test-concurrency=1 test/*.test.js`
