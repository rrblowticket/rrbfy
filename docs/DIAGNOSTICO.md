# Módulo Diagnóstico — RRBFY

Módulo analítico e **estritamente consultivo** para diagnóstico ponta a ponta de funis **Meta Ads → Página Externa → Checkout Hotmart** (com isolamento completo por dashboard/tenant e preservação do comportamento atual de `Resumos`, `/api/utm-script.js` e `/api/pixel.js`).

---

## 1. Princípios de Segurança e Integridade

1. **Somente leitura no Meta Ads:** Nenhuma funcionalidade do Diagnóstico altera campanhas, conjuntos, anúncios ou orçamentos (`GET` apenas). O botão **Recomendar pausa** abre um modal explicativo.
2. **Sem quebra de scripts existentes:** `src/app/api/utm-script.js/route.ts` e `src/app/api/pixel.js/route.ts` permanecem intactos.
3. **Sem IA externa paga:** Todo o motor em `src/lib/diagnostico/` é 100% determinístico em TypeScript.
4. **Sem dados fictícios em produção:** Ausência de dado, `N/A`, atraso, erro 401 e amostra insuficiente nunca são convertidos em `0` falso.
5. **Isolamento por usuário e dashboard:** Dashboards distintos (ex.: *Renave na Prática* vs *Carro Usado Sem Cilada*) nunca se acoplam automaticamente. Perfis de referência são opcionais e exigem confirmação explícita no dashboard ativo.
6. **Zero PII em logs/UI/CSV:** `customer_email`, segredos OAuth e tokens jamais são enviados ao cliente ou incluídos no CSV exportado.

---

## 2. Economia Unitária e Fórmulas Implementadas

Implementado em [`src/lib/diagnostico/profiles.ts`](../src/lib/diagnostico/profiles.ts):

- **\(B\)**: Ticket bruto ou média observada dos pedidos aprovados.
- **\(L\)**: Receita líquida unitária pós-taxas do checkout (informada pelo usuário ou observada pelos pedidos líquidos).
- **\(C\)**: Custo variável adicional por venda (suporte, entrega, embalagem, etc.). Quando `C = 0` e `F = 1`, o sistema exibe o aviso **"Modo custo parcial"**.
- **\(F\)**: Fator multiplicador de custo de mídia (`>= 1`, ex.: `1.1215` se houver dólar/IOF/imposto na mídia).
- **\(m\)**: Margem líquida desejada sobre \(L\) (`targetMarginPct / 100`).

Fórmulas exatas:
- `CPA Break-Even = (L - C) / F`
- `CPA Alvo = (L * (1 - m) - C) / F`
- `ROAS Break-Even = B / CPA Break-Even`
- `ROAS Alvo = B / CPA Alvo`
- `Resultado de Contribuição = Receita Líquida Total - (C * Checkouts Aprovados) - (Spend * F)`
- `Margem Realizada (%) = (Resultado de Contribuição / Receita Líquida Total) * 100`
- `ROI Realizado = Resultado de Contribuição / (Spend * F)`

**Proteção de viabilidade:** se `(L - C) <= 0` ou `L * (1 - m) - C <= 0`, `isUnviable = true`, bloqueando metas impossíveis com alerta da **Regra F**.

---

## 3. Regras de Diagnóstico (A–F) e 11 Etapas

Implementado em [`src/lib/diagnostico/engine.ts`](../src/lib/diagnostico/engine.ts):

