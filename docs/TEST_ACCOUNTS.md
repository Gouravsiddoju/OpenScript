# OpenScript Dev Staging Test Accounts

Reference directory of non-production QA/testing accounts on the **dev** environment (`https://dev-openscript.ssnpictures.in`, backed by Neon project `openscript-dev` / `patient-voice-66045204`).

> **Security Note:** Never commit production credentials, personal passwords, or API tokens to this file. These accounts exist strictly for **dev staging QA** and isolated permission testing (owner vs. co-writer vs. non-member `403` verification).

---

## 1. Ready-to-Use Dev QA Accounts

These dedicated test accounts were verified in the `openscript-dev` `users` table:

| Email | Display Name | User ID | Password | Notes |
| --- | --- | --- | --- | --- |
| `diag_1796218233@openscript.test` | `DiagUser` | `4bc1ff4f-205c-489e-80fe-5b636ec3f526` | `DiagPassword123!` | Has sample project `Diag Project` (`eaef0210-d451-4fbf-9eb2-8025bd0ba1ee`) |
| `diag2_1796218248@openscript.test` | `DiagUser` | `7b8db82f-ad62-49b9-bf3e-086e12c0eb65` | `DiagPassword123!` | Has sample project `Diag Project` (`b5481bed-c4fa-43b8-954f-df4c509a1b2b`) |
| `diag3_1796218296@openscript.test` | `DiagUser` | `9d7415b0-ea22-4307-9a4e-516073e27d4f` | `DiagPassword123!` | Clean account with zero projects (good for empty dashboard / non-member `403` tests) |
| `diag4_1796218329@openscript.test` | `DiagUser` | `2a13882a-f552-4a89-a274-a2ddf4d02d42` | `DiagPassword123!` | Has sample project `Diag Full` (`de95fc61-a2e1-4a7f-bb93-0a374ce371df`) |
| `diag5_1796218374@openscript.test` | `DiagUser` | `a9ac725f-1afe-46c1-af77-38788a2add46` | `DiagPassword123!` | Has sample project `Empty Test` (`3a1de81a-a184-4cac-9a3a-20e5b3887ed2`) |

---

## 2. Existing Manual QA Accounts (Passwords Not Stored Here)

The following manual QA accounts also exist in `openscript-dev` (`users` table):

| Email | Display Name | User ID | Notes |
| --- | --- | --- | --- |
| `test@ssnpictures.in` | `SSN Tester` | `729968b8-4030-45e8-b819-8913bbfc3816` | Created `2026-11-01`; legacy test account |
| `test123@yopmail.com` | `test user` | `e3fd3504-c9d3-47b3-bacf-70a3254a0151` | Created `2026-12-02`; manual browser QA account |
| `studio@ssnpictures.in` | `Gourav Siddoju` | `00000000-0000-0000-0000-000000000000` | Studio / sandbox system UUID |

---

## 3. Useful QA Test Commands (`dev`)

### Log in via API (`POST /api/v1/auth/login`)
```bash
curl -s -X POST https://dev-openscript.ssnpictures.in/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"diag3_1796218296@openscript.test","password":"DiagPassword123!"}'
```

### Register a fresh throwaway account (`POST /api/v1/auth/register`)
```bash
curl -s -X POST https://dev-openscript.ssnpictures.in/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"qa_$(date +%s)@openscript.test\",\"password\":\"QaPassword123!\",\"displayName\":\"QA Writer\"}"
```

### Verify Collaboration / RBAC Isolation
1. Log in as `diag_1796218233@openscript.test` (`DiagPassword123!`) and create or open a screenplay.
2. In an incognito window, log in as `diag3_1796218296@openscript.test` (`DiagPassword123!`).
3. Verify direct access without invite returns `403`, then generate a share/invite link from account 1 and verify account 2 joins cleanly with the assigned role.
