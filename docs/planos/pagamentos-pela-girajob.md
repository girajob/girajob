# Plano: GiraJob paga a equipe (Mercado Pago) — NÃO IMPLEMENTADO

Status: em análise com o Paulo (14/12/2026). Implementar só depois de fechar os pagamentos atuais.

## Decisões tomadas
- **Sem carteira / sem guardar dinheiro do trabalhador.** Cada pessoa recebe por Pix direto na chave do cadastro. A tela Meus ganhos continua sendo a "carteira visual".
- Só vale para vagas em que a empresa escolhe "a GiraJob paga a equipe". Quando a empresa paga direto, nada passa pela GiraJob (só registro).
- Cada diária tem um único destino (lote GiraJob **ou** pago pela empresa), garantido no banco: sem duplicidade.
- Segurança forte em toda saída de dinheiro (ver abaixo).

## Fluxo
1. **Depósito da empresa** (Mercado Pago, API de pagamentos):
   - Pix (QR + copia e cola, validade ~24 h): confirmado em segundos por webhook → "Depósito recebido ✓".
   - Boleto (com CNPJ da empresa; vence em 3 dias úteis por padrão; cancelado depois do vencimento): baixa automática por webhook; compensa em até 3 dias úteis.
   - Regra proposta: boleto só se faltarem 4+ dias úteis para o evento; depois disso, só Pix. Sem depósito confirmado → aviso à empresa e ao admin; admin decide se segue com a empresa pagando direto.
2. **Fechamento**: 48 h depois do fim do evento (janela para ocorrências/ajustes).
3. **Lote para a equipe** (Mercado Pago Payouts, `POST /v1/payouts`, até 1000 Pix por lote; conta precisa ter saldo e a liberação do Payouts):
   - Aptos: entrou no evento; não foi liberado/dispensado sem pagamento; sem ocorrência aberta de pagamento; chave Pix no próprio CPF.
   - Quem não está apto fica fora com o motivo ("chave Pix inválida" etc.); os demais recebem.
   - Admin aprova "Pagar N pessoas · R$ X" → envio → cada pagamento é marcado sozinho, com comprovante. Falha individual volta como "falhou" e a pessoa é avisada.
4. **Diferença de valor**: falta (bônus/hora extra) → cobrança complementar por Pix antes do lote. Sobra → item abaixo.

## Sobra do evento (faltas, liberados sem pagamento, saída antes, bônus não usado)
- Calculada no fechamento (48 h). A taxa GiraJob dessas pessoas: **a decidir** (proposta: volta junto).
- A empresa escolhe: **devolver** ou **deixar como saldo**. Aviso: "Sobrou R$ 150,00 do evento Show X: Fulano não compareceu. Quer de volta ou deixar como saldo?". Admin também pode executar.
- Sem resposta em **7 dias (a decidir)** → fica como saldo; pode pedir devolução depois.
- **Saldo em R$** (nome diferente dos "créditos do plano"): cartão no financeiro da empresa com extrato (data, evento, motivo/pessoa, valor + / −). Descontado sozinho no próximo depósito. Validade: **a decidir** (proposta: sem validade ou 12 meses, nos termos).
- **Devolução**: estorno parcial do Pix original pelo Mercado Pago (volta para a conta que pagou); se foi boleto ou passou do prazo de estorno, Pix para a chave do CNPJ.
  - Prazo nos termos: **até 5 dias úteis após o pedido**. Status "Devolução solicitada · prazo até dd/mm" → admin aprova com código → "Devolvido em dd/mm" com código da transação. Lembrete ao admin perto do vencimento.
  - Futuro: auto-aprovar abaixo de um limite (ex.: R$ 300,00).
- Admin: "Sobras aguardando decisão", saldos por empresa, devoluções, e "Saldo reservado para empresas" (dinheiro na conta que não é da GiraJob; não sacar).

## Taxa do profissional (empresa pagou direto)
- Hoje: o profissional copia a chave Pix da GiraJob, paga e manda comprovante; admin dá baixa à mão (Pessoas com taxa em aberto).
- Com Mercado Pago: botão "Pagar taxa" gera Pix dinâmico (QR + copia e cola) com o valor exato das taxas em aberto; webhook confirma → taxas quitadas sozinhas, bloqueio de candidatura sai na hora, aviso "Taxa paga ✓".
- Quando a GiraJob paga a equipe, a taxa já sai descontada no lote (não existe taxa a pagar depois).

## Segurança
- Aprovação de lote e de devolução com senha/código; limite por dia; dupla aprovação acima de um valor.
- Chave Pix tem que ser do CPF da pessoa (ou do CNPJ da empresa na devolução).
- Chave de idempotência por pagamento (nunca sai duas vezes); auditoria de quem aprovou, quando e quanto.

## Configuração feita (14/12/2026)
- Aplicação Mercado Pago criada: Checkout Transparente, API de Orders (conta no CPF do Paulo — só para testes).
- Segredo no Supabase: `MERCADOPAGO_ACCESS_TOKEN` = Access Token **de teste**. Nunca no código nem no chat.
- Plugin oficial do Mercado Pago adicionado (conexão da conta pelo chat não disponível nesta sessão; não é necessária).
- Falta na implementação: `MERCADOPAGO_WEBHOOK_SECRET` (ao configurar webhooks).

## Pendências fora do código
- Conta Mercado Pago no CNPJ da GiraJob (a atual é no CPF) com Payouts liberado, tarifa por Pix enviado e prazo máximo de estorno de Pix; credenciais de teste.
- Contador: repasse/saldo de terceiros não é faturamento da GiraJob.
- Volume grande: avaliar regras de instituição de pagamento (Banco Central) ou modelo de subcontas/marketplace.
- Alternativas de provedor com Pix por API: Asaas, Efí, Banco do Brasil.

# Ideia pausada: documentos exigidos por vaga (ASO etc.)
- Fase 1: empresa marca por cargo os documentos exigidos (ASO, carteirinha de manipulador de alimentos, curso, outro); profissional vê antes de se candidatar e anexa após contratado com validade; empresa aprova; portaria vê "Documentos ok"; carteira de documentos no perfil com aviso de vencimento. ASO = dado de saúde (LGPD): só a empresa contratante vê.
- Fase 2: clínica parceira por link (sem conta) agenda e anexa o ASO. ASO por telemedicina é vedado (Resolução CFM 2.323/2022, art. 6º): exame presencial. ASO é ligado ao empregador/função (PCMSO), reaproveitar entre empresas é limitado — confirmar com médico do trabalho/advogado. Pagamento: empresa paga (preferível), pessoa paga, ou comissão da clínica.
- Pendente do Paulo: lista de documentos que as empresas mais pedem.
