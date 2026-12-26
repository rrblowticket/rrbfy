# RRBFY — Relatório Final para Auditoria Externa (Etapa 11)

**Projeto:** Auditoria e Correção Definitiva do Motor de Rastreamento + Painel “Testar eventos Meta — CAPI”  
**Repositório:** `https://github.com/rrblowticket/rrbfy`  
**Branch de trabalho:** `feat/universal-tracking-engine` (baseada em `main` @ `95ca7f1`)  
**Deploy em produção / merge em `main`:** **NÃO executado** (aguardando auditoria externa e aprovação)  
**Migrations remotas no Supabase:** **NÃO executadas** (arquivo versionado pronto para aplicação controlada)

---

## 1. Diagnóstico (Etapa 1)

Todas as **14 falhas** listadas na auditoria inicial foram confirmadas na revisão base `95ca7f1`, além do acoplamento crítico do `test_event_code` em produção e de 2 falhas pré-existentes de testes estáticos / 5 erros de ESLint herdados da `main`:

| # | Problema encontrado | Causa raiz | Arquivo(s) original(is) | Impacto |
|---|---|---|---|---|
| 1 | `PageView` e `InitiateCheckout` via CAPI restritos ao pixel de testes | `GET`/`POST` só ativavam o envio CAPI quando `id === TEST_CONFIG_ID` | `src/app/api/pixel.js/route.ts:60-110` | Novos pixels de produção nunca enviavam eventos web via CAPI |
| 2 | Constantes fixas do piloto espalhadas no código | `TEST_CONFIG_ID`, `TEST_PIXEL_ID`, `TEST_ORIGIN`, `TEST_URL` hardcoded | `src/lib/meta/web-event-test.ts:3-6`, `pixel-panel.tsx:122`, `webhooks/[platform]/route.ts:116` | Motor não generalizável para qualquer pixel/usuário |
| 3 | `POST /api/pixel.js` exclusivo do ambiente de testes | Rejeitava com HTTP `403` qualquer origem diferente de `TEST_ORIGIN` ou ID diferente de `TEST_CONFIG_ID` | `src/app/api/pixel.js/route.ts:60-82` | Impossibilitava CAPI web em páginas reais |
| 4 | Modo `Somente servidor` devolvia comentário morto | Retornava apenas `/* rrbfy pixel: server-only CAPI mode */` | `src/app/api/pixel.js/route.ts:148-152` | Nenhum evento web era capturado no modo server-only |
| 5 | Modo `Navegador + Servidor` não enviava CAPI em pixels comuns | Script comum apenas executava `fbq('track', ...)` sem `fetch`/`sendBeacon` ao servidor | `src/app/api/pixel.js/route.ts:165-205` | Ausência total de redundância CAPI e desduplicação |
| 6 | Pixels comuns usavam `fbq('track', ...)` global | Disparo broadcast atingindo todos os pixels inicializados na página | `src/app/api/pixel.js/route.ts:180,200` | Contaminação cruzada entre pixels diferentes |
| 7 | Sem `event_id` compartilhado entre navegador e servidor | Nenhum `{ eventID }` gerado ou enviado nos pixels comuns | `src/app/api/pixel.js/route.ts:180,200` | Impossibilidade de desduplicação na Meta |
| 8 | Opções `Lead` e `AddToCart` salvas no banco mas ignoradas | Colunas lidas no `SELECT`, porém nunca compiladas no script JS | `src/app/api/pixel.js/route.ts:116,154-205` | Configuração enganosa sem execução real |
| 9 | Erros silenciosos `catch(e){}` e HTTP 200 não funcional | Supressão completa de falhas sem diagnóstico seguro | `src/app/api/pixel.js/route.ts:204`, `src/lib/tracking/utm-script-source.ts:7,14,48,84` | Falhas invisíveis em produção |
| 10 | Script de UTMs misturava campanhas antigas com novas | Fazia merge campo a campo em `localStorage` sem TTL nem reset atômico | `src/lib/tracking/utm-script-source.ts:6-15` | `utm_content`/`utm_term`/`fbclid` antigos vazavam para novas campanhas |
| 11 | Propagação de UTMs atingia links externos indevidos | Decorava todo `a[href]` indistintamente | `src/lib/tracking/utm-script-source.ts:30-59` | Vazamento de UTMs/`sck`/`xcod` para WhatsApp, suporte e sites externos |
| 12 | Redirecionamento JS de downsell escapava da decoração de `<a href>` | Apenas atributos `href` eram reescritos | `src/lib/tracking/utm-script-source.ts` | Perda de UTMs/`xcod` em botões com `location.assign` ou `window.open` |
| 13 | `Purchase` de produção ignorava contexto real de navegação **e bloqueava vendas quando `test_event_code` ficava salvo** | `useCheckoutContext` travado em `TEST_PIXEL_ID`; regra `if (isFunnelTestOrder !== Boolean(px.test_event_code?.trim())) continue;` | `src/app/api/webhooks/[platform]/route.ts:107,116-135` | **Crítico:** esquecer um código `TEST` salvo bloqueava silenciosamente compras reais |
| 14 | Fallbacks silenciosos no cadastro de pixels omitiam `dashboard_id` e regras | Em erro de schema no `insert`/`update`, gravava payload mínimo sem `dashboard_id`/`delivery_method`/regras | `src/app/api/integrations/route.ts:451-491,547-568` | Risco de pixels órfãos ou com regras perdidas |
| Extra | Baseline `main` com 2 falhas em testes estáticos + 5 erros de ESLint | `capi-test.ts` e `web-event-test.ts` faziam `POST` direto em `src/lib/meta/` (bloqueado por scan read-only de Ads); `prefer-const` e `no-explicit-any` | `src/lib/meta/capi-test.ts`, `web-event-test.ts`, `public-page-fetch.ts`, `purchase-delivery.ts`, `tests/web-event-test.test.ts` | Impedia suíte verde em CI |

---

## 2. Implementação

### Dependências adicionadas
- **Nenhuma.** Todas as soluções usam Web APIs, `node:crypto`, `node:net`, Supabase e Next.js já presentes no projeto.

