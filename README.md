# CareLine HMS — Hospital Management System

A multi-tenant hospital management system. Each hospital has its own staff, patients, appointments, clinical records and bills. A super admin creates hospitals from one dashboard. Data is stored in Supabase (Postgres).

## Roles

| Role | What they can do |
| --- | --- |
| Super admin | Create hospitals, add hospital administrators, activate or deactivate a hospital. No access to patient data. |
| Hospital administrator | Everything inside their own hospital, including staff accounts. |
| Doctor | Patients, appointments, clinical records. Reads bills. No staff accounts. |
| Nurse | Patients, appointments, clinical records. No billing, no staff accounts. |
| Receptionist | Patients, appointments, billing. No clinical records, no staff accounts. |

Every hospital staff account belongs to exactly one hospital. The server adds the signed-in user's hospital to every query, so one hospital never sees another hospital's data.

## Phases

| Phase | Scope |
| --- | --- |
| 1. Foundation | Staff accounts, sign-in and sessions, roles and permissions, password change |
| 2. Patients | Register, search, edit, archive and restore patients; patient file with history |
| 3. Appointments | Book visits per doctor, check in, complete, cancel, reschedule, clash detection |
| 4. Clinical records | Visits with vitals, diagnosis, notes and prescriptions |
| 5. Billing | Invoices with lines, part or full payments, void, balances |
| 6. Dashboard | Key numbers, today's schedule, recent patients |
| 7. Multi-tenant | Supabase database, hospitals, super admin dashboard, hospital scoping |

For the proposed production-oriented scope for an initial multi-hospital release, see [Strong First Phase](docs/strong-first-phase.md).

## First-time setup (Supabase)

1. Create a project at https://supabase.com/dashboard.
2. Open **SQL Editor** and run these files in order (full text of each):
   - `supabase/01_schema.sql`
   - `supabase/02_functions.sql`

   More details are in `supabase/README.md`.
3. Open **Project Settings → API** and copy the **Project URL** and the **service_role** key.
4. Create a `.env` file in the project root (copy `.env.example`):

   ```env
   SUPABASE_URL=https://your-project-ref.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-secret-key
   PORT=3001
   ```

   The service_role key stays on the server. Do not put it in the React code.
5. Check the setup and create the super admin:

   ```bash
   npm install
   npm run check-setup
   npm run create-super-admin -- --email you@example.com --password "your-password" --name "Your Name"
   ```

6. Build and start:

   ```bash
   npm run build
   npm start        # http://127.0.0.1:3001
   ```

## How to use it

1. Sign in as the super admin. The **Hospitals** page opens.
2. Click **Add hospital**. Enter the hospital details and the first hospital administrator (name, email, password).
3. Sign out, then sign in as that hospital administrator.
4. Add doctors, nurses and receptionists from **Staff accounts**.
5. Register patients, book appointments, record visits and create invoices. Numbers start fresh for each hospital: `P-00001` for patients and `INV-00001` for invoices.

To let another hospital use the system, sign in as the super admin again and add it. You can also add more administrators to a hospital, or deactivate a hospital to stop all its staff from signing in.

## Development

```bash
npm run dev:server     # API on http://127.0.0.1:3001
npm run dev:client     # UI on http://127.0.0.1:5173 (proxies /api to the API server)
npm run check-setup    # check env, tables, functions and super admin
```

## Notes

- The currency symbol is set in `client/src/format.js` (`CURRENCY`).
- Row Level Security is on for every table with no policies. Only the server (service_role key) can read or write data.
- This is not yet ready for real patient data. Before that, add HTTPS, backups, an audit log and a review against your local health data rules.
