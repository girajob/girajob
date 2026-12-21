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
- Roles live only in public.user_roles. Admin is granted only through Equipe GiraJob (0179: admin invite tied to the invited e-mail, audited, other admins notified) or manually server-side; never by any other UI.
- All uploaded files use private buckets (`media`, `documents`) with signed URLs, because the workspace blocks public buckets.
- Signed-in areas live under src/routes/_authenticated/{profissional,contratante,admin} with a role check in each layout's beforeLoad.
- Use the existing RPC and trigger for each business transition; do not add client writes that bypass them. A new privileged function must verify the caller, use the narrowest EXECUTE grants and keep service-only helpers unavailable to anon and authenticated.
- Company permissions go through company_can (owner or active member with the required permission), never owns_company where a member may act. Area managers are additionally limited by member_scope/scope_role_ok; change the wrapped <name>__all function rather than recreating its public wrapper, and preserve the wrapper's volatility.
- Protect Pix keys, CPF, phone, identity documents, reviews about workers and internal ledgers with aggregate or owner/admin-only RPCs. Never add them to applicant lists, public profiles or public job responses. Full-CPF reads are audited and never automatically refetched.
- The exact check-in point stays in job_checkin_points; discovery and public pages use only jobs.approx_lat/lng. Phone location may inform distance and eligibility but never silently cancels an application.
- Event wall-clock rules use America/Sao_Paulo. Bookings follow the role arrival time and the current day of multiday events; process_multiday must run immediately before process_booking_closure in process_presence_and_waitlist, followed by the other existing follow-up routines.
- Presence, waitlist, cancellation, hiring, substitution, early exit, check-in/out, reviews, kits, cash-register closing, commissions and payment state are database-enforced. Preserve their idempotency keys, late-cancellation rules, no-show handling, notifications and existing history rows.
- A paid amount must agree in my_earnings, job_payment_board/job_payment_list and company_payment_overview: direct company payment is worked days × daily pay + bonuses, with the worker fee separate; GiraJob-paid work uses the net amount + bonuses. No-pay exits and no-shows do not generate charges.
- Plans, first monthly payment, credits, person packages, extra-person charges and publication blocking are enforced by the billing gate and database routines. PublishPlanNote and related UI must not infer a different charging outcome from the gate.
- Founder packages require package_open_to: active, unarchived and available to that company through is_founder. Public offers exclude founder-only and archived packages; expired founder lots do not set later extra-person prices. Unused plans/packages may be deleted, used ones are archived, and admin_set_founder is the only UI path for founder status.
- New email notifications require their title in notice_wants_email. Public dispatch verifies a per-notice capability; webhooks require their provider secret and re-read provider state where the existing integration does so. Never expose secrets or trust browser-supplied identity similarity for automatic approval.
- Use FileViewer for private files and ownDomainFileUrl for signed storage links; do not open those files in a new tab in the installed app. Respect the existing service-worker update and notification-navigation flows.
- Before publishing a migration that creates or wraps functions, run scripts/check_db_contract.py against a local copy with all migrations. Money changes use scripts/check_money_consistency.py and the related scenario tests; keep the focused TypeScript rule tests with their modules.
- Confirmação 2 h (0246): confirmacao_horas_antes = 2 (pedido continua 24 h antes); process_confirm_last_call (no robô, antes de liberar) manda 'Último aviso: confirme sua presença' urgente quando faltam 2 h para o prazo (bookings.confirm_last_call_at, uma vez); release_booking_internal avisa o profissional 'Você perdeu a vaga por não confirmar'. O robô só libera por falta de confirmação antes do início do evento e de quem não chegou (depois disso, falta é tratada no fechamento).
- 0248: substitute_options lista primeiro quem perdeu a vaga por não confirmar (booking cancelado 'sem_resposta' no evento; fonte 'perdeu_confirmacao'); aceitando o chamado volta contratado e confirmado.
- 0250 (achados da simulação do dia do evento, scripts/simulate_event_day.py): answer_substitute_call, substitute_options e hire_from_reserve_now não contam a própria candidatura da pessoa a este evento como conflito de horário (own_application_on); antes quem se candidatou e não foi contratado aparecia ocupado e não conseguia aceitar o chamado. process_late_checkins avisa também os membros ativos com 'portaria' ou 'vagas' (respeitando a área do gerente). simulate_event_day.py: 82 passos, rodar junto com os outros testes.
