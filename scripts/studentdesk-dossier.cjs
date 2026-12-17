const fs = require('fs');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  Header, Footer, AlignmentType, HeadingLevel, WidthType, ShadingType,
  BorderStyle, PageNumber, PageBreak, VerticalAlign
} = require('docx');

const OUT = '/tmp/StudentDesk_Technical_Defense_Dossier.docx';
const WIDTH = 9360;
const COLORS = { navy: '1F3361', blue: '3F83B5', ink: '172033', muted: '536171', pale: 'EAF3F9', pale2: 'F5F8FA', border: 'C9D5DF', green: '2E6B4F', red: '8B3040', white: 'FFFFFF' };
const FONT = 'Arial';
const MONO = 'Courier New';
const border = { top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border }, bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border }, left: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border }, right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border } };
const margins = { top: 90, bottom: 90, left: 120, right: 120 };
const blocks = [];
const tx = (text, opts = {}) => new TextRun({ text, font: opts.font || FONT, size: opts.size || 21, color: opts.color || COLORS.ink, bold: opts.bold, italics: opts.italics });
const para = (content = '', opts = {}) => new Paragraph({ children: Array.isArray(content) ? content : [tx(content, opts)], alignment: opts.alignment, spacing: opts.spacing || { after: 120, line: 276 }, indent: opts.indent, pageBreakBefore: opts.pageBreakBefore, keepNext: opts.keepNext });
const h1 = (text, first = false) => new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: first, children: [tx(text, { size: 34, bold: true, color: COLORS.navy })], spacing: { before: 140, after: 180, line: 300 }, keepNext: true });
const h2 = text => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [tx(text, { size: 27, bold: true, color: COLORS.navy })], spacing: { before: 130, after: 110, line: 290 }, keepNext: true });
const h3 = text => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [tx(text, { size: 23, bold: true, color: COLORS.blue })], spacing: { before: 110, after: 80, line: 270 }, keepNext: true });
const pb = () => para([new PageBreak()], { spacing: { after: 0 } });
const bullet = text => new Paragraph({ children: [tx(text)], numbering: { reference: 'bullets', level: 0 }, spacing: { after: 65, line: 250 } });
const number = text => new Paragraph({ children: [tx(text)], numbering: { reference: 'numbers', level: 0 }, spacing: { after: 65, line: 250 } });
const code = text => new Paragraph({ children: [tx(text, { font: MONO, size: 16 })], shading: { fill: COLORS.pale2, type: ShadingType.CLEAR }, border: { top: { style: BorderStyle.SINGLE, size: 5, color: COLORS.border }, bottom: { style: BorderStyle.SINGLE, size: 5, color: COLORS.border }, left: { style: BorderStyle.SINGLE, size: 14, color: COLORS.blue }, right: { style: BorderStyle.SINGLE, size: 5, color: COLORS.border } }, indent: { left: 120, right: 120 }, spacing: { before: 70, after: 130, line: 230 } });
const cell = (value, width, opts = {}) => new TableCell({ width: { size: width, type: WidthType.DXA }, borders: border, margins, verticalAlign: VerticalAlign.TOP, shading: opts.fill ? { fill: opts.fill, type: ShadingType.CLEAR } : undefined, children: [new Paragraph({ children: Array.isArray(value) ? value : [tx(value, { size: opts.size || 17, bold: opts.bold, color: opts.color || COLORS.ink })], spacing: { after: 0, line: 225 } })] });
function tbl(headers, rows, widths) { const ws = widths || headers.map(() => Math.floor(WIDTH / headers.length)); const head = new TableRow({ children: headers.map((x, i) => cell(x, ws[i], { fill: COLORS.navy, color: COLORS.white, bold: true })) }); const body = rows.map((row, r) => new TableRow({ children: row.map((x, i) => cell(x, ws[i], { fill: r % 2 ? COLORS.white : COLORS.pale2 })) })); return new Table({ width: { size: WIDTH, type: WidthType.DXA }, columnWidths: ws, rows: [head, ...body] }); }
function callout(title, text, color = COLORS.blue) { return new Table({ width: { size: WIDTH, type: WidthType.DXA }, columnWidths: [WIDTH], rows: [new TableRow({ children: [new TableCell({ width: { size: WIDTH, type: WidthType.DXA }, borders: border, margins: { top: 180, bottom: 180, left: 180, right: 180 }, shading: { fill: COLORS.pale, type: ShadingType.CLEAR }, children: [para([tx(title + '\n', { bold: true, color }), tx(text, { italics: true })], { spacing: { after: 0, line: 270 } })] })] })] }); }
function labeled(label, text) { return para([tx(label, { bold: true, color: COLORS.navy }), tx(text)]); }
function push(...xs) { blocks.push(...xs); }

// Cover
push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 1000, after: 280 }, children: [tx('STUDENTDESK', { size: 52, bold: true, color: COLORS.navy })] }));
push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 90 }, children: [tx('Technical Defense & Viva Dossier', { size: 34, bold: true, color: COLORS.blue })] }));
push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 320 }, children: [tx('Implementation-grounded documentation for a unified student and college administration portal', { size: 21, color: COLORS.muted, italics: true })] }));
push(tbl(['Academic affiliation', 'Prepared'], [['Department of CSE (Data Science)\nIPS Academy, Indore · RGPV', '28 September 2026\nSubmission-ready technical record']], [4700, 4660]));
push(para('', { spacing: { after: 300 } }));
push(callout('How to defend this document', 'Every shipped claim is tied to a route, server function, migration or dependency. Requested synopsis-era features that are not present are labeled as hardening recommendations rather than misrepresented as working behavior.', COLORS.green));
push(pb());

