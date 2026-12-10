# Odyssey Tur — versão corrigida

Backend administrativo privado usando Google Sheets, Google Apps Script V8, Google Drive e Google Identity Services. O frontend React existente permanece separado e não foi alterado.

## Segurança e limites

As rotas privadas exigem token opaco de sessão validado contra `SESSOES` e usuário ativo em `USUARIOS`. O ID token GIS é validado localmente por RS256, JWKS, issuer, audience, azp, exp, iat, email_verified e nonce. Se o JWKS não estiver disponível, o login falha fechado; não existe fallback que trate payload decodificado como prova de assinatura.

`auth.challenge` e `auth.loginGoogle` são rotas públicas mínimas necessárias para iniciar o login. Nenhum dado privado ou operação administrativa pode ser executado sem sessão válida e RBAC. O deployment continua dependente da configuração manual do Apps Script; a camada server-side é a barreira efetiva.

Google Sheets não fornece transações ACID. As operações críticas fazem pré-validação sob `LockService` e, quando uma falha ocorre após uma escrita, marcam o registro como pendente/invalidado e registram uma compensação. Isso é consistência recuperável, não rollback ACID.

## Instalação isolada

1. Crie um projeto Apps Script de teste e copie os `.gs` de `src/` e o teste.
2. Configure `ADMIN_BOOTSTRAP_EMAIL` explicitamente em `00_Config.gs`; não dependa da identidade efetiva do implantador.
3. Execute `inicializarBancoOdysseyTur()` somente no projeto de teste. O bootstrap usa estado `IN_PROGRESS`/`COMPLETED`, lock, validação de todas as abas/cabeçalhos e não apaga colunas extras durante reconexão.
4. Configure o Client ID GIS com `configurarGoogleClientId('...')`.
5. Publique o Web App conforme a política da organização. Se usuários externos precisarem acessar, a publicação pode permanecer acessível para iniciar o desafio, mas as rotas privadas continuam obrigatoriamente autenticadas no backend. Verifique manualmente a implantação efetiva.
6. Execute `instalarTriggersAutomaticos()` somente após homologar autenticação e permissões.

## Testes

`executarTodosOsTestes()` cria uma planilha temporária, roda a suíte existente e envia a planilha de teste para a lixeira no `finally`. Nunca execute na planilha de produção. A suíte foi atualizada para reconhecer estorno no resultado operacional realizado.

Foram adicionadas proteções no repositório contra: IDs/chaves duplicados, referências inexistentes, sobrescrita de fórmulas e formula injection em texto livre. Ainda é necessário executar a suíte no Apps Script para validar APIs reais, quotas, proteções e comportamento de deployment.
