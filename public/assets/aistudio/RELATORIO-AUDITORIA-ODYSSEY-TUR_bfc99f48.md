# Auditoria técnica independente — Odyssey Tur

**Escopo analisado:** cópia somente para leitura do arquivo `odyssey-tur-2-de-dez-de-2026-23-32-53.zip`, com foco em `apps-script/` e `tests/99_ValidationTests.gs`.

**Data da análise:** 03/12/2026  
**Método:** leitura integral dos módulos Google Apps Script, inspeção estática, rastreamento de referências e simulações matemáticas independentes. Nenhuma conta Google foi acessada e nenhum script Apps Script foi executado.

## PARTE 1 — VEREDITO

# NÃO APROVADO — PROBLEMAS ESTRUTURAIS

O projeto demonstra uma base funcional relevante: declara 25 abas, possui serviços separados para excursões, reservas, assentos e financeiro, usa V8, `LockService`, fórmulas derivadas, RBAC em parte dos serviços e uma suíte de testes com planilha temporária.

Entretanto, **não está pronto para implantação nem para receber dados reais**. Os bloqueadores principais são:

1. O manifesto publica o Web App como `ANYONE_ANONYMOUS` (`appsscript.json:5-8`).
2. O fallback de autenticação por `tokeninfo` pode aceitar claims do JWT local após falha de JWKS (`05_AuthGIS.gs:329-364`).
3. A proteção da aba `AUDITORIA` é `warningOnly=true` (`03_Bootstrap.gs:157-165`), permitindo edição manual.
4. O bootstrap pode criar um artefato incompleto e depois reconectá-lo como se estivesse pronto (`03_Bootstrap.gs:35-45, 196-205`).
5. Escritas financeiras e de reserva não têm rollback real: há inserções antes das validações posteriores (`08_ReservasAssentosService.gs:399-586`; `09_FinanceiroService.gs:168-257`).
6. Existem divergências de resultado após cancelamento/estorno, inclusive perda da multa retida no painel live (`09_FinanceiroService.gs:871-912`).
7. Não há enforcement central de unicidade, chaves estrangeiras nem proteção de fórmulas no repositório (`06_RepoBase.gs:41-70`).
8. Há risco de formula injection em textos gravados no Sheets (`02_Utils.gs:64-70`; `06_RepoBase.gs:55-69`).

A arquitetura não precisa ser reconstruída do zero, mas exige correções de segurança, consistência transacional, integridade do modelo e reconciliação financeira antes de qualquer dado real.

## PARTE 2 — ESTRUTURA REAL DAS 25 ABAS

A lista abaixo vem diretamente de `SCHEMA_ABAS` em `01_Schema.gs:6-623`. O campo `id` é a chave técnica pretendida em todas as entidades, mas o código não impõe unicidade nem chaves estrangeiras de forma geral.

