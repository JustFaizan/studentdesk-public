-- =============================================================================
-- StudentDesk — full migration + seed  (PostgreSQL / Supabase)
-- =============================================================================
-- What this script does (in one transaction, safe to re-run):
--   1. Rebuilds every StudentDesk table in `public` in 3NF / BCNF
--        (DROPS and recreates the app tables — existing app rows are replaced by
--         the seed below; run it on a fresh or demo project, not on live data).
--   2. Enables Row Level Security (default deny) on every table, with explicit
--      least-privilege policies and column-level grants.
--   3. Creates the private `documents` storage bucket (10 MB, PDF/PNG/JPEG only).
--   4. Seeds auth users (default password = DOB as DD-MM-YYYY), profiles, roles,
--      FAQs, scholarship applications, certificate requests, support tickets and
--      the 10 No-Dues checkpoint departments from the six CSV files.
--
-- Run it: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run.
-- Synthetic login e-mails:  <lower(enrollment_code OR computer_code)>@studentdesk.local
-- =============================================================================

BEGIN;

SET LOCAL search_path = public, extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- -----------------------------------------------------------------------------
-- 1. TEARDOWN (idempotent re-run)
-- -----------------------------------------------------------------------------
DROP TABLE IF EXISTS
    public.rate_limit_events,
    public.otp_challenges,
    public.no_dues_checkpoints,
    public.no_dues_requests,
    public.staff_departments,
    public.no_dues_departments,
    public.print_bundle_items,
    public.print_bundles,
    public.faqs,
    public.calendar_events,
    public.support_tickets,
    public.certificate_requests,
    public.scholarship_application_documents,
    public.scholarship_applications,
    public.documents,
    public.user_roles,
    public.profiles
CASCADE;

DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role) CASCADE;
DROP FUNCTION IF EXISTS public.current_user_has_role(public.app_role) CASCADE;
DROP FUNCTION IF EXISTS public.is_staff() CASCADE;
DROP FUNCTION IF EXISTS public.can_clear_department(text) CASCADE;
DROP FUNCTION IF EXISTS public.set_updated_at() CASCADE;
DROP FUNCTION IF EXISTS public.otp_register_attempt(uuid, smallint) CASCADE;
DROP FUNCTION IF EXISTS public.issue_otp(uuid, text, uuid, text, timestamptz, timestamptz, boolean) CASCADE;
DROP FUNCTION IF EXISTS public.start_no_dues_request(uuid, boolean, text) CASCADE;
DROP FUNCTION IF EXISTS public.prune_rate_limit_events() CASCADE;
DROP FUNCTION IF EXISTS public.refresh_no_dues_request_status() CASCADE;
DROP FUNCTION IF EXISTS public.no_dues_checkpoint_guard() CASCADE;
DROP FUNCTION IF EXISTS public.scholarship_doc_owner_guard() CASCADE;

-- Remove previously seeded synthetic users so the seed below can recreate them.
DELETE FROM auth.users WHERE email LIKE '%@studentdesk.local';

-- -----------------------------------------------------------------------------
-- 2. TYPES
-- -----------------------------------------------------------------------------
DO $$
BEGIN
    CREATE TYPE public.app_role AS ENUM ('admin', 'faculty', 'student');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- -----------------------------------------------------------------------------
-- 3. TABLES
-- -----------------------------------------------------------------------------

-- 3.1 profiles ---------------------------------------------------------------
-- Candidate keys: id (surrogate, = auth.users.id), computer_code, enrollment_code.
-- Every FD  computer_code -> {id, full_name, email, role, dob, branch, ...}  has a
-- superkey on its left side (BCNF).  `year` is DERIVED from `sem` (generated column)
-- so the sem -> year transitive dependency can never become inconsistent.
CREATE TABLE public.profiles (
    id                   uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    computer_code        text NOT NULL UNIQUE
                         CONSTRAINT profiles_computer_code_format CHECK (computer_code ~ '^[A-Z0-9]{3,20}$'),
    enrollment_code      text UNIQUE
                         CONSTRAINT profiles_enrollment_code_format CHECK (enrollment_code IS NULL OR enrollment_code ~ '^[A-Z0-9]{6,20}$'),
    full_name            text NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 120),
    email                text,
    contact_number       text,
    role                 public.app_role NOT NULL DEFAULT 'student',
    branch               text,
    batch_year           smallint CHECK (batch_year BETWEEN 2000 AND 2100),
    sem                  smallint CHECK (sem BETWEEN 1 AND 8),
    year                 smallint GENERATED ALWAYS AS (ceil(sem / 2.0)::smallint) STORED,
    caste_category       text CHECK (caste_category IN ('general', 'obc', 'sc', 'st', 'ews')),
    dob                  date NOT NULL,
    must_change_password boolean NOT NULL DEFAULT true,
    created_at           timestamptz NOT NULL DEFAULT now(),
    -- only students carry an RGPV enrollment number
    CONSTRAINT profiles_enrollment_only_students CHECK (role = 'student' OR enrollment_code IS NULL)
);
CREATE UNIQUE INDEX profiles_email_key ON public.profiles (lower(email)) WHERE email IS NOT NULL;
CREATE INDEX profiles_role_idx ON public.profiles (role);

-- 3.2 user_roles (junction, composite PK) -----------------------------------
CREATE TABLE public.user_roles (
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role    public.app_role NOT NULL,
    PRIMARY KEY (user_id, role)
);

-- 3.3 role helpers (SECURITY DEFINER, pinned search_path) -------------------
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = _user_id AND role = _role
    )
$$;