- **Regra A:** Vencedor ou monitoramento equilibrado (`CPA Exato <= CPA Alvo`).
- **Regra B:** Investimento acumulado atingiu o teto de teste definido com `0` vendas aprovadas e tracking saudável → exibe recomendação consultiva de pausa.
- **Regra C:** Gargalo de criativo/leilão (`Hook Rate` baixo em vídeos, `CTR` baixo, `CPM` crítico ou fadiga de frequência).
- **Regra D:** Gargalo de página (`Connect Rate = LPV / Cliques de Saída` baixo ou queda em `LPV -> IC`). Quando `outbound_clicks` estiver ausente, utiliza `link_clicks` apenas com aviso explícito de aproximação.
- **Regra E:** Gargalo de checkout (`IC -> Compra` baixo, excesso de Pix pendente ou CPA acima do break-even).
- **Regra F:** Guardião estatístico e de integridade — impede pausa cega quando a amostra ainda é insuficiente, quando a API da Hotmart retorna erro 401 sem eventos recentes ou quando existem vendas na Visão Comercial sem UTM.

---

## 4. Migração SQL `008_diagnostico_module.sql`

Arquivo: [`supabase/migrations/008_diagnostico_module.sql`](../supabase/migrations/008_diagnostico_module.sql)

### O que a migração adiciona
1. **Colunas extras não destrutivas em `public.meta_metrics`:** `total_clicks`, `outbound_clicks` (anulável), `video_plays`, `video_3s_views`, `thruplays`, `video_avg_time_sec`, `video_p25`..`video_p100`, `meta_purchases`, `meta_purchase_value`, `effective_status`, `paused_at`, `budget_type`, `creative_format`, `thumbnail_url`, `video_duration_sec`.
2. **Tabela `public.product_financial_profiles`** (com RLS por `user_id` e índice único por usuário/dashboard/produto).
3. **Tabela `public.campaign_experiments`** (diário de hipóteses, ganchos, personas e status).
4. **Tabela `public.page_telemetry_events`** (etapas anônimas da página externa, sem PII).

### Como aplicar no Supabase
1. Acesse **Supabase Dashboard → SQL Editor → New query**.
2. Cole todo o conteúdo de `supabase/migrations/008_diagnostico_module.sql`.
3. Clique em **Run** (o script é idempotente: seguro executar mais de uma vez).
4. Enquanto não aplicada, o sistema continua funcionando normalmente com fallback nas 21 colunas originais de `meta_metrics` e salvamento local de perfil no navegador.

---

## 5. Solução de Erro 401 na API Hotmart ("Full authentication is required...")

1. Em **Hotmart → Ferramentas → Credenciais Developers (API Hotmart)**, certifique-se de usar as credenciais de **Produção** (não Sandbox).
2. No RRBFY em **Integrações → Passo 4 (Webhooks Hotmart)**, clique em **Editar credenciais** no webhook existente:
   - Preencha **Client ID** e **Client Secret** exatamente como na API Hotmart (ou cole o header `Basic ...` caso utilize a credencial pré-codificada — o servidor aceita os principais formatos sem quebrar a URL do webhook).
   - Mantenha **Hottok** preenchido conforme *Webhook → Autenticação → Hottok de verificação*.
3. Use o botão **Sincronizar novamente** no banner do Diagnóstico ou na aba de Integrações.

---

## 6. Telemetria Opcional da Página Externa (Sem Alterar `utm-script.js` / `pixel.js`)

As etapas **5 (Promessa/Oferta)** e **6 (Tabela de Planos/CTA)** funcionam sem telemetria usando proxy `LPV -> IC`. Caso deseje medir rolagem (50%), leitura da oferta e cliques por plano na página externa:

```html
<script defer src="https://SEU_DOMINIO/api/diagnostico/telemetry?pid=SEU_PIXEL_CONFIG_ID&ver=v1"></script>
```

- Respeita `DoNotTrack` e permite opt-out via `window.RRBFY_TELEMETRY_CONSENT = false`.
- Não grava cookies nem coleta dados pessoais.
- Marcações HTML opcionais na página: `data-rrbfy-stage="offer_view"`, `data-rrbfy-stage="plans_view"` e `data-rrbfy-plan="basico"`.

---

## 7. Testes Automatizados

Execute a bateria determinística cobrindo todos os 12 cenários de aceite:

```bash
npm test
```
