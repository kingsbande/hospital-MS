# CareLine HMS: Strong First Phase

**Document status:** Proposed scope baseline

**Target:** One deployable, multi-hospital outpatient and basic inpatient workflow

**Audience:** Executive sponsors, product owner, clinical and operational stakeholders, implementation team

## 1. Purpose

This document defines the minimum production-oriented phase for launching CareLine HMS across multiple hospitals. It extends the existing Foundation, Patients, Appointments, Clinical Records, Billing, Dashboard and Multi-tenancy work into a controlled initial release.

The phase is intended to prove that one organization can safely operate several hospitals in one platform while keeping hospital data isolated, workflows usable and access controlled.

## 2. Phase goal

Deliver a usable end-to-end workflow:

**Hospital administration → patient registration → appointment → encounter → clinical documentation → results/referrals or discharge → billing/payment**

The release should support outpatient care and limited inpatient/bed workflows if these are included in the organization rollout. Pharmacy and laboratory may be included only as requested-work and result workflows during this phase; full departmental automation should be separate work unless explicitly approved.

## 3. Organization and tenant model

### 3.1 Required capabilities

- One organization-level super-administrator area.
- Hospital-specific operational areas.
- One hospital or selected hospitals visible to authorized organization users.
- Strict hospital scope on every patient, appointment, encounter, invoice, staff and clinical record.
- Organization-wide reporting only for roles explicitly permitted to see aggregated/cross-hospital data.
- Hospital activation/deactivation and controlled user access.
- Hospital-specific numbering, tariffs, departments, currencies/settings and operational configuration.
- Central identity and audit, while preserving hospital role and permission boundaries.

### 3.2 Tenant security rules

- Every tenant-scoped query must use server-side hospital authorization.
- A user must not be able to change their hospital or view another hospital's records through crafted requests.
- Super admins must not automatically gain patient-data access.
- Deactivated hospitals must not allow staff sign-in or background access.
- Sensitive settings and service credentials must never be sent to the browser.

## 4. In-scope modules

### 4.1 Identity, access and administration

- Sign-in and secure session handling.
- Password change/reset process and account deactivation.
- Roles: super admin, hospital admin, doctor, nurse, receptionist and approved additional roles.
- Granular permissions for read/write actions, including financial and clinical restrictions.
- Optional MFA for super admins and hospital administrators.
- Session timeout and failed-login controls.
- Staff profiles, departments and assignment to one hospital.
- Hospital configuration and activation.
- Central audit log for authentication, administration and sensitive record actions.

### 4.2 Patient master index

- Patient registration and editing.
- Search by name and approved identifiers.
- Patient number generated per organization policy (for example hospital-specific sequences).
- Basic demographics, contact and emergency-contact fields.
- Allergies and important alerts.
- Configurable required fields.
- Duplicate-patient detection and merge workflow with review/approval.
- Archive/restore with a reason and audit trail.
- Explicit handling of protected documents and attachments.

### 4.3 Appointments

- Provider and department schedules.
- Appointment booking and rescheduling.
- Check-in, start, complete and cancel states.
- Clash detection and schedule/availability rules.
- Walk-in patients.
- Queue position/status.
- Appointment reminders (SMS/email if providers and consent are approved).
- Basic cancellation, no-show and rescheduling reporting.

### 4.4 Encounters and clinical documentation

- Outpatient visit/encounter record.
- Chief complaint, history, examination and assessment notes.
- Vital signs with configurable fields and units.
- Diagnosis entry using approved local codes if available.
- Visit plan and disposition.
- Clinical notes and signatures.
- Amendments must retain prior versions or an auditable change record.
- Patient allergy display and critical-alert visibility.
- Encounter attachment support.

### 4.5 Pharmacy and laboratory requests

For the first phase, the platform should support the handoff workflow rather than a complete departmental system:

- Pharmacy requests/prescriptions.
- Drug/allergy and duplicate-treatment warnings.
- Prescription status and dispensing status.
- Laboratory/radiology requests.
- Specimen/result status where connected or manually entered.
- Clinician review of results.
- Critical-result acknowledgement and escalation.
- Referral to an external provider or department.

Full dispensary stock, formulary management, complex procurement and end-to-end LIS/PACS integration are not assumed to be complete in this phase unless separately funded.

### 4.6 Billing and payments

- Hospital-specific services and tariffs.
- Invoice generation from approved services or encounter items.
- Multiple invoice lines and discounts/adjustments with authorization.
- Part payment, full payment, refunds/voids and outstanding balance.
- Configurable currency and payment methods.
- Receipt printing/download.
- Insurance/payer fields and claim preparation, subject to partner requirements.
- Billing audit trail and role restrictions.
- Basic financial reconciliation and outstanding-balance reporting.

### 4.7 Basic inpatient/bed workflow (rollout option)

If inpatient care is included in the launch:

- Ward/bed/department configuration.
- Admission and discharge.
- Bed assignment and transfer.
- Admission/discharge status and occupancy.
- Discharge summary.
- Current patient location.

A full inpatient clinical system, medication administration, complex nursing-care plans and bed-side electronic MAR are not assumed to be in scope.

### 4.8 Dashboards and reports

- Today's appointments and queue.
- Patient and appointment volumes.
- Encounter and completion status.
- Occupancy for enabled inpatient modules.
- Outstanding invoices and payments.
- Staff and departmental activity.
- Cross-hospital reports restricted to authorized organization roles.
- Export should respect permissions and include an export/audit record.

