import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Idempotent alternative to the SQL seed. Loads every CSV-derived row through the Supabase
 * Admin API (auth users with DOB default passwords + profiles, roles, FAQs, scholarship
 * applications, certificate requests, support tickets, No-Dues departments).
 *
 * Locked down: requires the SEED_SECRET environment variable and a matching secret in the call.
 */
export const seedDemoData = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ secret: z.string().min(8).max(200) }).parse(input))
  .handler(async ({ data }) => {
    const expected = process.env["SEED_SECRET"];
    if (!expected) throw new Error("Seeding is disabled");
    // constant-time compare
    const a = new TextEncoder().encode(data.secret.padEnd(256));
    const b = new TextEncoder().encode(expected.padEnd(256));
    let diff = data.secret.length ^ expected.length;
    for (let i = 0; i < 256; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
    if (diff !== 0) throw new Error("Seeding is disabled");

    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const seed = await import("./seed-data.server");

    const emailOf = (u: { enrollment_code: string | null; computer_code: string }) =>
      `${(u.enrollment_code || u.computer_code).toLowerCase()}@studentdesk.local`;
    const passwordOf = (dob: string) => dob.split("-").reverse().join("-"); // DD-MM-YYYY

    // 1. auth users (parallel in small batches; skip the ones that already exist)
    const users = [...seed.SEED_USERS];
    let created = 0;
    for (let i = 0; i < users.length; i += 8) {
      await Promise.all(
        users.slice(i, i + 8).map(async (u) => {
          const { error } = await db.auth.admin.createUser({
            id: u.id,
            email: emailOf(u),
            password: passwordOf(u.dob),
            email_confirm: true,
            user_metadata: { full_name: u.full_name, computer_code: u.computer_code },
          });
          if (!error) created++;
          else if (!/already|registered|exists/i.test(error.message)) console.error("[seed] createUser", u.computer_code, error.message);
        }),
      );
    }

    // 2. profiles + roles (ignoreDuplicates => never overwrites changed passwords flags)
    const profiles = users.map((u) => ({
      id: u.id, computer_code: u.computer_code, enrollment_code: u.enrollment_code, full_name: u.full_name,
      email: u.email, contact_number: u.contact_number, role: u.role, branch: u.branch, batch_year: u.batch_year,
      sem: u.sem, caste_category: u.caste_category, dob: u.dob, must_change_password: true,
    }));
    const r1 = await db.from("profiles").upsert(profiles, { onConflict: "id", ignoreDuplicates: true });
    if (r1.error) throw new Error("Seeding profiles failed");
    const r2 = await db.from("user_roles").upsert(users.map((u) => ({ user_id: u.id, role: u.role })), { onConflict: "user_id,role", ignoreDuplicates: true });
    if (r2.error) throw new Error("Seeding roles failed");

    const idByCode = new Map<string, string>(users.map((u) => [u.computer_code as string, u.id as string]));

    // 3. No-Dues departments + staff assignments
    await db.from("no_dues_departments").upsert([...seed.SEED_DEPARTMENTS], { onConflict: "key", ignoreDuplicates: true });
    const staffRows = Object.entries(seed.SEED_STAFF_DEPARTMENTS).flatMap(([code, keys]) =>
      keys.map((department_key) => ({ profile_id: idByCode.get(code)!, department_key })),
    );
    await db.from("staff_departments").upsert(staffRows, { onConflict: "profile_id,department_key", ignoreDuplicates: true });

    // 4. FAQs
    const r3 = await db.from("faqs").upsert(seed.SEED_FAQS.map((f) => ({ ...f, keywords: [...f.keywords] })), { onConflict: "question", ignoreDuplicates: true });
    if (r3.error) throw new Error("Seeding FAQs failed");

    // 5. scholarship applications, certificate requests, support tickets (deterministic ids)
    const r4 = await db.from("scholarship_applications").upsert(
      seed.SEED_SCHOLARSHIPS.map(({ student_code, ...s }) => ({ ...s, nsp_details: s.nsp_details as never, student_id: idByCode.get(student_code)! })),
      { onConflict: "id", ignoreDuplicates: true },
    );
    if (r4.error) throw new Error("Seeding scholarship applications failed");
    const r5 = await db.from("certificate_requests").upsert(
      seed.SEED_CERTIFICATES.map(({ student_code, ...c }) => ({ ...c, payload: c.payload as never, student_id: idByCode.get(student_code)! })),
      { onConflict: "id", ignoreDuplicates: true },
    );
    if (r5.error) throw new Error("Seeding certificate requests failed");
    const r6 = await db.from("support_tickets").upsert(
      seed.SEED_TICKETS.map(({ student_code, ...t }) => ({ ...t, student_id: idByCode.get(student_code)! })),
      { onConflict: "id", ignoreDuplicates: true },
    );
    if (r6.error) throw new Error("Seeding support tickets failed");

    return { seeded: true, usersCreated: created, usersTotal: users.length };
  });