-- Wrapper used by RLS policies. It only ever answers for the *calling* user, so it
-- cannot be used to probe other people's roles. has_role() itself stays locked.
CREATE FUNCTION public.current_user_has_role(_role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT public.has_role(auth.uid(), _role)
$$;

CREATE FUNCTION public.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT public.has_role(auth.uid(), 'admin'::public.app_role)
        OR public.has_role(auth.uid(), 'faculty'::public.app_role)
$$;

CREATE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END $$;

-- 3.4 documents (digital locker) --------------------------------------------
CREATE TABLE public.documents (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    type        text NOT NULL CHECK (type IN ('marksheet', 'id_proof', 'income_certificate', 'caste_certificate', 'bonafide', 'other')),
    file_path   text NOT NULL UNIQUE,
    uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    uploaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX documents_student_idx ON public.documents (student_id);

-- 3.5 scholarship applications (+ 1NF junction for attached documents) --------
CREATE TABLE public.scholarship_applications (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id          uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    status              text NOT NULL DEFAULT 'submitted' CHECK (status IN (
                            'pending', 'submitted', 'under_review',
                            'coordinator_approved', 'coordinator_rejected',
                            'admin_approved', 'admin_rejected',
                            'approved', 'rejected', 'needs_correction')),
    nsp_details         jsonb NOT NULL DEFAULT '{}'::jsonb,
    coordinator_remarks text,
    admin_remarks       text,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scholarship_applications_student_idx ON public.scholarship_applications (student_id);
CREATE INDEX scholarship_applications_status_idx ON public.scholarship_applications (status);
CREATE TRIGGER scholarship_applications_set_updated_at
    BEFORE UPDATE ON public.scholarship_applications
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 1NF: replaces the old multi-valued `document_ids` column / `DOC001;DOC002` CSV field.
CREATE TABLE public.scholarship_application_documents (
    application_id uuid NOT NULL REFERENCES public.scholarship_applications(id) ON DELETE CASCADE,
    document_id    uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
    PRIMARY KEY (application_id, document_id)
);
CREATE INDEX scholarship_application_documents_doc_idx ON public.scholarship_application_documents (document_id);

-- A student may only attach their own documents to their own application.
CREATE FUNCTION public.scholarship_doc_owner_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.scholarship_applications a
        JOIN public.documents d ON d.student_id = a.student_id
        WHERE a.id = NEW.application_id AND d.id = NEW.document_id
    ) THEN
        RAISE EXCEPTION 'document does not belong to the applicant' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER scholarship_application_documents_owner_guard
    BEFORE INSERT OR UPDATE ON public.scholarship_application_documents
    FOR EACH ROW EXECUTE FUNCTION public.scholarship_doc_owner_guard();

-- 3.6 certificate requests ---------------------------------------------------
CREATE TABLE public.certificate_requests (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    type              text NOT NULL CHECK (type IN (
                          'bonafide', 'rank', 'recommendation', 'character', 'fee', 'study',
                          'no_dues', 'transfer', 'migration', 'medium_of_instruction',
                          'attendance', 'marksheet_attestation', 'provisional')),
    status            text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'approved', 'rejected', 'completed')),
    payload           jsonb NOT NULL DEFAULT '{}'::jsonb,
    generated_pdf_url text,
    requested_at      timestamptz NOT NULL DEFAULT now(),
    completed_at      timestamptz
);
CREATE INDEX certificate_requests_student_idx ON public.certificate_requests (student_id);

-- 3.7 support tickets (name/computer_code are NOT stored — join profiles) ----
CREATE TABLE public.support_tickets (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    query       text NOT NULL CHECK (char_length(query) BETWEEN 1 AND 2000),
    status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
    answer      text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz
);
CREATE INDEX support_tickets_student_idx ON public.support_tickets (student_id);

-- 3.8 calendar events --------------------------------------------------------
CREATE TABLE public.calendar_events (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title      text NOT NULL,
    event_date date NOT NULL,
    category   text NOT NULL DEFAULT 'general' CHECK (category IN ('scholarship', 'exam', 'fee', 'holiday', 'general')),
    created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 3.9 FAQs (keywords are a typed, GIN-indexed text[]) ------------------------
CREATE TABLE public.faqs (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    question   text NOT NULL UNIQUE,
    answer     text NOT NULL,
    category   text NOT NULL DEFAULT 'General',
    keywords   text[] NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX faqs_keywords_gin ON public.faqs USING gin (keywords);
CREATE INDEX faqs_category_idx ON public.faqs (category);

-- 3.10 batch print bundles ---------------------------------------------------
CREATE TABLE public.print_bundles (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    filters     jsonb NOT NULL DEFAULT '{}'::jsonb,
    cover_qr_url text,
    pdf_url     text,
    created_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- student_id is NOT stored here: document_id -> documents.student_id (3NF).
CREATE TABLE public.print_bundle_items (
    bundle_id   uuid NOT NULL REFERENCES public.print_bundles(id) ON DELETE CASCADE,
    document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
    PRIMARY KEY (bundle_id, document_id)
);

-- 3.11 No-Dues clearance -----------------------------------------------------
-- Static department metadata lives here ONCE (2NF/3NF) and is never copied into checkpoints.
CREATE TABLE public.no_dues_departments (
    key            text PRIMARY KEY CHECK (key ~ '^[a-z_]+$'),
    name           text NOT NULL UNIQUE,
    sort_order     smallint NOT NULL UNIQUE,
    is_gating      boolean NOT NULL DEFAULT true,   -- checkpoints 1-9 gate the marksheet OTP
    is_conditional boolean NOT NULL DEFAULT false   -- transport / hostel can be N/A
);

-- Which faculty coordinators may clear which department (admins may clear all).
CREATE TABLE public.staff_departments (
    profile_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    department_key text NOT NULL REFERENCES public.no_dues_departments(key) ON DELETE CASCADE,
    PRIMARY KEY (profile_id, department_key)
);

CREATE TABLE public.no_dues_requests (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id   uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    status       text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'cleared', 'dispensed')),
    created_at   timestamptz NOT NULL DEFAULT now(),
    cleared_at   timestamptz,
    dispensed_at timestamptz,
    dispensed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    CONSTRAINT no_dues_dispensed_consistent CHECK ((status = 'dispensed') = (dispensed_at IS NOT NULL))
);
-- at most one open (not yet dispensed) request per student
CREATE UNIQUE INDEX no_dues_one_open_request ON public.no_dues_requests (student_id) WHERE status <> 'dispensed';

CREATE TABLE public.no_dues_checkpoints (
    request_id     uuid NOT NULL REFERENCES public.no_dues_requests(id) ON DELETE CASCADE,
    department_key text NOT NULL REFERENCES public.no_dues_departments(key),
    status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'cleared', 'due_pending', 'na')),
    due_amount     numeric(10, 2) CHECK (due_amount IS NULL OR due_amount > 0),
    remarks        text CHECK (remarks IS NULL OR char_length(remarks) <= 500),
    cleared_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    cleared_at     timestamptz,
    PRIMARY KEY (request_id, department_key),
    CONSTRAINT no_dues_due_amount_matches_status CHECK ((status = 'due_pending') = (due_amount IS NOT NULL))
);
CREATE INDEX no_dues_checkpoints_dept_idx ON public.no_dues_checkpoints (department_key, status);

-- Immutable once the marksheet was handed over; cleared_by / cleared_at are set by this trigger
-- (end users have no UPDATE privilege on them), so the audit trail cannot be forged.
CREATE FUNCTION public.no_dues_checkpoint_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_status text;
BEGIN
    -- Audit-only updates (e.g. ON DELETE SET NULL when a staff account is removed) pass through.
    IF NEW.status IS NOT DISTINCT FROM OLD.status
       AND NEW.due_amount IS NOT DISTINCT FROM OLD.due_amount
       AND NEW.remarks IS NOT DISTINCT FROM OLD.remarks THEN
        RETURN NEW;
    END IF;
    SELECT status INTO v_status FROM public.no_dues_requests WHERE id = NEW.request_id;
    IF v_status = 'dispensed' THEN
        RAISE EXCEPTION 'request already completed' USING ERRCODE = '23514';
    END IF;
    IF auth.uid() IS NOT NULL THEN
        NEW.cleared_by := auth.uid();
    END IF;
    IF NEW.status = 'pending' THEN
        NEW.cleared_at := NULL;
        NEW.cleared_by := NULL;
    ELSIF NEW.status IS DISTINCT FROM OLD.status OR NEW.cleared_at IS NULL THEN
        NEW.cleared_at := now();
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER no_dues_checkpoint_guard_trg
    BEFORE UPDATE ON public.no_dues_checkpoints
    FOR EACH ROW EXECUTE FUNCTION public.no_dues_checkpoint_guard();

