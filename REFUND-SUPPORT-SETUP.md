SQL-only cancellation and refund support
========================================

No portal-login Edge Function is required for the current implementation.

Setup
-----

1. In Supabase SQL Editor, run the entire `sql/supabase-refund-support.sql` file. It includes portal login/session functions, cancellation conversations, private attachments, permissions, and the API cache reload.
2. Publish the updated client and staff files together: `supabase-config.js`, `maslog-db.js`, `refund-support.js`, HTML pages, and staff `cancellations.js`.
3. Open Cancellations & Refunds in the staff portal and Customer Service in the client portal. If a password session has expired or was created before SQL sessions were introduced, confirm the account password on the page to resume the conversation.

Do not deploy dashboard-index.ts or the portal-login Edge Function for this path. Those files belong to the superseded implementation.

How it works
------------

Password login calls `portal_password_login` in SQL. The server checks the existing password hash, active account status, and portal role. It returns a random eight-hour session token; only the token hash is stored in the private session table. API requests attach the token in `x-portal-session`. SQL checks the token, expiry, current account status, and password version before allowing a private action. Logout revokes the token. Password changes invalidate older sessions.

The API role may be `anon` for a SQL session, but access to conversations is still checked on the server against the validated session identity. A localStorage user ID or role alone does not authorize private messages. No direct access to session tokens or attachment rows is granted to browser roles.

Staff use Cancellations & Refunds in the sidebar. Confirm cancellation sends the customer refund instructions and a notification, then opens the conversation. Repeated confirmation does not resend instructions. Clients see the confirmed message at the top of Customer Service and can reply and attach documents. Staff can read and reply with files from the same conversation.

Attachments for SQL sessions are stored privately in the database as base64, limited to JPG, PNG, WebP, or PDF and 5 MB per file. Upload and download functions validate conversation access. They are not public Storage objects. Existing Google Auth sessions and older private Storage attachments remain supported.

The workflow records cancellation and refund communication; it does not transfer funds.

Validation
----------

Browser regression fixtures with mocked responses:

- `tests/portal-login-session.html` in the shared workspace: both SQL logins, rejected credentials, logout, and retained Google sessions.
- `tests/portal-sql-config.html` in the shared workspace: header forwarding, token isolation from external hosts, identity validation, and logout behavior.
- `tests/sql-refund/customer-service.html`: client SQL-session messages and private database attachment upload.
- `tests/refund-support/customer-service.html`: existing Auth-session messaging and Storage uploads.
- `tests/refund-support/cancellations.html` in the staff repository: staff confirmation and conversation display.

After the main migration, optionally run `sql/test-refund-sessions.sql` in SQL Editor. It tests invalid tokens, staff roles, expiry, password-version invalidation, logout, and private-table permissions, then rolls back its test rows. It does not change bookings.

The live SQL migration and SQL regression script have not been run from this workspace. Verify real client/staff accounts after applying the migration.