// Control
push(h1('Document Control & Reading Guide'));
push(labeled('Purpose. ', 'This dossier describes and defends StudentDesk as actually implemented in the repository and managed backend. It is written for a technical examiner who may trace a statement to code, schema, policy or dependency.'));
push(labeled('System boundary. ', 'The reviewed system covers college-code sign-in, role-aware navigation, scholarship submission and review, private documents, certificate PDFs, batch dossier PDFs with QR verification, AI FAQ support with ticket escalation, and the academic calendar.'));
push(labeled('Truth standard. ', 'The original synopsis names Express, bcrypt, MongoDB, PDFKit, OTP and other possible technologies. This dossier explains the actual implementation first and treats absent items as comparison points or production hardening.'));
push(h2('Contents'));
push(tbl(['Section', 'Subject', 'Questions it answers'], [
  ['1', 'Architecture & topology', 'Where does each responsibility live?'],
  ['2', 'Stack justification', 'Why these tools over alternatives?'],
  ['3', 'Execution workflows', 'What exactly happens for each user journey?'],
  ['4', 'Security & threat model', 'What is protected, by whom, and what remains?'],
  ['5', 'Cloud & DevOps', 'How is it hosted, observed and scaled?'],
  ['6', 'IP & licensing', 'What can be claimed and what must be licensed?'],
  ['7', 'Government ecosystem', 'What is realistic for DigiLocker/NSP/MPTAAS?'],
  ['8', 'Viva question bank', 'How to answer high-risk examiner questions?'],
], [1000, 2800, 5560]));
push(callout('Golden rule', 'A prototype earns credibility by distinguishing current behavior from planned hardening. Never call an aspirational security control “implemented” until the code, migration and test prove it.', COLORS.green));
push(pb());

// Executive
push(h1('Executive Technical Summary'));
push(h2('One-minute defense'));
push(para('StudentDesk is a role-aware academic administration portal built with React 19 and TanStack Start. Browser routes render forms and tables; typed server functions validate inputs, authenticate the caller, enforce role checks, and access managed PostgreSQL and private object storage. pdf-lib creates certificates and merged print dossiers server-side. qrcode creates the QR locator on the bundle cover. A public verification route returns a deliberately narrow bundle summary.'));
push(h2('Current capability map'));
push(tbl(['Pillar', 'Shipped behavior', 'Boundary to disclose'], [
  ['Authentication', 'Five-digit college_code lookup; synthetic email mapping; managed session; first-login password flag.', 'OTP/SMTP and bcrypt are not application code.'],
  ['Document locker', '10 MB check, filename sanitization, private upload, metadata row, one-hour signed download.', 'No magic-byte scan, malware scan or content-hash deduplication.'],
  ['Scholarship pipeline', 'Student submission; faculty coordinator review; admin final review; stage remarks.', 'Database CHECK and application statuses must be reconciled; transition locking is not atomic.'],
  ['Certificates', 'Bonafide/rank/recommendation request and admin-generated PDF.', 'No signature certificate or official authority integration.'],
  ['Batch verification', 'Filtered PDF merge, QR cover, persisted bundle items, public verification.', 'QR is a URL locator, not a cryptographic signature.'],
  ['AI support', 'FAQ context to Gemini gateway, escalation marker, ticket creation.', 'No calibrated confidence model or automated staff alert.'],
], [1750, 4500, 3110]));
push(h2('Five design principles'));
['The browser is a presentation client, not an authorization authority.', 'Roles remain separate from profiles in user_roles and are checked server-side.', 'Relational identity and workflow data remain relational; variable payloads use JSONB.', 'Objects live in private storage; rows carry ownership and retrieval metadata.', 'Every production gap is recorded as a testable remediation, not hidden in prose.'].forEach(b => push(bullet(b)));
push(pb());

// Section 1
push(h1('1. Architecture, Component Mapping & System Topology', true));
push(h2('1.1 Responsibility matrix'));
push(tbl(['Layer', 'Concrete responsibility', 'Evidence in project'], [
  ['View layer', 'React route components render role-aware cards, forms, tabs, alerts, loading and error states.', 'src/routes and src/components'],
  ['Routing layer', 'TanStack Router maps public/authenticated paths, loader data and auth gates.', 'src/routes, router.tsx'],
  ['Server boundary', 'createServerFn handlers parse Zod input, access request context and return serializable results.', 'src/lib/*.functions.ts'],
  ['Auth middleware', 'Validates bearer header and access claims; supplies supabase, userId and claims to handlers.', 'auth-middleware.ts'],
  ['Document engine', 'Uploads, lists, signs and deletes objects; generates certificate PDFs and merged bundles.', 'documents, certificates, printing functions'],
  ['QR/verifier', 'Creates QR URL, prints cover page and serves public bundle metadata by UUID.', 'printing.functions.ts, verify.$bundleId.tsx'],
  ['Workflow services', 'Scholarship stage actions, AI support escalation, calendar events and ticket resolution.', 'scholarships, support, calendar functions'],
  ['Persistence', 'Profiles, role rows, documents, scholarship/certificate/ticket/calendar/FAQ/bundle tables and RLS.', 'supabase migrations and generated types'],
], [1700, 5140, 2520]));
push(pb());
push(h2('1.2 End-to-end topology'));
push(code(`                                  +---------------------------+
                                  | External verifier /        |
                                  | Collectorate official      |
                                  +-------------+-------------+
                                                | scan QR
                                                v
+----------------+  HTTPS  +-------------------+------------------+  HTTPS  +----------------+
| React browser  +-------->| TanStack Start request boundary       +-------->| AI gateway     |
| routes + Query |         | server functions · auth · Zod · roles |         | Gemini model   |
+-------+--------+         +-----------+-----------------------------+         +----------------+
        |                              |                    |
        | signed URL                   | RLS queries         | privileged storage after role check
        v                              v                    v
+-------+--------+         +------------+-------------------+         +----------------+
| Private object |         | Managed PostgreSQL                  |         | documents       |
| storage        |<--------+ profiles · user_roles · workflows  |         | bucket          |
| PDFs and proofs|         | bundles · tickets · calendar       |         | bundles/*.pdf   |
+----------------+         +------------------------------------+         +----------------+`));
push(labeled('Boundary statement. ', 'Authenticated functions use the caller session for ordinary data operations. Service-role storage work is dynamically imported inside handlers after authorization. The browser never receives the service key and never decides that a caller is an administrator.'));
push(h2('1.3 Request lifecycle'));
['A route renders and ensures current profile data when configured.', 'The client invokes a typed server function and middleware attaches the access token.', 'The server validates header shape and token claims.', 'Zod validates payloads; role/profile checks happen before privileged operations.', 'Database RLS scopes rows; storage operations use private bucket paths.', 'The result returns to the browser; Query invalidates or refreshes affected views.'].forEach(x => push(number(x)));
push(callout('Rapid-fire defense', 'The UI hides unavailable actions for usability. Security comes from the server function, auth middleware and row-level policies acting together.', COLORS.green));
push(pb());
push(h2('1.4 Data relationships'));
push(tbl(['Entity', 'Important fields', 'Invariant / relationship'], [
  ['profiles', 'id, college_code, enrollment_code, role, branch, year, dob', 'One profile per auth identity; college_code is unique after migration.'],
  ['user_roles', 'user_id, role', 'Separate security table; unique user/role pair; has_role security-definer function.'],
  ['documents', 'id, student_id, type, file_path', 'Metadata points to private object; student_id references profiles after correction.'],
  ['scholarship_applications', 'status, nsp_details, document_ids, remarks', 'JSONB for variable NSP details; array references existing documents.'],
  ['certificate_requests', 'type, status, payload, generated_pdf_url', 'Request becomes completed after generated PDF path is stored.'],
  ['print_bundles/items', 'filters, pdf_url, bundle_id, document_id', 'Header plus item rows; public verifier uses a narrow read path.'],
  ['support_tickets', 'query, status, answer, resolved_at', 'Student opens; faculty/admin list and resolve.'],
], [2200, 3000, 4160]));
push(pb());

