# Portside backend (NestJS): stage 4 of 5

Done: stage 1 (setup, login, roles), stage 2 (masters, stock receiving) and stage 3 (sales, returns, payments, stock adjustments, expenses, cash and bank, settings) and stage 4 (reports, ledgers, dashboard, search, attachments).
Not yet ported: the sample data. Still to do (stage 5): comparison with the Java version and the deployment guide.

Uploaded documents are saved in `backend/attachments`. Set `ATTACHMENTS_DIR` to a folder outside the app when deploying, and back it up with the database.

## Run
    npm ci
    cp .env.example .env    # fill in the values
    npm run build
    node --env-file=.env dist/main.js

## Test
Run the server against a test database, then: `SEED_PASSWORD=... node --test --test-concurrency=1 test/*.test.js`
