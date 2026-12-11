# Guia de Configuração Firebase — Odyssey Tur

Este guia descreve a configuração inicial do projeto Firebase (`big-mark-2nm8c`) para operar a Odyssey Tur no plano gratuito **Firebase Spark**.

---

## 1. Visão Geral da Arquitetura

- **Frontend:** SPA React + TypeScript + Vite (`dist/`), hospedável no **Cloudflare Pages** com `public/_redirects` (`/* /index.html 200`) e `public/_headers`.
- **Autenticação:** **Firebase Authentication** (E-mail e Senha).
- **Banco de Dados:** **Cloud Firestore** (`databaseId: ai-studio-remixodysseytur2-fb54d8fa-54bd-4053-a361-45e6186e3e54`).
- **Segurança:** `firestore.rules` validada e implantada diretamente no projeto Firebase — sem necessidade de Cloud Functions ou servidor intermediário.

---

## 2. Configuração no Console Firebase

### 2.1. Ativar Autenticação por E-mail e Senha
1. Acesse o [Console do Firebase](https://console.firebase.google.com/) e abra o projeto **`big-mark-2nm8c`**.
2. No menu lateral, entre em **Authentication → Sign-in method**.
3. Ative o provedor **E-mail/senha** e salve.

### 2.2. Cadastrar Domínios Autorizados
1. Em **Authentication → Settings → Authorized domains**, clique em **Add domain**.
2. Adicione os domínios onde a aplicação será acessada:
   - domínio padrão do Cloudflare Pages (ex.: `odyssey-tur.pages.dev`);
   - domínio personalizado da agência (se aplicável);
   - `localhost` (para testes locais).

### 2.3. Criar e Verificar o Proprietário Master
1. Em **Authentication → Users**, cadastre (ou confirme) o usuário **`odysseyturpp@gmail.com`**.
2. **Importante:** As regras de segurança exigem `email_verified == true` (`auth.token.email_verified`). Caso a conta tenha sido criada sem verificação automática, envie o e-mail de verificação pela tela de login (`Esqueci minha senha` / fluxo de verificação) ou confirme o status **Verificado** no usuário antes de operar gravações protegidas.

---

## 3. Primeiro Acesso (Bootstrap Automático)

Ao realizar o **primeiro login** com **`odysseyturpp@gmail.com`**:

1. O serviço `authAndUsersService.ts` executa automaticamente o bootstrap seguro no Cloud Firestore:
   - Cria/atualiza os documentos iniciais em **`usuarios`**, **`perfis`**, **`permissoes`** e **`auth_uid_index`**;
   - Define `perfil = "PROPRIETARIO_MASTER"` com permissão total (`["*"]`);
   - Inicializa catálogos e parâmetros padrão em **`configuracoes`** (prazos de pré-reserva, percentual padrão de sinal, retenção LGPD, categorias financeiras e formas de pagamento);
   - Grava o primeiro registro encadeado (SHA-256) na coleção **`auditoria`**.
2. A conta do Proprietário Master possui proteção de imutabilidade no cliente e nas `firestore.rules` (não pode ser rebaixada, desativada ou ter a permissão `*` removida).

---

## 4. Cadastro de Colaboradores e Permissões (RBAC)

A coleção **`usuarios`** funciona como lista oficial de autorização (*allowlist*) do sistema:

1. Acesse **Configurações → Usuários e Permissões**.
2. Cadastre cada colaborador informando nome, e-mail exato (idêntico ao do Firebase Authentication) e perfil:
   - `ADMINISTRADOR` — acesso completo e manutenção do sistema.
   - `SOCIO` — gestão executiva, comercial e financeira (sem ações exclusivas de infraestrutura admin quando aplicável).
   - `FINANCEIRO` — acesso completo a recebimentos, pagamentos, estornos, despesas, fluxo de caixa e relatórios financeiros.
   - `OPERACIONAL` — cadastro de clientes, passageiros, excursões, reservas, assentos, CRM e cotações (**sem acesso a custos, margens, lucro líquido ou lançamentos financeiros**).
   - `CONSULTA` — visualização operacional somente leitura (sem escrita e sem dados financeiros restritos).
3. Crie a respectiva conta de login (e-mail + senha) para o colaborador em **Firebase Console → Authentication → Users** com e-mail verificado.
4. No primeiro login do colaborador, o sistema vincula automaticamente `auth_uid_index/{uid}` ao documento correspondente em `usuarios`.

---

## 5. Variáveis de Ambiente (`.env.example`)

Por padrão, o aplicativo lê a configuração pública em `/firebase-applet-config.json`. Para ambientes externos ou builds no Cloudflare Pages, é possível informar opcionalmente as variáveis públicas `VITE_FIREBASE_*` listadas em `.env.example`. Nenhuma chave secreta privada deve ser exposta no frontend.
