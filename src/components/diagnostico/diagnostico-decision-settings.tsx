"use client";

import {
  defaultDecisionSettings,
  validDecisionSettings,
  type DecisionComparisonWindow,
  type DecisionSettings,
} from "@/lib/diagnostico/decision/decision-config";

export function DiagnosticoDecisionSettings({
  value,
  onChange,
}: {
  value: DecisionSettings;
  onChange: (next: DecisionSettings) => void;
}) {
  const valid = validDecisionSettings(value);

  const setNum = (key: keyof DecisionSettings, raw: string, allowNull = false) => {
    if (allowNull && raw === "") {
      onChange({ ...value, [key]: null });
      return;
    }
    const n = Number(raw);
    onChange({ ...value, [key]: Number.isFinite(n) ? n : 0 });
  };

  return (
    <details className="rounded-xl border border-line bg-elevated/25 p-3 text-xs">
      <summary className="cursor-pointer font-semibold text-fg">
        Regras do motor de decisão (Etapa 03)
      </summary>
      <p className="mt-2 text-muted">
        Parâmetros editáveis usados apenas para recomendações consultivas. A viabilidade financeira
        real da oferta sempre tem prioridade sobre referências genéricas.
      </p>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-fg">Parâmetros de decisão</span>
        <button
          type="button"
          className="text-primary hover:underline"
          onClick={() => onChange(defaultDecisionSettings())}
        >
          Restaurar padrões
        </button>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        <label className="label">
          Aumento sugerido ao escalar (%)
          <input
            type="number"
            min="1"
            max="100"
            step="1"
            className="input mt-1"
            value={value.scaleIncreasePct}
            onChange={(e) => setNum("scaleIncreasePct", e.target.value)}
          />
        </label>
        <label className="label">
          Redução sugerida (%)
          <input
            type="number"
            min="1"
            max="90"
            step="1"
            className="input mt-1"
            value={value.reduceDecreasePct}
            onChange={(e) => setNum("reduceDecreasePct", e.target.value)}
          />
        </label>
        <label className="label">
          Limite de gasto sem vendas (R$)
          <input
            type="number"
            min="1"
            step="1"
            className="input mt-1"
            value={value.noSaleSpendLimit}
            onChange={(e) => setNum("noSaleSpendLimit", e.target.value)}
          />
        </label>
        <label className="label">
          Mínimo de vendas para escala
          <input
            type="number"
            min="1"
            step="1"
            className="input mt-1"
            value={value.minSalesToScale}
            onChange={(e) => setNum("minSalesToScale", e.target.value)}
          />
        </label>
        <label className="label">
          Mínimo de impressões
          <input
            type="number"
            min="1"
            step="1"
            className="input mt-1"
            value={value.minImpressions}
            onChange={(e) => setNum("minImpressions", e.target.value)}
          />
        </label>
        <label className="label">
          Mínimo de cliques
          <input
            type="number"
            min="1"
            step="1"
            className="input mt-1"
            value={value.minClicks}
            onChange={(e) => setNum("minClicks", e.target.value)}
          />
        </label>
        <label className="label">
          Mínimo de visitas (LPV)
          <input
            type="number"
            min="1"
            step="1"
            className="input mt-1"
            value={value.minVisits}
            onChange={(e) => setNum("minVisits", e.target.value)}
          />
        </label>
        <label className="label">
          Mínimo de checkouts (IC)
          <input
            type="number"
            min="1"
            step="1"
            className="input mt-1"
            value={value.minCheckouts}
            onChange={(e) => setNum("minCheckouts", e.target.value)}
          />
        </label>
        <label className="label">
          CPA máximo tolerável (R$, opcional)
          <input
            type="number"
            min="0.01"
            step="0.01"
            placeholder="Usa CPA alvo financeiro"
            className="input mt-1"
            value={value.maxTolerableCpa ?? ""}
            onChange={(e) => setNum("maxTolerableCpa", e.target.value, true)}
          />
        </label>
        <label className="label">
          ROAS líquido mínimo (x)
          <input
            type="number"
            min="0.01"
            step="0.05"
            className="input mt-1"
            value={value.minRoas}
            onChange={(e) => setNum("minRoas", e.target.value)}
          />
        </label>
        <label className="label">
          Margem mínima de lucro (%)
          <input
            type="number"
            min="0"
            max="99"
            step="1"
            className="input mt-1"
            value={value.minProfitMarginPct}
            onChange={(e) => setNum("minProfitMarginPct", e.target.value)}
          />
        </label>
        <label className="label">
          Dias mínimos de análise
          <input
            type="number"
            min="1"
            max="365"
            step="1"
            className="input mt-1"
            value={value.minAnalysisDays}
            onChange={(e) => setNum("minAnalysisDays", e.target.value)}
          />
        </label>
        <label className="label">
          Intervalo entre ajustes (horas)
          <input
            type="number"
            min="1"
            max="720"
            step="1"
            className="input mt-1"
            value={value.budgetChangeCooldownHours}
            onChange={(e) => setNum("budgetChangeCooldownHours", e.target.value)}
          />
        </label>
        <label className="label">
          Janela de comparação
          <select
            className="select mt-1 w-full"
            value={value.comparisonWindowDays}
            onChange={(e) =>
              onChange({
                ...value,
                comparisonWindowDays: Number(e.target.value) as DecisionComparisonWindow,
              })
            }
          >
            <option value={1}>1 dia</option>
            <option value={3}>3 dias</option>
            <option value={7}>7 dias</option>
            <option value={14}>14 dias</option>
          </select>
        </label>
      </div>

      {!valid && (
        <p role="alert" className="mt-2 text-negative">
          Revise os parâmetros: valores fora dos limites permitidos.
        </p>
      )}
    </details>
  );
}