| Aba | Finalidade | Colunas principais / estrutura | Fórmulas ou validações relevantes |
|---|---|---|---|
| `CONFIGURACOES` | Configurações do sistema | `id`, `chave`, `valor`, `tipo_valor`, `categoria`, `descricao`, `editavel_ui`, `status`, auditoria temporal | Tipo/categoria/status; sem FK |
| `USUARIOS` | Usuários administrativos | `id`, `nome_completo`, `email`, `google_sub`, `perfil`, permissões customizadas, login, status, exclusão lógica | Perfis ADMINISTRADOR/SOCIO/FINANCEIRO/OPERACIONAL/CONSULTA |
| `SESSOES` | Desafios e sessões | `id`, `id_usuario`, hashes de nonce/token/JTI, origem, emissão, expiração, revogação, status | `CHALLENGE_PENDENTE`, `ATIVA`, `EXPIRADA`, `REVOGADA` |
| `FORNECEDORES` | Fornecedores | dados cadastrais, documento hash/mascarado, categoria, contato, Pix, status, arquivamento e exclusão lógica | Categorias de fornecedor e status |
| `VEICULOS` | Veículos e capacidade | fornecedor, modelo, tipo, capacidade legal, assentos físicos, tripulação, layout JSON, recursos, status | Inteiros mínimos e status |
| `PONTOS_EMBARQUE` | Pontos de embarque | nome, cidade/UF, endereço, referência, mapa, status e auditoria | Ativo/Inativo |
| `CLIENTES` | Clientes responsáveis | identificação, CPF, nascimento, contatos, base legal, consentimento, retenção, totais derivados, anonimização | Fórmulas de reservas/pagamentos; LGPD |
| `PASSAGEIROS` | Pessoas viajantes | cliente padrão, documento, nascimento, contato, emergência, observação sensível, base legal, retenção, anonimização | Tipo de documento, base legal e status |
| `EXCURSOES` | Excursões e painel consolidado | dados de destino/datas/modalidade, veículo, capacidade, vagas, custos, receitas, estornos, caixa, resultados e status | Fórmulas de dias/noites, ocupação, custos, receita, BE e resultado |
| `EXCURSAO_ROTEIRO` | Roteiro diário | excursão, dia/data, horários, ordem, tipo de bloco, atividade, local, descrição, orientações, status | Tipos de bloco e status |
| `EXCURSAO_SERVICOS` | Serviços exibidos/incluídos | excursão, categoria, item, inclusão, preço opcional, ordem, observações e status | Categoria, inclusão e status |
| `EMBARQUES` | Paradas de embarque | excursão, ponto, ordem, horário, tolerância, instruções, quantidade, status | Quantidade derivada por `COUNTIFS` |
| `ASSENTOS` | Mapa de assentos | excursão, número, andar/fileira/posição, tipo, bloqueio, passageiro atual, ocupação | Fórmulas de ocupação; status e tipo de bloqueio |
| `RESERVAS` | Contratos de reserva | excursão, cliente, prazos, passageiros, valores bruto/líquido, sinal, multa, pagamentos, estornos, parcelas, saldo e status | Fórmulas de valor econômico, pago, saldo e inadimplência |
| `RESERVA_PASSAGEIROS` | Itens de passageiros da reserva | reserva, excursão, passageiro, assento, embarque, tarifa, ocupa assento, valor, check-in e status | Status atual e ocupação válida derivados |
| `LISTA_ESPERA` | Fila por excursão | excursão, cliente, vagas desejadas, ordem, datas, oferta, reserva convertida, observações e status | Estados da fila |
| `PARCELAS` | Cronograma de cobrança | reserva, número/tipo, vencimento, valor previsto/pago, saldo, atraso, situação e status | Saldo, atraso e situação derivados |
| `PAGAMENTOS` | Recebimentos dos clientes | reserva, cliente, idempotência, transação, data, bruto, taxas, líquido, alocação, liquidação, comprovante e status | Líquidos, alocado, crédito e a liquidar |
| `ESTORNOS_PAGAMENTOS` | Estornos de recebimentos | pagamento, reserva, idempotência, data, valor, motivo, devolução, comprovante e status | Não possui fórmulas próprias |
| `ALOCACOES_PAGAMENTO` | Alocações e reversões | pagamento, parcela, reserva, movimento, origem, estorno, valor, data, saldo, status | Saldo ativo derivado |
| `CUSTOS` | Orçamento de custos | excursão, fornecedor, categoria, aplicação, unidade, unitário, quantidade, fixo/variável, incorrido, pago e saldos | Valores previstos, incorridos e não incorridos |
| `DESPESAS` | Obrigações efetivas | excursão, fornecedor/custo, categoria, documento, datas, obrigação, pago, saldo, atraso e status | Pago, saldo e situação |
| `PAGAMENTOS_DESPESAS` | Pagamento de despesas | despesa, idempotência, data, valor, forma, conta, comprovante, estorno e status | Sem enforcement de idempotência no repositório |
| `SIMULACOES_OCUPACAO` | Cenários de ocupação | excursão, cenário, quantidade, preço, custos, receita, margem, lucro, percentual e BE | Fórmulas de simulação |
| `AUDITORIA` | Trilha de eventos | sequência, data, usuário/perfil, entidade, ação, campos anterior/novo sanitizados, hash anterior e HMAC | A cadeia HMAC é verificável, mas a aba não é imutável |

### Relacionamentos principais