## 5. Cross-cutting requirements

### 5.1 Security and privacy

- HTTPS and secure cookies.
- Least-privilege role design.
- Encryption in transit and appropriate encryption at rest.
- Secret management for Supabase and integrations.
- Audit logs for sign-in, administration and sensitive clinical/billing actions.
- Backup and restore procedures.
- Session timeout and account lockout.
- Local legal/privacy review before real patient data is used.
- Consent and purpose of use workflows where required.

### 5.2 Availability and operations

- Recovery objectives agreed with the organization.
- Tested database backup and restore.
- Monitoring, uptime/error alerting and application logs.
- Deployment and rollback procedure.
- Environment separation for development, staging and production.
- Release and incident process.

### 5.3 Usability and accessibility

- Responsive desktop/tablet experience.
- Clear validation and recoverable errors.
- Loading, empty and permission-denied states.
- Keyboard and basic accessibility support.
- Printable or downloadable records required for local operations.
- Consistent search and status terminology across hospitals.

### 5.4 Integrations

Initial integrations should be limited to:

- Supabase/Postgres as the primary application data store.
- Email/SMS provider if approved.
- Payment provider if included in billing scope.
- Export/API support for future laboratory, radiology or insurance systems.

HL7/FHIR, LIS, PACS and insurance integration should be separately estimated unless existing local interfaces and partner access are confirmed.

## 6. Delivery phases

1. **Foundation hardening:** tenant boundaries, identity, roles, audit and environment/deployment setup.
2. **Patient master index:** registration, search, duplicate handling and protected patient records.
3. **Appointments:** schedules, booking, queue/check-in and operational reporting.
4. **Encounters:** visits, vitals, clinical notes and diagnosis.
5. **Billing:** tariffs, invoices, payments and reporting.
6. **Optional inpatient:** wards, beds, admission, transfer and discharge.
7. **Pilot:** configuration, training, migration, UAT and controlled hospital rollout.

## 7. Pilot and rollout approach

- Select one representative hospital and a limited set of departments.
- Define a named clinical, operational and technical owner at each hospital.
- Freeze pilot workflows and forms before configuration.
- Migrate only approved and reconciled pilot data.
- Run training and access-provisioning before go-live.
- Conduct a mock cutover and rollback rehearsal.
- Restrict initial users and clinical/billing features through a pilot role plan.
- Complete hypercare with daily issue, incident and safety reviews.
- Roll out additional hospitals only after the pilot's exit criteria are met.

## 8. Acceptance criteria

The first phase is complete only when:

- A staff user can perform an assigned end-to-end workflow within their hospital.
- A user cannot read or modify another hospital's tenant-scoped records.
- Cross-hospital organization reports are shown only to authorized roles.
- Patient search and duplicate detection are usable and auditable.
- Appointments, encounters and billing remain linked to the correct patient and hospital.
- Clinical amendments preserve audit/change history.
- Billing totals, receipts and balances reconcile to test cases.
- Emergency, deactivation and password-reset procedures are documented.
- Backups restore successfully in a tested environment.
- Critical security findings are resolved or formally accepted.
- Browser and server logs provide sufficient troubleshooting information.
- Local privacy, clinical and billing stakeholders approve the pilot.
- Training and support materials are available.

## 9. Explicit exclusions

The following are outside this first phase unless separately added to approved scope:

- Full pharmacy stock and controlled-drug management.
- Full laboratory information system.
- Full radiology/PACS workflow.
- Complex insurance/claims clearinghouse integration.
- National eHealth interoperability.
- Patient portal and mobile application.
- Telemedicine.
- Full HR, payroll and staff rostering.
- Equipment maintenance and biomedical asset management.
- Advanced analytics, AI decision support and predictive systems.

## 10. Open decisions required before build start

- Which hospitals and departments are in the first pilot?
- Outpatient only or outpatient plus inpatient?
- Is the organization the same legal data controller for all hospitals?
- Which local privacy, clinical-record and health-data rules apply?
- What patient, encounter and billing identifiers and numbering formats are required?
- Is there a central patient master index or may duplicate patients exist across hospitals?
- Which currencies, languages, taxes and payment methods are required?
- Which roles and cross-hospital permissions are needed?
- Which clinical coding standards or local terminologies are mandatory?
- Are SMS/email reminders required and is patient consent controlled?
- Which pharmacy/lab/radiology systems already exist and have interfaces?
- Which backup, recovery and uptime targets are contractual or regulatory?
- What constitutes patient data for reporting and export?
- Which hospital(s) and departments will be in the pilot and when?

## 11. Success measures

- % of patient visits completing registration-to-discharge/billing flow.
- Median appointment check-in and waiting time.
- Number of duplicate or mismatched patient records.
- Billing and payment reconciliation variance.
- System uptime and recovery from failures.
- Unauthorized cross-hospital access attempts: target zero.
- Critical and high security findings: zero unresolved at go-live.
- User completion and task-time results in pilot training.
- Support tickets, incidents and unresolved clinical-safety issues.

## 12. Immediate next step

Approve this scope, resolve the open decisions, confirm pilot hospitals/departments and produce:

1. Detailed user stories and acceptance criteria.
2. Role/permission matrix.
3. Data-ownership and hospital-isolation threat model.
4. Screen and workflow prototypes.
5. Database and migration plan.
6. Pilot test and cutover plan.

Implementation should not begin for real clinical or billing workflows until privacy, clinical-safety, operational ownership and regulatory requirements have been reviewed.
