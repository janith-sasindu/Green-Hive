# Backend API tests

Run from `backend` with Node.js 22 or newer.

```powershell
npm.cmd test
```

The suite uses Node's built-in test runner. It starts the real Express server on
an ephemeral loopback port, drives it over HTTP, and checks missing-token
behavior for every protected method and path. The HTTP-only mode uses a
deliberately unavailable database adapter to verify error handling.

## SQL integration

Start a dedicated local MySQL or MariaDB test instance. Point the suite at its
loopback port using `GREEN_HIVE_TEST_DB_PORT`. Set `GREEN_HIVE_TEST_DB_USER` and,
if needed, `GREEN_HIVE_TEST_DB_PASSWORD` in your shell for that test instance.
The account needs permission to create and drop a test schema. Example for a
disposable instance listening on port 3307:

```powershell
$env:GREEN_HIVE_TEST_DB_PORT = '3307'
$env:GREEN_HIVE_TEST_DB_USER = 'root'
npm.cmd test
```

The suite replaces the production pool before loading the application. Its
database host is fixed to `127.0.0.1`. It creates a randomly named
`green_hive_test_*` schema, installs all three schema files, inserts synthetic
fixtures, then drops only the schema it created. Keep the test port dedicated
to the test server and avoid port forwards to shared databases. When the
port is absent, the SQL suite is explicitly skipped. No test contacts the
Render deployment.

The SQL run checks a successful response for every mounted method and path,
including aliases. It also covers registration, password hashes, encrypted
plates, listing and requirement CRUD, self-pickup, the complete transport
workflow, payment milestones, stock contention, and admin operations.
Regression assertions express expected behavior and fail while the underlying
defects remain. Tests do not execute the older `src/scripts/test-*-api.ts`
scripts, which use the configured application database and seeded records.