O código usa referências por IDs para `excursão → veículo/roteiro/serviços/embarques/assentos/custos/despesas`, `reserva → cliente/passageiros/parcelas/pagamentos`, `pagamento → alocações/estornos` e `despesa → pagamentos`. Porém `06_RepoBase.gs` grava valores sem verificar a existência, status ou exclusão lógica do registro referenciado. Portanto, os relacionamentos estão documentados no modelo, mas não são enforced como FKs.

### Divergência documental

O `apps-script/README.md` não documenta este backend. Ele descreve um app genérico do AI Studio, solicita `GEMINI_API_KEY` e comandos de frontend. Não documenta as 25 abas, bootstrap, permissões, triggers, deployment, backups ou procedimento seguro de instalação. O README não pode ser usado como prova de implementação.

## PARTE 3 — PROBLEMAS ENCONTRADOS

| Arquivo / trecho | Gravidade | Problema e consequência | Correção necessária |
|---|---|---|---|
| `appsscript.json:5-8` | Crítica | Web App `ANYONE_ANONYMOUS`; endpoints podem ser invocados sem autenticação efetiva. | Restringir deployment e exigir autenticação server-side antes de qualquer leitura/escrita. Auditar configuração real do deployment. |
| `05_AuthGIS.gs:329-364` | Crítica | Fallback `tokeninfo` define assinatura válida com apenas `sub`/`email`, mas continua autorizando com payload local não autenticado. | Falhar fechado se JWKS falhar; se fallback permanecer, comparar todos os claims e usar somente resposta autenticada HTTP 200. |
| `05_AuthGIS.gs:367-394` | Alta | `exp`/`iat` não exigem número finito; `NaN` pode escapar das comparações. | Exigir número finito, inteiro, janela temporal e `iat` não futuro. |
| `05_AuthGIS.gs:194-251` | Alta | Cache de sessão pode manter sessão revogada por até 15 minutos. | Invalidar por versão de revogação ou consultar status em toda requisição sensível. |
| `05_AuthGIS.gs:8-30`; `11_Router.gs:50-57` | Alta | `auth.challenge` é público, grava uma linha por chamada e não tem rate limit/limpeza suficiente. | Limitar por origem/janela, expirar desafios, impor quotas e usar proteção externa contra abuso. |
| `03_Bootstrap.gs:157-165` | Crítica | `AUDITORIA` usa `setWarningOnly(true)`. | Proteção efetiva com `setWarningOnly(false)` e editores mínimos; idealmente storage append-only separado. |
| `04_AuditAndIntegrity.gs:7-60` | Alta | Append da auditoria e checkpoint não são protegidos por lock próprio; concorrência pode quebrar `seq`/hash. | Lock dedicado envolvendo leitura, escrita e checkpoint; tratamento de falhas parciais. |
| `04_AuditAndIntegrity.gs:36-37`; `05_AuthGIS.gs` | Alta | Segredos ausentes viram string vazia (`|| ''`), degradando HMAC e hashes de sessão. | Falhar fechado quando segredo ausente/curto; rotação e alerta operacional. |
| `03_Bootstrap.gs:35-45, 196-205` | Crítica | Bootstrap parcial pode ser reconectado como concluído. | Estado versionado por etapas, validação de schema/segredos/admin e recuperação explícita. |
| `03_Bootstrap.gs:35-45, 255-260` | Alta | Busca por nome retorna primeiro arquivo/pasta; não valida ID, proprietário, MIME ou ACL. | Persistir IDs, validar proprietário/schema/privacidade e recusar ambiguidades. |
| `03_Bootstrap.gs:211-227`; `05_AuthGIS.gs:93-132` | Alta | Valores `DATETIME` são gravados como strings ISO em colunas que o schema trata como data/hora. | Gravar objetos `Date` e formatar as células; usar ISO somente na API/log. |
| `06_RepoBase.gs:41-70` | Alta | Sem unicidade/idempotência/FK e atualização pode sobrescrever fórmula. | Metadados de chave/FK, validação server-side, idempotência atômica e bloqueio de colunas calculadas. |
| `02_Utils.gs:64-70`; `06_RepoBase.gs:55-69` | Alta | Texto controlado pelo usuário pode virar fórmula no Sheets. | Neutralizar ou rejeitar valores iniciados por `=`, `+`, `-`, `@`; testar todos os endpoints. |
| `08_ReservasAssentosService.gs:399-586` | Crítica | Pré-reserva escreve reserva/passageiros antes de gerar/validar parcelas; erro deixa órfãos e assentos bloqueados. | Pré-validar tudo e implementar compensação/rollback ou estado pendente. |
| `07_ExcursoesService.gs:434-515` | Alta | Criação grava excursão/assentos antes de roteiro, serviços e embarques. | Pré-validação completa e compensação; publicar somente ao concluir. |
| `07_ExcursoesService.gs:576-613` | Alta | Atualização não reaplica validações de data, preço, capacidade e sinal. | Reutilizar normalização/validação da criação em cada update. |
| `07_ExcursoesService.gs:135-146, 518-570` | Alta | Layout de assentos aceita array inconsistente, vazio ou duplicado. | Validar quantidade, unicidade, campos e compatibilidade com capacidade. |
| `09_FinanceiroService.gs:168-257` | Crítica | Pagamento é inserido antes de validar alocações; falha gera pagamento órfão. | Planejar/validar alocações antes de gravar ou usar estado pendente e compensação. |
| `09_FinanceiroService.gs:168-176, 603-610` | Crítica | Overpayment pode ser aceito e marcar reserva como quitada sem modelar crédito. | Rejeitar excesso ou criar carteira/crédito explícito e auditável. |
| `09_FinanceiroService.gs:95-125` | Alta | Renegociação altera parcelas e depois pode falhar na validação, sem rollback. | Validar soma antes da alteração ou restaurar estado em erro. |
| `08_ReservasAssentosService.gs:850-867`; `09_FinanceiroService.gs:871-912` | Crítica | Após cancelar passageiros, cálculo live perde a base para calcular multa retida. | Congelar snapshot de valor econômico final no cancelamento e usar snapshot no painel. |
| `08_ReservasAssentosService.gs:890-913` | Alta | `NO_SHOW` não grava `data_cancelamento`. | Gravar timestamp do evento e validar regra/multa. |
| `09_FinanceiroService.gs:809-943`; `01_Schema.gs:199-239` | Alta | Fórmulas da planilha e painel live divergem após cancelamentos/estornos; resultado pode não reconciliar. | Uma função canônica e testes de igualdade entre fórmulas e API. |
| `08_ReservasAssentosService.gs:941-1010` | Média | Expiração considera existência de pagamento, não valor mínimo do sinal. | Comparar líquido confirmado com `valor_sinal_previsto`. |
| `10_LgpdAndBackup.gs:24-49` | Média | Observações sensíveis de passageiros órfãos podem nunca ser expurgadas. | Definir política para ausência de vínculo e testar cancelados/órfãos. |
| `10_LgpdAndBackup.gs:235-271` | Média | Backups integrais ampliam retenção e usam pasta ambígua por nome. | IDs/ACL verificados, retenção documentada e destino validado. |
| `11_Router.gs:7-21, 24-69` | Média | Parsing fora do `try` e mensagens internas retornadas ao cliente. | Limites de payload, tratamento uniforme, mensagens genéricas e correlation ID. |
| `04_AuditAndIntegrity.gs:16-18` | Média | Redaction só cobre chaves sensíveis no nível superior. | Redaction recursivo, allowlist e limites de tamanho. |
| `10_LgpdAndBackup.gs:314-336` | Média | Installer de triggers existe, mas não é chamado automaticamente pelo bootstrap. | Instalar de modo idempotente somente após correções e documentar execução. |

