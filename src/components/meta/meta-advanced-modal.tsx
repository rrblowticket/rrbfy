"use client";

import { useState } from "react";
import { ChevronDown, Info, X } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import type { MetaAdvancedSettings } from "./meta-columns-config";

type MetaAdvancedModalProps = {
  open: boolean;
  value: MetaAdvancedSettings;
  onClose: () => void;
  onSave: (next: MetaAdvancedSettings) => void;
};

export function MetaAdvancedModal(props: MetaAdvancedModalProps) {
  if (!props.open) return null;
  return (
    <MetaAdvancedModalInner
      key={`${props.value.ignoreUnselected}:${props.value.defaultStatus}`}
      {...props}
    />
  );
}

function MetaAdvancedModalInner({
  value,
  onClose,
  onSave,
}: MetaAdvancedModalProps) {
  const [ignoreUnselected, setIgnoreUnselected] = useState(
    value.ignoreUnselected,
  );
  const [defaultStatus, setDefaultStatus] = useState<
    MetaAdvancedSettings["defaultStatus"]
  >(value.defaultStatus);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="meta-advanced-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[660px] overflow-hidden rounded-xl border border-[#2d3a54] bg-[#1e273a] text-[#eef2f9] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-[#2d3a54] px-6 py-4">
          <div>
            <h2
              id="meta-advanced-modal-title"
              className="text-base font-semibold text-white"
            >
              Configurações avançadas
            </h2>
            <p className="mt-0.5 text-xs text-[#9aa8c3]">
              Controle como a página de campanhas carrega e busca os dados.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="grid size-8 place-items-center rounded-md text-[#9aa8c3] transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-6 px-6 py-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-medium text-[#e6edf8]">
                Não buscar dados de campanhas não selecionadas
              </span>
              <span
                title="Quando ativado, só exibe conjuntos e anúncios das campanhas que você marcar."
                className="inline-flex text-[#8e9db8]"
              >
                <Info className="size-3.5" />
              </span>
            </div>
            <Switch
              label="Não buscar dados de campanhas não selecionadas"
              checked={ignoreUnselected}
              onCheckedChange={setIgnoreUnselected}
              tone="primary"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="meta-advanced-default-status"
                className="text-sm font-medium text-[#e6edf8]"
              >
                Status padrão do filtro
              </label>
              <span
                title="Define qual filtro de status é aplicado automaticamente ao abrir a página Meta."
                className="inline-flex text-[#8e9db8]"
              >
                <Info className="size-3.5" />
              </span>
            </div>
            <div className="relative w-48">
              <select
                id="meta-advanced-default-status"
                value={defaultStatus}
                onChange={(e) =>
                  setDefaultStatus(
                    e.target.value as MetaAdvancedSettings["defaultStatus"],
                  )
                }
                className="h-9 w-full cursor-pointer appearance-none rounded-md border border-[#3a4a6b] bg-[#182032] px-3 pr-8 text-xs text-white outline-none focus:border-[#0066ff]"
              >
                <option value="all">Qualquer</option>
                <option value="active">Ativo</option>
                <option value="paused">Pausado</option>
                <option value="with_issues">Com Restrições</option>
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-[#9aa8c3]" />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-[#2d3a54] bg-[#1b2335] px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-md border border-[#3c4b6b] bg-transparent px-4 text-xs font-medium text-[#e6edf8] transition-colors hover:bg-white/5"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => {
              onSave({ ignoreUnselected, defaultStatus });
              onClose();
            }}
            className="h-9 rounded-md bg-[#0066ff] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#1a75ff]"
          >
            Salvar
          </button>
        </div>
      </div>
    </div>
  );
}
