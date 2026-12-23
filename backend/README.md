# Portside backend (NestJS)

Ported from the Java version: everything except its sample data. See [../DEPLOY.md](../DEPLOY.md) for hosting.

Uploaded documents are saved in `backend/attachments`. Set `ATTACHMENTS_DIR` to a folder outside the app when deploying, and back it up with the database.

## Run
    npm ci
    cp .env.example .env    # fill in the values
    npm run build
    node --env-file=.env dist/main.js

## Test
Run the server against a test database, then: `SEED_PASSWORD=... node --test --test-concurrency=1 test/*.test.js`

`test/compare-java.js` compares this app with the Java version; its usage is at the top of the file.