## PARTE 4 — TESTES FINANCEIROS INDEPENDENTES

### Cenário A — Excursão

Dados: 40 vagas, 30 passageiros, fretamento R$ 8.000, combustível R$ 1.500, pedágio R$ 500, hospedagem motorista R$ 400, ingressos R$ 80/passageiro e venda R$ 450/passageiro.

- Custos fixos: `8.000 + 1.500 + 500 + 400 = R$ 10.400,00`.
- Custos variáveis: `30 × 80 = R$ 2.400,00`.
- Custo total: `R$ 12.800,00`.
- Receita: `30 × 450 = R$ 13.500,00`.
- Custo por passageiro: `12.800 / 30 = R$ 426,67`.
- Margem unitária: `450 - 80 = R$ 370,00`.
- Ponto de equilíbrio: `ceil(10.400 / 370) = 29 passageiros`.
- Resultado com 30 passageiros: `13.500 - 12.800 = R$ 700,00`.

O código entregue **não contém este cenário A** nem uma asserção equivalente. Portanto, os números acima são o resultado independente esperado; não há resultado obtido no código para comparar.

### Cenário B — Pagamento e estorno

- Contrato: R$ 900,00.
- Pagamentos: R$ 300 + R$ 300 + R$ 300 = R$ 900,00.
- Estorno: R$ 100,00.
- Pago bruto: R$ 900,00.
- Estornado: R$ 100,00.
- Pago líquido/econômico: R$ 800,00.
- Saldo contratual após estorno: R$ 100,00, salvo se o estorno for tratado como crédito/ajuste separado.