// Section 2
push(h1('2. Stack Justification & Alternative Analysis', true));
push(h2('2.1 Exact stack inventory'));
push(tbl(['Layer', 'Actual dependency / version', 'Mechanism and rationale'], [
  ['UI', 'React ^19.2.0', 'Composable components, hooks and established accessibility ecosystem.'],
  ['Full stack', '@tanstack/react-start 1.168.32; router 1.170.18', 'Typed file routes and app-internal server functions without second API deployment.'],
  ['Async data', '@tanstack/react-query ^5.101.1', 'Suspense queries, caching and mutation invalidation.'],
  ['Validation', 'zod ^3.24.2', 'Runtime validation at server trust boundaries.'],
  ['Database/client', '@supabase/supabase-js ^2.112.3', 'Managed auth, database HTTP access, storage and RLS.'],
  ['Documents', 'pdf-lib ^1.17.1; qrcode ^1.5.4', 'Worker-safe PDF generation/merging and QR encoding.'],
  ['UI utilities', 'Tailwind ^4.2.1; Radix; lucide-react ^0.575.0', 'Token-based styling, accessible primitives and familiar icons.'],
], [1800, 3000, 4560]));
push(h2('2.2 React versus Vanilla JavaScript versus Angular'));
push(tbl(['Choice', 'Strength', 'Decision for StudentDesk'], [
  ['React', 'Component reuse, async hooks and mature form/UI ecosystem.', 'Selected because the supported TanStack Start template is React-based and the product has repeated role-aware views.'],
  ['Vanilla JS', 'Smallest conceptual runtime and no framework dependency.', 'Rejected for this scope: route lifecycle, repeated form state and accessible patterns become hand-maintained.'],
  ['Angular', 'Opinionated enterprise framework, DI and batteries included.', 'Viable for a larger Java team, but heavier than required and not aligned with the selected stack.'],
], [1900, 3000, 4460]));
push(h2('2.3 TanStack server functions versus Express, FastAPI and Spring'));
push(tbl(['Candidate', 'What it optimizes', 'Defense'], [
  ['TanStack Start', 'Typed RPC close to routes; shared React/SSR context.', 'Selected: app-internal calls stay colocated and the deployment has one application boundary.'],
  ['Node + Express', 'Conventional REST and middleware ecosystem.', 'Good alternative when many external clients need a public API; adds a separately deployed service here.'],
  ['FastAPI', 'Python async services and data-science integration.', 'Good for ML-heavy services; current portal/PDF path is JavaScript and does not need a second runtime.'],
  ['Spring Boot', 'Enterprise Java integration and large operations teams.', 'Appropriate for institutional platforms with JVM standards; operationally heavier for this build.'],
], [1900, 3000, 4460]));
push(pb());
push(h2('2.4 PostgreSQL + RLS versus MongoDB'));
push(tbl(['Criterion', 'Relational design', 'Document-store trade-off'], [
  ['Identity and ownership', 'Foreign keys and joins express profile/document/bundle ownership.', 'References need application discipline or separate consistency patterns.'],
  ['Workflow state', 'CHECK constraints, indexed status and transactions are natural.', 'Flexible statuses need validators and stricter application conventions.'],
  ['NSP variation', 'JSONB keeps scheme-specific fields without losing relational core.', 'Embedding is natural, but cross-student reports and shared references need more design.'],
  ['Authorization', 'RLS scopes rows under caller session; policies are database-enforced.', 'Usually application authorization or database-specific rule design.'],
  ['Consistency', 'ACID transactions and foreign keys fit multi-entity metadata.', 'Single-document atomicity is strong; multi-document workflow needs explicit transaction sessions.'],
], [1900, 3600, 3860]));
push(callout('Golden rule', 'Use JSONB for controlled variability, not as a reason to discard relational design. Stable identity, ownership, workflow and reporting dimensions remain relational.', COLORS.green));
push(pb());
push(h2('2.5 Server PDF processing versus client jsPDF'));
push(para('The implementation uses pdf-lib in server functions. A certificate creates a page; a batch creates a cover page, loads readable PDF sources from private storage, copies pages, saves merged bytes and uploads the result. The browser receives a signed link.'));
push(tbl(['Approach', 'Advantages', 'Trade-offs'], [
  ['Server pdf-lib', 'Policy stays server-side; browser avoids holding all sources and output.', 'Memory grows with bundle; current handler is synchronous and needs size/page caps.'],
  ['Client jsPDF', 'Immediate local feedback and no server PDF work.', 'Browser memory, privacy exposure, tab stability and 100+ page failures become user problems.'],
  ['PDFKit / ReportLab', 'Mature layout ecosystems.', 'Adds different runtime or native assumptions not present in current edge-friendly design.'],
], [2200, 3300, 3860]));
push(labeled('100-page answer. ', 'Server-side compilation is safer for large institutional bundles, but it does not remove resource limits. Production evolution should add asynchronous jobs, bounded bytes/pages, progress and cleanup.'));
push(h2('2.6 Authentication and crypto comparison'));
push(tbl(['Synopsis term', 'Actual implementation', 'Correct defense'], [
  ['bcrypt / OTP', 'Not in application code; managed auth verifies password.', 'Do not claim bcrypt or OTP. If self-managed onboarding is added, use a vetted password/OTP service with replay and expiry controls.'],
  ['PyJWT / jsonwebtoken', 'No direct library; managed auth client validates session claims.', 'Provider chooses signing algorithm; application consumes verified claims.'],
  ['SHA-256 deduplication', 'No content hash; random UUID path prefix.', 'Add only with clear replacement/privacy semantics and a scoped uniqueness rule.'],
  ['QR signature', 'qrcode encodes /verify/{bundleId}.', 'Current QR is a locator; sign payloads for zero-trust authenticity.'],
], [2200, 3150, 4010]));
push(pb());

