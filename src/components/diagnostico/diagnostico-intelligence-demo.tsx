"use client";

import { useState, useMemo } from "react";
import { DiagnosticoIntelligence } from "./diagnostico-intelligence";
import { DiagnosticoOfferBaseline } from "./diagnostico-offer-baseline";
import { DiagnosticoDecisionSettings } from "./diagnostico-decision-settings";
import {
  DEMO_SCENARIO_LABELS,
  demoOffer,
  demoIntelligence,
  type DemoScenario,
} from "@/lib/homologacao/intelligence-demo";
import { defaultDecisionSettings } from "@/lib/diagnostico/decision/decision-config";
import { DEFAULT_LOW_TICKET, validLowTicket } from "@/lib/diagnostico/low-ticket";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const SCENARIO_KEYS = Object.keys(DEMO_SCENARIO_LABELS) as DemoScenario[];

export function DiagnosticoIntelligenceDemo() {
  const [scenario, setScenario] = useState<DemoScenario>("healthy");
  const [profile, setProfile] = useState(demoOffer);
  const [edit, setEdit] = useState(false);

  const { analysis, decision, observed, level } = useMemo(
    () => demoIntelligence(profile, scenario),
    [profile, scenario],
  );

  const decisionSettings =
    profile.benchmarks.lowTicket?.decision ?? defaultDecisionSettings();

  return (
    <div className="space-y-3">
      <Card className="space-y-2.5 p-3.5">
        <h1 className="text-lg font-semibold text-fg">
          Homologação da Inteligência · Etapa 03
        </h1>
        <p className="text-xs text-chart-amber">
          Dados inteiramente fictícios. As recomendações abaixo são calculadas ao vivo pelo motor
          determinístico real — nenhum dado é salvo, nenhuma conta Meta é consultada e nenhuma
          campanha é alterada.
        </p>
        <label className="label">
          Cenário de simulação
          <select
            className="select mt-1 w-full sm:max-w-md"
            value={scenario}
            onChange={(e) => setScenario(e.target.value as DemoScenario)}
          >
            {SCENARIO_KEYS.map((key) => (
              <option key={key} value={key}>
                {DEMO_SCENARIO_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setEdit((v) => !v)}>
            {edit ? "Ocultar configuração" : "Editar referências e regras"}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setProfile(demoOffer())}>
            Reiniciar simulação
          </Button>
        </div>
      </Card>

      {edit && (
        <Card className="space-y-3 p-3.5">
          <DiagnosticoOfferBaseline profile={profile} onChange={setProfile} observed={observed} />
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="label">
              Receita líquida (R$)
              <input
                type="number"
                min="0"
                step="0.01"
                className="input mt-1"
                disabled={profile.benchmarks.lowTicket?.receiptMode !== "net"}
                value={profile.netRevenuePerOrder ?? ""}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    netRevenuePerOrder: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
            </label>
            <label className="label">
              Custos extras (R$)
              <input
                type="number"
                min="0"
                step="0.01"
                className="input mt-1"
                value={profile.additionalVariableCost}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    additionalVariableCost: Math.max(0, Number(e.target.value)),
                  })
                }
              />
            </label>
            <label className="label">
              Margem desejada (%)
              <input
                type="number"
                min="0"
                max="99"
                className="input mt-1"
                value={profile.targetMarginPct}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    targetMarginPct: Math.min(99, Math.max(0, Number(e.target.value))),
                  })
                }
              />
            </label>
          </div>
          <DiagnosticoDecisionSettings
            value={decisionSettings}
            onChange={(nextDecision) =>
              setProfile({
                ...profile,
                benchmarks: {
                  ...profile.benchmarks,
                  lowTicket: {
                    ...(profile.benchmarks.lowTicket ?? DEFAULT_LOW_TICKET),
                    decision: nextDecision,
                  },
                },
              })
            }
          />
          <p className="text-xs text-muted">
            Alterações recalculadas em memória apenas nesta tela. Sem botão de salvar ou chamadas externas.
          </p>
          {!validLowTicket(profile.benchmarks.lowTicket) && (
            <p className="text-xs text-negative" role="alert">
              Corrija os limites para visualizar a classificação.
            </p>
          )}
        </Card>
      )}

      <DiagnosticoIntelligence
        analysis={analysis}
        decision={decision}
        campaignName={level === "adset" ? "Conjunto fictício (ABO)" : "Campanha fictícia"}
        offerName={profile.productName}
        scope={`Simulação · ${level === "adset" ? "conjunto" : "campanha"} · dados fictícios`}
        onConfigure={() => setEdit(true)}
      />
    </div>
  );
}
