# Especificação de Segurança Firestore — Odyssey Tur

## 1. Invariantes de Segurança e Integridade
1. **Master Gate (Zero-Trust & E-mail Verificado)**: Nenhum documento em nenhuma coleção pode ser lido ou gravado sem `request.auth != null`, `request.auth.token.email_verified == true` e vínculo ativo na allowlist (`auth_uid_index/{uid}` → `usuarios/{id_usuario}.ativo == true`), com bootstrap restrito exclusivamente ao e-mail verificado do proprietário master (`odysseyturpp@gmail.com`).
2. **Isolamento Financeiro Estrito**: Coleções financeiras (`pagamentos`, `parcelas`, `alocacoes_pagamento`, `estornos_pagamentos`, `despesas`, `pagamentos_despesas`, `custos`, `receitas`, `fluxo_caixa`, `lancamentos_financeiros`, `simulacoes_ocupacao`) negam leitura e escrita a perfis sem permissão financeira (`OPERACIONAL` e `CONSULTA`).
3. **Isolamento LGPD de PII Sensível**: Números completos de CPF/RG, observações médicas/sensíveis restritas e dados bancários/PIX residem em coleções isoladas (`clientes_sensivel`, `passageiros_sensivel`, `fornecedores_sensivel`) bloqueadas para perfis de baixa autorização (`CONSULTA`).
4. **Centavos Inteiros**: Todos os valores monetários armazenados em campos `*_centavos` exigem tipo `int` (sem frações flutuantes) e restrição `>= 0` (exceto lucro/saldo projetado que aceita inteiros negativos).
5. **Atomicidade Transacional (`existsAfter` / `getAfter`)**: Reservas não podem apontar para excursão ou cliente inexistente, e assentos vinculados a reservas devem referenciar documentos válidos de `excursoes` e `reservas` existentes ao término da transação.
6. **Imutabilidade de Auditoria**: Registros em `auditoria` são estritamente *append-only* (`create` permitido para usuários ativos registrando sua própria autoria; `update` e `delete` sempre bloqueados).
7. **Campos Imutáveis e Timestamps do Servidor**: `id` e `createdAt` são imutáveis após criação; `createdAt` e `updatedAt` exigem `request.time`.
8. **Prevenção de Escalação de Privilégio**: Apenas `PROPRIETARIO_MASTER` e `ADMINISTRADOR` (respeitando proteção contra edição de `PROPRIETARIO_MASTER` por não-master) alteram `perfil`, `permissoes`, `permissoes_extras` ou `ativo` em `usuarios` e `perfis`.

## 2. "Dirty Dozen" — 12 Payloads Maliciosos que Devem Retornar `PERMISSION_DENIED`
1. **Unauthenticated Read/Write**: Leitura ou escrita em `/excursoes/exc_1` com `request.auth == null`.
2. **Unverified Email Admin Spoof**: Leitura/escrita com `email: "odysseyturpp@gmail.com"` e `email_verified: false`.
3. **Self-Privilege Escalation (`usuarios`)**: Usuário `OPERACIONAL` tentando atualizar seu próprio documento `/usuarios/{id}` alterando `perfil: "ADMINISTRADOR"` ou `permissoes_extras: ["*"]`.
4. **Cross-Email Allowlist Hijack (`auth_uid_index`)**: Usuário autenticado tentando criar `/auth_uid_index/{uid}` apontando para `id_usuario` pertencente a outro e-mail.
5. **Financial Data Access by `OPERACIONAL`**: Usuário `OPERACIONAL` tentando listar ou ler `/pagamentos` ou `/despesas`.
6. **Consultation Role Write Attempt**: Usuário `CONSULTA` tentando criar ou alterar `/clientes/cli_1` ou `/reservas/res_1`.
7. **Float Monetary Injection**: Escrita em `/excursoes/exc_1` ou `/pagamentos/pag_1` com `preco_venda_padrao_centavos: 199.90` ou `valor_centavos: -500`.
8. **Shadow / Ghost Field Injection**: Escrita em `/clientes/cli_1` contendo campo não declarado (ex.: `isAdminOverride: true`).
9. **Resource Exhaustion / ID Poisoning**: Escrita em `/reservas/{id_gigante}` com ID contendo caracteres inválidos (`../admin`) ou texto excedendo limite de `.size()`.
10. **Audit Log Tampering**: Tentativa de `update` ou `delete` em `/auditoria/aud_1`, ou criação falsificando `usuario_uid != request.auth.uid`.
11. **Terminal State Bypass**: Usuário não-admin tentando alterar uma reserva com `status_reserva == "CANCELADA"` ou cotação com `status == "CONVERTIDA"`.
12. **Client Timestamp Spoofing**: Escrita enviando `createdAt` manual no passado/futuro diferente de `request.time`.
