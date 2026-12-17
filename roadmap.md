# Posição do profissional (0211)
- [x] Aplicar a migração sem alterar o original; hash do histórico idêntico ao arquivo.
- [x] Regenerar types.ts (sem diferenças); confirmar profiles_fill_area e o alcance por cidade nos chamados de substituição para quem não tem coordenadas.
- [x] Conferir compilação e os 9 testes existentes de localização e distância. Telas e envio de avisos não testados nesta etapa.

# Aprovação automática de profissionais (0209)
- [x] Aplicar a migração sem alterar o original; hash do histórico idêntico ao arquivo.
- [x] Regenerar types.ts e confirmar gatilho profiles_zz_auto_approve, tabela com RLS, ajuste ligado e funções do admin sem acesso de anon.
- [x] Conferir compilação. Tela não testada nesta etapa.

# Filtros de eventos do admin (0207)
- [x] Aplicar a migração sem alterar o original; hash do histórico idêntico ao arquivo.
- [x] Regenerar types.ts e confirmar admin_jobs_list com encerrados em Passados e filtro por dia para eventos de vários dias; checagem admin preservada.
- [x] Conferir compilação. Tela não testada nesta etapa.

# Excedente no fim do evento (0205)
- [x] Aplicar a migração sem alterar o original: histórico corrigido, aplicação confirmada pelo hash idêntico ao arquivo.
- [x] Regenerar types.ts; confirmar plan_event_checks com RLS e funções internas sem acesso de anon/authenticated.
- [x] Conferir cobrança por evento no robô, dedução no fechamento mensal, bloqueio de publicação por excedente vencido e contagem ao vivo por dia; 6 testes de cobrança passaram. Telas e execução do robô não testadas nesta etapa.

# Valor a pagar com bônus (0202)
- [x] Aplicar a migração sem alterar o original: aplicação confirmada no histórico e bônus presentes em company_payment_overview.
- [x] Regenerar types.ts a partir do banco atual.

# Situação de Meus ganhos (0200)
- [x] Aplicar a migração sem alterar o arquivo original e regenerar types.ts.
- [x] Confirmar my_earnings com os estados de pagamento, falta, chegada sem entrada e agendamento, valores zerados sem trabalho pago e cálculo dos dias trabalhados; acesso do próprio profissional preservado.

# Nova retirada de Pix pendente (0198)
- [x] Aplicar a migração sem alterar o arquivo original e regenerar types.ts.
- [x] Confirmar a substituição de mais 1 cobrança: 2 substituídas no total, nenhuma em criação/aguardando e 16 pagas preservadas; compilação e 8 testes existentes passaram.

# Retirada de Pix pendente (0196)
- [x] Aplicar a migração sem alterar o arquivo original e regenerar types.ts.
- [x] Confirmar 1 cobrança substituída, nenhuma em criação/aguardando e 16 pagas preservadas; compilação e 8 testes existentes passaram.

# Leitura de QR na portaria (0194)
- [x] Aplicar a migração sem alterar o arquivo original e regenerar types.ts.
- [x] Confirmar portaria_identify e attendance_list como VOLATILE, com permissões preservadas; compilação e 7 testes existentes passaram.

# Prazo da taxa (0192)
- [x] Aplicar a migração sem alterar o arquivo original e regenerar types.ts.
- [x] Confirmar prazo padrão de 3 dias, candidaturas bloqueadas somente por taxas vencidas, vencimentos em my_open_fees e aviso com data; entrada mantém a regra anterior.

# Avisos por e-mail e análise de vagas (0187 e 0189)
- [x] Aplicar as migrações nesta ordem, sem alterar os arquivos originais.
- [x] Regenerar types.ts e confirmar preferências de e-mail, gatilhos e validações da análise de vagas.

# Pacotes de pessoas (0183)
- [x] Aplicar a migração pendente sem alterar o arquivo original.
- [x] Regenerar types.ts e conferir os objetos no banco (concluído junto com 0185).

# Horários por dia (0185)
- [x] Aplicar a migração sem alterar o arquivo original e regenerar types.ts.
- [x] Conferir job_role_days com RLS, set_job_role_days e integração com process_multiday e public_job.

# Google Search Console
- [x] Conferir a conexão e as propriedades acessíveis; preparar identificação e sitemap do domínio principal.
- [x] Publicar com aprovação e confirmar a identificação e o sitemap no site publicado.
- [x] Verificar a propriedade no Google, adicioná-la à conta e enviar o sitemap.

# Botão Contratar e conflito de horários
- [x] Preservar a regra atual na lista por cargo e na contratação, chamada e aceite da reserva, sem alterar registros existentes.
- [x] Conferir Contratar habilitado na vaga real sem efetuar contratação; testar leitura das duas listas e a regra de saída/intervalo.

