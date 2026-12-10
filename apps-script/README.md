# Odyssey Tur — Banco de Dados (Google Sheets) e Backend (Google Apps Script)

Implementação completa do banco de dados operacional e da camada de backend/segurança da agência **Odyssey Tur**, utilizando exclusivamente recursos gratuitos do ecossistema Google (**Google Sheets**, **Google Apps Script** e **Google Drive**).

---

## 1. Estrutura do Projeto

```text
apps-script/
├── appsscript.json                  # Manifesto V8, fuso America/Sao_Paulo e escopos OAuth mínimos
├── .clasp.json.example              # Modelo para deploy via clasp (opcional)
├── README.md                        # Guia de instalação, execução e testes
├── src/
│   ├── 00_Config.gs                 # Constantes globais, chaves ScriptProperties, versões (2.3.0) e matriz RBAC
│   ├── 01_Schema.gs                 # Definição das 35 abas, validações e fórmulas canônicas
│   ├── 02_Utils.gs                  # Hash/HMAC, validação estrita de CPF/documentos, RS256/JWKS, LockService e sanitização
│   ├── 03_Bootstrap.gs              # Criação idempotente da planilha privada e migração controlada de schema (35 abas)
│   ├── 04_AuditAndIntegrity.gs      # Trilha AUDITORIA encadeada por HMAC-SHA256 e reconciliação (incl. EM_CONVERSAO)
│   ├── 05_AuthService.gs            # Autenticação Firebase E-mail/Senha (ID Token RS256 + allowlist USUARIOS + RBAC)
│   ├── 06_RepoBase.gs               # Leitura em lote, inserção com FKs/unicidade, fórmulas e filtros LGPD por perfil
│   ├── 07_ExcursoesService.gs       # Fornecedores, veículos, embarques, excursões, roteiro, custos e simulações
│   ├── 08_ReservasAssentosService.gs# Clientes, passageiros (id_cliente_pessoa), reservas atômicas, assentos, check-in e ANTT
│   ├── 09_FinanceiroService.gs      # Parcelas, pagamentos, liquidação de operadora, estornos parciais e recuperação unificada
│   ├── 10_LgpdAndBackup.gs          # Expurgo pós-viagem, anonimização LGPD, backups Drive e triggers
│   ├── 11_Router.gs                 # Web App HTTP (`doGet`/`doPost`) com validação de ID Token Firebase e RBAC
│   └── 12_AgenciaComercialService.gs# Pessoa Central 360, Produtos/Tarifas, CRM, Cotações (idempotentes), Vendas e Consolidado
└── tests/
    └── 99_ValidationTests.gs        # Suíte automatizada de testes de ponta a ponta
```

---

## 2. Arquitetura das 35 Abas