// Section 3
push(h1('3. Detailed Execution Workflows', true));
push(h2('3.1 College-code sign-in and first-login flow'));
['User submits five-digit college code and password on /auth.', 'Zod trims/validates input; server looks up profiles by college_code.', 'The profile enrollment_code maps to a synthetic local email address.', 'Managed auth signs in with password; tokens and expiry are returned.', 'Browser calls setSession; must_change_password routes to /change-password or /dashboard.', 'Protected follow-up calls attach the access token via function middleware.'].forEach(x => push(number(x)));
push(code(`SignInInput = { collegeCode: string.trim().min(1), password: string.min(1) }
profile = profiles WHERE college_code = input.collegeCode
email = lower(profile.enrollment_code) + '@studentdesk.local'
session = managedAuth.signInWithPassword(email, input.password)
return { session tokens, mustChangePassword: profile.must_change_password }`));
push(callout('Accuracy note', 'The synopsis-era OTP + SMTP + bcrypt onboarding algorithm is not shipped. Current behavior is managed password authentication plus a profile first-login flag.', COLORS.red));
push(h2('3.2 Password change'));
['Protected server function authenticates bearer session.', 'Managed auth updates the password.', 'Caller profile updates must_change_password = false.', 'If step three fails after step two, the flag can drift; retry/reconciliation is a hardening requirement.'].forEach(x => push(number(x)));
push(pb());
push(h2('3.3 Document locker'));
push(tbl(['Step', 'Current implementation', 'Security consequence'], [
  ['Input', 'FormData file plus type; File object required.', 'Rejects missing file before storage.'],
  ['Size', '10 MB maximum.', 'Basic abuse/memory control; not a content validator.'],
  ['Path', 'Unsafe filename chars become underscores; userId/UUID prefix.', 'Reduces traversal/collision risk.'],
  ['Storage', 'Private documents bucket; admin client upload inside handler.', 'Bytes are not publicly listed.'],
  ['Metadata', 'documents row with student_id, type and file_path.', 'Ownership and later retrieval are queryable.'],
  ['Download', 'Metadata ownership check, then signed URL for 3600 seconds.', 'Temporary access instead of permanent public URL.'],
  ['Delete', 'Ownership check, storage remove, then row delete.', 'Separate systems can leave orphan risk on failures.'],
], [1500, 4300, 3560]));
push(code(`safeName = original.replace(/[^a-zA-Z0-9._-]/g, '_')
path = userId + '/' + randomUUID() + '-' + safeName
privateBucket.upload(path, file.arrayBuffer(), { contentType })
documents.insert({ student_id: userId, type, file_path: path })`));
push(labeled('Absent controls. ', 'No magic-byte inspection, malware scanning, SHA-256 content naming, automatic reference reuse or cross-system transaction. State these as production hardening.'));
push(pb());
push(h2('3.4 Scholarship state machine'));
push(code(`Student                 Faculty Coordinator             Admin
  | submit                       | review submitted           | final review
  v                              v                            v
submitted --------------> coordinator_approved ----------> admin_approved
     |                         |                            |
     +---------------------> coordinator_rejected    admin_rejected`));
push(tbl(['Actor', 'Visible/query scope', 'Mutation'], [
  ['Student', 'Own applications.', 'Create submitted row with NSP JSONB and document ID list.'],
  ['Faculty', 'Submitted queue; department context.', 'Coordinator approve/reject plus coordinator remarks.'],
  ['Admin', 'Coordinator-approved queue.', 'Admin approve/reject plus admin remarks.'],
], [1600, 3800, 3960]));
['Student sends nspDetails, optional documentIds and submitted state.', 'Faculty reviews submitted rows and writes coordinator stage.', 'Admin reviews coordinator-approved rows and writes final stage.', 'The code expresses stages, but current database CHECK values must be aligned with the coordinator/admin statuses.', 'Updates should add expected-status predicates or version checks to prevent concurrent overwrites.'].forEach(x => push(number(x)));
push(callout('Examiner defense', 'Application-level role checks are not the same as a database-locked state machine. The production fix is an atomic expected-state transition and affected-row assertion.', COLORS.red));
push(pb());
push(h2('3.5 Certificate generation'));
['Student creates bonafide, rank or recommendation request with optional purpose.', 'certificate_requests stores type, payload and pending status.', 'Admin-only generation loads request and profile, creates a one-page PDF with pdf-lib, and uploads documents/certificates/{requestId}.pdf.', 'The row becomes completed with path and timestamp.', 'A student download checks completion and receives a one-hour signed URL.'].forEach(x => push(number(x)));
push(h2('3.6 Batch dossier PDF and QR'));
['Admin supplies optional branch, year and document-type filters.', 'Handler checks admin role and queries documents with profile labels.', 'A print_bundles row creates a stable UUID.', 'QR URL becomes /verify/{bundleId}; qrcode creates a cover image.', 'Cover includes bundle ID, created time, filters, QR and contents list.', 'Only .pdf paths are loaded; pages are copied into the merged PDF.', 'Bundle items are persisted, final PDF uploads to bundles/{id}.pdf, and metadata is updated.'].forEach(x => push(number(x)));
push(pb());
push(h2('3.7 Public verification'));
['Official scans the printed QR and reaches /verify/{bundleId} without login.', 'verifyBundle validates UUID shape and reads bundle summary plus joined item labels.', 'Page displays authenticity label, created time, filters and included documents.', 'It does not download source documents.'].forEach(x => push(number(x)));
push(labeled('Disclosure warning. ', 'The current public migration grants anonymous read access under permissive policies. A production verifier should use a minimum-disclosure view or signed public token, rate limiting and an expiry/revocation model where appropriate.'));
push(h2('3.8 AI FAQ and ticket escalation'));
['Student message is limited to 1000 characters; history is limited to 20 messages.', 'Handler loads up to 50 authenticated FAQs and puts them in the prompt context.', 'Managed AI gateway calls google/gemini-3.7-flash.', 'Response containing [ESCALATE] returns escalate=true after marker removal.', 'Student can raise a ticket; staff lists and resolves tickets.'].forEach(x => push(number(x)));
push(callout('Accuracy note', 'This is FAQ-grounded prompting plus marker-based escalation. It is not a vector search system or calibrated confidence classifier.', COLORS.red));
push(pb());