# Correções de segurança selecionadas
- [x] Proteger alterações de dono da empresa e campos internos de cobrança das vagas.
- [x] Autenticar chamadas de envio e fixar o domínio dos links dos avisos.
- [x] Verificar as cinco ocorrências: quatro corrigidas e quantidade da compra confirmada como comportamento legítimo; 32 testes passaram e compra conferida na tela.
- [x] Restringir configurações, empresas e avaliações, preservando dados de exibição das vagas.
- [x] Vincular leitura de imagens ao dono ou às relações autorizadas com eventos e equipes.
- [x] Verificar os cinco alertas e testar permissões e consultas da vitrine (6 testes e conferência com vaga e imagem temporárias).

# Quadro de funcionários
## Correção do salvamento de planos
- [x] Aplicar as dependências pendentes e disponibilizar admin_save_plan(jsonb, uuid), com acesso exclusivo de admin e recarga do catálogo.
- [x] Testar criação, edição e recusa para não administradores e remover os dados temporários.
## Atualização 0054
- [x] Aplicar aprovação do cadastro da empresa sem reescrever o código.
- [x] Conferir /contratante e /admin/empresas com dados temporários.

## Atualizações 0051 e 0052
- [x] Aplicar a lista de atenção e o Financeiro da empresa no banco, sem reescrever o código.
- [x] Conferir o portal /contratante com uma empresa de teste e executar os testes existentes.

- [x] Permitir editar cargos e valores em Meus preços.
- [x] Montar cargos do evento a partir do catálogo, com quantidades e horários próprios.
- [x] Conferir importação, totais e salvamento com testes e uso real.

# Candidatura por cargo
- [x] Permitir escolher um cargo na candidatura e mostrar a escolha ao profissional e ao contratante.
- [x] Vincular contratação, limite de vagas, horário e valor ao cargo escolhido, preservando eventos antigos.
- [x] Preservar cargos vinculados ao editar eventos e testar o fluxo completo.
- [x] Testar que a segunda candidatura do mesmo profissional no evento é impedida, conforme confirmado por Paulo.
- [x] Uma vaga por dia: recusar a segunda vaga no mesmo dia (mesmo evento ou outra empresa) informando qual é a outra.
- [x] Aviso com "Ver minha vaga" e "Cancelar a outra e me candidatar a esta", faixa no topo da vaga e troca numa única ação, com cancelamento tardio (<24 h) e aviso à empresa.
- [x] Lista de reserva por cargo: chamar o primeiro da fila quando uma vaga é liberada.
- [x] Conferir categorias do perfil, abas por cargo e indicadores de trabalhos e faltas nos últimos 90 dias.
# Evolução (plano completo)
- [x] Etapa 1a: nova identidade visual (turquesa, laranja, lima, azul-marinho).
- [x] Etapa 1b: candidatura por cargo e histórico de status (falta teste completo com usuários reais).
- [ ] Etapas 2–10 conforme plano aprovado (aguardam aprovação de cada etapa).
# Avisos fora do app
- [x] Avisos no celular (push): inscrição, envio, preferências por tipo e registro de envios (falta receber um aviso num celular real, com o app publicado).
- [ ] WhatsApp pela conexão pronta da Lovable: envio e retorno de entrega prontos; falta Paulo conectar o número e criar/aprovar os 6 modelos girajob_* na Meta.
- [x] Bloco "Avisos" no admin com enviados, falhas e custo estimado do WhatsApp.
- [x] Testes das regras de envio (sem consentimento, inscrição expirada, vagas novas, WhatsApp desligado).
- [ ] Contratação, desistência, confirmar presença e chamado da reserva já usam os tipos novos, e o convite também; evento alterado, vagas novas, atraso e ocorrência entram quando essas funções existirem.
# Mapa de vagas perto de mim
- [x] Posição da vaga: busca do endereço ao salvar, ponto exato do check-in protegido e posição aproximada na vitrine; mapinha com pino arrastável no formulário.
- [x] Explorar com "Lista | Mapa": pinos com diária, bolinhas com número, cargos do perfil em laranja, "Perto de mim", raios de 5/10/20/50 km e card com "Ver vaga".
- [x] Busca por área visível (máx. 300) com índice; testes de posição, privacidade, distância e criação sem a chave.
- [ ] Conferir "Perto de mim" num celular real (permissão de localização do aparelho não foi testada).
- [x] Usar o ponto exato para validar a distância no check-in (feito no check-in pelo celular).
# Confirmação na véspera e lista de reserva
- [x] Banco: prazos de confirmação, fila de reserva por cargo, funções e rotina de 5 em 5 minutos (288 por dia).
- [x] Profissional: tela "Confirme sua presença", chamado da reserva com contagem regressiva e selo "CONFIRME ATÉ" na agenda.
- [x] Contratante: quadro "Confirmações" por cargo, botão "Reserva" e fila com posição e quem foi chamado; prazos editáveis pelo admin em Avisos.
- [x] Testes: não confirmou no prazo, chamado não aceito em 30 minutos e pulo de quem tem outra vaga no dia.
- [ ] Conferir na tela o botão "Reserva" e a edição dos prazos pelo admin (testados só pelas funções), e o chamado de 3 pessoas com menos de 2 horas.

