<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Architecture rules
- Critical business actions (apply, hire, status changes, QR verify, admin stats) live in SECURITY DEFINER SQL functions called via supabase.rpc — they enforce permissions, conflicts and concurrency server-side.
- Roles live only in public.user_roles; admin is granted manually server-side, never from the UI.
- All uploaded files use private buckets (`media`, `documents`) with signed URLs, because the workspace blocks public buckets.
- Signed-in areas live under src/routes/_authenticated/{profissional,contratante,admin} with a role check in each layout's beforeLoad.
- Contractor analytics: event_revenues (add/delete via RPCs) feeds contractor_events_report(). Address/CNPJ autofill: public ViaCEP/BrasilAPI in src/lib/br-lookup.ts (client-side, no secrets).
- Payment lists: generate_payment_list pays only checked-in bookings (idempotency_key 'job:<job>:<booking>'); payment_for_booking adds a no-entry person. Fees: platform_settings 'service_fee_pct' (10, professional), 'contractor_fee_pct' (0, contractor). No payment provider: 'paid' is only marked via RPCs (mark_payments_paid/undo_payment_paid for payer='company'; admin_mark_deposit_received then admin_mark_payout_done for 'girajob').
- Pricing and sellers: price_catalog holds what each company charges (owner + assigned seller edit; admin reads). Admin grants roles via set_user_role; sellers register companies (companies.seller_id).
- Client blocking: companies.blocked/blocked_reason, set only by admin via set_company_blocked. Blocked companies cannot insert/update jobs (RLS) nor publish (guard_blocked_company raises company_blocked); the contractor layout shows the "Sistema bloqueado" banner.
- GiraJob-paid jobs: jobs.payer is 'company' (default) or 'girajob' (trigger-locked once the job has a hire or a payment); request_payout(_job) creates one kind='payout_deposit' payment (idempotency_key 'payout:<job>') and payment_instructions(_payment) reads Pix/boleto text from platform_settings 'pix_key'/'boleto_instructions'.
- Multi-role events: applications select job_role_id via apply_to_job_role; confirm_hire enforces role capacity and snapshots role label/pay into bookings, using role entry on the event date in America/Sao_Paulo through event end. Legacy applications without a role retain job-level behavior. Payment generation and payout requests use booking pay snapshots.
- Event staffing imports active company price_catalog entries as editable job_roles snapshots; catalog edits never change events. sync_job_roles preserves IDs transactionally, and linked roles cannot be deleted or have their terms changed. Job positions sum role quantities.
- Professional payout data: profiles.pix_key/pix_key_type are self-editable in the onboarding wizard (step 1) and only leave the database through job_payment_list (owner/admin-only security definer) — never expose them in applicant lists or public profile reads.
- CPF: profiles.cpf, same rule; leaves only via attendance_list (full-CPF requests are audited: never auto-refetch).
- Candidate screens use aggregate-only read RPCs for role occupancy and cross-event track records; reuse the existing application/hire RPCs so privacy and capacity checks remain database-enforced.
- One active application per day: apply_to_job_role refuses with message 'ja_tem_vaga_no_dia' and the conflicting application as JSON in the error DETAIL (application_day_conflict, day = job start in America/Sao_Paulo); the applications_one_per_day trigger backs every other path. switch_application(_old_application,_new_job_role,_new_job,_message) withdraws the old one, cancels a confirmed booking (bookings.cancelled_at/late_cancellation when under 24 h), reopens a 'filled' job and applies to the new one in one transaction. Withdrawn applications stay as history rows (unique per job+professional only while not withdrawn), so UI must show the conflict dialog from src/lib/day-conflict.ts instead of a raw error.
- Notices outside the app: every notice is a row in notifications created by notify(_user,_title,_body,_link,_kind,_urgent,_data) (not callable by clients). The notifications_dispatch trigger posts the id via pg_net to the URLs in platform_settings 'notify_webhook_urls' (published + preview); POST /api/public/notifications/send trusts nothing but the id and claims the row once via dispatched_at, so no shared secret is needed. Channel rules live in src/lib/notifications/dispatch.ts + kinds.ts (pure, tested); No Edge Functions here.
- Job position: the exact check-in point lives in job_checkin_points (readable only by owner, admin and hired professionals; written only by set_job_location, which also rounds jobs.approx_lat/lng to 2 decimals) — a separate table because RLS cannot hide columns of jobs. Showcase and map read approx only (jobs_in_area, max 300).
- Presence and reserve: bookings.confirmed_at/confirm_deadline/cancel_reason and table waitlist change only through the presence/waitlist RPCs. pg_cron 'girajob-confirmacoes-e-reserva' (every 5 min, user's choice) runs process_presence_and_waitlist; the bookings_cancelled_calls_waitlist trigger calls the queue on every cancellation, so never call it from new cancel code. Waitlisted applications do not count in application_day_conflict.
- Expanding a live role: only via expand_job_role; reserve list first, leftovers become 'vagas_novas' (max 500, role's own category, never jobs.category_id).
- Check-in: every entry/exit is a checkins row (insert only by RPC: QR, check_in/out_by_location, owner-only manual_check_in/out) mirrored to bookings.checked_in_at/checked_out_at. Location refusals ('fora_da_area', 'cedo_demais', 'sem_ponto') carry JSON in the error DETAIL — parse with src/lib/checkin.ts. process_late_checkins runs inside process_presence_and_waitlist: no extra cron job.
- Reviews only via submit_review (no client INSERT). company_favorites/teams are owner-only by RLS. Invites (job_invites) only via invite_professionals/invite_team and never hire. Review prompts run in process_presence_and_waitlist.
- Recurring jobs: job_series + job_series_dates (dates ever created: never recreate), written only by create_job_series and process_job_series (daily pg_cron); publish rule in company_can_publish. "Duplicar" = new-job form with ?de=<id>.
