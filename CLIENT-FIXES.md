Client update setup
==================

Apply `sql/supabase-client-fixes.sql` in Supabase SQL Editor after
`sql/supabase-release.sql`. Deploy the HTML, JavaScript and CSS together.
For an existing installation, apply `sql/supabase-retire-services.sql` to replace
the resource triggers and disable the retired add-on endpoint in one transaction.
These scripts have not been applied to the live database from this workspace.
Historical bookings, payment totals and receipt line items are preserved.

Receipt address and charges
--------------------------

Set the actual resort address in `system_settings.address`. Receipts read this
value. New bookings save entrance fees and each cottage as separate line items.

Validation
----------

Run `node --test tests/*.test.cjs`. After deployment, verify multiple cottage
selection, cancellation and availability, GCash payment, receipt printing,
address changes and password reset. Live SQL and browser rendering require
deployment verification.