-- Keeps no_dues_requests.status in sync: all gating checkpoints cleared/N-A => 'cleared'.
CREATE FUNCTION public.refresh_no_dues_request_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_all_clear boolean;
BEGIN
    SELECT
        (SELECT count(*) FROM public.no_dues_departments WHERE is_gating)
        = (SELECT count(*)
             FROM public.no_dues_checkpoints c
             JOIN public.no_dues_departments d ON d.key = c.department_key
            WHERE c.request_id = NEW.request_id AND d.is_gating)
        AND NOT EXISTS (
            SELECT 1
              FROM public.no_dues_checkpoints c
              JOIN public.no_dues_departments d ON d.key = c.department_key
             WHERE c.request_id = NEW.request_id
               AND d.is_gating
               AND c.status NOT IN ('cleared', 'na')
        )
    INTO v_all_clear;

    IF v_all_clear THEN
        UPDATE public.no_dues_requests
           SET status = 'cleared', cleared_at = COALESCE(cleared_at, now())
         WHERE id = NEW.request_id AND status = 'in_progress';
    ELSE
        UPDATE public.no_dues_requests
           SET status = 'in_progress', cleared_at = NULL
         WHERE id = NEW.request_id AND status = 'cleared';
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER no_dues_checkpoints_refresh_status
    AFTER UPDATE OF status ON public.no_dues_checkpoints
    FOR EACH ROW EXECUTE FUNCTION public.refresh_no_dues_request_status();