# Ampliar vagas de um cargo
- [x] Banco: ampliar de 1 a 50 vagas em vaga publicada ou preenchida, reserva chamada primeiro, aviso de vagas novas e pedido de indicação, com registro na auditoria.
- [x] Contratante: botão "Ampliar vagas" com cargo, − e +, novo total, custo extra estimado e caixa de indicação.
- [x] Testes: vaga preenchida volta a ser publicada e chama a reserva primeiro; quem já está no evento só recebe o pedido de indicação; empresa bloqueada não amplia.
- [ ] Conferir o aviso de vagas novas chegando num celular real e a busca por distância (30 km) com profissionais reais; o teste usou a regra de mesma cidade.

# Check-in completo
- [x] Banco: área do check-in por vaga (100/200/500 m), lista de entradas e saídas, check-in e check-out pelo celular, portaria e QR gravando na mesma lista, aviso de atraso após 15 minutos.
- [x] Profissional: "Fazer check-in" na agenda no dia do evento (perto, longe, sem localização, dentro, saiu com horas trabalhadas).
- [x] Contratante: tela "Check-in" por vaga com abas por cargo, contagens, coluna "Onde" e "Marcar pela portaria"; "Área do check-in" com círculo no formulário da vaga.
- [x] Testes: 150 m aceito e 1,2 km recusado com a distância, antes de 60 minutos recusado, portaria só pela empresa, atrasado após 15 minutos.
- [ ] Conferir o check-in pelo celular num aparelho real, no local de um evento (o teste simulou a posição).

# Pagamentos do contratante
- [x] Banco: quando, como e por quem cada diária foi paga; marcar como pago, desfazer em 24 h, "Não recebi" e marcações do admin para vagas pagas pela GiraJob, com auditoria e avisos.
- [x] Contratante: tela Pagamentos nova (lista gerada sozinha, totais, filtros, chave Pix, Pix copia e cola, seleção em lote, desfazer) e cartão "Pague à GiraJob" com cobrança gerada sozinha.
- [x] Admin (Financeiro): "Marcar depósito recebido" e "Marcar repasse feito". Profissional (Agenda): "A receber", "Pago pela empresa", "Pago pela GiraJob" e "Não recebi".
- [x] Testes: 3 pagos por Pix com aviso, desfazer recusado depois de 24 h, vaga paga pela GiraJob recusa a empresa, CRC e valor do Pix copia e cola.
- [x] "Quem paga" travado depois da primeira contratação, no banco e no formulário da vaga, com teste.
- [ ] Pagar de verdade com um Pix copia e cola gerado pela tela, num app de banco (o código foi conferido pelo padrão, não num banco).
- [ ] Mostrar o status de pagamento em "Ganhos" do profissional, quando essa tela existir.

# Lista de presença
- [x] Banco: CPF do profissional com validação e lista de presença por vaga e cargo, com CPF mascarado e pedido de CPF completo registrado.
- [x] Profissional: CPF no cadastro, edição no perfil e cartão no início para quem ainda não informou.
- [x] Contratante: tela "Lista de presença" (botão na vaga e no Check-in) com opções, prévia A4, "Imprimir" e "Baixar planilha".
- [x] Testes: profissional e outra empresa sem acesso, CPF completo só a pedido e registrado, filtro por cargo.
- [ ] Conferir a folha numa impressora de verdade e a planilha aberta no Excel (conferidas pelo arquivo gerado, não no papel).

# Avaliação depois do evento e Minha equipe
- [x] Banco: avaliação com etiquetas (só quem participou, uma por lado, até 7 dias), favoritos, equipes, convites e aviso de avaliação depois do evento (dentro da rotina que já roda).
- [x] Profissional: "Como foi trabalhar no <evento>?" na Agenda e cartão de convite com "Ver vaga" no Início e na Agenda.
- [x] Contratante: "Avaliar equipe" na vaga, página "Minha equipe" (Favoritos e Equipes), convidar e convocar, selos "CONVIDADO" e "NA SUA EQUIPE" nos candidatos.
- [x] Testes: avaliar depois de 7 dias e duas vezes recusados, equipe convidada no cargo certo com a lista "sem cargo", favoritos invisíveis para outra empresa.
- [ ] Conferir o aviso de convite e o de avaliação chegando num celular real (o convite por WhatsApp depende da conexão do número).

# Duplicar vaga e vagas que se repetem
- [x] "Duplicar" na lista e na tela da vaga: formulário de nova vaga preenchido (sem data, foto e contratados), salvo como rascunho.
- [x] "Repetir toda semana" no formulário (dias, até a data ou por N semanas, "Publicar sozinho") e "Convidar a equipe"; rotina diária às 03:14 cria as vagas dos próximos 14 dias e avisa a empresa.
- [x] Selo "SE REPETE", "Pausar repetição" e "Encerrar repetição" na tela da vaga.
- [x] Testes: sexta e sábado por 3 semanas são 6 vagas sem repetir data; duplicar copia cargos e endereço, não contratados; empresa bloqueada só recebe rascunhos.
- [ ] Limite do plano no "Publicar sozinho": Paulo confirmou que ainda não há limite; entra quando os planos tiverem um.