### Migration preparada (NÃO aplicada remotamente)
- [013_universal_tracking_engine.sql](file:///home/antigravity/rrblowticket/rrbfy/supabase/migrations/013_universal_tracking_engine.sql) (100% aditiva, não destrutiva, com instruções de rollback no cabeçalho):
  - Estende `public.pixels_config` com `allowed_domains`, `ad_account_id`, `pixel_credentials`, `connection_status` (7 estados), `is_dedicated_test`, `lead_rule_type`, `lead_rule_value`, `atc_rule_type`, `atc_rule_value`, `last_validated_at`, `last_activity_at`.
  - Cria `public.tracking_attribution_contexts` (RLS ativa, acesso exclusivo `service_role`) para armazenar temporariamente (7 dias) contexto legítimo do visitante (`context_token`, `source_url`, `fbp`, `fbc`, `client_ip_address`, `client_user_agent`).
  - Cria `public.pixel_event_logs` (RLS ativa: `authenticated` apenas `SELECT` dos próprios registros; escrita exclusiva `service_role`; `unique (pixel_config_id, pixel_id, event_name, event_id, channel)`) **sem armazenar tokens, e-mails, telefones ou endereços IP**.

### Arquivos criados
- [meta-capi-client.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/tracking/meta-capi-client.ts) — cliente HTTP compartilhado para CAPI (`v21.0`) fora de `src/lib/meta/`, preservando o invariante read-only dos módulos Meta Ads.
- [domains.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/tracking/domains.ts) — normalização/autorização exata de domínios (bloqueando sufixos enganosos e curingas), sanitização de PII em `event_source_url` e allowlist oficial de checkouts.
- [install-signature.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/tracking/install-signature.ts) — assinatura e verificação HMAC-SHA256 para `installToken` contextual e `page_session` temporária (15 min) de teste CAPI.
- [rate-limit.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/tracking/rate-limit.ts) — limitador sliding-window para o endpoint público de eventos web e para os testes CAPI autenticados.
- [universal-pixel.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/tracking/universal-pixel.ts) — motor universal (`buildUniversalPixelScript`, `dispatchUniversalWebEvent`, `resolvePixelDestinations`, validação de `_fbp`/`_fbc`/`rctx_`, guarda de duplicidade e suporte aos 3 modos).
- [pixel-validation.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/tracking/pixel-validation.ts) — validador estrito de cadastro/edição de pixels e cálculo dos 7 estados operacionais.
- [purchase-capi.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/webhooks/purchase-capi.ts) — seleção isolada de pixels por contexto/produto/dashboard, bloqueio de ambiguidade (`multiple_default_pixels`), desacoplamento total de `test_event_code` em produção e enriquecimento legítimo do payload `Purchase`.
- [route.ts](file:///home/antigravity/rrblowticket/rrbfy/src/app/api/integrations/pixel-events/route.ts) — API autenticada do Monitor de Eventos e Diagnóstico individual por pixel.
- [capi-events-test-panel.tsx](file:///home/antigravity/rrblowticket/rrbfy/src/components/integracoes/capi-events-test-panel.tsx) — novo painel **Testar eventos Meta — CAPI** em **Integrações > Testes**.
- [universal-tracking-engine.test.ts](file:///home/antigravity/rrblowticket/rrbfy/tests/universal-tracking-engine.test.ts), [utm-and-cavandoopoco.test.ts](file:///home/antigravity/rrblowticket/rrbfy/tests/utm-and-cavandoopoco.test.ts), [webhooks-and-capi-isolation.test.ts](file:///home/antigravity/rrblowticket/rrbfy/tests/webhooks-and-capi-isolation.test.ts).

### Arquivos modificados
- [pixel.js/route.ts](file:///home/antigravity/rrblowticket/rrbfy/src/app/api/pixel.js/route.ts) — substituído o piloto fixo pelo motor universal seguro para qualquer pixel ativo (`GET`, `POST`, `OPTIONS` com CORS restrito por domínio).
- [utm-script-source.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/tracking/utm-script-source.ts) — atribuição atômica `lastTouch` + `firstTouch` com TTL de 30 dias, allowlist de checkouts, preservação de `off`/`checkoutMode`/`src`, token `rrbfy_ctx` (`rctx_...`), hook seguro em `window.open` e API pública `window.RRBFY`.
- [page-diagnostic.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/tracking/page-diagnostic.ts) — suporte ao coletor universal `server`, verificação de isolamento de links externos e detecção de redirecionamentos JS (downsell).
- [sck.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/tracking/sck.ts) — helpers `extractAttributionContextToken` e `stripAttributionContextToken`.
- [normalize.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/webhooks/normalize.ts) — extração de `contextToken` em todas as 5 plataformas (Hotmart, Kiwify, Cakto, Kirvano, Mercado Pago) e limpeza de `rctx_` antes do fallback de `utmSource`.
- [webhooks/[platform]/route.ts](file:///home/antigravity/rrblowticket/rrbfy/src/app/api/webhooks/[platform]/route.ts) — remoção de `TEST_PIXEL_ID` e do bloqueio por `test_event_code`, busca de `tracking_attribution_contexts`, bloqueio de ambiguidade (`ambiguous_blocked`) e gravação sanitizada em `pixel_event_logs`.
- [integrations/route.ts](file:///home/antigravity/rrblowticket/rrbfy/src/app/api/integrations/route.ts) — validação estrita, checagem de ownership de dashboard e conta de anúncios, verificação live de token CAPI e remoção de fallbacks silenciosos que descartavam `dashboard_id` ou regras.
- [pixel-capi-test/route.ts](file:///home/antigravity/rrblowticket/rrbfy/src/app/api/integrations/pixel-capi-test/route.ts) — `testEventCode` efêmero (nunca gravado permanentemente em `pixels_config`), rate limit por usuário, fluxo `diagnostic` e fluxo `page_session` temporário, mantendo `simulated_purchase` confinado ao pixel de teste dedicado.
- [pixel-panel.tsx](file:///home/antigravity/rrblowticket/rrbfy/src/components/integracoes/pixel-panel.tsx) e [integrations-wizard.tsx](file:///home/antigravity/rrblowticket/rrbfy/src/components/integracoes/integrations-wizard.tsx) — 7 estados, domínios autorizados, status ativo/inativo, regras reais de `Lead`/`AddToCart`, remoção de `test_event_code` permanente no formulário de produção, botão **Monitor**, e inclusão do painel **Testar eventos Meta — CAPI** em **Integrações > Testes**.
- [capi-test.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/meta/capi-test.ts) e [web-event-test.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/meta/web-event-test.ts) — delegam `POST` para `meta-capi-client.ts`.
- Correções de ESLint/testes: [public-page-fetch.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/tracking/public-page-fetch.ts), [purchase-delivery.ts](file:///home/antigravity/rrblowticket/rrbfy/src/lib/webhooks/purchase-delivery.ts), [web-event-test.test.ts](file:///home/antigravity/rrblowticket/rrbfy/tests/web-event-test.test.ts), [page-diagnostic.test.ts](file:///home/antigravity/rrblowticket/rrbfy/tests/page-diagnostic.test.ts), [checkout-test-context.test.ts](file:///home/antigravity/rrblowticket/rrbfy/tests/checkout-test-context.test.ts).

### Arquivos removidos
- Nenhum.

---

## 3. Testes

> **Distinção explícita:** todos os testes marcados como `Aprovado (automatizado/simulado)` foram executados localmente via Node 22 (`node --test`), `vm.runInNewContext`, mocks de `fetch`, `tsc`, `eslint` e `next build`. Nenhum disparo real foi enviado para pixels de produção nem cobranças/reembolsos reais foram criados na Hotmart.

| Cenário testado | Resultado esperado | Resultado real | Evidência | Status |
|---|---|---|---|---|
| Domínios autorizados e bloqueio de sufixo enganoso (`evil-cavandoopoco.vercel.app`) | Aceitar domínio exato/`www.` HTTPS e rejeitar impostores/HTTP/curingas | Conforme esperado | `tests/universal-tracking-engine.test.ts` #1 | Aprovado (simulado) |
| Sanitização de PII em `event_source_url` (`email`, `cpf`, `phone`, `rrbfy_test_session`) | Remover parâmetros sensíveis e hash antes de enviar/persistir | Conforme esperado | `tests/universal-tracking-engine.test.ts` #1 | Aprovado (simulado) |
| Cadastro estrito e 7 estados distintos do pixel | Bloquear pixel sem `dashboard_id` ou ID inválido; diferenciar `registered` vs `validated` | Conforme esperado | `tests/universal-tracking-engine.test.ts` #2 | Aprovado (simulado) |
| HMAC `installToken` e sessão temporária `page_session` | Rejeitar token expirado, de outro configId ou outra origem | Conforme esperado | `tests/universal-tracking-engine.test.ts` #3 | Aprovado (simulado) |
| Modo `both` (`trackSingle` por pixel, mesmo `event_id`, script duplicado, cooldown clique, `pushState` mesma URL vs rota SPA real) | 2 chamadas `trackSingle` + 1 CAPI com mesmo `event_id`; duplicata e `cavandoExitGuard` ignorados; rota SPA nova dispara | Conforme esperado | `tests/universal-tracking-engine.test.ts` #4 | Aprovado (simulado) |
| `Lead` (submit real), `AddToCart` (seletor real), bloqueio de clique genérico e bloqueio de `Purchase` no browser | Só ações reais disparam; `Purchase` bloqueado | Conforme esperado | `tests/universal-tracking-engine.test.ts` #4 | Aprovado (simulado) |
| Modo `server` (coletor JS funcional, zero `fbq`) e modo `browser` (zero CAPI) | `server` envia POST CAPI sem `fbq`; `browser` dispara apenas `trackSingle` | Conforme esperado | `tests/universal-tracking-engine.test.ts` #5 | Aprovado (simulado) |
| Segurança CAPI (rejeição `Purchase`, rate limit, credenciais por pixel, dedup por `event_id`) | Bloquear `Purchase`, retornar rate limit e `duplicate` sem reenvio | Conforme esperado | `tests/universal-tracking-engine.test.ts` #6 | Aprovado (simulado) |
| Nova campanha após campanha anterior (UTMs incompletas) | Substituição atômica de `lastTouch` sem vazar `utm_content`/`utm_term`/`fbclid` antigos | Conforme esperado | `tests/utm-and-cavandoopoco.test.ts` #1 | Aprovado (simulado) |
| Visita direta e expiração TTL (30 dias) | Reutilizar dentro do TTL e expirar após 30 dias sem inventar campanha | Conforme esperado | `tests/utm-and-cavandoopoco.test.ts` #2 | Aprovado (simulado) |
| Allowlist de checkout + `cavandoopoco.vercel.app` (principal `off=zda4nuci` + downsell `off=4suwwxr5` + links externos `wa.me`/`consumer.hotmart.com`/`refund.hotmart.com`) | Decorar apenas checkouts/opt-in, preservar `off`/`checkoutMode`/`src`, anexar `rrbfy_ctx`, suportar `window.open` e `window.RRBFY.decorateUrl` | Conforme esperado | `tests/utm-and-cavandoopoco.test.ts` #3 | Aprovado (simulado) |
| Diagnóstico de página detectando downsell JS sem API RRBFY | Alertar `js-redirect` como `warning` sem falso positivo de vazamento externo | Conforme esperado | `tests/utm-and-cavandoopoco.test.ts` #4 | Aprovado (simulado) |
| Independência de `test_event_code` em produção | Código `TEST` salvo em pixel de produção **nunca** bloqueia, altera ou redireciona vendas reais | Conforme esperado | `tests/webhooks-and-capi-isolation.test.ts` #1 | Aprovado (simulado) |
| Isolamento por dashboard, match por contexto `rctx_`, produto e bloqueio de ambiguidade | Bloquear quando há 2+ pixels padrão sem regra explícita; nunca cruzar dashboards | Conforme esperado | `tests/webhooks-and-capi-isolation.test.ts` #2 | Aprovado (simulado) |
| PIX pendente, reembolso, disputa, chargeback, `commission_only` e janela de 7 dias | Zero `Purchase` em pendente/estorno/disputa/chargeback; `contextToken` extraído sem sujar `utmSource` | Conforme esperado | `tests/webhooks-and-capi-isolation.test.ts` #3 | Aprovado (simulado) |
| Garantia read-only dos módulos Meta Ads | Zero `POST/PUT/PATCH/DELETE` para Graph API em `src/lib/meta/` e `src/app/api/meta/` | Conforme esperado | `tests/diagnostico-v2.test.ts` e `tests/meta-utmfy-template.test.ts` | Aprovado (estático) |
| TypeScript (`npx tsc --noEmit`), ESLint (`npm run lint`) e Build Next.js (`npm run build`) | Zero erros de compilação, tipo ou lint | Confirmado na execução final desta entrega | Terminal (veja resumo final da execução) | Aprovado (local) |
| Disparo real de `PageView` + `InitiateCheckout` (Nav+Srv) e desduplicação no Gerenciador de Eventos da Meta | Confirmação visual + `events_received: 1` ao vivo | Ainda não executado | Requer migration `013` + deploy em preview/homologação | Pendente de homologação ao vivo |
| Pagamento PIX real, aprovação, `Purchase` com `fbp`/`fbc` real e estorno autorizado na Hotmart | Confirmação ponta a ponta pela Hotmart e Meta | Ainda não executado | Requer homologação autorizada pós-publicação | Pendente de homologação ao vivo |

---

## 4. Segurança

- **Isolamento multiusuário e por dashboard:** todas as rotas autenticadas (`/api/integrations`, `/api/integrations/pixel-events`, `/api/integrations/pixel-capi-test`) verificam `auth.getUser()`, ownership explícito de `dashboard_id` e `pixel_config_id` (`eq("user_id", user.id).eq("dashboard_id", dashboardId)`), e rejeitam transferência de pixel entre dashboards.
- **Proteção de tokens e segredos:** `access_token`, `client_secret` e `hottok` permanecem exclusivamente no servidor (mascarados nas respostas de UI). Nenhum token CAPI é inserido em `/api/pixel.js`, URLs, logs ou respostas públicas.
- **Proteção do endpoint público `POST /api/pixel.js`:**
  - Validação de configuração ativa e lista de domínios autorizados (`allowed_domains`).
  - CORS restrito refletindo apenas a `Origin` validada (nunca `*`).
  - Autenticação contextual via HMAC-SHA256 (`installToken` para produção; `page_session` de 15 min para sessão de teste).
  - Limite de payload (`4 KB`), allowlist estrita de eventos (`PageView`, `InitiateCheckout`, `Lead`, `AddToCart`; `Purchase` bloqueado).
  - Rate limiting por IP + configId (40/min e burst 8/10s por evento).
  - Sanitização de parâmetros PII em `event_source_url`.
  - Deduplicação/idempotência em memória e no banco (`pixel_event_logs`).
  - Nenhum retorno bruto de mensagens de erro da Graph API.
- **Limitações conhecidas:**
  - O rate limiter e o cache de dedup em memória operam por instância serverless; após aplicar a migration `013`, a unicidade de `pixel_event_logs` garante idempotência durável no banco, e em tráfego distribuído muito alto recomenda-se evoluir o rate limiter para Redis/Upstash.
  - Em pixels legados sem `allowed_domains` preenchido (pré-migração), o disparo `browser` permanece funcionando para não quebrar páginas já instaladas, mas o envio CAPI público exige o cadastro explícito do domínio autorizado.

---

## 5. Compatibilidade e Caso Real `https://cavandoopoco.vercel.app/`

### URLs públicas preservadas
- `https://rrbfyutm.vercel.app/api/utm-script.js` — **100% compatível**, nenhuma reinstalação necessária.
- `https://rrbfyutm.vercel.app/api/pixel.js?id=ID_DA_CONFIGURACAO` — **100% compatível**, beneficia automaticamente todas as páginas instaladas com o novo motor (cache `private, no-cache, must-revalidate` garante atualização imediata ao editar regras).

### Impacto em pixels, dashboards e webhooks existentes
- Pixels antigos continuam operando sem interrupção. Para liberar o envio CAPI web em um pixel antigo, basta informar seu **domínio autorizado** (ex.: `cavandoopoco.vercel.app`) em **Integrações > Pixel > Editar**.
- Webhooks e pedidos anteriores (`meta_purchase_dispatches` com `__legacy__`) permanecem protegidos contra reenvio acidental.

### Análise real de `https://cavandoopoco.vercel.app/`
Inspeção somente leitura realizada no HTML publicado da página (sem alterar layout, preços ou copy):
- Scripts RRBFY já presentes: `/api/utm-script.js` e `/api/pixel.js?id=00f1b241-9d69-41e6-9c43-aea8f3e400f8`.
- Oferta principal (`R$ 27,90`): links `.checkout` apontando para `https://pay.hotmart.com/G109117554G?off=zda4nuci&checkoutMode=10` — **compatíveis**, preservam `off` e `checkoutMode` e agora preservam `src=lp_claudio2_<cta>` verbatim enquanto adicionam `sck`, `xcod` e `rrbfy_ctx`.
- Links externos (`wa.me`, `consumer.hotmart.com`, `refund.hotmart.com`, `termos-de-uso.html`, `politica-de-privacidade.html`) — **agora isolados**, não recebem UTMs/`sck`/`xcod`.
- Back-guard mobile (`history.pushState({ cavandoExitGuard: true }, '', location.href)`) — **agora ignorado** pelo rastreamento SPA do `pixel.js`, evitando `PageView` duplicado!
- **Downsell (`R$ 19,90`) — ajuste mínimo opcional recomendado (não aplicado automaticamente):**
  O botão `.exit-buy` usa `location.assign(u.toString())` lendo apenas `new URLSearchParams(location.search)` e não preenche `xcod`. Para herdar também o `lastTouch` salvo e o token `rrbfy_ctx` em retornos sem UTM na URL, o desenvolvedor da página pode substituir o handler do clique em `.exit-buy` por:
  ```js
  exitBuy.addEventListener('click', () => {
    const raw = validExitURL.toString();
    const target = window.RRBFY?.decorateUrl ? window.RRBFY.decorateUrl(raw) : raw;
    location.assign(target);
  });
  ```
  (Se `window.RRBFY` ainda não tiver carregado, o fallback mantém o comportamento atual sem erro.)

---

## 6. Publicação

- **Branch publicada:** `feat/universal-tracking-engine` (NÃO mesclada em `main`, SEM deploy em produção).
- **Commits organizados por etapa:**
  - `a179a25` — `fix(baseline): resolve inherited lint errors and isolate CAPI HTTP transport from read-only Meta Ads modules`
  - `ac83b5e` — `feat(db): add migration 013 for universal tracking engine, domains, attribution contexts and event logs`
  - `0f92fe7` — `feat(tracking): implement universal pixel engine, secure CAPI web ingress and browser+server deduplication`
  - `2378300` — `feat(utm): implement atomic campaign attribution, checkout destination allowlist, JS redirect API and enhanced page diagnostics`
  - `e9e0dbc` — `feat(webhooks): isolate purchase pixel routing, attach verified server attribution context and decouple test_event_code`
  - `4107ddf` — `feat(integrations): add pixel validation states, per-pixel event monitor and CAPI test panel in Integracoes > Testes`
  - Commits finais nesta entrega: suíte completa de testes automatizados (`test(tracking): ...`) e este relatório (`docs(audit): ...`).

### Ordem recomendada de implantação (após aprovação da auditoria)
1. **Aplicar migration no Supabase** (não destrutiva): executar `supabase/migrations/013_universal_tracking_engine.sql` (após confirmar que `001`..`012` já estão aplicadas).
2. **Validar variável de ambiente opcional na Vercel:** definir `RRBFY_TRACKING_SECRET` (>= 32 chars aleatórios; se omitida, o servidor utiliza `SUPABASE_SERVICE_ROLE_KEY`).
3. **Criar Preview Deploy na Vercel** a partir da branch `feat/universal-tracking-engine` e testar o cadastro de um **novo pixel de homologação** + painel **Testar eventos Meta — CAPI** (ambos os fluxos: conexão e sessão da página).
4. **Aprovar PR e mesclar em `main`** somente após validação em homologação real.
5. **No painel RRBFY**, preencher `Domínios autorizados` em cada pixel existente de produção (ex.: `cavandoopoco.vercel.app`) e remover códigos `TEST` legados, se houver.

### Plano de rollback
- **Aplicação (Vercel):** reverter para o deployment anterior da `main` (`95ca7f1`) em um clique no painel da Vercel.
- **Banco (Supabase):** como a migration `013` é estritamente aditiva, o código anterior (`95ca7f1`) continua funcionando normalmente mesmo com as novas colunas/tabelas presentes. Se desejar remover os objetos novos manualmente, seguir o bloco SQL comentado no cabeçalho de `supabase/migrations/013_universal_tracking_engine.sql`.

---

## 7. Pendências Honestas

1. **Migration `013_universal_tracking_engine.sql` não aplicada remotamente:** aguarda autorização explícita (conforme regra 8). O código possui fallback seguro apenas para compatibilidade pré-013 (sem jamais descartar `dashboard_id` ou regras), mas o Monitor persistente, `allowed_domains` e o contexto servidor `rctx_` só operam por completo após a aplicação da migration.
2. **Deploy em produção não realizado:** branch `feat/universal-tracking-engine` enviada ao GitHub sem merge em `main` e sem deploy automático na Vercel.
3. **Homologação ao vivo com Meta e Hotmart pendente:** não temos acesso a credenciais de produção nem autorização para efetuar pagamentos/reembolsos reais nesta execução; os testes de recebimento real no Gerenciador de Eventos da Meta (fluxo `page_session` + `Purchase` + desduplicação) e estorno real na Hotmart devem ser executados em ambiente de homologação autorizado após a publicação do preview e aplicação da migration `013`.
4. **Observação sobre `cavandoopoco.vercel.app`:** a alteração mínima opcional no JavaScript do botão de downsell `.exit-buy` foi apenas documentada acima (não foi tocada externamente).

---

## 9. Segunda Rodada de Correções (Pós-Auditoria Independente)

Após auditoria independente do commit `752616a` na branch `feat/universal-tracking-engine`, foram aplicadas **8 correções estruturais de hardening** na mesma branch (sem merge em `main`, sem deploy em produção e sem migrations remotas).

### 9.1 Resumo das 8 correções implementadas

| # | Correção | Arquivos principais | O que foi corrigido |
|---|---|---|---|
| **1** | **Isolamento e expiração das sessões de teste** | `supabase/migrations/014_tracking_hardening.sql`, `src/lib/tracking/test-sessions.ts`, `src/lib/tracking/universal-pixel.ts`, `src/app/api/pixel.js/route.ts`, `src/app/api/integrations/pixel-capi-test/route.ts`, `src/components/integracoes/capi-events-test-panel.tsx` | Sessões agora são armazenadas no servidor em `pixel_test_sessions` (chave opaca `rrbfy_ts_...` com hash SHA-256). A URL pública **nunca** transporta `user_id`, `dashboard_id` ou código `TEST`. O script remove `rrbfy_ts` / `rrbfy_ts_for` via `history.replaceState` **antes** de `fbq('init')` e do primeiro `PageView`. Sessões expiradas ou encerradas são limpas do `sessionStorage` e caem no fluxo legítimo sem bloquear eventos posteriores. Adicionado `DELETE /api/integrations/pixel-capi-test` e botão **Encerrar sessão**. Durante uma sessão targeting um Pixel ID específico, `trackSingle` é restrito exclusivamente a esse destino. |
| **2** | **Isolamento da atribuição** | `supabase/migrations/014_tracking_hardening.sql`, `src/lib/tracking/universal-pixel.ts`, `src/lib/tracking/utm-script-source.ts`, `src/app/api/pixel.js/route.ts` | Chave de contexto escopada por configuração (`rrbfy_ctx_<configId>`), rotação automática quando uma nova campanha (`utm_*` / `fbclid`) entra na URL, índice único alterado para `(pixel_config_id, context_token)` + trigger `trg_tracking_ctx_immutable_owner` que impede troca de `user_id`, `dashboard_id` ou `pixel_config_id`. No modo legado (pré-014), usa `insert`-only. |
| **3** | **Preservação de FBC e XCOD** | `src/lib/tracking/utm-script-source.ts`, `src/lib/tracking/universal-pixel.ts` | Em nova visita com `fbclid` diferente do cookie `_fbc` existente, o clique atual **sempre prevalece** (cookie e payload CAPI são atualizados com o novo `fbclid`). Valores explícitos válidos de `xcod` e `sck` (ex.: `FBhQwK21wXxRCampaign\|111hQwK21wXxRSet\|222hQwK21wXxRAd\|333hQwK21wXxRFeed`) são preservados **integralmente verbatim**; fallback pipe só é gerado quando não há valor explícito válido. |
| **4** | **Compatibilidade do pixel TESTE legado** | `supabase/migrations/014_tracking_hardening.sql`, `src/app/api/integrations/route.ts`, `src/components/integracoes/pixel-panel.tsx` | A migration `014` **não** classifica pixels automaticamente pela presença de `test_event_code`. Foi incluído SQL comentado para revisão manual de UUIDs legados aprovados e uma ação autenticada owner-only (`set_dedicated_test`, exigindo `confirm: true`) com botão direto na UI (`Integrações > Pixel > Editar`) para alternar entre **Produção** e **Pixel dedicado de TESTE**. |
| **5** | **Credenciais individuais e vínculo com conta de anúncios** | `supabase/migrations/014_tracking_hardening.sql`, `src/lib/tracking/pixel-secrets.ts`, `src/lib/tracking/universal-pixel.ts`, `src/lib/tracking/pixel-validation.ts`, `src/app/api/integrations/route.ts`, `src/app/api/integrations/pixel-connection/route.ts`, `src/components/integracoes/pixel-panel.tsx`, `src/components/integracoes/capi-events-test-panel.tsx` | Criada tabela server-only `pixel_secrets` (RLS habilitado sem políticas para `authenticated`/`anon`) e revogado `SELECT` nas colunas `access_token` e `pixel_credentials` de `pixels_config` pela Data API. `resolvePixelDestinations` proíbe fallback cego do token compartilhado em configs multi-pixel sem validação explícita em `validated_pixel_ids`. Adicionado seletor de **Conta de anúncios Meta vinculada** (`ad_account_id`), envio de `pixel_credentials` por destino e seletor de **Pixel Meta específico** no painel de testes CAPI. |
| **6** | **Monitor e confiabilidade dos resultados** | `supabase/migrations/014_tracking_hardening.sql`, `src/app/api/pixel.js/route.ts`, `src/app/api/integrations/pixel-events/route.ts`, `src/components/integracoes/capi-events-test-panel.tsx` | Removida a criação sintética de linha `browser` no servidor no modo `both`: evidência de navegador só é registrada via `BrowserTelemetry` independente enviado após `fbq('trackSingle', ...)` executar. Pareamento de desduplicação passou a exigir `(pixel_config_id, pixel_id, event_name, event_id)`. Adicionada coluna `test_session_id` e filtro obrigatório por `sessionId` no painel de sessão. Erros inesperados de persistência na criação da chave de idempotência agora retornam `unavailable` (fail-safe). Trigger `trg_prevent_pixel_event_log_accepted_downgrade` e `.neq("delivery_status", "accepted")` garantem que tentativas duplicadas ou falhas posteriores nunca sobrescrevam um resultado já `accepted`. |
| **7** | **Segurança, retenção e privacidade** | `src/lib/tracking/install-signature.ts`, `src/lib/tracking/rate-limit.ts`, `src/lib/tracking/universal-pixel.ts`, `src/lib/webhooks/purchase-capi.ts`, `src/app/api/webhooks/[platform]/route.ts`, `src/app/api/cron/tracking-cleanup/route.ts`, `supabase/migrations/014_tracking_hardening.sql` | Removido fallback de `SUPABASE_SERVICE_ROLE_KEY` em `getTrackingSigningSecret()` (exige `RRBFY_TRACKING_SECRET` dedicado ≥ 16 chars). Implementado rate limiting distribuído serverless (`rate_limit_buckets` + RPC `rrbfy_rate_limit_hit`) com fallback local limitado. Adicionada validação de domínios autorizados também no carregamento/execução do canal navegador (com aviso explícito `legacy_no_domain_allowlist` quando lista vazia). Adicionado controle de consentimento (`requireConsent` / `window.RRBFY.setConsent(true|false)`). Compras com mais de 7 dias **não** têm a data substituída pela data atual: retornam `null` e são registradas como `expired_window` sem envio à Meta. Criada função `purge_expired_tracking_contexts()` (com agendamento opcional via `pg_cron`) e endpoint protegido `GET /api/cron/tracking-cleanup` (`CRON_SECRET`). |
| **8** | **Downsell do `cavandoopoco.vercel.app` (ajuste mínimo)** | Documentado abaixo (página real não modificada) | Recomendação revisada para **não** substituir a lógica do botão de downsell; apenas envolver a URL já construída legitimamente pela página com `window.RRBFY?.decorateUrl`, usando a própria URL como fallback. |

### 9.2 Ajuste mínimo recomendado para o downsell do `cavandoopoco.vercel.app`

A página real **não foi alterada**. Quando autorizado, o único ajuste necessário no trecho final do redirecionamento JavaScript do botão de downsell (preservando integralmente `off=4suwwxr5`, `checkoutMode=10`, `sck`, `oppref` e todos os parâmetros existentes) é:

```js
// Preserva toda a construção legítima de `u` já existente na página.
// Apenas aplica `window.RRBFY.decorateUrl` na saída final, com fallback para `u.toString()`.
var finalUrl = u.toString();
if (window.RRBFY && typeof window.RRBFY.decorateUrl === 'function') {
  finalUrl = window.RRBFY.decorateUrl(finalUrl);
}
window.location.assign(finalUrl);
```

### 9.3 Evidência de propagação no checkout Hotmart (nota técnica honesta)

O webhook da Hotmart retorna parâmetros de rastreamento nativos em `purchase.origin.sck`, `purchase.origin.xcod` e `purchase.origin.src`, **não** garantindo o retorno de parâmetros arbitrários como `rrbfy_ctx`. Por isso:
- Quando a página não define `src` local, o script coloca o token opaco `rctx_...` em `src` (preservando `xcod`/`sck` explícitos).
- Quando a página já possui um `src` local (ex.: `lp_claudio2_hero`), o RRBFY **preserva esse `src` verbatim** sem mutação.

### 9.4 Plano de homologação isolada (Preview Deploy)

1. **Banco de homologação (staging/branch do Supabase):**
   - **Não** aplicar migrations no Supabase de produção antes da aprovação final.
   - Aplicar em ordem no ambiente de homologação: `013_universal_tracking_engine.sql` → `014_tracking_hardening.sql`.
   - Configurar variáveis de ambiente no **Preview Deploy** da Vercel:
     - `RRBFY_TRACKING_SECRET` (segredo aleatório dedicado ≥ 32 chars — **nunca** usar `SUPABASE_SERVICE_ROLE_KEY`).
     - `CRON_SECRET` (para o endpoint `/api/cron/tracking-cleanup`).
2. **Página de homologação:**
   - Garantir que a página de homologação carregue os scripts **do Preview Deploy**, e **não** os scripts antigos de produção (`rrbfyutm.vercel.app`):
     ```html
     <script src="https://<URL_DO_PREVIEW>.vercel.app/api/utm-script.js" async></script>
     <script src="https://<URL_DO_PREVIEW>.vercel.app/api/pixel.js?id=<CONFIG_UUID_HOMOLOG>" async></script>
     ```
3. **Roteiro de validação real na homologação:**
   - Criar sessão de teste em **Integrações > Testes > Testar eventos Meta — CAPI** e confirmar que o link usa apenas `?rrbfy_ts=rrbfy_ts_...&rrbfy_ts_for=<CONFIG_UUID>`.
   - Abrir a página, confirmar no DevTools que `rrbfy_ts` é removido da URL antes de `fbq('init')`.
   - Verificar `PageView` e `InitiateCheckout` no Gerenciador de Eventos da Meta e no monitor filtrado exclusivamente pela sessão atual.
   - Testar clique em **Encerrar sessão** e confirmar que navegações seguintes não enviam a sessão encerrada.
   - Confirmar que nenhum token CAPI é retornado pela Data API do Supabase para usuários `authenticated`/`anon`.
4. **Pendências honestas:**
   - Validação ao vivo com Graph API da Meta, Hotmart sandbox/real e Supabase com migration `014` aplicada depende da execução do Preview Deploy e do ambiente de staging.
   - Nenhum merge em `main` e nenhum deploy em produção foi executado.

---

## 10. Terceira Rodada de Correções Pontuais (Auditoria Independente pós-`6e198c0`)

Correções mínimas e objetivas aplicadas exclusivamente na branch `feat/universal-tracking-engine` (sem merge em `main`, sem deploy em produção e sem migrations remotas).

### 10.1 Correções aplicadas

| Etapa | Arquivos | Correção efetiva |
|---|---|---|
| **1. Unificar contexto de atribuição** | `src/lib/tracking/utm-script-source.ts`, `src/lib/tracking/universal-pixel.ts`, `supabase/migrations/015_third_round_hardening.sql` | Fonte única compartilhada (`window.__rrbfyCtx` + chaves `rrbfy_ctx_v3` / `rrbfy_ctx_camp_v3`), garantindo o **mesmo** `rctx_...` no CAPI e no checkout tanto na ordem `UTM → Pixel` quanto na ordem `Pixel → UTM`, com rotação única por nova campanha. A migration `015` remove corretamente a `CONSTRAINT UNIQUE (context_token)` real criada pela migration `013` (usando consulta a `pg_constraint`) e mantém unicidade em `(pixel_config_id, context_token)`. |
| **2. Isolamento real das sessões de teste** | `src/lib/tracking/universal-pixel.ts`, `src/app/api/pixel.js/route.ts`, `src/app/api/integrations/pixel-capi-test/route.ts` | Durante sessão de teste sem `sessionPixelId` resolvido, `fbq('init')` e o primeiro `PageView` ficam **retidos** até a resposta do servidor ao `ScriptLoaded`. Um script não relacionado **não** consome nem remove `rrbfy_ts` da URL. `BrowserTelemetry` com `pixelId` divergente é rejeitado com `403 pixel_id_mismatch`. Sessões expiradas/encerradas/inválidas **nunca** reenviam o evento como produção e retornam cabeçalhos CORS apropriados em HTTPS/localhost. Se `createServerTestSession` não persistir de forma durável (`!created.durable`), a rota retorna `503`. |
| **3. Segurança efetiva dos tokens** | `supabase/migrations/015_third_round_hardening.sql`, `src/lib/tracking/pixel-secrets.ts`, `src/app/api/integrations/route.ts` | Em vez de apenas `REVOKE SELECT (col)`, a migration `015` executa `REVOKE ALL ON public.pixels_config FROM PUBLIC, anon, authenticated` e concede apenas colunas explícitas não-sensíveis (excluindo `access_token` e `pixel_credentials`, e bloqueando `INSERT/UPDATE` cliente em `validated_pixel_ids`, `last_validated_at` e `last_activity_at`). `savePixelSecrets` retorna status explícito e `create_pixel`/`update_pixel` respondem `500` se a persistência/revogação falhar. Suporte a `clear_access_token` e `remove_pixel_credential_ids`. `loadPixelSecrets` só faz fallback legado se a tabela `pixel_secrets` não existir (`42P01`/`PGRST205`). |
| **4. Consentimento sincronizado** | `src/lib/tracking/utm-script-source.ts`, `src/lib/tracking/universal-pixel.ts` | Quando consentimento é exigido e não concedido, o script de UTMs não grava `_fbc`/`localStorage`/`sessionStorage` nem propaga `rctx_`/`fbclid`/`gclid` ao checkout. `window.RRBFY.setConsent(true\|false)` notifica globalmente (`window.__rrbfyConsentListeners`) UTM e todos os pixels instalados; revogação interrompe imediatamente coleta e propagação. |

### 10.2 Testes de regressão acrescentados (`tests/third-round-hardening.test.ts`)

1. UTM carregada antes do Pixel (`rrbfy_ctx` === `contextToken`).
2. Pixel carregado antes da UTM (`rrbfy_ctx` === `contextToken`).
3. Dois pixels na mesma página compartilhando o contexto da campanha atual.
4. Sessão de teste direcionada ao 2º script não consumida pelo 1º.
5. Primeiro `PageView` e `fbq('init')` disparados **somente** no Pixel ID autorizado pela sessão.
6. Sessão expirada/encerrada limpa sem reenvio indevido como produção.
7. Contexto idêntico no checkout e no servidor.
8. Nova campanha rotaciona o token sem reaproveitar contexto antigo.
9. Verificação estrutural da migration `015` (`DROP CONSTRAINT`, `REVOKE ALL`, colunas protegidas).
10. Falha explícita de `savePixelSecrets` e verificação em `integrations/route.ts`.
11. Consentimento negado → concedido → revogado sincronizando UTM e múltiplos pixels.
12. Preservação dos fluxos PIX pendente, pagamento aprovado e reembolso.

### 10.3 Pendências reais (não comprovadas por simulação)

- Aplicação controlada das migrations `013 → 014 → 015` em um banco Supabase de **staging** e execução das queries `has_column_privilege`/`has_table_privilege` listadas no final da migration `015`.
- Validação ao vivo com Graph API da Meta e webhook real da Hotmart usando Preview Deploy da Vercel (nunca produção antes da aprovação final).

---

## 11. Correções Finais de Integração e Preparação para Homologação (pós-`2f9ceda`)

Correções aplicadas exclusivamente na branch `feat/universal-tracking-engine`, sem alterar `main`, sem deploy em produção, sem migrations no banco remoto de produção e sem editar `cavandoopoco.vercel.app`.

### 11.1 Bloqueios corrigidos

| # | Bloqueio | Arquivos | Solução efetiva |
|---|---|---|---|
| **1** | Cadastro e edição de pixels retornando `42501` após migration `015` | `supabase/migrations/016_atomic_pixel_persistence.sql`, `src/app/api/integrations/route.ts` | Revogado também `INSERT/UPDATE` de `authenticated` em `connection_status` (mantendo `SELECT`). Criadas RPCs atômicas `SECURITY DEFINER` exclusivas para `service_role`: `rrbfy_create_pixel_atomic` e `rrbfy_update_pixel_atomic`, que gravam/rotacionam/revogam `pixels_config` + `pixel_secrets` na **mesma transação PostgreSQL**. `integrations/route.ts` verifica ownership de usuário, dashboard, conta de anúncios e pixel antes de invocar as RPCs. |
| **2** | `.maybeSingle()` falhando quando 2 pixels do mesmo dashboard compartilham `context_token` | `src/lib/webhooks/purchase-capi.ts`, `src/app/api/webhooks/[platform]/route.ts` | Substituído `.maybeSingle()` por `.select(...)` + `resolveAttributionContextForOrder(...)`: ignora contextos expirados e pixels inativos, desempata por `product_name` compatível ou default único e registra explicitamente `ambiguous_blocked` quando 2+ pixels permanecem indistinguíveis. |
| **3** | Sessões restauradas do `sessionStorage`, cliques pós-encerramento, scripts não relacionados e fila pendente | `src/lib/tracking/universal-pixel.ts` | Sessão restaurada do `sessionStorage` sempre inicia com `testSessionReady = false` e é **revalidada no servidor** antes de qualquer `fbq('init')` ou disparo. Expiração/encerramento ativa `testSessionBlocked = true`, impedindo que os próximos cliques na aba de teste virem eventos de produção. Scripts não relacionados (`qsTargetsAnother`) ficam suprimidos durante sessão isolada. `setConsent(false)` limpa imediatamente `pendingTestEvents = []` e `flushPendingTestEvents()` verifica `consentGranted`. |
| **4** | Revogação de consentimento deixando `rrbfy_ctx`/`fbclid` em links já decorados | `src/lib/tracking/utm-script-source.ts` | Mapeado `href` original por âncora via `WeakMap` + função `stripRrbfyParams()` que remove `rrbfy_ctx`, `fbclid`, `gclid`, `utm_*` e `src=rctx_...`, preservando integralmente parâmetros originais de checkout (`off`, `checkoutMode`, `sck`/`src` originais). `window.__rrbfyCtx` é zerado na revogação. |

### 11.2 Testes de integração reais em PostgreSQL 16 (`tests/pg-integration.sh`)

Executado em container local `postgres:16-alpine` aplicando em ordem real `013 → 014 → 015 → 016`:
- Privilégios efetivos confirmados via `has_table_privilege` / `has_column_privilege` (`anon`/`authenticated` sem leitura em `pixel_secrets`, sem `SELECT` em `access_token`/`pixel_credentials`, sem `UPDATE` em `validated_pixel_ids`/`connection_status`, com `SELECT` em `name`).
- `rrbfy_create_pixel_atomic` cria pixel + segredo atomicamente; dashboard de outro usuário é bloqueado com `42501` sem deixar registro parcial.
- `rrbfy_update_pixel_atomic` rotaciona e revoga tokens (`NULL`) atomicamente.
- Mesmo `context_token` inserido em 2 `pixel_config_id` do mesmo dashboard funciona após remoção da constraint única da `013`.
- Trigger `trg_tracking_ctx_immutable_owner` bloqueia alteração de `user_id` em `tracking_attribution_contexts`.