CREATE FUNCTION public.can_clear_department(_department_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT public.has_role(auth.uid(), 'admin'::public.app_role)
        OR (
            public.has_role(auth.uid(), 'faculty'::public.app_role)
            AND EXISTS (
                SELECT 1 FROM public.staff_departments sd
                WHERE sd.profile_id = auth.uid() AND sd.department_key = _department_key
            )
        )
$$;

-- 3.12 OTP challenges (hashed, single-use, purpose-bound) -------------------
CREATE TABLE public.otp_challenges (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    purpose     text NOT NULL CHECK (purpose IN ('password_change', 'marksheet_handover')),
    ref_id      uuid,                                   -- e.g. no_dues_requests.id for the handover OTP
    code_hash   text NOT NULL,
    expires_at  timestamptz NOT NULL,
    consumed_at timestamptz,
    attempts    smallint NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT otp_ttl_max CHECK (expires_at <= created_at + interval '30 minutes')
);
CREATE INDEX otp_challenges_lookup_idx ON public.otp_challenges (user_id, purpose, created_at DESC);

-- Atomic attempt counter (service role only).
CREATE FUNCTION public.otp_register_attempt(p_id uuid, p_max smallint)
RETURNS smallint
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    UPDATE public.otp_challenges
       SET attempts = attempts + 1
     WHERE id = p_id
       AND consumed_at IS NULL
       AND expires_at > now()
       AND attempts < p_max
    RETURNING attempts
$$;

-- At most one ACTIVE (unconsumed) challenge per user/purpose/ref: no competing codes.
CREATE UNIQUE INDEX otp_one_active_challenge ON public.otp_challenges
    (user_id, purpose, coalesce(ref_id, '00000000-0000-0000-0000-000000000000'::uuid))
    WHERE consumed_at IS NULL;

-- Serialised issuance. p_only_if_none = true (automatic issuance) never replaces a live code;
-- false (explicit user request) atomically retires the old code and stores the new one.
CREATE FUNCTION public.issue_otp(
    p_user_id uuid, p_purpose text, p_ref_id uuid, p_code_hash text,
    p_created_at timestamptz, p_expires_at timestamptz, p_only_if_none boolean
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_id uuid;
BEGIN
    PERFORM pg_advisory_xact_lock(
        hashtextextended(p_user_id::text || ':' || p_purpose || ':' || coalesce(p_ref_id::text, ''), 0));

    IF p_only_if_none AND EXISTS (
        SELECT 1 FROM public.otp_challenges
         WHERE user_id = p_user_id AND purpose = p_purpose
           AND ref_id IS NOT DISTINCT FROM p_ref_id
           AND consumed_at IS NULL AND expires_at > now()
    ) THEN
        RETURN NULL;
    END IF;

    UPDATE public.otp_challenges
       SET consumed_at = now()
     WHERE user_id = p_user_id AND purpose = p_purpose
       AND ref_id IS NOT DISTINCT FROM p_ref_id
       AND consumed_at IS NULL;

    INSERT INTO public.otp_challenges (user_id, purpose, ref_id, code_hash, created_at, expires_at)
    VALUES (p_user_id, p_purpose, p_ref_id, p_code_hash, p_created_at, p_expires_at)
    RETURNING id INTO v_id;
    RETURN v_id;
END $$;

-- Atomic No-Dues start: the request and all 10 checkpoints are created in ONE statement/transaction.
CREATE FUNCTION public.start_no_dues_request(p_student_id uuid, p_uses_transport boolean, p_hostel text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_id uuid;
BEGIN
    IF p_hostel NOT IN ('none', 'boys', 'girls') THEN
        RAISE EXCEPTION 'invalid hostel value' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_student_id AND role = 'student') THEN
        RAISE EXCEPTION 'only students can start a request' USING ERRCODE = '42501';
    END IF;

    -- unique partial index no_dues_one_open_request raises 23505 on a concurrent duplicate
    INSERT INTO public.no_dues_requests (student_id) VALUES (p_student_id) RETURNING id INTO v_id;

    INSERT INTO public.no_dues_checkpoints (request_id, department_key, status)
    SELECT v_id, d.key,
           CASE WHEN (d.key = 'transport' AND NOT p_uses_transport)
                  OR (d.key = 'hostel' AND p_hostel = 'none') THEN 'na' ELSE 'pending' END
      FROM public.no_dues_departments d;
    RETURN v_id;
END $$;

-- 3.13 rate limiting (service role only) ------------------------------------
CREATE TABLE public.rate_limit_events (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    bucket     text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rate_limit_events_bucket_idx ON public.rate_limit_events (bucket, created_at DESC);
CREATE INDEX IF NOT EXISTS rate_limit_events_created_at_idx ON public.rate_limit_events (created_at DESC);

-- Cheap (indexed) pruning of stale events; called out-of-band by the app (or pg_cron if you prefer).
CREATE FUNCTION public.prune_rate_limit_events()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    DELETE FROM public.rate_limit_events WHERE created_at < now() - interval '1 day'
$$;


-- -----------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY, PRIVILEGES AND POLICIES  (default deny)
-- -----------------------------------------------------------------------------
-- Pattern: REVOKE everything from anon/authenticated, GRANT back the minimum
-- (column-level where it matters), ENABLE RLS, then add explicit policies.
-- All privileged writes go through server functions using the service role after
-- the acting user has been verified from the JWT (never from client payloads).

ALTER TABLE public.profiles                         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles                       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents                        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scholarship_applications         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scholarship_application_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_requests             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_events                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.faqs                             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_bundles                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_bundle_items               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.no_dues_departments              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_departments                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.no_dues_requests                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.no_dues_checkpoints              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.otp_challenges                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limit_events                ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON
    public.profiles, public.user_roles, public.documents, public.scholarship_applications,
    public.scholarship_application_documents, public.certificate_requests, public.support_tickets,
    public.calendar_events, public.faqs, public.print_bundles, public.print_bundle_items,
    public.no_dues_departments, public.staff_departments, public.no_dues_requests,
    public.no_dues_checkpoints, public.otp_challenges, public.rate_limit_events
FROM PUBLIC, anon, authenticated;

GRANT ALL ON
    public.profiles, public.user_roles, public.documents, public.scholarship_applications,
    public.scholarship_application_documents, public.certificate_requests, public.support_tickets,
    public.calendar_events, public.faqs, public.print_bundles, public.print_bundle_items,
    public.no_dues_departments, public.staff_departments, public.no_dues_requests,
    public.no_dues_checkpoints, public.otp_challenges, public.rate_limit_events
TO service_role;

-- Function privileges ---------------------------------------------------------
-- has_role() may NOT be called directly by end users; RLS goes through wrappers.
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role)        FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.otp_register_attempt(uuid, smallint)    FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.issue_otp(uuid, text, uuid, text, timestamptz, timestamptz, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.start_no_dues_request(uuid, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prune_rate_limit_events()              FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_otp(uuid, text, uuid, text, timestamptz, timestamptz, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.start_no_dues_request(uuid, boolean, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.prune_rate_limit_events()              TO service_role;
REVOKE EXECUTE ON FUNCTION public.current_user_has_role(public.app_role) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_staff()                             FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_clear_department(text)             FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_updated_at()                       FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.scholarship_doc_owner_guard()          FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.no_dues_checkpoint_guard()             FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refresh_no_dues_request_status()       FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role)        TO service_role;
GRANT EXECUTE ON FUNCTION public.otp_register_attempt(uuid, smallint)    TO service_role;
GRANT EXECUTE ON FUNCTION public.current_user_has_role(public.app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_staff()                             TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_clear_department(text)             TO authenticated, service_role;

-- 4.1 profiles -----------------------------------------------------------------
-- No INSERT/UPDATE/DELETE for end users (blocks role / must_change_password tampering).
-- dob (initial password), contact_number and caste_category are NOT readable by clients.
GRANT SELECT (id, computer_code, enrollment_code, full_name, email, role, branch,
              batch_year, sem, year, must_change_password, created_at)
    ON public.profiles TO authenticated;

CREATE POLICY profiles_select_self  ON public.profiles FOR SELECT TO authenticated
    USING (id = auth.uid());
CREATE POLICY profiles_select_staff ON public.profiles FOR SELECT TO authenticated
    USING (public.is_staff());

-- 4.2 user_roles ---------------------------------------------------------------
GRANT SELECT, INSERT, DELETE ON public.user_roles TO authenticated;
CREATE POLICY user_roles_select_self  ON public.user_roles FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR public.current_user_has_role('admin'));
CREATE POLICY user_roles_admin_insert ON public.user_roles FOR INSERT TO authenticated
    WITH CHECK (public.current_user_has_role('admin'));
CREATE POLICY user_roles_admin_delete ON public.user_roles FOR DELETE TO authenticated
    USING (public.current_user_has_role('admin'));

-- 4.3 documents ----------------------------------------------------------------
GRANT SELECT, DELETE ON public.documents TO authenticated;
GRANT INSERT (student_id, type, file_path, uploaded_by) ON public.documents TO authenticated;
CREATE POLICY documents_select_own   ON public.documents FOR SELECT TO authenticated
    USING (student_id = auth.uid());
CREATE POLICY documents_select_staff ON public.documents FOR SELECT TO authenticated
    USING (public.is_staff());
CREATE POLICY documents_insert_own   ON public.documents FOR INSERT TO authenticated
    WITH CHECK (student_id = auth.uid() AND uploaded_by = auth.uid());
CREATE POLICY documents_delete_own   ON public.documents FOR DELETE TO authenticated
    USING (student_id = auth.uid());

-- 4.4 scholarship_applications --------------------------------------------------
GRANT SELECT ON public.scholarship_applications TO authenticated;
GRANT INSERT (student_id, status, nsp_details) ON public.scholarship_applications TO authenticated;
GRANT UPDATE (status, coordinator_remarks, admin_remarks) ON public.scholarship_applications TO authenticated;
CREATE POLICY sa_select_own   ON public.scholarship_applications FOR SELECT TO authenticated
    USING (student_id = auth.uid());
CREATE POLICY sa_select_staff ON public.scholarship_applications FOR SELECT TO authenticated
    USING (public.is_staff());
CREATE POLICY sa_insert_own   ON public.scholarship_applications FOR INSERT TO authenticated
    WITH CHECK (student_id = auth.uid() AND status = 'submitted');
-- NB: permissive WITH CHECKs are OR-ed across policies, so each one repeats its role test.
CREATE POLICY sa_update_coordinator ON public.scholarship_applications FOR UPDATE TO authenticated
    USING (public.current_user_has_role('faculty') AND status IN ('submitted', 'pending'))
    WITH CHECK (public.current_user_has_role('faculty')
                AND status IN ('coordinator_approved', 'coordinator_rejected', 'needs_correction'));
CREATE POLICY sa_update_admin ON public.scholarship_applications FOR UPDATE TO authenticated
    USING (public.current_user_has_role('admin'))
    WITH CHECK (public.current_user_has_role('admin')
                AND status IN ('admin_approved', 'admin_rejected', 'approved', 'rejected', 'needs_correction'));

-- 4.5 scholarship_application_documents -----------------------------------------
GRANT SELECT, INSERT ON public.scholarship_application_documents TO authenticated;
CREATE POLICY sad_select_own   ON public.scholarship_application_documents FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.scholarship_applications a
                   WHERE a.id = application_id AND a.student_id = auth.uid()));
CREATE POLICY sad_select_staff ON public.scholarship_application_documents FOR SELECT TO authenticated
    USING (public.is_staff());
CREATE POLICY sad_insert_own   ON public.scholarship_application_documents FOR INSERT TO authenticated
    WITH CHECK (EXISTS (SELECT 1 FROM public.scholarship_applications a
                        WHERE a.id = application_id AND a.student_id = auth.uid()));

-- 4.6 certificate_requests --------------------------------------------------------
GRANT SELECT ON public.certificate_requests TO authenticated;
GRANT INSERT (student_id, type, payload) ON public.certificate_requests TO authenticated;
GRANT UPDATE (status, generated_pdf_url, completed_at) ON public.certificate_requests TO authenticated;
CREATE POLICY cr_select_own   ON public.certificate_requests FOR SELECT TO authenticated
    USING (student_id = auth.uid());
CREATE POLICY cr_select_staff ON public.certificate_requests FOR SELECT TO authenticated
    USING (public.is_staff());
CREATE POLICY cr_insert_own   ON public.certificate_requests FOR INSERT TO authenticated
    WITH CHECK (student_id = auth.uid());
CREATE POLICY cr_update_admin ON public.certificate_requests FOR UPDATE TO authenticated
    USING (public.current_user_has_role('admin'))
    WITH CHECK (public.current_user_has_role('admin'));

-- 4.7 support_tickets -------------------------------------------------------------
GRANT SELECT ON public.support_tickets TO authenticated;
GRANT INSERT (student_id, query) ON public.support_tickets TO authenticated;
GRANT UPDATE (status, answer, resolved_at) ON public.support_tickets TO authenticated;
CREATE POLICY st_select_own   ON public.support_tickets FOR SELECT TO authenticated
    USING (student_id = auth.uid());
CREATE POLICY st_select_staff ON public.support_tickets FOR SELECT TO authenticated
    USING (public.is_staff());
CREATE POLICY st_insert_own   ON public.support_tickets FOR INSERT TO authenticated
    WITH CHECK (student_id = auth.uid());
CREATE POLICY st_update_staff ON public.support_tickets FOR UPDATE TO authenticated
    USING (public.is_staff())
    WITH CHECK (public.is_staff());

-- 4.8 calendar_events -------------------------------------------------------------
GRANT SELECT, DELETE ON public.calendar_events TO authenticated;
GRANT INSERT (title, event_date, category, created_by) ON public.calendar_events TO authenticated;
CREATE POLICY ce_select_all   ON public.calendar_events FOR SELECT TO authenticated USING (true);
CREATE POLICY ce_admin_insert ON public.calendar_events FOR INSERT TO authenticated
    WITH CHECK (public.current_user_has_role('admin') AND created_by = auth.uid());
CREATE POLICY ce_admin_delete ON public.calendar_events FOR DELETE TO authenticated
    USING (public.current_user_has_role('admin'));

-- 4.9 faqs --------------------------------------------------------------------------
GRANT SELECT ON public.faqs TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.faqs TO authenticated;
CREATE POLICY faqs_select_all  ON public.faqs FOR SELECT TO authenticated USING (true);
CREATE POLICY faqs_admin_insert ON public.faqs FOR INSERT TO authenticated
    WITH CHECK (public.current_user_has_role('admin'));
CREATE POLICY faqs_admin_update ON public.faqs FOR UPDATE TO authenticated
    USING (public.current_user_has_role('admin')) WITH CHECK (public.current_user_has_role('admin'));
CREATE POLICY faqs_admin_delete ON public.faqs FOR DELETE TO authenticated
    USING (public.current_user_has_role('admin'));

-- 4.10 print bundles (admin only; public QR verification goes through a server function
--      that returns a minimal, PII-free projection — there is NO anon access) -------
GRANT SELECT, INSERT, UPDATE, DELETE ON public.print_bundles TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.print_bundle_items TO authenticated;
CREATE POLICY pb_admin_all  ON public.print_bundles FOR ALL TO authenticated
    USING (public.current_user_has_role('admin')) WITH CHECK (public.current_user_has_role('admin'));
CREATE POLICY pbi_admin_all ON public.print_bundle_items FOR ALL TO authenticated
    USING (public.current_user_has_role('admin')) WITH CHECK (public.current_user_has_role('admin'));

-- 4.11 No-Dues ------------------------------------------------------------------------
GRANT SELECT ON public.no_dues_departments TO authenticated;
CREATE POLICY ndd_select_all ON public.no_dues_departments FOR SELECT TO authenticated USING (true);

GRANT SELECT ON public.staff_departments TO authenticated;
CREATE POLICY sd_select_self_or_admin ON public.staff_departments FOR SELECT TO authenticated
    USING (profile_id = auth.uid() OR public.current_user_has_role('admin'));

GRANT SELECT ON public.no_dues_requests TO authenticated;
CREATE POLICY ndr_select_own   ON public.no_dues_requests FOR SELECT TO authenticated
    USING (student_id = auth.uid());
CREATE POLICY ndr_select_staff ON public.no_dues_requests FOR SELECT TO authenticated
    USING (public.is_staff());

GRANT SELECT ON public.no_dues_checkpoints TO authenticated;
GRANT UPDATE (status, due_amount, remarks) ON public.no_dues_checkpoints TO authenticated;
CREATE POLICY ndc_select_own   ON public.no_dues_checkpoints FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.no_dues_requests r
                   WHERE r.id = request_id AND r.student_id = auth.uid()));
CREATE POLICY ndc_select_staff ON public.no_dues_checkpoints FOR SELECT TO authenticated
    USING (public.is_staff());
-- The Student Section checkpoint is only ever completed by the OTP hand-over flow (service role).
CREATE POLICY ndc_update_department ON public.no_dues_checkpoints FOR UPDATE TO authenticated
    USING (department_key <> 'student_section' AND public.can_clear_department(department_key))
    WITH CHECK (department_key <> 'student_section' AND public.can_clear_department(department_key));

-- otp_challenges / rate_limit_events: RLS on, no policies, no grants => service role only.

-- -----------------------------------------------------------------------------
-- 5. STORAGE — private `documents` bucket (no storage.objects policies => no direct
--    client access; every read is a short-lived signed URL minted server-side)
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('documents', 'documents', false, 10485760, ARRAY['application/pdf', 'image/png', 'image/jpeg'])
ON CONFLICT (id) DO UPDATE
   SET public = false,
       file_size_limit = EXCLUDED.file_size_limit,
       allowed_mime_types = EXCLUDED.allowed_mime_types;

-- -----------------------------------------------------------------------------
-- 6. DEMO SEED DATA  - 100% fictional (generated by tools/make-public.py)
-- -----------------------------------------------------------------------------
-- Never load this into a production project: every demo account has a guessable password
-- (its date of birth, DD-MM-YYYY - see README "Demo data").

CREATE TEMP TABLE _seed_users (
    id uuid, computer_code text, enrollment_code text, full_name text, email text, contact_number text,
    role public.app_role, branch text, batch_year smallint, sem smallint, caste_category text, dob date
) ON COMMIT DROP;
INSERT INTO _seed_users VALUES
    ('7a63c7ff-201c-5973-816f-52aee3c9e729'::uuid, '90001', 'DEMO24DS0001', 'Demo Student 01', 'demo.student01@example.com', NULL, 'student'::public.app_role, 'CSE DS', 2024::smallint, 5::smallint, 'general', '2005-01-01'::date),
    ('95d17739-e01d-59d0-80ee-02a88d29aabe'::uuid, '90002', 'DEMO24DS0002', 'Demo Student 02', 'demo.student02@example.com', NULL, 'student'::public.app_role, 'CSE DS', 2024::smallint, 5::smallint, 'obc', '2005-01-02'::date),
    ('09306d01-d1d3-5c11-897d-41256c7eddb1'::uuid, '90003', 'DEMO24DS0003', 'Demo Student 03', 'demo.student03@example.com', NULL, 'student'::public.app_role, 'CSE DS', 2024::smallint, 5::smallint, 'sc', '2005-01-03'::date),
    ('2310ea8f-7579-5b8a-9b1a-2da25917e1a5'::uuid, '90004', 'DEMO24DS0004', 'Demo Student 04', 'demo.student04@example.com', NULL, 'student'::public.app_role, 'CSE DS', 2024::smallint, 5::smallint, 'general', '2005-01-04'::date),
    ('2ddd960e-71ae-5f72-a824-1733e4d7ce5c'::uuid, '90005', 'DEMO24DS0005', 'Demo Student 05', 'demo.student05@example.com', NULL, 'student'::public.app_role, 'CSE DS', 2024::smallint, 5::smallint, 'obc', '2005-01-05'::date),
    ('ce5bd420-c04f-538e-b46f-26d4ac6b8c77'::uuid, '90006', 'DEMO24DS0006', 'Demo Student 06', 'demo.student06@example.com', NULL, 'student'::public.app_role, 'CSE DS', 2024::smallint, 5::smallint, 'st', '2005-01-06'::date),
    ('3e56e7b2-d198-596a-8400-3c08a42f9d6f'::uuid, '90007', 'DEMO24DS0007', 'Demo Student 07', 'demo.student07@example.com', NULL, 'student'::public.app_role, 'CSE DS', 2024::smallint, 5::smallint, 'general', '2005-01-07'::date),
    ('02f10dd4-53b2-56da-ae44-762bfa11fcdd'::uuid, '90008', 'DEMO24DS0008', 'Demo Student 08', 'demo.student08@example.com', NULL, 'student'::public.app_role, 'CSE DS', 2024::smallint, 5::smallint, 'ews', '2005-01-08'::date),
    ('584b0bf8-7758-5467-8cae-5a528942e815'::uuid, '90009', 'DEMO24DS0009', 'Demo Student 09', 'demo.student09@example.com', NULL, 'student'::public.app_role, 'CSE DS', 2024::smallint, 5::smallint, 'obc', '2005-01-09'::date),
    ('f026b463-6bac-5fa4-a74f-a8e9be948f88'::uuid, '90010', 'DEMO24DS0010', 'Demo Student 10', 'demo.student10@example.com', NULL, 'student'::public.app_role, 'CSE DS', 2024::smallint, 5::smallint, 'sc', '2005-01-10'::date),
    ('fcd9eada-b528-526a-a017-d18f9aa7148c'::uuid, '90011', NULL, 'Demo Student 11', 'demo.student11@example.com', NULL, 'student'::public.app_role, 'CSE DS', 2024::smallint, 5::smallint, 'general', '2005-01-11'::date),
    ('02bf14ac-1e9d-5c0c-a23b-2844d558cbfb'::uuid, '90012', NULL, 'Demo Student 12', 'demo.student12@example.com', NULL, 'student'::public.app_role, 'CSE DS', 2024::smallint, 5::smallint, 'obc', '2005-01-12'::date),
    ('c910d2fc-2d70-552f-a882-5209e394cfca'::uuid, 'FAC001', NULL, 'Demo Faculty - Dept. Library', 'fac001@example.com', NULL, 'faculty'::public.app_role, NULL, NULL::smallint, NULL::smallint, NULL, '1980-01-01'::date),
    ('513b5206-ac70-51e1-bc28-115afce9c988'::uuid, 'FAC002', NULL, 'Demo Faculty - Training & Placement', 'fac002@example.com', NULL, 'faculty'::public.app_role, NULL, NULL::smallint, NULL::smallint, NULL, '1980-01-01'::date),
    ('afd1a56e-1e59-58f7-9fad-b7088f6edd55'::uuid, 'ADMIN001', NULL, 'Demo Admin One', 'admin001@example.com', NULL, 'admin'::public.app_role, NULL, NULL::smallint, NULL::smallint, NULL, '1990-01-01'::date),
    ('f7b2ecd0-991b-58cf-908a-84f498ca3f1d'::uuid, 'ADMIN002', NULL, 'Demo Admin Two', 'admin002@example.com', NULL, 'admin'::public.app_role, NULL, NULL::smallint, NULL::smallint, NULL, '1990-01-01'::date);

-- auth.users: default password is the date of birth as DD-MM-YYYY (bcrypt-hashed)
INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
)
SELECT
    '00000000-0000-0000-0000-000000000000'::uuid, s.id, 'authenticated', 'authenticated',
    lower(coalesce(s.enrollment_code, s.computer_code)) || '@studentdesk.local',
    crypt(to_char(s.dob, 'DD-MM-YYYY'), gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('full_name', s.full_name, 'computer_code', s.computer_code),
    now(), now(), '', '', '', ''
FROM _seed_users s;

INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
SELECT
    gen_random_uuid(), s.id,
    jsonb_build_object('sub', s.id::text,
                       'email', lower(coalesce(s.enrollment_code, s.computer_code)) || '@studentdesk.local',
                       'email_verified', true, 'phone_verified', false),
    'email', s.id::text, now(), now(), now()
FROM _seed_users s;

INSERT INTO public.profiles
    (id, computer_code, enrollment_code, full_name, email, contact_number, role, branch,
     batch_year, sem, caste_category, dob, must_change_password)
SELECT id, computer_code, enrollment_code, full_name, email, contact_number, role, branch,
       batch_year, sem, caste_category, dob, true
FROM _seed_users;

INSERT INTO public.user_roles (user_id, role)
SELECT id, role FROM _seed_users;

-- No-Dues checkpoint departments (static metadata, stored once)
INSERT INTO public.no_dues_departments (key, name, sort_order, is_gating, is_conditional) VALUES
    ('dept_library', 'Department Library', 1, true, false),
    ('tnp', 'Training & Placement (T&P)', 2, true, false),
    ('sports', 'Sports Department', 3, true, false),
    ('dept_office', 'Department Office', 4, true, false),
    ('hod', 'Head of Department (HOD)', 5, true, false),
    ('central_library', 'Central IES Library', 6, true, false),
    ('transport', 'Transport (if applicable)', 7, true, true),
    ('hostel', 'Girls / Boys Hostel (if applicable)', 8, true, true),
    ('accounts', 'Accounts Section (Fee clearance)', 9, true, false),
    ('student_section', 'Student Section (Final Marksheet Counter)', 10, false, false);

-- Which faculty coordinator clears which checkpoint (ASSUMED split — edit as needed; admins can clear all)
INSERT INTO public.staff_departments (profile_id, department_key)
SELECT p.id, v.department_key FROM (VALUES
    ('FAC001', 'dept_library'),
    ('FAC001', 'tnp'),
    ('FAC001', 'sports'),
    ('FAC001', 'dept_office'),
    ('FAC001', 'hod'),
    ('FAC002', 'central_library'),
    ('FAC002', 'transport'),
    ('FAC002', 'hostel'),
    ('FAC002', 'accounts')
) AS v(computer_code, department_key) JOIN public.profiles p ON p.computer_code = v.computer_code;

-- FAQs (keywords derived from the question + category, stored as text[])
INSERT INTO public.faqs (question, answer, category, keywords) VALUES
    ('How do I log in to StudentDesk?', 'Enter your Computer Code and registered Password on the StudentDesk app or portal to log in.', 'Login & Profile', ARRAY['log', 'studentdesk', 'login', 'profile']::text[]),
    ('Where can I find my Computer Code?', 'You can find your Computer Code on your college ID card, fee receipt, or admission documents.', 'Login & Profile', ARRAY['find', 'computer', 'code', 'login', 'profile']::text[]),
    ('What should I do if my login fails?', 'Check your Computer Code and Password. If the issue continues, click ''Forgot Password'' or contact the Admin.', 'Login & Profile', ARRAY['login', 'fails', 'profile']::text[]),
    ('How do I correct incorrect profile details?', 'Click the ''Request Correction'' option in the Profile section or contact your Department Coordinator.', 'Login & Profile', ARRAY['correct', 'incorrect', 'profile', 'details', 'login']::text[]),
    ('Which scholarships are available?', 'Various scholarship schemes like Post Matric, MMVY, and Merit-Cum-Means are available on the portal.', 'Scholarship', ARRAY['scholarships', 'available', 'scholarship']::text[]),
    ('How do I check my scholarship eligibility?', 'Check the eligibility criteria and guidelines listed under each scheme in the Scholarship section.', 'Scholarship', ARRAY['check', 'scholarship', 'eligibility']::text[]),
    ('Which documents are required?', 'Aadhaar Card, Income Certificate, Caste Certificate, Marksheets, and Bank Passbook are required.', 'Scholarship', ARRAY['documents', 'required', 'scholarship']::text[]),
    ('Where can I check the last date to submit the application?', 'Last dates are displayed on the Scholarship dashboard and in the Important Notices section.', 'Scholarship', ARRAY['check', 'last', 'date', 'submit', 'application', 'scholarship']::text[]),
    ('How do I apply on the scholarship portal?', 'Go to the Scholarship tab, select your preferred scheme, fill out the form, and upload the required documents.', 'Scholarship', ARRAY['apply', 'scholarship', 'portal']::text[]),
    ('What do pending, verified, or rejected application statuses mean?', 'Pending means under review; Verified means approved by college/admin; Rejected means there is an error or missing document.', 'Scholarship', ARRAY['pending', 'verified', 'rejected', 'application', 'statuses', 'mean', 'scholarship']::text[]),
    ('How do I upload documents?', 'Go to the Documents Locker section, click ''Upload New Document'', select the file, and save it.', 'Documents Locker', ARRAY['upload', 'documents', 'locker']::text[]),
    ('Which file formats and sizes are allowed?', 'PDF, JPG, and PNG formats are allowed, and the file size must be less than 2MB.', 'Documents Locker', ARRAY['file', 'formats', 'sizes', 'allowed', 'documents', 'locker']::text[]),
    ('What if I uploaded the wrong file?', 'Click the ''Delete'' or ''Replace'' icon next to the uploaded document and upload the correct file.', 'Documents Locker', ARRAY['uploaded', 'wrong', 'file', 'documents', 'locker']::text[]),
    ('Where can I check my document verification status?', 'The status (Verified/Pending/Rejected) is displayed next to each document in the Documents Locker dashboard.', 'Documents Locker', ARRAY['check', 'document', 'verification', 'status', 'documents', 'locker']::text[]),
    ('How do I replace an uploaded document?', 'Click ''Replace Document'' in the Document section, choose the new file, and upload it.', 'Documents Locker', ARRAY['replace', 'uploaded', 'document', 'documents', 'locker']::text[]),
    ('How do I request a Bonafide Certificate?', 'Click the ''Apply for Bonafide'' button in the Certificates section, select the reason, and submit.', 'Certificates & Requests', ARRAY['request', 'bonafide', 'certificate', 'certificates', 'requests']::text[]),
    ('How do I check my certificate request status?', 'You can track real-time status under the ''Request History'' section in the Certificates tab.', 'Certificates & Requests', ARRAY['check', 'certificate', 'request', 'status', 'certificates', 'requests']::text[]),
    ('How long does it take to issue a certificate?', 'It usually takes 2 to 3 working days for a request to be verified and issued.', 'Certificates & Requests', ARRAY['long', 'take', 'issue', 'certificate', 'certificates', 'requests']::text[]),
    ('What should I do if my request gets rejected?', 'Read the rejection remark, make the necessary corrections, and re-apply with updated details or documents.', 'Certificates & Requests', ARRAY['request', 'gets', 'rejected', 'certificates', 'requests']::text[]),
    ('Where can I check exam dates?', 'Mid-term and end-term exam schedules are available under the Exam Schedule tab in the Academic Calendar section.', 'Academic Calendar', ARRAY['check', 'exam', 'dates', 'academic', 'calendar']::text[]),
    ('Where can I find internal and external exam schedules?', 'The exam timetable is uploaded in the Academic Calendar section of the dashboard.', 'Academic Calendar', ARRAY['find', 'internal', 'external', 'exam', 'schedules', 'academic', 'calendar']::text[]),
    ('Where can I view assignment and practical deadlines?', 'Deadlines are displayed in the Academic Calendar and on the respective Subject Dashboards.', 'Academic Calendar', ARRAY['view', 'assignment', 'practical', 'deadlines', 'academic', 'calendar']::text[]),
    ('Where can I find college holidays and important dates?', 'A complete list of holidays and official college events is available in the Academic Calendar section.', 'Academic Calendar', ARRAY['find', 'college', 'holidays', 'important', 'dates', 'academic', 'calendar']::text[]),
    ('What does Admin Verification mean?', 'It means your submitted application or document is being reviewed and approved by the college administration.', 'Admin Verification & Tracking', ARRAY['admin', 'verification', 'mean', 'tracking']::text[]),
    ('What should I do if there is an objection during verification?', 'Check the objection remark, correct the specified detail or document, and resubmit it.', 'Admin Verification & Tracking', ARRAY['objection', 'during', 'verification', 'admin', 'tracking']::text[]),
    ('How do I view the current status of my application?', 'Enter your Application ID in the Tracking tab or check your main Dashboard.', 'Admin Verification & Tracking', ARRAY['view', 'current', 'status', 'application', 'admin', 'verification', 'tracking']::text[]),
    ('What is the difference between college verification and scholarship portal approval?', 'College verification is campus-level approval, while portal approval is government state-level processing.', 'Admin Verification & Tracking', ARRAY['difference', 'between', 'college', 'verification', 'scholarship', 'portal', 'approval', 'admin', 'tracking']::text[]),
    ('Where can I find the timetable?', 'You can view your daily class schedule under the ''Class Timetable'' tab in the General Info section.', 'General College Information', ARRAY['find', 'timetable', 'general', 'college', 'information']::text[]),
    ('How do I contact faculty or department coordinators?', 'Contact emails and cabin numbers for all coordinators are listed in the Faculty Directory section.', 'General College Information', ARRAY['contact', 'faculty', 'department', 'coordinators', 'general', 'college', 'information']::text[]),
    ('Whom should I contact for fee receipts or college IDs?', 'Contact the Accounts section or the Admin Office desk.', 'General College Information', ARRAY['contact', 'fee', 'receipts', 'college', 'ids', 'general', 'information']::text[]),
    ('Where can I check college notices and announcements?', 'Latest updates are available in the ''Announcements'' tab and the Notice Board section of the app.', 'General College Information', ARRAY['check', 'college', 'notices', 'announcements', 'general', 'information']::text[]),
    ('What should I do if the chatbot cannot solve my query?', 'Click ''Raise a Ticket'' and submit your issue with details to the support team.', 'Help & Support', ARRAY['chatbot', 'cannot', 'solve', 'query', 'help', 'support']::text[]),
    ('How do I raise a support ticket?', 'Go to Help & Support, click ''New Ticket'', select the category, and submit your issue.', 'Help & Support', ARRAY['raise', 'support', 'ticket', 'help']::text[]),
    ('How can I check my ticket status?', 'Check ''My Tickets'' under the Help & Support section to view the current status and responses.', 'Help & Support', ARRAY['check', 'ticket', 'status', 'help', 'support']::text[]),
    ('Where can I report an urgent scholarship issue?', 'Submit a priority ticket directly using the ''Urgent Support / Nodal Officer'' option in the Scholarship section.', 'Help & Support', ARRAY['report', 'urgent', 'scholarship', 'issue', 'help', 'support']::text[]);

-- Scholarship applications (fictional)
INSERT INTO public.scholarship_applications
    (id, student_id, status, nsp_details, coordinator_remarks, admin_remarks, created_at, updated_at)
SELECT v.id::uuid, p.id, v.status, v.nsp_details::jsonb, v.coordinator_remarks, v.admin_remarks,
       v.created_at::timestamptz, v.updated_at::timestamptz
FROM (VALUES
    ('efc7016b-935a-553a-8446-ad6bc8fd0652', '90001', 'pending', '{"nsp_status_note": "Scheme selected: Post Matric Scholarship", "scheme": "Post Matric Scholarship"}', 'Awaiting review', 'Documents under review', '2026-08-03T00:00:00+05:30', '2026-08-04T00:00:00+05:30'),
    ('65113641-a9f4-5805-a127-33d085fd0940', '90002', 'under_review', '{"nsp_status_note": "Scheme selected: Merit Cum Means", "scheme": "Merit Cum Means"}', 'Documents verified successfully', 'Documents under review', '2026-08-06T00:00:00+05:30', '2026-08-07T00:00:00+05:30'),
    ('ba9bfc21-1ae5-5d4f-b7eb-9d2b046d581e', '90003', 'needs_correction', '{"nsp_status_note": "Scheme selected: Post Matric Scholarship", "scheme": "Post Matric Scholarship"}', 'Income certificate discrepancy noted', 'Please upload a valid caste certificate', '2026-08-09T00:00:00+05:30', '2026-08-10T00:00:00+05:30'),
    ('5a292d42-4ee3-5913-a20f-8b0abee2fc33', '90004', 'approved', '{"nsp_status_note": "Scheme selected: Merit Cum Means", "scheme": "Merit Cum Means"}', 'Aadhaar details verified', 'Approved and sent to treasury', '2026-08-12T00:00:00+05:30', '2026-08-13T00:00:00+05:30'),
    ('92f47671-4e96-5314-9013-8f310482a420', '90005', 'rejected', '{"nsp_status_note": "Scheme selected: Post Matric Scholarship", "scheme": "Post Matric Scholarship"}', 'Awaiting review', 'Documents under review', '2026-08-15T00:00:00+05:30', '2026-08-16T00:00:00+05:30'),
    ('c9c1ecd6-29fd-5d67-a4a3-674255d98ffb', '90006', 'pending', '{"nsp_status_note": "Scheme selected: Merit Cum Means", "scheme": "Merit Cum Means"}', 'Verified and forwarded to admin', 'Documents under review', '2026-08-18T00:00:00+05:30', '2026-08-19T00:00:00+05:30')
) AS v(id, code, status, nsp_details, coordinator_remarks, admin_remarks, created_at, updated_at)
JOIN public.profiles p ON p.computer_code = v.code;

-- Certificate requests (fictional)
INSERT INTO public.certificate_requests (id, student_id, type, status, payload, generated_pdf_url, requested_at, completed_at)
SELECT v.id::uuid, p.id, v.type, v.status, v.payload::jsonb, v.generated_pdf_url, v.requested_at::timestamptz, v.completed_at::timestamptz
FROM (VALUES
    ('01752622-494c-5720-81fc-fe68d4dab404', '90001', 'bonafide', 'completed', '{"purpose": "Scholarship application"}', 'certificates/DEMO001.pdf', '2026-08-10T10:00:00+05:30', '2026-08-12T12:00:00+05:30'),
    ('8c3d7bae-63eb-5273-81fe-9dbb2bba0f6c', '90001', 'attendance', 'pending', '{"purpose": "Official documentation"}', NULL, '2026-08-23T11:00:00+05:30', NULL),
    ('09bac312-0d59-54f7-b5f9-7892e4afcebf', '90002', 'character', 'in_progress', '{"purpose": "Higher studies"}', NULL, '2026-08-14T11:00:00+05:30', NULL),
    ('eb95a077-9140-5cbf-99c6-6f0d7b688f85', '90003', 'bonafide', 'rejected', '{"purpose": "Bank account opening"}', NULL, '2026-08-18T11:00:00+05:30', NULL)
) AS v(id, code, type, status, payload, generated_pdf_url, requested_at, completed_at)
JOIN public.profiles p ON p.computer_code = v.code;

-- Support tickets (fictional)
INSERT INTO public.support_tickets (id, student_id, query, status, answer, created_at, resolved_at)
SELECT v.id::uuid, p.id, v.query, v.status, v.answer, v.created_at::timestamptz, v.resolved_at::timestamptz
FROM (VALUES
    ('814bd20a-ea2a-5163-b079-a7aa37e380fb', '90001', 'My scholarship application is not showing in my dashboard.', 'resolved', 'Please check your application details. If the problem continues, submit a support ticket for review.', '2026-09-09T00:00:00+05:30', '2026-09-11T00:00:00+05:30'),
    ('f97d37d8-47c2-5faa-86a6-e92531f1add3', '90002', 'My documents are uploaded, but the status is still pending.', 'resolved', 'Your documents may still be under review. Please wait for verification or contact the coordinator.', '2026-09-08T00:00:00+05:30', '2026-09-08T00:00:00+05:30'),
    ('c80ac1f0-f073-5913-b7c3-4a36b46fb90e', '90003', 'I cannot download my submitted application or receipt.', 'in_progress', 'Your ticket is under review by the support team.', '2026-09-12T00:00:00+05:30', NULL),
    ('79d9e946-cbd0-5126-913b-c0bc823d06bf', '90004', 'I need a certificate urgently for a scholarship application.', 'open', NULL, '2026-09-14T00:00:00+05:30', NULL)
) AS v(id, code, query, status, answer, created_at, resolved_at)
JOIN public.profiles p ON p.computer_code = v.code;

COMMIT;

-- -----------------------------------------------------------------------------
-- Quick checks (optional):
--   SELECT role, count(*) FROM public.profiles GROUP BY role;   -- student 12, faculty 2, admin 2
--   SELECT computer_code, year, sem FROM public.profiles LIMIT 3; -- year is derived: ceil(sem/2)
-- -----------------------------------------------------------------------------
