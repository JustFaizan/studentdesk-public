-- =============================================================================
-- StudentDesk — features update (PostgreSQL / Supabase)            2026-10-24
-- =============================================================================
-- NON-DESTRUCTIVE and re-runnable: it never drops app tables and never deletes users.
-- Run it on the existing project: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run.
--
--   1. OTP:      allow the new `password_reset` purpose (forgot-password flow); make sure the OTP helper
--                functions / indexes exist.
--   2. Profiles: add `course` and `religion` (locked registrar fields); flag every account that still has the
--                default password (date of birth) so it must change it at next sign-in.
--   3. Faculty:  10 coordinator accounts FAC001..FAC010, default password 01-01-1980.
--   4. No-Dues:  staff_departments rebuilt as a strict 1-to-1 map (FAC001 -> dept_library ... FAC010 -> student_section).
--   5. Storage:  `documents` bucket also accepts Word files (certificate format templates).
--   6. Profile:  student_profile_details + profile_change_requests (OCR-backed edits, approval queue) with RLS.
-- =============================================================================
BEGIN;

SET LOCAL search_path = public, extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- -----------------------------------------------------------------------------
-- 0. Options
-- -----------------------------------------------------------------------------
-- FAC001 and FAC002 already exist (and may have chosen their own passwords). Leave this FALSE to keep those
-- passwords. Set it to TRUE to force FAC001/FAC002 back to 01-01-1980 and make them change it again.
CREATE TEMP TABLE _opts (reset_existing_faculty_passwords boolean) ON COMMIT DROP;
INSERT INTO _opts VALUES (false);

