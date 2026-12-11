# Guia de Migração de Planilhas Legadas (Google Sheets → Cloud Firestore)

A Odyssey Tur inclui um **Importador Legado não destrutivo** integrado em **Configurações → Importar Planilha Legada**, permitindo migrar os dados históricos anteriormente mantidos no Google Sheets para o **Cloud Firestore** sem perda de identificadores ou relacionamentos.

---

## 1. Como Preparar os Arquivos da Planilha Antiga

Você pode importar de duas formas:

### Opção A — JSON Consolidado (múltiplas abas em um único arquivo)
Monte um arquivo `.json` com as abas agrupadas na raiz ou dentro da chave `"abas"`:

```json
{
  "abas": {
    "CONFIGURACOES": [],
    "USUARIOS": [],
    "FORNECEDORES": [],
    "VEICULOS": [],
    "PONTOS_EMBARQUE": [],
    "CLIENTES": [],
    "PASSAGEIROS": [],
    "EXCURSOES": [],
    "ASSENTOS": [],
    "RESERVAS": [],
    "RESERVA_PASSAGEIROS": [],
    "PARCELAS": [],
    "PAGAMENTOS": [],
    "DESPESAS": [],
    "PRODUTOS": [],
    "CRM_LEADS": [],
    "COTACOES": [],
    "VENDAS_INTERMEDIADAS": [],
    "LANCAMENTOS_FINANCEIROS": []
  }
}
```

### Opção B — CSV de Aba Única
Exporte cada aba individualmente pelo Google Sheets (**Arquivo → Fazer download → Valores separados por vírgula (.csv)**). O importador aceita separador `,` ou `;`, com ou sem BOM UTF-8.

> **Ordem recomendada ao importar por CSV:**
> `CONFIGURACOES` → `USUARIOS` → `FORNECEDORES` → `VEICULOS` → `PONTOS_EMBARQUE` → `CLIENTES` → `PASSAGEIROS` → `EXCURSOES` → `ASSENTOS` → `RESERVAS` → `RESERVA_PASSAGEIROS` → `PARCELAS` → `PAGAMENTOS` → `DESPESAS` → `PRODUTOS` → `CRM_LEADS` → `COTACOES` → `VENDAS_INTERMEDIADAS` → `LANCAMENTOS_FINANCEIROS`.

---

## 2. Regras de Conversão e Proteção Aplicadas Automaticamente

- **Preservação de IDs e Idempotência:** o campo `id` original da planilha é preservado (sanitizado) como ID do documento no Firestore. Reimportar o mesmo lote atualiza o registro existente sem gerar duplicatas.
- **Valores em Centavos Inteiros:** colunas em reais (`valor_total`, `preco_venda_padrao`, `valor_pago`, `valor_liquido`, etc., inclusive no formato `R$ 1.250,50`) são convertidas automaticamente para campos `*_centavos` inteiros, ou mantidas caso o arquivo já traga `*_centavos`.
- **Normalização de Datas:** datas brasileiras (`DD/MM/AAAA`) e ISO (`AAAA-MM-DD`) são padronizadas para `AAAA-MM-DD`.
- **Segregação LGPD:** números completos de CPF e documento são separados para `clientes_sensivel` e `passageiros_sensivel`, mantendo apenas versões mascaradas nas coleções principais (`clientes` e `passageiros`).
- **Prevenção de Duplicidade de Assentos:** assentos repetidos para a mesma excursão e mesmo número na planilha geram aviso/ignoramento automático.

---

## 3. Passo a Passo na Interface (`Configurações → Importar Planilha Legada`)

1. Entre com perfil `PROPRIETARIO_MASTER` ou `ADMINISTRADOR` e abra **Configurações → Importar Planilha Legada**.
2. Escolha **JSON Consolidado (múltiplas abas)** ou **CSV de Aba Única** (selecionando a aba de destino correspondente).
3. Carregue o arquivo `.json` / `.csv` (ou cole o conteúdo na área de texto).
4. Clique primeiro em **Validar (Dry-Run)** — nada é gravado no banco nesta etapa.
5. Analise o relatório exibido:
   - **Resumo por aba:** mostra a coleção Firestore de destino, total de linhas, quantos registros serão criados (**Novos**), quantos serão atualizados (**Atualizados**) e quantos serão **Ignorados**.
   - **Erros bloqueantes:** campos obrigatórios ausentes (ex.: cliente ou passageiro sem `nome_completo`, reserva sem vínculo de excursão). Enquanto houver erros bloqueantes, o botão de gravação permanece desabilitado.
   - **Avisos:** referências não localizadas no lote ou duplicidades ignoradas para conferência.
6. Com `Erros: 0`, clique em **Importar para Firestore**.
7. Ao final da importação, acesse **Configurações → Auditoria e Backup** e execute **Reconciliar sistema** para recalcular saldos e ocupação de assentos das excursões migradas.