A estrutura possui pagamentos, estornos e parcelas, mas os testes entregues não exercitam esse cenário exato. O risco relevante é a falta de uma política única entre valor contratado, valor pago líquido, estorno e saldo.

### Cenário C — Liquidação parcial

- Cliente paga R$ 500,00.
- Taxa da operadora: R$ 20,00.
- Liquidações: R$ 200 + R$ 280 = R$ 480,00.
- Total liquidado: R$ 480,00.
- Valor a liquidar restante: R$ 0,00.
- Caixa líquido após taxa: R$ 480,00.

O modelo contém datas de liquidação e valor efetivamente liquidado. O teste T5 usa um caso semelhante, mas com R$ 3.000, taxa R$ 120 e estorno R$ 500; ele espera R$ 2.380 liquidado. O cenário C específico não está implementado como teste independente.

### Cenário D — Cancelamento com multa e pagamentos

O enunciado não fornece valores numéricos suficientes para um resultado único. A regra correta deve separar: valor contratado, valor efetivamente pago, multa retida, valor já liquidado, estorno devido, valor disponível e saldo pendente.

A análise encontrou falha crítica: ao cancelar, os passageiros passam a `CANCELADO`; posteriormente `calcularValorLiquidoReservaLive_` pode retornar zero e a multa registrada deixa de ser refletida no painel live. Portanto, o fluxo não é confiável para este cenário sem snapshot financeiro no cancelamento.

### Cenário E — Viagem de 15 dias

A estrutura suporta uma excursão de 15 dias e 14 noites: `EXCURSOES` calcula dias/noites e `EXCURSAO_ROTEIRO` suporta blocos por dia. O teste T2 confirma estaticamente esse caso e o teste T3 confirma um orçamento de R$ 18.800,00 para os valores usados nele.

O modelo também possui categorias para hospedagem de passageiros, hospedagem/alimentação de motorista, combustível, pedágio, ingressos, refeições, água, guia e seguro. Isso comprova capacidade estrutural, não a correção universal de todas as combinações de custos.

### Resultados da suíte entregue

Os testes T1–T7 cobrem principalmente um happy path controlado: 25 abas/RBAC, viagem de 15 dias, custos, capacidade, pagamento/estorno, painel e HMAC. A suíte **não cobre adequadamente**: cancelamento pago com multa, no-show, overpayment, rollback após falha intermediária, layout inválido, concorrência real, expiração abaixo do sinal, órfãos LGPD e reconciliação live versus fórmulas.

O teste T7, se executado, cria uma planilha temporária e a envia para a lixeira no `finally`. Ele não deve ser executado na planilha de produção.

## PARTE 5 — SEGURANÇA E COMPATIBILIDADE

### Segurança

Há implementação real de RS256/JWKS, nonce, hashes opacos, RBAC parcial, `LockService`, HMAC e rotinas LGPD. Isso é positivo, mas não compensa os problemas de configuração e fail-open. O maior risco prático é uma combinação de deployment anônimo, fallback de autenticação permissivo, cache de sessão, auditoria editável e formula injection.

A planilha pode permanecer privada no Drive, mas o código não demonstra uma barreira confiável se o Web App estiver anônimo e executar com a identidade do implantador. Também não se deve confiar em perfil enviado pelo frontend ou em `origem_dispositivo` fornecida pelo cliente.

### Apps Script

