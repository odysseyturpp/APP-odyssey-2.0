# Auditoria Técnica — Odyssey Tur (03/12/2026 → Endurecimento Fase 2)

**Escopo:** Revisão técnica completa do backend Google Apps Script (`apps-script/src/*.gs`), esquema de 25 abas (`01_Schema.gs`), cliente HTTP TypeScript (`src/services/appsScriptClient.ts`, `src/types/appsScript.ts`), suíte de validação (`apps-script/tests/99_ValidationTests.gs`) e procedimentos operacionais de implantação e recuperação.

> **Observação de transparência sobre controle de versão:** O diretório de trabalho atual não possui diretório `.git` local; portanto, não foi possível inspecionar histórico de commits, diffs ou branches diretamente no Git local. Toda a auditoria foi conduzida diretamente sobre os arquivos-fonte presentes no workspace.

---

## 1. Resumo Executivo

A arquitetura do sistema Odyssey Tur foi integralmente preservada (**React 19 + TypeScript + Vite + Tailwind CSS** no frontend, **Google Apps Script** no backend, **Google Sheets com 25 abas** como base relacional/fórmulas, **Google Drive** para backups e **Google Identity Services (GIS)** por RS256/JWKS). A interface visual desktop e mobile aprovada não foi alterada.

A auditoria identificou riscos críticos e médios concentrados em seis frentes:
1. **Integridade financeira e aritmética monetária**
2. **Estornos em múltiplas etapas e preservação de chave estrangeira**
3. **Concorrência de frota/veículos, capacidades e política de `NO_SHOW`**
4. **Cadeia HMAC da auditoria, roteamento HTTP e proteção contra escalonamento RBAC**
5. **LGPD unificada (`CLIENTES` + `PASSAGEIROS`) e confiabilidade de backup/restauração**
6. **Alinhamento de contratos entre `11_Router.gs` e `src/services/appsScriptClient.ts`**

---

## 2. Achados Detalhados da Auditoria

### A. Financeiro, Estornos e Expiração de Pré-Reservas
- **Ponto flutuante em centavos:** Soma de parcelas, descontos, estornos e taxas estava vulnerável a desvios binários (`0.1 + 0.2`) em validações de fronteira.
- **Estornos não atômicos e risco de FK órfã:** Fluxo anterior podia registrar movimentos de reversão sem registro prévio válido em `ESTORNOS_PAGAMENTOS`, além de não somar corretamente múltiplas reversões parciais acumuladas contra a mesma alocação origem.
- **Promoção prematura de pré-reserva abaixo do sinal mínimo:** `atualizarStatusFinanceiroReserva_` promovia qualquer pagamento `> 0` para `CONFIRMADA_PARCIAL` sem confrontar `valor_sinal_previsto`, impedindo `expirarPreReservasVencidas_` de expirar reservas vencidas com sinal insuficiente. *(Bug detectado e corrigido durante a execução real da suíte T10 na Fase 2.)*
- **Reversões manuais ignoradas quando havia crédito não alocado:** `estornarPagamento_` ignorava `payload.reversoes` quando `creditoNaoAlocadoCents >= valorEstornoCents`. *(Bug detectado e corrigido na execução de T18 na Fase 2.)*
- **Status inicial de `PENDENTE_CONFERENCIA`:** Exigia bloqueio estrito contra liquidação antecipada (`LIQUIDADO`) e validação de unicidade para `referencia_externa_transacao`.
- **Confirmação/registro de pagamento com alocação incompleta após falhas:** `confirmarPagamentoPendente_` alterava `PAGAMENTOS` para `CONFIRMADO`/`LIQUIDADO` antes de validar e alocar parcelas (sem `try/catch` de compensação), e `registrarPagamento_` não revertia linhas recém-inseridas em `ALOCACOES_PAGAMENTO` nem restaurava `PARCELAS` quando uma etapa pós-alocação falhava. Além disso, `estornarPagamento_` não restaurava o status anterior de `PAGAMENTOS` se a Fase 4 falhasse após atualizar `PAGAMENTOS`, e `recuperarOperacoesPendentes` cobria apenas `ESTORNOS_PAGAMENTOS` em `PENDENTE` sem limpar alocações órfãs `CONFIRMADA` ligadas a pagamentos em `PENDENTE_CONFERENCIA`/`CANCELADO`. *(Corrigidos na conclusão da Fase 2.)*
- **Falhas parciais dentro da própria rotina de compensação (`compensarFalhaPosPagamento_`) e silenciamento de erro de auditoria:** A compensação utilizava blocos `try/catch` que ignoravam falhas ao reverter `ALOCACOES_PAGAMENTO`, restaurar `PARCELAS` ou gravar `AUDITORIA`, permitindo que `PAGAMENTOS` retornasse indevidamente a `PENDENTE_CONFERENCIA` e gravava status `'REVERTIDA'` fora do esquema estrito de `ALOCACOES_PAGAMENTO` (`CONFIRMADA`/`CANCELADA`) marcando `excluido_logico: true`. Passou a bloquear o retorno do pagamento enquanto alocações e parcelas não forem 100% revertidas, preservar histórico (`status: 'CANCELADA'`, `excluido_logico: false`), nunca silenciar falhas de `registrarAuditoria_`, persistir pendências em `PROP_PENDENCIAS_RECONCILIACAO` visíveis à `executarReconciliacaoIntegridade_` e concluir a recuperação somente após todas as etapas e a auditoria terem sucesso de forma idempotente. *(Corrigido na revisão final de compensação financeira.)*
- **Idempotência de pagamento e consistência operacional de reserva/assento:** Reenvio de `registrarPagamento_` como `CONFIRMADO` sobre pagamento preso em `PENDENTE_CONFERENCIA` (ou com pendência ativa de reconciliação) bloqueia explicitamente (`OPERACAO_INTERROMPIDA`) e valida `taxa_operadora_valor`; `cancelarPagamento_` e `cancelarReserva_` bloqueiam enquanto houver pendência ou estorno `PENDENTE`; e `trocarAssentoPassageiro_` ressincroniza a lotação da excursão ao alocar assento para criança de colo. *(Corrigidos na conclusão da Fase 2 e revisão final.)*

