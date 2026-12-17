# StudentDesk — A Secure Unified Student Services Portal

[![Live Demo](https://img.shields.io/badge/Live-studentdesk--ashy.vercel.app-0F172A?style=for-the-badge&logo=vercel)](https://studentdesk-ashy.vercel.app)
[![GitHub Repo](https://img.shields.io/badge/GitHub-JustFaizan%2Fstudentdesk-181717?style=for-the-badge&logo=github)](https://github.com/JustFaizan/studentdesk)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge)](./LICENSE)
[![Stack](https://img.shields.io/badge/Stack-React%2019%20%7C%20TanStack%20Start%20%7C%20Supabase-10B981?style=for-the-badge)]()

**StudentDesk** is a full-stack, role-based academic administration portal built for the **Department of Computer Science & Engineering (Data Science), IPS Academy, Institute of Engineering & Science, Indore** (affiliated with RGPV, Bhopal).

It replaces sequential, paper-based campus loops—10-department No-Dues clearances, certificate queues, and unverified record edits—with parallel digital workflows, client-side WebAssembly OCR, and database-enforced Row Level Security (RLS).

---

## Table of Contents
- [Key Features](#key-features)
- [System Architecture](#system-architecture)
- [Mathematical Clearance Latency Model](#mathematical-clearance-latency-model)
- [Four-Tier Security Model](#four-tier-security-model)
- [Database Schema Overview](#database-schema-overview)
- [Tech Stack](#tech-stack)
- [Local Setup & Environment Variables](#local-setup--environment-variables)
- [Team & License](#team--license)

---

## Key Features

- **Parallel 10-Point No-Dues Clearance:** Instantiates all 10 departmental checkpoints simultaneously for mapped faculty reviewers (`FAC001`–`FAC010`), concluding with a 6-digit OTP marksheet handover at the Student Section counter.
- **Defense-in-Depth Credential Security:**
  - Computer-code login mapped internally to synthetic identifiers (`enrollment_code@studentdesk.local`).
  - Compulsory first-login password replacement enforced by server middleware (`HTTP 403` route guard).
  - Cryptographically secure 6-digit email OTPs stored exclusively as **HMAC-SHA-256** hashes (`purpose:userId:refId:code`) with transaction advisory locks (`pg_advisory_xact_lock`) and sliding-window rate limiting.
- **Privacy-Preserving Client-Side OCR:** Profile corrections require supporting documents (marksheet, electricity bill, domicile, ID card). **Tesseract.js (WebAssembly)** scans documents inside a browser Web Worker (`0.8` token-match threshold) so raw personal documents never touch external OCR APIs, while routing all requests to faculty approval.
- **Certificate Management & Batch PDF Bundling:** Students request institutional certificates with custom templates. Admins filter student records to compile merged A4 PDF bundles (`pdf-lib`) stamped with a public QR verification cover (`/verify/<bundleId>`).

---

## System Architecture

```mermaid
flowchart TD
    Browser["Client Browser<br/>React 19 + Tailwind 4 + shadcn/ui<br/>Tesseract.js WASM OCR Worker"]
    DNS["Cloudflare Anycast DNS<br/>DKIM / SPF / MX Authenticated"]
    Vercel["Vercel Serverless Platform<br/>TanStack Start + Nitro SSR<br/>Zod Validation • JWT & RBAC Guard • Rate Limiter"]
    Auth["Supabase Auth (GoTrue)<br/>JWT Session Management"]
    DB["PostgreSQL 16 + RLS<br/>11 Tables • Column Grants • OTP RPCs"]
    Storage["Supabase Private Storage<br/>S3 Bucket + Short-Lived Signed URLs"]
    Mail["Resend REST API<br/>6-Digit OTP Delivery"]

    Browser -->|DNS Lookup| DNS
    DNS -->|HTTPS| Vercel
    Vercel --> Auth
    Vercel --> DB
    Vercel --> Storage
    Vercel -->|HTTP REST| Mail
```

---

## Mathematical Clearance Latency Model

Sequential paper clearance accumulates latency linearly across $n = 10$ desks:

$$\mathcal{L}_{\text{paper}} = n(T + W + S)(1 + p)$$

In **StudentDesk**, all 10 checkpoints open simultaneously, reducing total turnaround to the expected maximum of $n$ independent exponential coordinator response times with mean $m$:

$$\mathcal{L}_{\text{digital}} = \mathbb{E}[\max(R_1, \dots, R_n)] = m \cdot H(n), \quad H(10) = \sum_{k=1}^{10} \frac{1}{k} \approx 2.929$$

| Scenario | Travel $T$ (min) | Wait $W$ (min) | Sign $S$ (min) | Fail Prob $p$ | Sequential Paper $\mathcal{L}_{\text{paper}}$ | Mean Coord. $m$ (min) | Parallel Digital $\mathcal{L}_{\text{digital}}$ |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Optimistic** | 8 | 40 | 3 | 0.00 | **8.5 h** (1.4 days) | 20 | **0.98 h** |
| **Typical** | 12 | 95 | 4 | 0.25 | **23.1 h** (3.9 days) | 40 | **1.95 h** |
| **Pessimistic** | 15 | 180 | 5 | 0.40 | **46.7 h** (7.8 days) | 60 | **2.93 h** |

---

## Four-Tier Security Model

1. **Browser Layer:** Automatic redirect to `/change-password` on initial sign-in; client-side OCR treated strictly as advisory (`PROFILE_REQUIRE_REVIEW_ALL = true`).
2. **Server Functions:** Runtime input validation via **Zod**, JWT verification, and `HTTP 403` enforcement until default credentials are replaced.
3. **PostgreSQL 16 Layer:** Row Level Security (RLS) across all 11 tables, column-level `SELECT` grants hiding `dob` and contact fields from client roles, and department-scoped policies (`can_clear_department()`).
4. **Operational Layer:** Magic-byte MIME signature validation (`%PDF`, PNG, JPEG), `4 MB` upload cap, and database-backed sliding-window rate limiting (`rate_limit_events`).

---

## Database Schema Overview

| Table | Purpose & Key Constraints |
| :--- | :--- |
| `profiles` | Hub user table (FK `auth.users`), unique `computer_code` & `enrollment_code`, role, semester, and `must_change_password` flag. |
| `student_profile_details` | 1:1 extended student records (parents, address, Class X/XII marks, blood group); client-read via RLS, service-role writes. |
| `otp_challenges` | Stores HMAC-SHA-256 OTP hashes, attempt counters (max 5), expiry timestamps, and single-use consumption state (`service_role` only). |
| `rate_limit_events` | Sliding-window log of hashed IP and computer-code buckets (`service_role` only). |
| `certificate_requests` | Tracks student certificate applications across 13 schema-supported types and custom template paths. |
| `profile_change_requests` | Queues proof-backed profile edits alongside client OCR text, match flags, and faculty reviewer decisions. |
| `no_dues_departments` | Master list of the 10 clearance departments with gating and conditional flags. |
| `staff_departments` | 1:1 mapping of faculty accounts (`FAC001`–`FAC010`) to their respective No-Dues checkpoints. |
| `no_dues_requests` | Parent clearance request per student with a partial unique index enforcing at most one open request at a time. |
| `no_dues_checkpoints` | 10 child rows per request; `CHECK` constraint enforces `due_amount` presence iff status is `due_pending`. |
| `print_bundles` | Stores merged batch PDF URLs, filter metadata (`jsonb`), and public QR verification IDs. |

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Tailwind CSS 4, shadcn/ui, TanStack Router |
| **Backend & Runtime** | TanStack Start (Server Functions), Vite 8, Nitro, Vercel Serverless |
| **Database & Storage** | Supabase PostgreSQL 16 (RLS, Advisory Locks), GoTrue Auth (JWT), S3 Storage |
| **Security & Libraries** | Zod, HMAC-SHA-256, Tesseract.js (WASM), `pdf-lib`, `qrcode`, Resend API, Cloudflare DNS |

---

## Local Setup & Environment Variables

1. **Clone the repository and install dependencies:**
   ```bash
   git clone https://github.com/JustFaizan/studentdesk-public.git
   cd studentdesk-public
   npm install
   ```

2. **Configure environment variables:**
   Create a `.env` file in the root directory (ensure `.env` is listed in `.gitignore`):
   ```env
   VITE_SUPABASE_URL=your_supabase_project_url
   VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
   SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
   RESEND_API_KEY=your_resend_api_key
   OTP_HASH_SECRET=your_random_32_byte_hex_secret
   PUBLIC_APP_URL=https://studentdesk-ashy.vercel.app
   ```

3. **Run development server:**
   ```bash
   npm run dev
   ```

---

## Demo data

This public repository contains **only fictional data**. Nothing here comes from a real institution, and the
migrations seed 12 invented students, 10 faculty coordinators and 2 admins so you can try every workflow.

| Role | Computer code | Password (DOB, DD-MM-YYYY) |
| :--- | :--- | :--- |
| Admin | `ADMIN001` | `01-01-1990` |
| Admin | `ADMIN002` | `01-01-1990` |
| Faculty (No-Dues coordinators) | `FAC001` … `FAC010` | `01-01-1980` |
| Student | `90001` … `90012` | `01-01-2005` … `12-01-2005` (student *n* → day *n*) |

- Run `supabase/migrations/*.sql` (or the two root `.sql` files) in **your own** Supabase project.
- First login forces a password change; set `OTP_DEV_ECHO=true` to see the e-mail code on screen when no mail provider is configured.
- Do **not** load this seed into a production project - the default passwords are public.
- `supabase/config.toml` and `.env.example` contain placeholders; create your own project and keys.

---

## Team & License

- **Faizan Ahmed Khan**
- **Aditya Vashistha**
- **Hanisha Agrawal**

Licensed under the [MIT License](./LICENSE).