# Portside backend (NestJS): stage 2 of 5

Done: stage 1 (setup, login, roles) and stage 2 (units, warehouses, products, customers, suppliers, stock receiving with journal entries). Stage 2 is not yet tested against a database.
Not yet ported: sales, returns, payments, adjustments, expenses, accounting, reports, dashboard, attachments, search, settings and the sample data. Customer and supplier balances only include opening balances and shipments until stage 3.

## Run
    npm ci
    cp .env.example .env    # fill in the values
    npm run build
    node --env-file=.env dist/main.js

## Test
With the server running: `SEED_PASSWORD=... node --test test/auth.test.js`
