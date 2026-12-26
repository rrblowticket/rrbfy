# Roteiro de Homologação Isolada — RRBFY

**Branch:** `feat/universal-tracking-engine`  
**Banco permitido:** EXCLUSIVAMENTE Supabase de **staging** (nunca produção).  
**Deploy permitido:** EXCLUSIVAMENTE **Preview Deploy** da Vercel (nunca `rrbfyutm.vercel.app`).

---

## Pré-requisitos do ambiente isolado

1. **Banco Supabase de staging (novo projeto gratuito ou Supabase Branch):**
   - Aplicar migrations em ordem:
     1. `supabase/migrations/013_universal_tracking_engine.sql`
     2. `supabase/migrations/014_tracking_hardening.sql`
     3. `supabase/migrations/015_third_round_hardening.sql`
     4. `supabase/migrations/016_atomic_pixel_persistence.sql`
   - Executar verificação de privilégios efetivos (esperado: `false, false, false, false, false, false, true`):
     ```sql
     SELECT
       has_table_privilege('anon', 'public.pixel_secrets', 'SELECT') AS anon_secrets,
       has_table_privilege('authenticated', 'public.pixel_secrets', 'SELECT') AS auth_secrets,
       has_column_privilege('authenticated', 'public.pixels_config', 'access_token', 'SELECT') AS auth_sel_tok,
       has_column_privilege('authenticated', 'public.pixels_config', 'pixel_credentials', 'SELECT') AS auth_sel_creds,
       has_column_privilege('authenticated', 'public.pixels_config', 'validated_pixel_ids', 'UPDATE') AS auth_upd_val,
       has_column_privilege('authenticated', 'public.pixels_config', 'connection_status', 'UPDATE') AS auth_upd_conn,
       has_column_privilege('authenticated', 'public.pixels_config', 'name', 'SELECT') AS auth_sel_name;
     ```
2. **Variáveis de ambiente no Preview Deploy da Vercel (escopo `Preview` apenas):**
   - `NEXT_PUBLIC_SUPABASE_URL` → URL do Supabase de **staging**
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` → anon key do **staging**
   - `SUPABASE_SERVICE_ROLE_KEY` → service role do **staging**
   - `RRBFY_TRACKING_SECRET` → segredo aleatório dedicado (≥ 32 chars, **diferente** da service role)
   - `CRON_SECRET` → segredo aleatório dedicado (≥ 32 chars)
3. **Página de homologação (`homologacao/index.html`):**
   - Substituir `<PREVIEW_URL>` pela URL real do Preview Deploy da Vercel.
   - Substituir `<CONFIG_UUID_TESTE>` pelo UUID do Pixel Meta dedicado a testes criado no staging.
   - Publicar a página estática em domínio isolado e adicioná-lo em **Domínios autorizados** no cadastro do pixel de teste.

---

## Checklist dos 12 cenários de homologação

| # | Cenário | Ação | Critério de aceite | Status |
|---|---|---|---|---|
| 1 | Cadastro de pixel novo | Em **Integrações > Pixel**, criar pixel novo vinculado ao dashboard de staging com domínio autorizado + token de teste | HTTP 200 sem erro `42501`; registro salvo em `pixels_config` e credencial somente em `pixel_secrets` | Pendente |
| 2 | Edição de pixel existente | Editar nome, regras e rotacionar token (depois testar revogação) | Atualização atômica sem erro; token antigo não volta via Data API | Pendente |
| 3 | Código `TEST` em **Integrações > Testes** | Inserir código ativo da aba *Testar eventos* da Meta no painel **Testar eventos Meta — CAPI** | Código usado só na sessão efêmera; **não** é salvo em `pixels_config.test_event_code` | Pendente |
| 4 | Diagnóstico CAPI | Executar **Teste de conexão CAPI** (`RRBFYDiagnostic`) | Meta retorna `events_received: 1` e monitor registra `accepted` | Pendente |
| 5 | Abertura da página + `PageView` | Gerar sessão temporária, abrir `homologacao/index.html?rrbfy_ts=...&rrbfy_ts_for=...` | `rrbfy_ts` removido da URL antes de `fbq('init')`; `PageView` recebido no Pixel de teste (e **não** em outro pixel da página) | Pendente |
| 6 | Clique no checkout + `InitiateCheckout` | Clicar no botão **QUERO APROVEITAR** (e testar também o botão downsell JS) | `InitiateCheckout` disparado com mesmo `event_id` no navegador e no servidor | Pendente |
| 7 | `event_id` e desduplicação browser/server | Conferir monitor filtrado pela sessão atual e aba *Testar eventos* da Meta | Par `browser` + `server` com mesmo `(pixel_config_id, pixel_id, event_name, event_id)`; Meta desduplica | Pendente |
| 8 | Preservação de UTMs, XCOD, SCK, FBP e FBC | Abrir com `?utm_source=FB&utm_campaign=Camp|1&fbclid=TESTCLICK&xcod=FBhQwK21wXxRCamp|111hQwK21wXxRSet` | `xcod` preservado verbatim, `_fbc` usa clique atual, `off` e `checkoutMode` intactos, `rrbfy_ctx` === `contextToken` do servidor | Pendente |
| 9 | Webhook de PIX pendente | Enviar payload Hotmart `PURCHASE_BILLET_PRINTED` (staging) | Pedido salvo como pendente; **nenhum** `Purchase` enviado à Meta | Pendente |
| 10 | Pagamento aprovado | Enviar payload Hotmart `PURCHASE_APPROVED` (staging, pixel dedicado de teste) | Exatamente **1** `Purchase` aceito; reenvio do mesmo webhook registrado como `duplicate` sem reenviar | Pendente |
| 11 | Reembolso | Enviar payload Hotmart `PURCHASE_REFUNDED` (staging) | Status atualizado no dashboard/relatórios; **nenhum** novo `Purchase` enviado | Pendente |
| 12 | Isolamento entre 2 pixels e 2 dashboards | Instalar 2 scripts na mesma página e iniciar sessão para apenas 1 deles (testar ambas as ordens de carregamento + reload) | Outro pixel dispara **zero** eventos durante a sessão isolada; dashboard B nunca vê dados do dashboard A | Pendente |

---

## Regras obrigatórias
- **Não** realizar pagamentos reais nem disparar eventos em pixels de produção sem autorização.
- **Não** fazer merge em `main`.
- **Não** alterar o Supabase de produção.
- **Não** alterar `cavandoopoco.vercel.app`.
