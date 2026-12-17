# Ideias para o futuro (lista viva) — atualizado 17/12/2026

## Prioridade alta
1. ~~**Ligar Pix em produção**~~ — feito em 15/12 (modo produção, webhook e segredo configurados; Pix real funcionou).
2. **"A GiraJob paga por mim"** — depósito (Pix e boleto), lote de Pix para a equipe (Payouts), sobras → saldo em R$ ou devolução com prazo. Ver pagamentos-pela-girajob.md. Decidir: taxa de quem faltou volta?, dias para a empresa escolher, validade do saldo.
3. **Boleto para empresa** — só com 4+ dias úteis antes do evento; baixa automática.

## Documentos exigidos (ASO e outros)
4. **Fase 1 — documentos por cargo**: empresa marca o que exige (ASO, carteirinha de manipulador de alimentos, curso, outro); aparece na vaga antes de se candidatar; profissional anexa depois de contratado com validade; empresa aprova; portaria vê "Documentos ok".
5. **Carteira de documentos** no perfil com aviso de vencimento e reaproveitamento entre vagas (onde a lei permitir).
6. **Fase 2 — clínica parceira**: "Agendar ASO" → link para a clínica (sem conta) → exame **presencial** (telemedicina vedada, CFM 2.323/2022) → clínica anexa o ASO. Pagamento pela empresa, pela pessoa ou comissão da clínica.
   - Cuidados: ASO é dado de saúde (LGPD); ASO é ligado ao empregador/função — confirmar com médico do trabalho/advogado.

## Confiança e pagamentos
7. **"Recebi" do profissional** — hoje ele só diz "Não recebi"; um "Recebi" fecha o ciclo e deixa o painel de pagamento das equipes à prova.
8. **Selo "Paga em dia"** para empresas (média de dias até pagar), visível no admin e depois para os profissionais.
9. **Reforçar este evento** — botão de campanha para chamar mais gente quando faltam vagas.

## Operação no evento
10. **Kit antes da chegada** — permitir registrar a entrega do kit antes da entrada (véspera ou ponto de encontro).
11. **Motivo obrigatório em toda saída antecipada** — branch `saida-motivo` guardado; hoje fica como está.

## Crescimento e presença
12. **Páginas públicas /trabalhar e /contratar** atualizadas com as novidades (kit, Pix automático, acompanhamento de pagamento).
13. **Play Store** — publicar o app (hoje é instalado pela tela inicial).
14. **WhatsApp oficial** para avisos (contratado, confirmar presença, cobrança).
15. **Roteiro do piloto** — empresas, cidades e metas das primeiras semanas.
16. **Termos de uso** revisados por advogado (taxas, saldo, devoluções, dados de saúde).

## Mascote
17. **Giro com fundo transparente** na animação de comemoração (o GIF atual tem fundo branco).
18. **Pose "trabalhando no notebook"** para a tela de Relatórios.

## Ideias de 15 a 17/12 (conversadas, não feitas)

### Profissional
19. **Ver as vagas antes de terminar o cadastro** — cria a conta, informa a cidade e já vê Início/Explorar/vaga; ao tocar "Quero esta vaga" completa o cadastro (selfie, documento, Pix, termos) e volta à vaga. Servidor recusa candidatura, convite, chamado e reserva de quem não terminou. Lembrete 1 dia depois. Opcional: lista pública de vagas sem conta.
20. **Agenda/disponibilidade não esconde vagas** — vagas dos dias livres primeiro; aviso discreto "Fora dos seus dias livres" no card; push de vaga nova só nos dias livres; filtro "Só meus dias livres"; inverter o texto da tela para "Toque nos dias em que você pode trabalhar" (sem riscado). Questionar se a tela fica só no Perfil.
21. **Card da vaga com vários cargos** — selo com o cargo que combina com a pessoa ("R$ 150 · Caixa · para você" + "Também: Garçom R$ 130"); sem cargo compatível, faixa "R$ 130 a R$ 180"; vários dias "R$ 150/dia · 3 dias / R$ 450 no evento"; selo "Faltam 2".
22. **Contas que não terminaram** — mostrar "Não terminou" em Usuários, filtro, lembrete 1 dia depois, aviso "Você já tem conta?" ao criar outra parecida, apagar sem uso após 30 dias.

### Empresa e admin
23. **Evento duplicado** — aviso ao publicar ("Você já tem 'X' nesse dia") e selo "possível duplicado" em Vagas para aprovar.
24. **Cartão de crédito** (Mercado Pago) — fase 1: botão "Pagar com cartão" (página do MP, parcelado, juros da empresa) só para cobranças da empresa; fase 2: mensalidade automática no cartão. Taxa maior que Pix, contestação e prazo de recebimento.
25. **Dois perfis no mesmo login** (profissional e empresa, com troca) — só se houver procura; hoje é um e-mail por tipo.
26. **Vendedor abre na área do vendedor** ao entrar (hoje abre na empresa quando tem as duas).

### Avisos fora do app
27. **WhatsApp** — conta Business na Meta, conectar no Lovable, aprovar 6 modelos (girajob_convite, girajob_contratado, girajob_confirmar_presenca, girajob_chamado_reserva, girajob_evento_alterado, girajob_empresa_desistencia); custo por mensagem.
28. **E-mail (Resend)** — DNS na HostGator; adiado. Enquanto isso, esconder a chave de e-mail em Avisos.

### Marca
29. **Nova identidade verde/limão com o "G"** — precisa do logo em SVG/PNG, cores e fonte; decidir o mascote (recolorir, manter ou tirar); revisar textos das artes (sem nota para o profissional, sem escala mensal, planos por pessoas, sem API/PDF, ainda fora das lojas).

### Para conferir
30. Simulador: vaga com diária zero não recusada ao criar; aviso de 100% do plano não sai no teste.
31. Decisões antigas em aberto: "pessoas" → "contratações"; preços dos pacotes; campo de código duplicado no QR da portaria; cancelar a cobrança de teste de R$ 459,90; botão "Enviar aviso de teste"; horário por dia no card do cargo; pagamento por dia em evento de vários dias.
