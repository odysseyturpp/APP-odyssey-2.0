# Relatório técnico de correções — Odyssey Tur

**Data da cópia corrigida:** 03/12/2026  
**Escopo:** cópia isolada em `/home/ubuntu/work/odyssey-tur-corrigido`  
**Arquitetura preservada:** React + Google Sheets + Google Apps Script V8 + Google Drive + Google Identity Services

## Resultado executivo

Foram corrigidos **7 dos 8 grupos de problemas críticos** identificados na auditoria original. O oitavo grupo — instalação automática de triggers — permanece deliberadamente manual por depender de autorização/efeito operacional no projeto Apps Script. Não houve acesso a contas Google, planilhas reais ou implantação.

A versão corrigida **não deve ser declarada pronta para produção** ainda. Ela está pronta para uma rodada de homologação em projeto Apps Script e planilha temporários, seguida de configuração manual e testes de implantação.

## Correções implementadas

1. **Autenticação e roteamento:** removido o fail-open de `tokeninfo`; sem JWKS/assinatura RS256 válida o login é rejeitado. `exp` e `iat` são obrigatórios e numéricos finitos, além de issuer, audience, azp, email verificado e nonce. A sessão é sempre conferida em `SESSOES`; cache não autoriza sessão revogada. `doGet`/`doPost` têm parsing seguro e resposta de erro sem detalhes internos. Apenas `health`, `auth.challenge` e `auth.loginGoogle` são públicas.
2. **Bootstrap e reconexão:** estado `IN_PROGRESS`/`COMPLETED`, lock, validação de abas e cabeçalhos, inicialização/reparo de segredos, reconexão sem aceitar uma planilha apenas pelo nome e sem apagar colunas extras. Proteções de `AUDITORIA` e colunas de fórmula passaram a ser efetivas (`warningOnly=false`).
3. **Repositório:** metadados de FKs essenciais, detecção de chaves duplicadas/idempotência, filtro consistente de exclusão lógica, rejeição de escrita em colunas calculadas e reaplicação de fórmulas após update. Texto livre iniciado por `=`, `+`, `@` ou `-` é neutralizado antes de ir para Sheets.
4. **Auditoria:** append/checkpoint protegido por lock próprio, segredo HMAC obrigatório com falha fechada e sanitização recursiva de objetos/arrays, inclusive campos sensíveis aninhados.
5. **Reservas e pagamentos:** pré-validação de parcelas e sinal; compensação lógica de registros parciais de reserva; pagamento que falha após a inserção fica `PENDENTE_CONFERENCIA`; rejeição de overpayment; referências e idempotência passam pelo repositório.
6. **Política financeira:** cálculo live inclui histórico econômico de passageiros cancelados, preserva multa/valor contratado e desconta estornos no resultado realizado. Fórmula da aba `EXCURSOES` foi alinhada para subtrair `total_estornado`.
7. **Testes:** suíte Apps Script preservada e ampliada para T1–T10, cobrindo claims estritos, sanitização recursiva, formula injection, FK inexistente, duplicidade, overpayment e proteção de fórmula.
8. **Triggers:** não automatizados nesta cópia. A função existente continua disponível e a instalação permanece uma etapa manual de implantação/homologação.

## Arquivos alterados

| Arquivo | Alteração |
|---|---|
| `apps-script/src/00_Config.gs` | Estado de bootstrap; remoção da configuração de fallback tokeninfo |
| `apps-script/src/01_Schema.gs` | Fórmulas de valor histórico/multa e resultado líquido de estorno |
| `apps-script/src/02_Utils.gs` | Segredos obrigatórios, neutralização de texto e sanitização recursiva |
| `apps-script/src/03_Bootstrap.gs` | Lock/estado/validação/reconexão/proteções |
| `apps-script/src/04_AuditAndIntegrity.gs` | Lock próprio e HMAC fail-closed |
| `apps-script/src/05_AuthGIS.gs` | JWT fail-closed, claims estritos e sessão sem autorização por cache |
| `apps-script/src/06_RepoBase.gs` | FKs, unicidade, fórmulas e neutralização |
| `apps-script/src/08_ReservasAssentosService.gs` | Pré-validação e compensação de reserva; no-show/cancelamento |
| `apps-script/src/09_FinanceiroService.gs` | Overpayment, pendência recuperável e cálculo live |
| `apps-script/src/11_Router.gs` | Parsing/erros seguros e rotas públicas limitadas |
| `apps-script/tests/99_ValidationTests.gs` | Testes T8–T10 e atualização de expectativa de estorno |
| `apps-script/README.md` | Instruções e limitações reais |

**Total:** 12 arquivos de código/teste/documentação alterados; frontend React: **0 arquivos alterados**.

## Validações executadas

- **Sintaxe JavaScript/Apps Script:** 13/13 arquivos verificados por `node --check` após cópia temporária `.gs` → `.js`; **13 passaram, 0 falharam**.
- **Inspeção estática:** marcadores de fallback tokeninfo removidos do módulo de autenticação; somente as rotas públicas esperadas permanecem no roteador; duplicidade de metadados do repositório corrigida.
- **Teste Apps Script T1–T10:** **não executado neste ambiente**, porque exigiria `SpreadsheetApp`, `DriveApp`, `LockService`, `Utilities` e uma planilha temporária dentro de uma conta Google. O código do teste cria e envia a planilha de teste para a lixeira no `finally`, mas isso não foi acionado.
- **Frontend:** não recompilado nem alterado, pois não houve mudança intencional do contrato dos endpoints existentes.

## Riscos residuais

1. As APIs Google e a semântica de proteções de Sheets ainda precisam ser testadas em projeto temporário real.
2. A correção não transforma Sheets em banco ACID. Compensação e estados pendentes exigem reconciliação operacional.
3. A implantação do Web App, Client ID GIS, executores, escopos, usuários autorizados, permissões do Drive e proteção das abas ainda é manual.
4. A validade de JWKS depende da disponibilidade de `UrlFetchApp` e das permissões do Apps Script; a indisponibilidade agora bloqueia login, como desejado.
5. A instalação de triggers automáticos permanece manual e não foi considerada concluída.
6. O frontend existente precisa ser validado contra mensagens de erro públicas/códigos de sessão em uma homologação, embora nenhuma alteração de contrato tenha sido feita.