1. `CONFIGURACOES` — Parâmetros operacionais, financeiros e LGPD editáveis.
2. `USUARIOS` — Allowlist e controle de usuários internos (`email`, `firebase_uid`, `perfil`: `PROPRIETARIO_MASTER`, `ADMINISTRADOR`, `SOCIO`, `FINANCEIRO`, `OPERACIONAL`, `CONSULTA`, `permissoes_customizadas_json` e `sessoes_invalidas_antes_em`).
3. `SESSOES` — Trilha legada/compatibilidade de sessões.
4. `FORNECEDORES` — Cadastro de viações, operadoras, hotéis, guias e parceiros.
5. `VEICULOS` — Frota, capacidade legal (`capacidade_legal_passageiros`), assentos físicos e mapa JSON opcional.
6. `PONTOS_EMBARQUE` — Locais padrão de embarque e coordenadas.
7. `CLIENTES` — Cadastro central único de pessoas/contratantes com base legal LGPD, retenção e totalizadores financeiros.
8. `PASSAGEIROS` — Viajantes operacionais com `id_cliente_pessoa` (vínculo próprio opcional ao cadastro central), `id_cliente_responsavel_padrao` (responsável financeiro/dependentes), documentos para manifesto ANTT (incluindo `CERTIDAO_NASCIMENTO` e `SEM_DOCUMENTO`) e observações sensíveis (`D-7` até `D+1`).
9. `EXCURSOES` — Cadastro central das viagens próprias, capacidade, custos e resultados.
10. `EXCURSAO_ROTEIRO` — Cronograma dia a dia (`dia_numero`, horários e atividades).
11. `EXCURSAO_SERVICOS` — Itens incluídos e opcionais personalizáveis por excursão.
12. `EMBARQUES` — Paradas e horários específicos da excursão.
13. `ASSENTOS` — Mapa individual de poltronas gerado automaticamente para cada excursão, incluindo bloqueios de `TRIPULACAO_GUIA` e `MANUTENCAO`.
14. `RESERVAS` — Contratos, descontos, multas de cancelamento, `valor_liquido_recebido` e `saldo_devedor`.
15. `RESERVA_PASSAGEIROS` — Vínculo passageiro ↔ assento ↔ embarque (`CRIANCA_COLO` consome capacidade legal sem assento físico) e check-in.
16. `LISTA_ESPERA` — Fila ordenada para excursões lotadas.
17. `PARCELAS` — Cronograma de cobrança com detecção automática de `ATRASADA`.
18. `PAGAMENTOS` — Recebimentos com `chave_idempotencia`, taxas de maquininha e separação `LIQUIDADO` vs `A_LIQUIDAR`.
19. `ESTORNOS_PAGAMENTOS` — Histórico individual de estornos em duas fases (`PENDENTE` -> `CONFIRMADO`) com validação contra saldo líquido.
20. `ALOCACOES_PAGAMENTO` — Livro-razão imutável de alocações e reversões (`ALOCACAO`, `REVERSAO_PARCIAL`, `REVERSAO_TOTAL`).
21. `CUSTOS` — Orçamento fixo e variável por passageiro, preservando `saldo_orcamento_nao_incorrido`.
22. `DESPESAS` — Obrigações reais incorridas vinculadas ou não ao orçamento (`valor_pago_acumulado`, `saldo_a_pagar`).
23. `PAGAMENTOS_DESPESAS` — Baixas financeiras de contas a pagar com comprovante no Drive.
24. `SIMULACOES_OCUPACAO` — Cenários de precificação, margem de contribuição e ponto de equilíbrio.
25. `AUDITORIA` — Log encadeado com `seq_evento`, `hash_anterior` e `hmac_evento` (`v2:`) + checkpoint externo em `PropertiesService`.
26. `PRODUTOS_PACOTES` — Catálogo de pacotes, roteiros, aéreos, cruzeiros e serviços intermediados.
27. `PRODUTO_FORNECEDORES_TARIFAS` — Múltiplas tarifas e fornecedores associados a cada produto.
28. `CRM_LEADS` — Funil comercial ligado ao cadastro central de pessoas.
29. `CRM_INTERACOES` — Histórico de atendimentos e contatos comerciais.
30. `CRM_TAREFAS` — Agenda e follow-ups comerciais vinculados aos leads.
31. `COTACOES` — Propostas comerciais multi-opção com `status` (incluindo estado intermediário `EM_CONVERSAO`) e `chave_idempotencia_conversao`.
32. `COTACAO_OPCOES` — Opções comparativas de fornecedor/custo/venda dentro de cada cotação.
33. `VENDAS_INTERMEDIADAS` — Vendas de operadoras/pacotes com cálculo de comissão, margem e `chave_idempotencia`.
34. `VENDA_PASSAGEIROS` — Vínculo dos viajantes participantes das vendas intermediadas.
35. `LANCAMENTOS_FINANCEIROS` — Contas a receber, contas a pagar e repasses a operadoras consolidados com o caixa da agência.

---

## 3. Passo a Passo de Instalação e Execução

### Opção A — Instalação Manual no Google Apps Script (sem CLI)

