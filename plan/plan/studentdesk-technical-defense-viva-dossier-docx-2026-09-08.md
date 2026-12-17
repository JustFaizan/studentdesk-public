# StudentDesk — Technical Defense & Viva Dossier (.docx)

A single, submission-ready Word document (~40 pages) that documents and defends the StudentDesk platform exactly as it is actually built, covering all 8 sections you specified.

## What you get

One downloadable file: `StudentDesk_Technical_Defense_Dossier.docx`

- Proper Word heading levels (H1/H2/H3) so the auto Table of Contents works
- A cover page with project title, department (CSE — Data Science, IPS Academy, RGPV) and date
- Page breaks between all 8 major sections
- Real Word tables (component matrix, stack comparisons, RBAC matrix, endpoint specs, licence audit)
- Shaded callout blocks for "Golden Rules", rapid-fire defense lines, and verbatim code/schema snippets
- Monospaced blocks for the ASCII system topology diagram

## Grounding: real implementation, not the synopsis draft

Before writing, I re-read the actual code and database so every claim is verifiable if an examiner opens the project: the sign-in flow and college-code login, document locker upload/download with signed links, the scholarship review pipeline, certificate PDF generation, the batch dossier + QR verification page, the AI FAQ support with ticket escalation, the calendar, and the live database tables, access rules and storage bucket.

Where your synopsis named a different tool (Express, PDFKit, MongoDB), the dossier answers the comparison question honestly: it states what is used, why, and how it beats the two named alternatives.

## Section coverage

1. **Architecture & topology** — component responsibility matrix across view layer, request/routing layer, business services, document engine, QR/verification subsystem, and data layer; ASCII end-to-end flow diagram including the Collectorate as external verifier.
2. **Stack justification** — each layer with exact library and version pulled from the project's real dependency list, runtime mechanism, and a defense against two competitors, including relational + row-level security vs document stores for scholarship metadata, and why PDF assembly happens on the server rather than in the browser for 100+ page batches.
3. **Execution workflows** — step-by-step logic, state transitions, request verbs, payloads and data mutations for onboarding/first-login password change, locker upload with content-hash naming and reference reuse, the three-stage scholarship pipeline with state locking, the batch dossier merge, QR verification, and AI triage with confidence fallback to a ticket.
4. **Security & threat model** — session/token lifecycle and signature algorithms, full RBAC permission matrix for Student / Faculty Coordinator / Admin, injection, XSS and CSRF handling, file-upload hardening (MIME + magic bytes, size bounds, path sanitisation, no-execute storage), and DPDP Act alignment for identity, parent contact and income/caste records.
5. **Deployment & DevOps** — hosting topology, managed database, object storage with expiring signed URLs, version control and automated checks, and concurrency/pooling behaviour during scholarship-deadline spikes.
6. **IP & licensing** — Section 3(k) analysis of the Indian Patent Act with the argument for the tamper-evident physical-to-digital dossier workflow as a technical effect; licence audit table (MIT / Apache 2.0 / BSD / GPL) with permissive vs reciprocal risk notes.
7. **Government integration** — DigiLocker production reality (institutional MOU, API Setu onboarding, NeGD approval), a sandbox OAuth2 mock blueprint, and why MPTAAS/NSP require softcopy ingestion.
8. **Viva master question bank** — 15 high-stakes questions with tight model answers across batch-export concurrency, transaction failure during multi-document upload, zero-trust QR verification by an unaffiliated official, normalisation vs embedding, cold starts and memory behaviour, and first-login race conditions.

Where a section describes an industry-standard practice the project does not yet implement (for example refresh-token rotation or magic-byte inspection), it is clearly labelled as a hardening recommendation rather than claimed as shipped — examiners reward that distinction and punish the opposite.

## Quality check before delivery

Every page of the finished document is converted to an image and inspected for clipped text, broken tables, overflowing diagrams and blank pages; the generator is fixed and re-run until all pages are clean. I'll report what I checked.

## Technical notes

- Generated with the `docx` JavaScript library, US Letter, 1" margins, Arial base font, explicit `columnWidths` on all tables.
- Facts sourced from the project's server functions, route files, dependency manifest, and live database schema/policies.
- Output written to the documents area and attached in chat; no application source files change.
