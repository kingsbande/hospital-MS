# Supabase SQL for CareLine HMS

Run these files in the Supabase SQL Editor, in this order:

1. `01_schema.sql` — creates all tables, indexes, constraints and turns on Row Level Security. It is safe to run again.
2. `02_functions.sql` — creates the `counters` table and the two functions that make patient numbers (`P-00001`) and invoice numbers (`INV-00001`) for each hospital. It is safe to run again.

## Steps

1. Create a project at https://supabase.com/dashboard.
2. Open **SQL Editor**, paste the full text of `01_schema.sql`, and run it.
3. Paste the full text of `02_functions.sql`, and run it.
4. Open **Project Settings → API** and copy:
   - **Project URL** → `SUPABASE_URL`
   - **service_role** secret key → `SUPABASE_SERVICE_ROLE_KEY`
5. Put both values in a `.env` file in the project root (copy `.env.example`).
6. In the project folder run:

   ```bash
   npm run check-setup
   npm run create-super-admin -- --email hope@example.com --password "test2778" --name "Hope Bande"
   npm run build
   npm start
   ```

## Notes

- The server uses the **service_role** key. Keep it on the server only. Never put it in the React code, and never commit `.env`.
- Row Level Security is on for every table and there are no policies. The `anon` and `authenticated` keys can not read or write data. Only the server can.
- Every record has a `hospital_id`. The server always filters by the signed-in user's hospital, so one hospital never sees another hospital's data.
- The super admin has no `hospital_id`. The super admin manages hospitals and the first hospital administrator of each hospital.
- The first hospital administrator signs in and adds doctors, nurses and receptionists from **Staff accounts**.
- To start again with an empty database, drop the tables (or create a new Supabase project) and run both SQL files again.
- If Supabase says "Could not find the table" or "Could not find the function" right after you ran the SQL files, open the SQL Editor and run this line, then try again: `NOTIFY pgrst, 'reload schema';`
