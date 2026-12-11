# Procedimento de Backup e Restauração Segura — Odyssey Tur (Cloud Firestore)

Este guia descreve a operação de exportação de backup em JSON com integridade SHA-256 e restauração controlada do banco **Cloud Firestore** por meio da aba **Configurações → Auditoria e Backup** (acesso exclusivo a perfis com permissão `*` — `PROPRIETARIO_MASTER` / `ADMINISTRADOR`).

> **Regra de ouro:** Sempre execute primeiro **Validar Snapshot (Dry-Run)** antes de marcar a confirmação e clicar em **Restaurar para Cloud Firestore**.

---

## 1. Como Gerar um Backup Completo (`Gerar & Baixar Backup (JSON)`)

1. Acesse **Configurações → Auditoria e Backup**.
2. Clique em **Gerar & Baixar Backup (JSON)**.
3. O sistema lê todas as coleções operacionais e comerciais (incluindo `usuarios`, `perfis`, `permissoes`, `clientes`, `passageiros`, `dependentes`, `fornecedores`, `veiculos`, `pontos_embarque`, `excursoes`, `assentos`, `embarques`, `excursao_roteiro`, `excursao_servicos`, `reservas`, `reserva_passageiros`, `lista_espera`, `pagamentos`, `parcelas`, `alocacoes_pagamento`, `estornos_pagamentos`, `despesas`, `pagamentos_despesas`, `custos`, `receitas`, `fluxo_caixa`, `lancamentos_financeiros`, `produtos`, `pacotes`, `crm_leads`, `crm_interacoes`, `crm_tarefas`, `cotacoes`, `cotacao_opcoes`, `vendas`, `venda_passageiros`, `configuracoes`, `auditoria`, `notificacoes` e cofres sensíveis acessíveis ao administrador).
4. É calculado um `checksum_sha256` sobre o conteúdo completo de `colecoes` e gravado o evento `EXPORTAR_BACKUP_JSON` na trilha `auditoria`.
5. O navegador baixa automaticamente um arquivo `odyssey-backup-AAAA-MM-DD.json`. Armazene esse arquivo em local seguro e criptografado (contém dados de clientes e transações).

---

## 2. Passo 1 — Pré-Validação em Modo Isolado (`Dry-Run`)

Antes de sobrescrever documentos no Firestore:

1. Na seção **Restaurar Snapshot de Backup (JSON)**, selecione o arquivo `.json` baixado (ou cole o conteúdo JSON no campo de texto).
2. Mantenha **desmarcada** a caixa **Confirmar sobrescrita controlada em produção**.
3. Clique em **Validar Snapshot (Dry-Run)**.
4. O sistema verifica:
   - Estrutura válida do objeto (`colecoes` presente);
   - Integridade criptográfica (`checksum_sha256` recalculado e comparado com o arquivo);
   - Quantidade de coleções e documentos que seriam processados (`modo: "ISOLADO"`, `restaurados: 0`).
5. Se o checksum divergir (`CHECKSUM_INVALIDO`), a operação é bloqueada imediatamente — **não tente editar o JSON manualmente antes de restaurar**.

---

## 3. Passo 2 — Restauração Controlada em Produção (`PRODUCAO`)

> **Atenção:** A restauração regrava os documentos contidos no snapshot sobre as coleções do Cloud Firestore pelos respectivos IDs. A coleção **`auditoria`** nunca é sobrescrita por ser estritamente **append-only** (imutável nas regras do Firestore).

1. Comunique a equipe operacional para pausar lançamentos simultâneos durante o procedimento.
2. Gere previamente um novo **Backup (JSON)** do estado atual como ponto de retorno.
3. Carregue o snapshot validado no Passo 1.
4. Marque a caixa **Confirmar sobrescrita controlada em produção**.
5. Clique em **Restaurar para Cloud Firestore**.
6. O sistema regrava as coleções elegíveis e registra um novo evento `RESTAURAR_BACKUP_PRODUCAO` em `auditoria`.

---

## 4. Conferência Obrigatória Pós-Restauração

Após concluir a restauração, execute na mesma tela (**Configurações → Auditoria e Backup**):

- [ ] **Verificar integridade da auditoria:** confirmar `ok: true` e zero hashes divergentes.
- [ ] **Reconciliar sistema:** ressincronizar contadores de assentos ocupados/bloqueados em `excursoes`, liberar eventuais assentos presos a reservas canceladas e recompor `valor_pago_centavos` / `saldo_pendente_centavos` das reservas a partir dos pagamentos líquidos confirmados.
- [ ] **Recuperar pendentes:** revisar eventuais pré-reservas vencidas (`pre_reservas_vencidas`) ou pagamentos aguardando conferência/liquidação.
