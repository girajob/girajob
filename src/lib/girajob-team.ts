// "Equipe GiraJob": invites to GiraJob's own team (admin or read-only partner). Pure helpers (tested).

const KEY = "gj_team_invite";
export function saveTeamInvite(token: string) { try { localStorage.setItem(KEY, token); } catch { /* private mode */ } }
export function pendingTeamInvite(): string | null { try { return localStorage.getItem(KEY); } catch { return null; } }
export function clearTeamInvite() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } }

export type TeamAccess = "admin" | "socio";
export const ACCESS: Record<TeamAccess, { label: string; what: string }> = {
  admin: { label: "Admin", what: "Acesso total: vê e altera tudo, inclusive dados de empresas, profissionais, CPF, Pix e pagamentos." },
  socio: { label: "Sócio (só visualizar)", what: "Vê o painel de números, receita, uso das funções e como os eventos rodam. Não altera nada e não vê nomes, CPF nem Pix." },
};

export const teamInviteUrl = (origin: string, token: string) => `${origin}/convite-equipe/${token}`;

export function teamInviteMessage(url: string, name: string | null, access: TeamAccess): string {
  const hi = name ? `Oi, ${name.split(" ")[0]}!` : "Oi!";
  return `${hi} Este é o seu convite para a equipe GiraJob como ${ACCESS[access].label}. Abra o link e entre com este mesmo e-mail (vale 7 dias): ${url}`;
}

export const looksLikeEmail = (v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim());