// Section 4
push(h1('4. Security Architecture & Threat Model', true));
push(h2('4.1 Threat matrix'));
push(tbl(['Asset', 'Threat', 'Current control', 'Remaining concern'], [
  ['Identity/session', 'Stolen or malformed token.', 'Bearer validation, claims context, CSRF middleware.', 'Token policy and recovery governance remain deployment concerns.'],
  ['Student records', 'Cross-student read or IDOR.', 'RLS and caller-scoped queries.', 'Public bundle metadata is broader than private student paths.'],
  ['Uploaded files', 'Traversal, oversized/mislabeled/malware file.', 'Sanitized path, 10 MB check, private bucket.', 'No magic-byte scan or antivirus.'],
  ['Scholarship state', 'Forged or concurrent reviewer update.', 'Role checks + RLS.', 'No atomic expected-state transition.'],
  ['QR bundle', 'Copied/altered printed code.', 'UUID lookup, read-only verifier.', 'No cryptographic signature.'],
  ['AI support', 'Prompt injection or sensitive context.', 'Bounded input and FAQ context.', 'No output moderation or confidence policy.'],
], [1600, 2200, 2800, 2760]));
push(h2('4.2 Authentication lifecycle'));
['Server maps college code to profile before managed auth sign-in.', 'Managed auth returns access/refresh tokens; browser persists through generated client.', 'attachSupabaseAuth adds bearer token to function requests.', 'requireSupabaseAuth rejects missing/wrong-prefix/invalid-shape tokens and supplies user context.', 'Sign-out clears browser session and returns to /auth.'].forEach(x => push(number(x)));
push(labeled('HS256 versus RS256. ', 'The application does not select the provider signing algorithm in source. If self-verifying JWTs were introduced, RS256 is useful for distributed verification with public keys; HS256 is simpler in one trusted service but requires shared secret protection.'));
push(pb());
push(h2('4.3 RBAC matrix'));
push(tbl(['Capability', 'Student', 'Faculty Coordinator', 'Admin'], [
  ['Own profile and documents', 'Read; upload/delete own', 'Staff list path where allowed', 'Admin list path where allowed'],
  ['Submit scholarship', 'Yes', 'No', 'No'],
  ['Coordinator review', 'No', 'Yes', 'No'],
  ['Final scholarship review', 'No', 'No', 'Yes'],
  ['Request certificate', 'Yes', 'No UI path', 'No UI path'],
  ['Generate certificate', 'No', 'No', 'Yes'],
  ['Create print bundle', 'No', 'No', 'Yes'],
  ['Verify QR', 'Public route', 'Public route', 'Public route'],
  ['Resolve support ticket', 'No', 'Yes', 'Yes'],
  ['Manage calendar / FAQs', 'Read', 'Read', 'Manage'],
], [3100, 2080, 2080, 2100]));
push(callout('Role safety rule', 'Roles live in user_roles. Never decide admin status from localStorage, sessionStorage or a hardcoded client flag. The view may use profile role for navigation; server authorization and database policies must still decide access.', COLORS.green));
push(h2('4.4 Injection, XSS and CSRF'));
['SQL injection: generated query builder, not concatenated SQL; continue parameterized filters.', 'XSS: React escapes interpolated text; reviewed views do not use dangerouslySetInnerHTML.', 'CSRF: start.ts registers CSRF middleware; bearer authorization further reduces ambient-cookie risk.', 'No broad external API route is present; future webhooks need signature verification and replay protection.'].forEach(x => push(bullet(x)));
push(pb());
push(h2('4.5 File-upload hardening assessment'));
push(tbl(['Control', 'Status now', 'Recommended production control'], [
  ['Size', '10 MB enforced.', 'Per-user quotas, decompression limits and rate limits.'],
  ['Filename', 'Unsafe chars replaced; UUID prefix.', 'Store original display name separately; reject controls/ambiguous extensions.'],
  ['MIME', 'Declared content type only.', 'Magic-byte allowlist and mismatch rejection.'],
  ['Execution', 'Private bucket and signed URLs.', 'Content disposition/type policy; no executable serving.'],
  ['Malware', 'Not present.', 'Quarantine and antivirus scan before official workflow.'],
  ['Atomicity', 'Blob and row separate.', 'Compensating delete plus reconciler/outbox.'],
  ['Deduplication', 'Random path; duplicates allowed.', 'SHA-256 with scoped uniqueness and replacement policy.'],
], [1700, 3000, 4660]));
push(h2('4.6 Privacy / DPDP alignment'));
push(para('StudentDesk handles identity, college code, date of birth, branch/year, scholarship identifiers, support conversations and potentially income/caste/parent-contact evidence inside files. Technical controls provide access restriction and private storage, but legal compliance also requires purpose notice, retention/deletion, correction, grievance, incident response, processor governance and institutional accountability.'));
push(callout('Defense wording', 'Technical safeguards reduce unauthorized access; they do not by themselves prove statutory compliance. Legal basis, notice, retention and institutional governance must be approved separately.', COLORS.green));
push(pb());
push(h2('4.7 Findings that must be disclosed'));
push(tbl(['Priority', 'Finding', 'Fix'], [
  ['P0', 'Migration revokes authenticated EXECUTE on has_role while policies call it.', 'Correct grant and run student/faculty/admin RLS regression tests.'],
  ['P0', 'Initial scholarship CHECK does not list coordinator/admin stage values used by code.', 'Correct schema migration and add atomic transition tests.'],
  ['P1', 'Anonymous print bundle policy uses USING(true).', 'Minimum-disclosure public view or signed verifier token.'],
  ['P1', 'Synchronous in-memory PDF and buffered uploads.', 'Page/byte limits, queue, progress, retry and reconciler.'],
  ['P1', 'No magic-byte inspection or virus scan.', 'Detect, quarantine and scan before official use.'],
], [1200, 4560, 3600]));
push(pb());

