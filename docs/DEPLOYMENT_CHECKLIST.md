# Checklist de Implantação e Go-Live — Odyssey Tur (Firebase Spark + Cloudflare Pages)

**Arquitetura em produção:** `React + TypeScript + Vite + Tailwind CSS → Firebase Authentication → Cloud Firestore → Firestore Security Rules` (100% compatível com o plano gratuito **Firebase Spark**, sem Google Apps Script, sem Google Sheets operacional, sem Cloud Functions e sem Supabase).

---

## 1. Concluído no Workspace (Infraestrutura e Código)

- [x] **Projeto Firebase Provisionado:**
  - `projectId`: `big-mark-2nm8c`
  - `firestoreDatabaseId`: `ai-studio-remixodysseytur2-fb54d8fa-54bd-4053-a361-45e6186e3e54`
  - `authDomain`: `big-mark-2nm8c.firebaseapp.com`
- [x] **Regras de Segurança (`firestore.rules`) implantadas:** todas as 49 coleções do `firebase-blueprint.json` protegidas com RBAC estrito, isolamento de cofres sensíveis (`clientes_sensivel`, `passageiros_sensivel`, `fornecedores_sensivel`), imutabilidade de `auditoria` e `fluxo_caixa` e proteção de bootstrap do Master Owner (`odysseyturpp@gmail.com`).
- [x] **Autenticação 100% Firebase Auth:** `LoginView`, `src/lib/firebase.ts` e `authAndUsersService.ts` operando exclusivamente com Firebase Authentication (E-mail e Senha) e allowlist de colaboradores na coleção `usuarios`.
- [x] **Transações Atômicas no Cloud Firestore:** verificação de conflito de veículo, reserva/troca/bloqueio/cancelamento de assentos, recebimentos idempotentes em centavos inteiros, estornos, pagamento de despesas e conversão Cotação → Venda via `runTransaction`.
- [x] **Cofre LGPD e Auditoria Imutável:** mascaramento de CPF/documentos na leitura padrão, registros sensíveis segregados, anonimização sob demanda e encadeamento SHA-256 em `auditoria`.
- [x] **Importador Legado e Backup/Restore JSON:** disponíveis em `Configurações` para perfis administrativos (`*`).
- [x] **Compatibilidade Cloudflare Pages:** `public/_headers` (CSP e proteção de headers) e `public/_redirects` (`/* /index.html 200` para roteamento SPA).
- [x] **Build otimizado:** `React.lazy` + `<Suspense>` e `codeSplitting` no `vite.config.ts` separando `vendor-firebase` e `vendor-react`.

---

## 2. Pré-Requisitos Manuais no Console Firebase (`big-mark-2nm8c`)

Antes do primeiro acesso da equipe em produção:

- [ ] **Habilitar E-mail e Senha:** em **Firebase Console → Authentication → Sign-in method**, confirmar que o provedor **E-mail/senha** está ativo.
- [ ] **Cadastrar Domínios Autorizados:** em **Authentication → Settings → Authorized domains**, incluir o domínio final do **Cloudflare Pages** (`*.pages.dev` e domínio próprio, se houver) além de `localhost`.
- [ ] **Garantir conta verificada do Master Owner:** criar no **Firebase Authentication** a conta `odysseyturpp@gmail.com` com `emailVerified = true` (ou concluir o link de verificação de e-mail).
- [ ] **Primeiro login de bootstrap:** acessar o sistema com `odysseyturpp@gmail.com` para inicializar automaticamente:
  - o registro protegido `PROPRIETARIO_MASTER` em `usuarios`, `perfis`, `permissoes` e `auth_uid_index`;
  - parâmetros padrão da agência em `configuracoes`;
  - registro inicial na trilha `auditoria`.
- [ ] **Autorizar demais colaboradores:** após o bootstrap, acessar **Configurações → Usuários e Permissões**, cadastrar os e-mails e perfis da equipe (`ADMINISTRADOR`, `SOCIO`, `FINANCEIRO`, `OPERACIONAL`, `CONSULTA`) e garantir que cada usuário tenha sua conta correspondente ativa com e-mail verificado no Firebase Authentication.

---

## 3. Publicação no Cloudflare Pages

- [ ] **Comando de build:** `npm run build`
- [ ] **Diretório de saída:** `dist`
- [ ] **Versão recomendada do Node.js:** `20`+
- [ ] **Variáveis públicas opcionais (`.env.example`):** caso deseje sobrescrever o `firebase-applet-config.json` por ambiente, configurar `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_DATABASE_ID` e `VITE_FIREBASE_STORAGE_BUCKET` (nunca inserir chaves privadas ou tokens de servidor).

---

## 4. Smoke Tests Pós-Publicação (Navegador)

- [ ] Realizar login com `odysseyturpp@gmail.com` e validar abertura do Dashboard sem erros de permissão.
- [ ] Acessar **Configurações → Auditoria e Backup** e testar:
  - `Verificar integridade da auditoria`;
  - `Reconciliar sistema`;
  - `Gerar & Baixar Backup (JSON)`.
- [ ] Caso haja histórico em planilhas antigas, seguir `docs/LEGACY_MIGRATION_GUIDE.md` usando **Validar (Dry-Run)** antes de gravar no Firestore.
- [ ] Cadastrar ao menos 1 veículo, 1 ponto de embarque, 1 excursão de teste, 1 reserva com assento e validar o fechamento automático de vagas e receita.
- [ ] Testar login com conta de perfil `OPERACIONAL` ou `CONSULTA` para confirmar ocultação de custos, margens, lançamentos financeiros e ações restritas.