-- -----------------------------------------------------------------------------
-- 1. OTP purposes + helper functions
-- -----------------------------------------------------------------------------
DO $$
DECLARE c record;
BEGIN
    FOR c IN
        SELECT conname FROM pg_constraint
         WHERE conrelid = 'public.otp_challenges'::regclass
           AND contype = 'c'
           AND pg_get_constraintdef(oid) ILIKE '%purpose%'
    LOOP
        EXECUTE format('ALTER TABLE public.otp_challenges DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;

ALTER TABLE public.otp_challenges
    ADD CONSTRAINT otp_challenges_purpose_check
    CHECK (purpose IN ('password_change', 'password_reset', 'marksheet_handover'));

CREATE UNIQUE INDEX IF NOT EXISTS otp_one_active_challenge ON public.otp_challenges
    (user_id, purpose, coalesce(ref_id, '00000000-0000-0000-0000-000000000000'::uuid))
    WHERE consumed_at IS NULL;

CREATE OR REPLACE FUNCTION public.otp_register_attempt(p_id uuid, p_max smallint)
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

CREATE OR REPLACE FUNCTION public.issue_otp(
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

REVOKE EXECUTE ON FUNCTION public.otp_register_attempt(uuid, smallint) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.issue_otp(uuid, text, uuid, text, timestamptz, timestamptz, boolean) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.otp_register_attempt(uuid, smallint) TO service_role;
GRANT  EXECUTE ON FUNCTION public.issue_otp(uuid, text, uuid, text, timestamptz, timestamptz, boolean) TO service_role;

-- -----------------------------------------------------------------------------
-- 2. Profiles: locked registrar fields + default-password backfill
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS course   text,
    ADD COLUMN IF NOT EXISTS religion text;

UPDATE public.profiles SET course = 'B.Tech' WHERE role = 'student' AND course IS NULL;

-- Anyone whose password is STILL their date of birth (DD-MM-YYYY) must change it at the next sign-in,
-- even if an earlier version of the app cleared the flag.
UPDATE public.profiles p
   SET must_change_password = true
  FROM auth.users u
 WHERE u.id = p.id
   AND p.must_change_password = false
   AND u.encrypted_password = crypt(to_char(p.dob, 'DD-MM-YYYY'), u.encrypted_password);

-- -----------------------------------------------------------------------------
-- 3. Ten faculty coordinator accounts  (login: Computer Code FAC0xx / password 01-01-1980)
-- -----------------------------------------------------------------------------
-- The e-mail addresses below are PLACEHOLDERS following the existing <name>@ipsacademy.org pattern: password
-- reset / change codes are sent to them, so replace them with the real mailboxes
--   UPDATE public.profiles SET email = '...' WHERE computer_code = 'FAC005';
DO $$
DECLARE
    r        record;
    v_id     uuid;
    v_email  text;
    v_reset  boolean := (SELECT reset_existing_faculty_passwords FROM _opts);
BEGIN
    FOR r IN
        SELECT * FROM (VALUES
            ('FAC001', 'Demo Faculty - Dept. Library', 'fac001@example.com'),
            ('FAC002', 'Demo Faculty - Training & Placement', 'fac002@example.com'),
            ('FAC003', 'Demo Faculty - Sports', 'fac003@example.com'),
            ('FAC004', 'Demo Faculty - Dept. Office', 'fac004@example.com'),
            ('FAC005', 'Demo Faculty - HOD', 'fac005@example.com'),
            ('FAC006', 'Demo Faculty - Central Library', 'fac006@example.com'),
            ('FAC007', 'Demo Faculty - Transport', 'fac007@example.com'),
            ('FAC008', 'Demo Faculty - Hostel', 'fac008@example.com'),
            ('FAC009', 'Demo Faculty - Accounts', 'fac009@example.com'),
            ('FAC010', 'Demo Faculty - Student Section', 'fac010@example.com')
        ) AS t(code, name, mail)
    LOOP
        v_email := lower(r.code) || '@studentdesk.local';
        SELECT id INTO v_id FROM public.profiles WHERE computer_code = r.code;

        IF v_id IS NULL THEN
            SELECT id INTO v_id FROM auth.users WHERE email = v_email;
            IF v_id IS NULL THEN
                v_id := gen_random_uuid();
                INSERT INTO auth.users (
                    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                    confirmation_token, recovery_token, email_change_token_new, email_change
                ) VALUES (
                    '00000000-0000-0000-0000-000000000000'::uuid, v_id, 'authenticated', 'authenticated',
                    v_email, crypt('01-01-1980', gen_salt('bf')), now(),
                    '{"provider":"email","providers":["email"]}'::jsonb,
                    jsonb_build_object('full_name', r.name, 'computer_code', r.code),
                    now(), now(), '', '', '', ''
                );
                INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
                VALUES (
                    gen_random_uuid(), v_id,
                    jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
                    'email', v_id::text, now(), now(), now()
                );
            END IF;
            INSERT INTO public.profiles (id, computer_code, full_name, email, role, dob, must_change_password)
            VALUES (v_id, r.code, r.name, r.mail, 'faculty', DATE '1980-01-01', true);
        ELSE
            -- existing account (FAC001 / FAC002): only the display name is aligned; password and e-mail are kept
            UPDATE public.profiles SET full_name = r.name WHERE id = v_id;
            IF v_reset THEN
                UPDATE auth.users SET encrypted_password = crypt('01-01-1980', gen_salt('bf')), updated_at = now() WHERE id = v_id;
                UPDATE public.profiles SET must_change_password = true WHERE id = v_id;
            END IF;
        END IF;

        INSERT INTO public.user_roles (user_id, role) VALUES (v_id, 'faculty') ON CONFLICT DO NOTHING;
    END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 4. No-Dues: one faculty coordinator per department
-- -----------------------------------------------------------------------------
DELETE FROM public.staff_departments;
INSERT INTO public.staff_departments (profile_id, department_key)
SELECT p.id, v.department_key
  FROM (VALUES
        ('FAC001', 'dept_library'),
        ('FAC002', 'tnp'),
        ('FAC003', 'sports'),
        ('FAC004', 'dept_office'),
        ('FAC005', 'hod'),
        ('FAC006', 'central_library'),
        ('FAC007', 'transport'),
        ('FAC008', 'hostel'),
        ('FAC009', 'accounts'),
        ('FAC010', 'student_section')
  ) AS v(computer_code, department_key)
  JOIN public.profiles p ON p.computer_code = v.computer_code;

-- -----------------------------------------------------------------------------
-- 5. Storage: certificate format templates may be Word files too
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('documents', 'documents', false, 10485760, ARRAY[
    'application/pdf', 'image/png', 'image/jpeg',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
ON CONFLICT (id) DO UPDATE
   SET public = false,
       file_size_limit = EXCLUDED.file_size_limit,
       allowed_mime_types = EXCLUDED.allowed_mime_types;

-- -----------------------------------------------------------------------------
-- 6. Student profile: editable details + change-request approval queue
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END $$;

-- 6.1 editable, document-backed details (one row per student; written only by server functions)
CREATE TABLE IF NOT EXISTS public.student_profile_details (
    student_id          uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    permanent_address   text CHECK (char_length(permanent_address) <= 300),
    local_address       text CHECK (char_length(local_address) <= 300),
    father_name         text CHECK (char_length(father_name) <= 100),
    mother_name         text CHECK (char_length(mother_name) <= 100),
    parent_contact      text CHECK (parent_contact ~ '^\+?[0-9][0-9 ]{8,14}[0-9]$'),
    guardian_name       text CHECK (char_length(guardian_name) <= 100),
    guardian_relation   text CHECK (char_length(guardian_relation) <= 50),
    guardian_contact    text CHECK (guardian_contact ~ '^\+?[0-9][0-9 ]{8,14}[0-9]$'),
    blood_group         text CHECK (blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
    tenth_school        text CHECK (char_length(tenth_school) <= 150),
    tenth_board         text CHECK (char_length(tenth_board) <= 100),
    tenth_percentage    numeric(5, 2) CHECK (tenth_percentage BETWEEN 0 AND 100),
    twelfth_school      text CHECK (char_length(twelfth_school) <= 150),
    twelfth_board       text CHECK (char_length(twelfth_board) <= 100),
    twelfth_percentage  numeric(5, 2) CHECK (twelfth_percentage BETWEEN 0 AND 100),
    updated_at          timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS student_profile_details_updated_at ON public.student_profile_details;
CREATE TRIGGER student_profile_details_updated_at
    BEFORE UPDATE ON public.student_profile_details
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6.2 change requests
CREATE TABLE IF NOT EXISTS public.profile_change_requests (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    requested_changes jsonb NOT NULL CHECK (jsonb_typeof(requested_changes) = 'object'),
    previous_values   jsonb NOT NULL DEFAULT '{}'::jsonb,
    ocr_raw_text      text CHECK (char_length(ocr_raw_text) <= 30000),
    ocr_matches       jsonb NOT NULL DEFAULT '{}'::jsonb,   -- per field: did the proof text support the value?
    proof_type        text NOT NULL CHECK (proof_type IN ('electricity_bill', 'domicile_certificate', 'marksheet', 'id_card')),
    proof_file_path   text NOT NULL,
    requires_approval boolean NOT NULL,                      -- true = student edited / overrode what the proof shows
    status            text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    reviewer_id       uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewer_remarks  text CHECK (char_length(reviewer_remarks) <= 500),
    created_at        timestamptz NOT NULL DEFAULT now(),
    reviewed_at       timestamptz,
    CONSTRAINT profile_change_review_consistent CHECK ((status = 'pending') = (reviewed_at IS NULL))
);
CREATE INDEX IF NOT EXISTS profile_change_requests_status_idx  ON public.profile_change_requests (status, created_at);
CREATE INDEX IF NOT EXISTS profile_change_requests_student_idx ON public.profile_change_requests (student_id, created_at DESC);

-- 6.3 RLS + privileges: students read their own rows, staff read all; every write goes through
--     server functions (service role) after the acting user was verified from the JWT.
ALTER TABLE public.student_profile_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_change_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.student_profile_details, public.profile_change_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.student_profile_details, public.profile_change_requests TO authenticated;
GRANT ALL    ON public.student_profile_details, public.profile_change_requests TO service_role;

DROP POLICY IF EXISTS spd_select_own   ON public.student_profile_details;
DROP POLICY IF EXISTS spd_select_staff ON public.student_profile_details;
CREATE POLICY spd_select_own   ON public.student_profile_details FOR SELECT TO authenticated
    USING (student_id = auth.uid());
CREATE POLICY spd_select_staff ON public.student_profile_details FOR SELECT TO authenticated
    USING (public.is_staff());

DROP POLICY IF EXISTS pcr_select_own   ON public.profile_change_requests;
DROP POLICY IF EXISTS pcr_select_staff ON public.profile_change_requests;
CREATE POLICY pcr_select_own   ON public.profile_change_requests FOR SELECT TO authenticated
    USING (student_id = auth.uid());
CREATE POLICY pcr_select_staff ON public.profile_change_requests FOR SELECT TO authenticated
    USING (public.is_staff());

-- Make PostgREST pick up the new tables / columns immediately.
NOTIFY pgrst, 'reload schema';

COMMIT;

-- -----------------------------------------------------------------------------
-- Quick checks (optional):
--   SELECT p.computer_code, p.full_name, sd.department_key
--     FROM public.staff_departments sd JOIN public.profiles p ON p.id = sd.profile_id ORDER BY 1;   -- 10 rows, 1-to-1
--   SELECT count(*) FROM public.profiles WHERE role = 'faculty';                                   -- >= 10
--   SELECT count(*) FROM public.profiles WHERE must_change_password;                               -- accounts still on a default password
-- -----------------------------------------------------------------------------