// Section 5
push(h1('5. Cloud, Deployment & DevOps', true));
push(h2('5.1 Actual hosting topology'));
push(para('The project targets Vercel (Nitro) with TanStack Start, Supabase authentication, managed PostgreSQL/PostgREST access, private Supabase Storage and the Google Gemini API for AI helpdesk answers. Vite builds browser and server bundles. Server functions are designed for the edge/serverless runtime and must avoid native filesystem/process assumptions.'));
push(code(`Browser -> application origin -> TanStack Start request boundary
                                  |-> auth/session claims
                                  |-> managed PostgreSQL + RLS
                                  |-> private object storage
                                  |-> AI gateway for support only`));
push(tbl(['Resource', 'Use', 'Concern'], [
  ['App bundle', 'Routes, React views and server handlers.', 'SSR import safety and worker-compatible packages.'],
  ['Database', 'Profiles, roles, workflows, FAQs, tickets and bundle metadata.', 'Migration ordering, grants, RLS and generated type drift.'],
  ['Storage', 'Proofs, generated certificates and batch PDFs.', 'Quota, retention, signed expiry and orphan cleanup.'],
  ['Auth', 'Synthetic-email account identity and sessions.', 'Password/recovery policy and first-login governance.'],
  ['AI gateway', 'FAQ response generation.', 'Timeout, rate, privacy and provider availability.'],
], [1900, 3900, 3560]));
push(h2('5.2 What not to claim'));
push(para('The synopsis mentions AWS/Render/Vercel, Neon/RDS and S3/R2 as possible technologies. The reviewed project does not prove deployment on those vendors. Explain the current managed environment first; then describe those as portable logical equivalents, not shipped infrastructure.'));
push(pb());
push(h2('5.3 CI/CD and migration discipline'));
['Build catches TypeScript, JSX, SSR import and route-crawl failures.', 'Generated route tree is not edited manually.', 'Every public table migration needs explicit grants before RLS policies.', 'Schema review compares generated types, role names, foreign keys and application state values.', 'Preview tests cover public verify, student, faculty and admin flows plus signed downloads.'].forEach(x => push(number(x)));
push(h2('5.4 Deadline-spike behavior'));
push(tbl(['Pressure point', 'Current behavior', 'Scale-safe evolution'], [
  ['Auth', 'Managed auth validates each session.', 'Provider limits, monitoring and careful profile-read caching.'],
  ['Upload', 'file.arrayBuffer() buffers before upload.', 'Streaming multipart, quotas, concurrency cap, scan queue.'],
  ['Scholarship', 'One-row query/mutation with status filters.', 'Indexes, pagination, optimistic state transition.'],
  ['Batch PDF', 'One synchronous in-memory merge.', 'Background job, bounded resource use and idempotent retry.'],
  ['AI', 'FAQ query plus one gateway call per message.', 'Timeout, token budget, rate limit and safe fallback.'],
], [1900, 3500, 3960]));
push(callout('Scaling answer', 'Platform-managed pooling reduces connection-management burden, but it does not solve work size. The application still needs concurrency limits, indexed queries, pagination and asynchronous processing for large PDFs.', COLORS.green));
push(pb());
push(h2('5.5 Observability and recovery'));
['Never log passwords, bearer tokens, private keys, service keys or full document contents.', 'Log operation ID, bundle ID, counts, duration and error category for reconciliation.', 'Monitor auth rejection, storage failures, signed URL errors, AI timeout and workflow conflicts.', 'Run object cleanup/reconciliation for failed uploads and bundle creation.', 'Backups and restore drills must include database rows and retention-governed objects.'].forEach(x => push(bullet(x)));
push(h2('5.6 Release checklist'));
push(tbl(['Gate', 'Evidence'], [
  ['Build', 'Production build clean; no SSR/route errors.'],
  ['Auth', 'Student/faculty/admin happy paths and invalid session behavior.'],
  ['RLS', 'Own/other student and role matrix tests.'],
  ['Storage', 'Private bucket, expiry, delete and quota tests.'],
  ['Workflow', 'Schema states match code; concurrent review test.'],
  ['Verifier', 'Minimum fields, malformed/unknown UUID handling and rate policy.'],
  ['Privacy', 'Notice, retention and grievance ownership approved.'],
], [2200, 7160]));
push(pb());

// Section 6
push(h1('6. IP, Patentability & Open-Source Licensing', true));
push(h2('6.1 Section 3(k) position'));
push(para('Section 3(k) of the Indian Patents Act excludes mathematical/business methods, computer programmes per se and algorithms from patentability. Ordinary StudentDesk login, CRUD forms, role checks, QR URL creation and PDF layout should not be described as patentable merely because they are coded.'));
push(h2('6.2 Potential technical-effect framing'));
push(para('A stronger analysis would focus on a concrete process that turns physical institutional papers into a controlled digital dossier, binds a selected set of records to an artifact, and gives an independent verifier a tamper-evident response. Even then, novelty, inventive step, industrial applicability and a technical effect beyond administrative policy require specialist legal analysis.'));
push(tbl(['Feature', 'Weak claim', 'Stronger but uncertain framing'], [
  ['QR', 'We generate a QR URL.', 'Signed payload and verifier protocol detect alteration under defined constraints.'],
  ['Batch PDF', 'We merge PDFs for officials.', 'Resource-bounded deterministic assembly with integrity metadata and verification output.'],
  ['Locker', 'Students upload files.', 'Inspection, quarantine, hashing and signed delivery integrated with tamper evidence.'],
], [1900, 3500, 3960]));
push(callout('Golden rule', 'Do not say StudentDesk is patented. Say it is an implementation and any patent strategy requires a novel technical contribution plus counsel.', COLORS.green));
push(pb());
push(h2('6.3 License audit posture'));
push(para('The exact transitive license set should be generated from the lockfile and package metadata before commercial release. The table below is an audit map, not legal advice.'));
push(tbl(['Family', 'Typical posture', 'Action'], [
  ['React / TanStack / Radix / Tailwind / lucide', 'Generally permissive ecosystem licenses; verify package metadata.', 'Retain notices and lockfile.'],
  ['pdf-lib / qrcode / zod / date-fns / clsx', 'Commonly permissive; verify exact package text.', 'Include notices and versions.'],
  ['Vite/Bun/node transitive packages', 'Mixed permissive licenses and transitive dependencies.', 'Generate SBOM and scan every release.'],
  ['Apache 2.0', 'Permissive with patent notice/NOTICE conditions.', 'Preserve license and NOTICE; track modifications.'],
  ['GPL/AGPL if introduced', 'Reciprocal obligations may affect distribution/network use.', 'Avoid accidental addition or obtain counsel.'],
], [2700, 3400, 3260]));
push(h2('6.4 Evidence package'));
['Git history and dated architecture notes show chronology and authorship.', 'Lockfile/SBOM makes dependency and license decisions reproducible.', 'Migrations show data model evolution and workflow ownership.', 'Threat model/test records demonstrate technical contribution and honest limitations.', 'Institutional approvals support lawful use of records and branding.'].forEach(x => push(bullet(x)));
push(pb());