1. Acesse [script.google.com](https://script.google.com) com a conta Google proprietária da agência (`odysseyturpp@gmail.com`).
2. Clique em **Novo projeto** e nomeie como **Odyssey Tur Backend**.
3. Nas **Configurações do projeto** (ícone de engrenagem):
   - Marque **Mostrar o arquivo de manifesto "appsscript.json" no editor**.
4. Substitua o conteúdo de `appsscript.json` pelo conteúdo do arquivo `/apps-script/appsscript.json`.
5. Crie os arquivos `.gs` dentro do editor copiando o conteúdo de todos os 13 arquivos em `src/` (`00_Config.gs` até `12_AgenciaComercialService.gs`) e `tests/99_ValidationTests.gs` (total de 14 arquivos de runtime com `appsscript.json`, ou 15 com a suíte de testes).
   - *Observação*: no editor web do Apps Script todos os arquivos ficam na raiz do projeto com os mesmos nomes (sem o prefixo de pasta).
6. Configure `ODYSSEY_SPREADSHEET_ID` nas Script Properties com o ID da planilha de homologação `OdysseyTur_DB_HOMOLOGACAO` (`15hYFLVXgMJXI6uItMgDmWMpNFVHKt-zkQLZGgJDyLdE`) e opcionalmente `ODYSSEY_OWNER_EMAIL` e `ODYSSEY_FIREBASE_PROJECT_ID` antes do bootstrap. O bootstrap falha fechado se o ID estiver ausente, inválido ou apontar para outro nome; ele não cria uma planilha alternativa.
7. Nenhuma senha ou segredo é armazenado no código ou na planilha. As contas de login (e-mail e senha) devem ser criadas no **Firebase Authentication** e autorizadas na allowlist da aba `USUARIOS`. A criação de usuário na planilha (`USUARIOS`) **não** provisiona conta no Firebase automaticamente — ambos os cadastros (e-mail idêntico) são necessários para o acesso.

### Opção B — Sync / Deploy via `clasp` (Opcional)

```bash
node scripts/sync-apps-script.mjs --local-verify   # Confere integridade e SHA-256 dos 14 arquivos de runtime
node scripts/sync-apps-script.mjs --check-only     # Backup remoto + comparação SHA-256 com o Apps Script
```

---

## 4. Segurança, Consistência e Limites Arquiteturais

- **Autenticação Firebase E-mail/Senha fail-closed:** `auth.status` é a única rota POST pública (além de `GET ?action=health`). Toda rota autenticada (`auth.me`, `auth.logout` e módulos de negócio) exige `id_token` JWT RS256 emitido pelo projeto Firebase configurado (`gen-lang-client-0303327763`), validado no Apps Script via chaves públicas JWKS do Google (`iss`, `aud`, `exp`, `iat`, `email_verified`, `sub` e assinatura RSA-SHA256) e conferido diretamente contra a allowlist `USUARIOS`, status `ATIVO`, vínculo `firebase_uid` e marca de revogação `sessoes_invalidas_antes_em`.
- **Hierarquia e RBAC estrito:** `PROPRIETARIO_MASTER` é o perfil único de autoridade máxima. Administradores não podem alterar, desativar ou revogar sessões do Proprietário Master; somente o próprio Master pode alterar seus dados e criar/promover Administradores. Permissões são aplicadas exclusivamente no backend (`permissoes_customizadas_json` bloqueia escalonamento para `'*'`).
- **Roteamento HTTP endurecido:** `doGet` aceita exclusivamente `?action=health` e rejeita `session_token` em URL; `doPost` valida o limite exato em bytes UTF-8 e mascara CPFs, JWTs, chaves e tokens nos logs internos de erros não catalogados.
- **Integridade financeira e operacional:** cálculos financeiros utilizam aritmética inteira em centavos (`paraCentavos_`/`deCentavos_`), estornos utilizam fluxo recuperável em duas fases (`PENDENTE` -> `CONFIRMADO`), conversão de cotação em venda usa `chave_idempotencia` + estado intermediário `EM_CONVERSAO` recuperável, CPFs passam por validação estrita dos dígitos verificadores (módulo 11) e passageiros sem documento (`SEM_DOCUMENTO` / `CERTIDAO_NASCIMENTO`) não colidem por hash vazio.
- **Auditoria HMAC v2 e LGPD:** novos eventos em `AUDITORIA` utilizam encadeamento `v2:` com JSON canônico (imune a pipes `|`, Unicode e prefixos de fórmula), mantendo compatibilidade na verificação de eventos legados `v1`. Anonimização LGPD bloqueia tanto `CLIENTES` quanto `PASSAGEIROS` com excursão ativa ou saldo financeiro pendente.
- **Consistência recuperável (sem ACID):** Google Sheets não possui transações ACID. As operações críticas utilizam `LockService` reentrante, pré-validação, estados pendentes (`PENDENTE_CONFERENCIA`, `PENDENTE`, `EM_CONVERSAO`), exclusão lógica e compensação/recuperação em falhas parciais (`sistema.recuperarOperacoesPendentes` + `executarReconciliacaoIntegridade_`).

---

## 5. Inicialização Isolada, Web App, Backup/Restore e Triggers

> Recomenda-se homologar primeiro em um projeto Apps Script e Drive isolados antes de apontar dados reais.

1. Confirme que a Script Property `ODYSSEY_SPREADSHEET_ID` contém exatamente o ID de homologação autorizado (`15hYFLVXgMJXI6uItMgDmWMpNFVHKt-zkQLZGgJDyLdE`) e aponta para `OdysseyTur_DB_HOMOLOGACAO`. O bootstrap rejeita qualquer outro ID. No editor do Apps Script, selecione **`inicializarBancoOdysseyTur`** e clique em **Executar** (Schema `2.3.0`).
   - Autorize apenas os escopos mínimos definidos em `appsscript.json`.
   - O bootstrap usa máquina de estados `IN_PROGRESS`/`COMPLETED` sob lock, cria a pasta privada `OdysseyTur_Sistema` (`PRIVATE`) com subpastas `Comprovantes`, `Backups`, `Documentos_Viagem` e inicializa todas as **35 abas**, fórmulas e proteções efetivas (`warningOnly = false`) em `AUDITORIA` e colunas calculadas.
   - Em reexecuções, valida todas as 35 abas e cabeçalhos pelo ID salvo em `PropertiesService` e recusa sobrescrita silenciosa de cabeçalhos incompatíveis (`SCHEMA_INCOMPATIVEL`). Para migrar planilhas legadas sem perda de registros, utilize **`migrarSchemaControlado_`** (exige backup prévio validado).

2. Configure o Proprietário Master na allowlist `USUARIOS` (ou via Script Property `ODYSSEY_OWNER_EMAIL` no bootstrap) com o mesmo e-mail cadastrado no **Firebase Authentication (E-mail e Senha)**.

3. Publique o **Aplicativo da Web (Web App)** conforme a política da organização:
   - **Executar como**: conta proprietária privada.
   - **Quem pode acessar**: `Qualquer pessoa` (para permitir CORS `text/plain` e envio de `id_token` Firebase pelo browser; a autorização efetiva ocorre 100% no backend via RS256/JWKS + allowlist `USUARIOS` + RBAC).

4. **Backup validado e restauração segura:**
   - `executarBackupDiarioDrive_` realiza validação pós-cópia da cadeia HMAC e das 35 abas antes de rotacionar backups antigos (cópias inválidas são descartadas sem apagar backups íntegros).
   - `sistema.restaurarBackup` suporta `modo: 'ISOLADO'` (padrão seguro: cria planilha restaurada separada para inspeção sem tocar na produção) e `modo: 'PRODUCAO'` (exige `confirmar_sobrescrita_producao: true`, cria snapshot preventivo e ressincroniza `PROP_AUDIT_LAST_SEQ`/`PROP_AUDIT_LAST_HMAC`).

6. **Instale os gatilhos automáticos manualmente após homologar:**
   - A instalação **não** é executada automaticamente pelo bootstrap.
   - Após validar autenticação, permissões e testes, execute **`instalarTriggersAutomaticos`** manualmente e confira no painel de **Acionadores** do Apps Script:
     - `executarManutencao10Minutos` (a cada 10 minutos — expiração de pré-reservas abaixo do sinal mínimo previsto);
     - `executarRotinaDiariaManutencao` (diária às 02:00 — expurgo LGPD pós-viagem, anonimização vencida, reconciliação e backup privado no Drive com retenção de 30 cópias).

---

## 6. Suíte de Testes Automatizados (T1–T25)

1. No editor do Apps Script de homologação (nunca em produção), selecione **`executarTodosOsTestes`** (em `99_ValidationTests.gs`) e clique em **Executar**.
2. A suíte cria uma planilha temporária isolada, aponta temporariamente `PROP_SPREADSHEET_ID` para o teste, restaura as `ScriptProperties` originais e envia planilha temporária e backups de teste para a lixeira no bloco `finally`:
   - **T1:** 35 abas, validação de schema, bootstrap explícito e bloqueio RBAC sem escalonamento `'*'`.
   - **T2:** Excursão 15 dias / 14 noites, roteiro, serviços, embarques e 15 assentos físicos.
   - **T3:** Custos fixos (motorista), variáveis e despesa parcial preservando `saldo_orcamento_nao_incorrido`.
   - **T4:** Capacidade legal, bloqueio `TRIPULACAO_GUIA`, `CRIANCA_COLO`, concorrência de assento e expiração automática.
   - **T5:** Pagamento com idempotência, taxa `A_LIQUIDAR` vs `LIQUIDADO`, estorno parcial e reativação de parcela `ATRASADA`.
   - **T6:** Consolidação financeira na conclusão (`CONCLUIDA`) descontando estornos e paridade entre cálculo live e fórmula de `EXCURSOES`.
   - **T7:** Reconciliação de integridade, cadeia HMAC em `AUDITORIA` e detecção de adulteração manual.
   - **T8:** Validação estrita de claims JWT (`NaN`, `iat`, `aud`, `azp`, `email_verified`), revogação imediata de sessão sem cache e sanitização recursiva.
   - **T9:** Neutralização contra formula injection (`=`, `+`), bloqueio de FK inexistente, unicidade e proteção de colunas calculadas.
   - **T10:** Bloqueio de `OVERPAYMENT`, Cenário D (cancelamento com multa retida + estorno sem desconto duplo) e expiração de pré-reserva abaixo do sinal mínimo previsto.
   - **T11:** Endurecimento do router HTTP (`doGet` restrito a `health` + bloqueio de `session_token` na URL + limite UTF-8 em `doPost`).
   - **T12:** Rate-limiting de `auth.challenge` por origem, lockout progressivo de login e revogação por limite de sessões.
   - **T13:** Validação de capacidades inteiras estritas, proteção contra edição destrutiva de frota ativa e bloqueio de conflito de datas do veículo (`CONFLITO_VEICULO`).
   - **T14:** Detecção de duplicidade sem exposição de PII, troca de assento, check-in e manifesto ANTT.
   - **T15:** Política operacional de `NO_SHOW` (retenção padrão de assento vs liberação pré-viagem com `liberar_assento: true`).
   - **T16:** Lista de espera (transições de status, vínculo de reserva convertida e auditoria).
   - **T17:** Aritmética em centavos, status inicial `PENDENTE_CONFERENCIA`, unicidade de referência externa e acumulação em parcelas.
   - **T18:** Estorno recuperável FK-safe em duas fases (`PENDENTE` -> `CONFIRMADO`), reversão acumulada (`REVERSAO_EXCEDENTE`) e recuperação de estorno interrompido.
   - **T19:** Bloqueio unificado LGPD em `CLIENTES` e `PASSAGEIROS` com excursão ativa ou saldo pendente.
   - **T20:** Auditoria HMAC `v2` canônica (pipes `|`, Unicode e formula injection).
   - **T21:** Backup no Drive com validação pós-cópia e restauração segura em modo `ISOLADO`.
   - **T22:** RBAC administrativo estrito no router (`usuarios.*`, `configuracoes.*`), proteção contra remoção do último administrador e limites de configuração.
   - **T22B:** Hierarquia Proprietário Master, proteção da conta principal e criação/promoção de Administradores exclusiva do Master.
   - **T23:** Detecção cirúrgica da rotina de reconciliação nas 35 abas (`EXCURSOES`, `RESERVAS`, `ASSENTOS`, `ALOCACOES_PAGAMENTO`, `COTACOES`).
   - **T24:** Idempotência estrita, rollback em erro de pré-validação na confirmação, recuperação unificada (`sistema.recuperarOperacoesPendentes` limpando estorno `PENDENTE` + alocação órfã), bloqueio de cancelamento de reserva com estorno pendente e estorno integral.
   - **T25:** Manutenção diária end-to-end e restauração controlada em modo `PRODUCAO` com confirmação explícita.
3. **Execução simulada local (CI / desenvolvimento):**
   - Na raiz do repositório Node/React, `npx tsx tests/appsScriptBackend.test.ts` executa os 25 cenários oficiais (`T1–T25`) mais os cenários complementares em VM Node.js simulada (`T26–T70`, cobrindo RS256, sessões, router, backup/migração, Cadastro Central/Pessoa 360/Dependentes sem colisão de CPF, idempotência e recuperação de `converterCotacaoEmVenda_` com injeção de falhas em cada etapa). **Importante:** essa execução local usa shims de Sheets/Drive/Properties e **não substitui** a execução final de `executarTodosOsTestes` dentro do runtime real do Google Apps Script antes do go-live.