- Runtime V8 declarado corretamente.
- O uso de `const`, `let`, `forEach`, `Number.isFinite` (se corrigido conforme necessário) e APIs padrão é compatível com V8.
- Não foi encontrado motivo para executar BigInt no ambiente real; a referência a BigInt precisa ser validada na execução do caminho RS256, pois Apps Script não deve ser tratado como Node.js.
- O projeto depende de quotas de Drive, Sheets, UrlFetch, locks e tempo de execução; desafios públicos podem consumir essas quotas.
- `instalarTriggersAutomaticos()` existe em `10_LgpdAndBackup.gs:314-336`, mas não há evidência de que o bootstrap o chame automaticamente. A instalação deve ser idempotente e feita somente após o hardening.
- O bootstrap tem potencial de apagar colunas extras (`03_Bootstrap.gs`) sem migração versionada/backup suficiente.

## PARTE 6 — PLANO DE CORREÇÃO PRIORITÁRIO

1. **Bloquear produção:** retirar `ANYONE_ANONYMOUS`, exigir autenticação e validar o deployment efetivo.
2. **Corrigir autenticação:** remover o fallback fail-open; validar claims com tipos finitos; reduzir/invalidate cache de sessão; rate-limitar desafios.
3. **Proteger auditoria e segredos:** proteção efetiva, lock de append, falha fechada para propriedades ausentes e redaction recursivo.
4. **Corrigir bootstrap:** IDs persistidos, validação de proprietário/ACL/schema, estado transacional e recuperação de bootstrap incompleto.
5. **Criar integridade de dados:** validação server-side, FKs, unicidade/idempotência, proteção de colunas calculadas e neutralização de fórmulas.
6. **Corrigir transações:** pré-validação e rollback/compensação para excursão, reserva, parcelas, pagamentos, alocações e renegociação.
7. **Corrigir contabilidade:** snapshot de cancelamento, política de estorno/receita, rejeição ou modelagem de overpayment e reconciliação única entre fórmulas e painel live.
8. **Adicionar testes negativos e de concorrência:** cenários A–E, cancelamento com multa, no-show, overpayment, falhas intermediárias, duplicidade e divergência fórmula/API.
9. **Revisar LGPD e backup:** retenção de órfãos/cancelados, IDs de pasta, ACL e restauração testada.
10. **Atualizar README:** documentar Apps Script, 25 abas, instalação, deployment, triggers, permissões, backup, recuperação e limitações.

## PARTE 7 — DECISÃO FINAL

1. **Posso executar `inicializarBancoOdysseyTur()`?**  
   **Não em conta/ambiente de produção.** No máximo, depois de corrigir o bootstrap, em um projeto de teste isolado.

2. **Posso configurar o Google Client ID?**  
   **Não para liberar produção ainda.** A configuração pode ser preparada em ambiente de teste, mas o fluxo de autenticação precisa ser corrigido e validado antes.

3. **Posso executar `executarTodosOsTestes()`?**  
   **Não na planilha de produção.** O teste cria uma planilha temporária e usa Drive. Deve ser executado somente em um projeto Google de teste, com autorização explícita e após os ajustes; nesta auditoria não foi executado.

4. **Posso instalar os triggers?**  
   **Não ainda.** A função existe, mas instalar triggers sobre um backend com autenticação, bootstrap e integridade pendentes pode automatizar operações inseguras.

5. **O backend está seguro para começar a receber dados reais?**  
   **Não.** Há bloqueadores críticos de autenticação, exposição de endpoint, auditoria, consistência transacional e cálculo financeiro.

6. **O que ainda impede a implantação?**  
   Principalmente: deployment anônimo; fallback de autenticação fail-open; auditoria editável; bootstrap não recuperável; falta de rollback/idempotência/FKs; formula injection; overpayment não modelado; perda de multa após cancelamento; divergência entre painel e fórmulas; e cobertura insuficiente dos cenários negativos.

## Limitações da auditoria

Esta é uma auditoria estática baseada no código entregue. Não foi possível comprovar, sem acesso ao Apps Script/Google Drive, o deployment efetivamente publicado, ACLs da planilha, propriedades do script, chaves/segredos, comportamento real de quotas ou o resultado de execução dos testes. Nenhum resultado de execução foi inventado.