// Section 7
push(h1('7. Government Integration & External Ecosystem', true));
push(h2('7.1 DigiLocker production reality'));
push(para('DigiLocker is not simply a public API that any student portal can call with a client ID. Production access normally requires institutional onboarding, approved use case, API Setu or equivalent integration path, consent and identity handling, contractual/governance review and operational approval. The project must not claim production DigiLocker integration without issued credentials and institutional approval.'));
push(tbl(['Concern', 'Required design response'], [
  ['Institution identity', 'Prove eligible institution through onboarding, not a browser secret.'],
  ['Consent', 'Make purpose and document retrieval scope explicit.'],
  ['OAuth redirect', 'Exact same-origin callback; state/nonce; intended path stored separately.'],
  ['Document integrity', 'Validate issuer, signature, URI and returned metadata.'],
  ['Availability', 'Keep manual softcopy fallback when gateway is unavailable.'],
], [2200, 7160]));
push(h2('7.2 Sandbox OAuth2 blueprint'));
push(code(`Browser                  StudentDesk callback                 Mock government API
  |--- authorize + state ------>|                                  |
  |<---------- redirect --------|                                  |
  |                             |--- code exchange ---------------->
  |                             |<-- access token ------------------|
  |                             |--- consent/document request ----->
  |                             |<-- verified metadata --------------|
  |<--------- normalized result-|                                  |`));
['Generate state/nonce and verify them once at callback.', 'Exchange the one-time code server-side; never expose client secret.', 'Validate issuer, audience, expiry, signature and document metadata.', 'Store only necessary references; permit manual upload fallback.'].forEach(x => push(number(x)));
push(pb());
push(h2('7.3 MPTAAS / NSP boundary'));
push(para('The current scholarship form stores NSP application ID, scheme and amount in JSONB. It does not call an official ministry push API. Until an approved API, agreement and stable field contract exist, softcopy ingestion and auditable internal review are a realistic interoperability boundary.'));
push(tbl(['Mode', 'Flow', 'Use when'], [
  ['Manual softcopy', 'Student uploads acknowledgement; staff verifies metadata and proof.', 'Current system and no approved push API.'],
  ['Read-only polling', 'Server calls approved status endpoint.', 'After institution onboarding and rate policy.'],
  ['OAuth document access', 'Student consents; server exchanges code and fetches issued document.', 'Approved DigiLocker-style flow.'],
  ['Signed webhook', 'Government service posts signed status update.', 'Only with signature, replay and contract validation.'],
], [2200, 4100, 3060]));
push(h2('7.4 Normalized adapter'));
push(code(`type ExternalDocument = {
  provider: 'digilocker' | 'nsp' | 'mptaas' | 'manual';
  externalId: string; title: string; issuedAt?: string;
  contentUrl?: string; integrity: 'verified' | 'unverified' | 'manual';
};`));
push(callout('Integration defense', 'StudentDesk can accept a verified external reference or a softcopy proof. It does not pretend government production APIs are available without onboarding.', COLORS.green));
push(pb());

// Section 8
push(h1('8. Viva Master Question Bank', true));
push(h2('8.1 Fifteen high-stakes questions'));
const questions = [
['What if two admins review the same scholarship?', 'The current handler checks role and updates by ID but does not predicate on expected prior status. That is a disclosed concurrency gap. I would add an atomic expected-state transition or version column and assert affected-row count.'],
['Why not merge 100 PDFs in the browser?', 'The browser would hold source blobs, decoded structures and final output, increasing memory and privacy exposure. Server-side assembly centralizes policy; large jobs still need page/byte limits and a queue.'],
['Is QR cryptographically authentic?', 'Not currently. It is a UUID URL locator tied to a server record. A signed payload, key rotation and expiry/revocation would provide stronger zero-trust authenticity.'],
['Can an unaffiliated official verify?', 'Yes, /verify/{bundleId} is public and read-only. The current anonymous policy is broad, so minimum disclosure and rate limiting are required before production.'],
['Why PostgreSQL over MongoDB?', 'Shared identities, foreign keys, workflow states, joins and RLS fit PostgreSQL; JSONB still handles variable NSP payloads.'],
['What prevents SQL injection?', 'Generated query builder and validated server inputs, not string concatenation. New filters must preserve parameterization and tests.'],
['What prevents XSS from AI?', 'React renders assistant text and no reviewed view uses dangerouslySetInnerHTML. Moderation and prompt privacy remain separate controls.'],
['Does upload use SHA-256 deduplication?', 'No; random UUID paths allow duplicates. Hash deduplication is a future feature requiring privacy and replacement semantics.'],
['Is MIME validation complete?', 'No. There is a 10 MB bound and declared content type, but no magic-byte scan or antivirus.'],
['What if storage succeeds but row insert fails?', 'An orphan can remain because the systems are separate. Add compensating deletion and a reconciler/outbox.'],
['How are roles protected from tampering?', 'Roles are server-checked and backed by user_roles/RLS. Client storage is never trusted for admin decisions.'],
['Why synthetic email?', 'Managed password auth expects an email identifier while the institution wants a five-digit code. The server maps code to an internal enrollment-based email.'],
['What is the cold-start risk?', 'PDF/QR and privileged storage modules load only inside handlers, but large work can still exceed time/memory. Measure, cap and queue.'],
['How would OTP race be handled?', 'It is not implemented. If added, store only a hash with expiry, purpose, attempt count and consumed_at, then atomically consume one valid code.'],
['What is the strongest next improvement?', 'Reconcile has_role grants and scholarship status constraints first, then add concurrent-transition tests, upload scanning, signed QR payloads and async exports.'],
];
questions.forEach((q, i) => { push(h3(q[0]), para(q[1])); if ([2, 5, 8, 11].includes(i)) push(pb()); });
push(h2('8.2 Rapid-fire defense'));
push(tbl(['Prompt', 'Answer'], [
  ['Why TanStack Start?', 'Typed route-aware full-stack React with server functions rather than a second API deployment.'],
  ['Why Zod?', 'Runtime validation at the trust boundary; TypeScript types do not exist at runtime.'],
  ['Why signed URLs?', 'Temporary access to private bytes without making the bucket public.'],
  ['Why JSONB?', 'Controlled variation for NSP/certificate payloads while keeping identity and workflow relational.'],
  ['What is RLS?', 'Database-enforced row visibility/action scope evaluated for the authenticated session.'],
  ['What is not done?', 'OTP onboarding, content hashing, magic bytes, signed QR payloads and true async exports.'],
  ['Biggest schema risk?', 'Application scholarship states differ from the original status CHECK constraint.'],
  ['Biggest privacy risk?', 'Public bundle policies may expose more metadata than a minimum verifier needs.'],
  ['Biggest scale risk?', 'Synchronous PDF assembly and buffered uploads.'],
  ['Honest conclusion?', 'A functional academic portal foundation with clear production hardening work.'],
], [2200, 7160]));
push(callout('Final examiner script', 'I can trace each major claim to a route, server function, migration or dependency. Where the synopsis requested more than the code provides, I label it as a gap and specify the remediation.', COLORS.green));
push(pb());

