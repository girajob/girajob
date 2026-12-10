// @vitest-environment node
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";

// Read-only regression check against a job explicitly supplied by the runner.
const sessionPath = process.env["TEST_OWNER_SESSION"];
const job = process.env["TEST_CONFLICT_JOB"];
const application = process.env["TEST_CONFLICT_APPLICATION"];
const url = process.env["VITE_SUPABASE_URL"];
const key = process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];

describe.skipIf(!sessionPath || !job || !application || !url || !key)("applicant conflict consistency", () => {
  it("preserves the current no-conflict result in the role list after recorded exits", async () => {
    if (!sessionPath || !job || !application || !url || !key) throw new Error("Missing read-only test configuration");
    const session = JSON.parse(readFileSync(sessionPath, "utf8")) as { access_token: string };
    const api = createClient<Database>(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${session.access_token}` } },
    });
    const [base, roles] = await Promise.all([
      api.rpc("job_applicants", { _job: job }),
      api.rpc("job_applicants_with_role", { _job: job }),
    ]);
    expect(base.error).toBeNull();
    expect(roles.error).toBeNull();
    const candidate = base.data?.find(row => row.application_id === application);
    expect(candidate).toBeDefined();
    expect(candidate?.has_conflict).toBe(false);
    expect(candidate?.conflict_note).toBeNull();
    const role = roles.data?.find(row => row !== null && typeof row === "object" && !Array.isArray(row) && row["application_id"] === application);
    expect(role).toMatchObject({ application_id: application, has_conflict: false, conflict_note: null });
  });
});