### B. Capacidade de Veículos, Conflitos e `NO_SHOW`
- **Capacidades não inteiras / edição destrutiva de frota:** Campos como `capacidade_legal_passageiros` e `qtd_assentos_fisicos` exigiam validação inteira estrita (`validarInteiroEstrito_`), além de proteção impedindo reduzir capacidade abaixo da ocupação em excursões ativas.
- **Conflito de agenda de veículo:** Faltava bloqueio automático (`CONFLITO_VEICULO`) impedindo alocar o mesmo veículo em excursões com sobreposição de datas (`data_saida`..`data_retorno`).
- **Política indefinida de `NO_SHOW`:** Necessidade de explicitar e validar regra operacional para retenção padrão de assento após `NO_SHOW`, restringindo liberação explícita (`liberar_assento: true`) ao período pré-viagem.

### C. Segurança, Sessões, RBAC e Router HTTP
- **Risco de escalonamento em `permissoes_customizadas_json`:** Usuário não administrador poderia receber `'*'` via JSON customizado caso não houvesse bloqueio estrito de sanitização administrativa.
- **Proteção contra remoção/inativação do último administrador:** Risco de lockout total da plataforma se o último `ADMINISTRADOR` ativo fosse rebaixado ou inativado.
- **Router `doGet` / `doPost`:** Necessidade de restringir `doGet` exclusivamente a `?action=health` (rejeitando `session_token` em URL), validar tamanho do payload em bytes UTF-8 reais (multibyte) e mascarar CPFs/JWTs/tokens em logs internos de erros não catalogados.
- **Anti-abuso no fluxo GIS:** Necessidade de rate-limiting por dispositivo/origem em `auth.challenge`, bloqueio progressivo após falhas consecutivas de login e limite máximo de sessões ativas simultâneas (5 por usuário, revogando a mais antiga).

### D. Auditoria HMAC, Bootstrap, Backup e LGPD
- **Fragilidade do delimitador `|` na cadeia HMAC `v1`:** Valores contendo pipes `|`, acentos Unicode ou prefixo anti-formula-injection (`'`) podiam quebrar a recomposição de cadeia. Necessário formato `v2:` com JSON canônico mantendo leitura retrocompatível de eventos `v1`.
- **Sobrescrita silenciosa de cabeçalhos no bootstrap:** Reexecuções podiam ocultar divergência estrutural; necessário falhar fechado (`SCHEMA_INCOMPATIVEL`) e criar migração controlada com backup prévio (`migrarSchemaControlado_`).
- **Backups sem validação pós-cópia e ausência de restore testado:** Risco de rotacionar backups íntegros após gerar cópia corrompida, e ausência de fluxo seguro de restauração `ISOLADO` vs `PRODUCAO`.
- **Bloqueio LGPD incompleto para `PASSAGEIROS`:** Anonimização precisava validar excursões ativas e saldos pendentes de forma unificada tanto para `CLIENTES` quanto para `PASSAGEIROS`.
- **Reconciliação superficial:** `executarReconciliacaoIntegridade_` precisava cobrir todas as 25 abas (`CUSTOS`, `DESPESAS`, `EXCURSOES`, `RESERVAS`, `ASSENTOS`, `ALOCACOES_PAGAMENTO`, `AUDITORIA`).

### E. Contrato Frontend (`appsScriptClient.ts` & `appsScript.ts`)
- Múltiplas ações já expostas em `11_Router.gs` não possuíam tipos ou wrappers dedicados em `src/types/appsScript.ts` e `src/services/appsScriptClient.ts`, e códigos de erro do backend (`RATE_LIMIT`, `METODO_NAO_PERMITIDO`, `CONFLITO_VEICULO`, `OPERACAO_INTERROMPIDA`, `ERRO_INTEGRIDADE`) precisavam de mapeamento explícito.