// Appendices
push(h1('Appendix A — Production Hardening Backlog', true));
push(tbl(['ID', 'Work item', 'Acceptance evidence', 'Priority'], [
  ['SEC-01', 'Restore authenticated EXECUTE for has_role.', 'RLS matrix passes for all roles.', 'P0'],
  ['DATA-01', 'Align scholarship CHECK with actual states and atomic transitions.', 'Concurrent transition test has one winner.', 'P0'],
  ['FILE-01', 'Magic bytes, allowlist, quarantine and antivirus.', 'Mismatch rejected; clean PDF accepted.', 'P0'],
  ['FILE-02', 'Compensating cleanup and object reconciliation.', 'Injected insert failure leaves no orphan.', 'P1'],
  ['QR-01', 'Signed verifier payload and minimum-disclosure view.', 'Altered payload rejected; response minimized.', 'P0'],
  ['OPS-01', 'Async bundle job with byte/page caps.', 'Large fixture does not block request worker.', 'P1'],
  ['AUTH-01', 'Document password/recovery governance.', 'Expiry, replay and recovery tests documented.', 'P1'],
  ['AI-01', 'Rate, timeout, redaction and fallback policy.', 'Gateway outage leaves ticket path usable.', 'P1'],
  ['PRIV-01', 'Notice, retention, correction and grievance process.', 'Institutional approval recorded.', 'P0'],
  ['LICENSE-01', 'SBOM and license notice bundle.', 'All packages classified.', 'P1'],
], [1100, 3100, 3800, 1360]));
push(h1('Appendix B — Evidence Map'));
push(tbl(['Evidence source', 'Claims supported'], [
  ['auth.functions.ts', 'College-code lookup, synthetic email, session return and password flag.'],
  ['documents.functions.ts', '10 MB upload, safe path, private bucket, metadata and signed download.'],
  ['scholarships.functions.ts', 'Student/faculty/admin stages and remarks.'],
  ['certificates.functions.ts', 'Request lifecycle, PDF generation and signed retrieval.'],
  ['printing.functions.ts', 'Admin filters, QR URL, merged PDFs, bundle items and verification.'],
  ['support.functions.ts', 'FAQ prompt, AI gateway, escalation marker and tickets.'],
  ['start.ts / auth-middleware.ts', 'CSRF, bearer attachment and claims context.'],
  ['Supabase migrations', 'Tables, grants, RLS, roles and foreign-key corrections.'],
  ['package.json', 'Dependency versions used in stack comparison.'],
], [3000, 6360]));
push(para([tx('End of dossier.', { bold: true, color: COLORS.navy })], { alignment: AlignmentType.CENTER, spacing: { before: 240, after: 0 } }));

const doc = new Document({
  creator: 'StudentDesk', title: 'StudentDesk — Technical Defense & Viva Dossier', description: 'Implementation-grounded defense dossier.',
  styles: { default: { document: { run: { font: FONT, size: 21, color: COLORS.ink } } }, paragraphStyles: [
    { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 34, bold: true, color: COLORS.navy }, paragraph: { spacing: { before: 140, after: 180 }, outlineLevel: 0 } },
    { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 27, bold: true, color: COLORS.navy }, paragraph: { spacing: { before: 130, after: 110 }, outlineLevel: 1 } },
    { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 23, bold: true, color: COLORS.blue }, paragraph: { spacing: { before: 110, after: 80 }, outlineLevel: 2 } },
  ] },
  numbering: { config: [
    { reference: 'bullets', levels: [{ level: 0, format: 'bullet', text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] },
    { reference: 'numbers', levels: [{ level: 0, format: 'decimal', text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] },
  ] },
  sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 900, right: 1440, bottom: 900, left: 1440 } } }, headers: { default: new Header({ children: [para('StudentDesk · Technical Defense Dossier', { alignment: AlignmentType.RIGHT, spacing: { after: 0 }, size: 15, color: COLORS.muted })] }) }, footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [tx('IPS Academy · ', { size: 15, color: COLORS.muted }), new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 15, color: COLORS.muted })], spacing: { after: 0 } })] }) }, children: blocks }],
});
Packer.toBuffer(doc).then(buf => { fs.writeFileSync(OUT, buf); console.log(`Wrote ${OUT}; ${buf.length} bytes; ${blocks.length} blocks`); });
