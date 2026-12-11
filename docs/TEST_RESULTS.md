# Resultados de Testes e Verificações — Odyssey Tur (Arquitetura Firebase)

> **Declaração estrita de ambiente de execução:**
> - As verificações de **TypeScript (`npm run lint`)**, **build de produção Vite (`npm run build`)**, **lint estático de regras (`eslint firestore.rules`)** e **suíte estrutural das regras Firestore (`firestore.rules.test.ts`)** foram executadas diretamente sobre os arquivos reais do projeto.
> - A suíte de domínio (`tests/firebaseDomain.test.ts`) executa os serviços reais de `src/services/firebase/*` e `OdysseyClient` sobre **`InMemoryFirestoreStore`** (com criptografia SHA-256 real via WebCrypto/Node `crypto` e simulação transacional de concorrência).
> - A suíte de interface/cliente (`tests/firebaseUiAndClient.test.ts`) executa renderização SSR (`renderToStaticMarkup`) dos módulos React reais e varredura estática do diretório `src/`.
> - **Limitação declarada:** fluxos interativos em navegador com **Firebase Authentication ao vivo** e transações concorrentes diretamente contra os servidores do **Cloud Firestore** devem ser validados após o primeiro acesso com `odysseyturpp@gmail.com` no projeto `big-mark-2nm8c`.

---

## 1. Resumo das Execuções Observadas

| Verificação | Categoria | Comando | Ambiente | Resultado |
|---|---|---|---|---|
| Typecheck TypeScript | Análise Estática | `npm run lint` (`tsc --noEmit`) | Real (Node/TS local) | **PASSOU (0 erros)** |
| Build de Produção Frontend | Build | `npm run build` (`vite build`) | Real (Vite 8.4.1) | **PASSOU** (aviso não bloqueante de chunk `vendor-firebase` = 580,97 kB / 174,10 kB gzip) |
| Suíte de Domínio Firebase | Testes Unitários / Transacionais | `npx tsx tests/firebaseDomain.test.ts` | Simulado (`InMemoryFirestoreStore`) + `OdysseyClient` real | **PASSOU (6/6 grupos de teste)** |
| Suíte de UI, RBAC & Higiene | SSR React / Contratos / Scan Estático | `npx tsx tests/firebaseUiAndClient.test.ts` | SSR local + varredura em `src/` | **PASSOU (5/5 verificações)** |
| Análise Estática Security Rules | Lint de Regras | `npx eslint firestore.rules` | Real (`@firebase/eslint-plugin-security-rules`) | **PASSOU (0 erros)** |
| Cobertura de Coleções e Vetores Rules | Auditoria de Regras | `npx tsx firestore.rules.test.ts` | Análise estrutural real sobre `firestore.rules` e `firebase-blueprint.json` | **PASSOU (49 coleções protegidas; 12/12 vetores Dirty Dozen validados)** |
| Higiene Pós-Migração em `src/` | Varredura `grep` | `grep -rnE "appsScriptClient\|gisAuth\|types/appsScript\|VITE_APPS_SCRIPT\|VITE_GAS_WEB_APP_URL\|script\.google\.com" src/` | Real | **PASSOU (0 ocorrências em `src/`)** |
| Login Firebase Auth + Firestore ao vivo | Teste E2E em Navegador | Acesso real via Browser | Firebase Auth + Cloud Firestore reais | **PENDENTE DE TESTE EM NAVEGADOR** (após habilitar provedor E-mail/Senha e domínios autorizados no Console Firebase) |

---

## 2. Cobertura da Suíte de Domínio (`tests/firebaseDomain.test.ts`)

1. **Matemática financeira exata em centavos inteiros:** soma sem erro de ponto flutuante (`toCentavos` / `fromCentavos`), parse pt-BR (`R$ 3.490,99` → `349099`), rateio exato de parcelas (`splitCentavos`) e cálculo percentual (`calcPercentCentavos`).
2. **Bootstrap exclusivo Master Owner, imutabilidade e RBAC granular:** provisionamento automático de `odysseyturpp@gmail.com` como `PROPRIETARIO_MASTER` (`*`), rejeição (`MASTER_PROTEGIDO`) em tentativa de rebaixamento/inativação, criação de colaboradores `OPERACIONAL` / `FINANCEIRO` e bloqueio estrito (`PERMISSAO_NEGADA`) para `OPERACIONAL` em visão financeira e auditoria.
3. **Excursões, conflito de veículo e concorrência transacional de reservas/pagamentos:**
   - geração automática de assentos físicos e bloqueio administrativo de assento;
   - rejeição de sobreposição de veículo (`CONFLITO_VEICULO`);
   - disputa simultânea (`Promise.all`) pelo mesmo assento garantindo apenas 1 vencedor e rejeição determinística do concorrente;
   - prevenção de passageiro duplicado na mesma excursão e troca atômica de assento;
   - pagamento idempotente em centavos, rejeição de pagamento acima do saldo (`PAGAMENTO_EXCEDE_SALDO`), estorno parcial, despesa vinculada, consolidação em `painelFinanceiroExcursao`, mascaramento LGPD para perfil operacional e anonimização de titular.
4. **Conversão atômica Cotação → Venda Intermediada:** vinculação CRM, geração da venda, passageiros da venda e lançamento financeiro correspondente.
5. **Auditoria SHA-256, detecção de adulteração, reconciliação e Backup/Restore:** verificação de integridade detectando manipulação manual de registro de auditoria, exportação de snapshot com `checksum_sha256`, pré-validação em modo `ISOLADO` e restauração controlada em modo `PRODUCAO` preservando a imutabilidade de `auditoria`.
6. **Importador Legado de Planilhas (JSON & CSV):** parse CSV com delimitador `;`, relatório `DRY_RUN` antes da escrita, conversão automática para `*_centavos`, segregação de CPF sensível e idempotência ao reimportar o mesmo lote sem duplicar documentos.

---

## 3. Cobertura da Suíte de UI, RBAC e Higiene (`tests/firebaseUiAndClient.test.ts`)

- Renderização SSR de `LoginView` confirmando ausência de editor de URL Apps Script e presença do fluxo de e-mail/senha + recuperação de senha.
- Renderização SSR de `AdministrationShell` validando exibição completa para `PROPRIETARIO_MASTER` e marcação de restrição RBAC para `OPERACIONAL`.
- Renderização SSR de `SettingsModule` confirmando bloqueio para não-administradores, presença das abas **Auditoria & Backup** (JSON) e **Importar Planilha Legada**, e remoção de referências ao Google Drive.
- Smoke render em SSR de `Dashboard`, `ExcursionsModule`, `SalesReservationsModule`, `ClientsModule`, `UsersModule` e `ReportsModule`.
- Validação dos helpers de RBAC, usuários, excursões, diagnóstico de conexão e varredura completa de `src/` confirmando zero importações ou URLs do legado Google Apps Script / GIS.
