"use client";

import { useMemo, useState } from "react";
import { Menu, X } from "lucide-react";
import type { MetaLevel } from "@/lib/data/meta";
import {
  DEFAULT_VISIBLE_COLUMNS_BY_LEVEL,
  getMetaEntityLabels,
  META_COLUMNS,
  META_COLUMNS_MAP,
  type MetaColumnId,
} from "./meta-columns-config";
import { cn } from "@/lib/utils";

type MetaColumnsModalProps = {
  open: boolean;
  level: MetaLevel;
  selected: MetaColumnId[];
  onClose: () => void;
  onSave: (next: MetaColumnId[]) => void;
};

export function MetaColumnsModal(props: MetaColumnsModalProps) {
  if (!props.open) return null;
  return (
    <MetaColumnsModalInner
      key={`${props.level}:${props.selected.join(",")}`}
      {...props}
    />
  );
}

function MetaColumnsModalInner({
  level,
  selected,
  onClose,
  onSave,
}: MetaColumnsModalProps) {
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<MetaColumnId[]>(selected);
  const [dragId, setDragId] = useState<MetaColumnId | null>(null);
  const [overId, setOverId] = useState<MetaColumnId | null>(null);

  const entityLabels = getMetaEntityLabels(level);
  const lockedLabel =
    level === "accounts"
      ? "Conta"
      : level === "adsets"
        ? "Conjunto"
        : level === "ads"
          ? "Anúncio"
          : "Campanha";

  const filteredColumns = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return META_COLUMNS;
    return META_COLUMNS.filter(
      (c) =>
        c.modalLabel.toLowerCase().includes(q) ||
        c.pillLabel.toLowerCase().includes(q) ||
        c.header.toLowerCase().includes(q),
    );
  }, [query]);

  function toggleColumn(id: MetaColumnId) {
    setDraft((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function removeColumn(id: MetaColumnId) {
    setDraft((prev) => prev.filter((item) => item !== id));
  }

  function handleDrop(targetId: MetaColumnId) {
    if (!dragId || dragId === targetId) {
      setDragId(null);
      setOverId(null);
      return;
    }
    setDraft((prev) => {
      const fromIdx = prev.indexOf(dragId);
      const toIdx = prev.indexOf(targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
    setDragId(null);
    setOverId(null);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="meta-columns-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-[780px] flex-col overflow-hidden rounded-xl border border-[#2d3a54] bg-[#1e273a] text-[#eef2f9] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-[#2d3a54] px-6 py-4">
          <div>
            <h2
              id="meta-columns-modal-title"
              className="text-base font-semibold text-white"
            >
              Personalize as colunas
            </h2>
            <p className="mt-0.5 text-xs text-[#9aa8c3]">
              Escolha como você quer visualizar as colunas na tabela de{" "}
              {entityLabels.plural.toLowerCase()}.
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

        {/* 2-Column Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[#2d3a54] overflow-hidden md:grid-cols-2 md:divide-x md:divide-y-0">
          {/* Left: search + checkboxes */}
          <div className="flex min-h-0 flex-col p-4">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por coluna"
              aria-label="Buscar por coluna"
              className="mb-3 h-9 w-full rounded-md border border-[#32405e] bg-[#182032] px-3 text-xs text-white placeholder-[#7f8ea9] outline-none focus:border-[#0066ff]"
            />
            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
              {filteredColumns.map((col) => {
                const checked = draft.includes(col.id);
                return (
                  <label
                    key={col.id}
                    className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-xs text-[#dce4f3] transition-colors hover:bg-white/5"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleColumn(col.id)}
                      className="size-4 shrink-0 rounded border-[#3b4a69] bg-[#151c2c] accent-[#0066ff]"
                    />
                    <span className="truncate">{col.modalLabel}</span>
                  </label>
                );
              })}
              {filteredColumns.length === 0 && (
                <p className="px-2 py-6 text-center text-xs text-[#7f8ea9]">
                  Nenhuma coluna encontrada para “{query}”.
                </p>
              )}
            </div>
          </div>

          {/* Right: locked entity + draggable selected pills */}
          <div className="flex min-h-0 flex-col p-4">
            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
              {/* Locked primary column pill */}
              <div className="flex h-9 items-center rounded-md border border-[#303d5a] bg-[#2a354d] px-3 text-xs font-medium text-[#b9c6df]">
                {lockedLabel}
              </div>

              {draft.map((id) => {
                const col = META_COLUMNS_MAP.get(id);
                if (!col) return null;
                const isOver = overId === id && dragId !== id;
                return (
                  <div
                    key={id}
                    draggable
                    onDragStart={() => setDragId(id)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setOverId(id);
                    }}
                    onDragLeave={() => setOverId((curr) => (curr === id ? null : curr))}
                    onDrop={() => handleDrop(id)}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverId(null);
                    }}
                    className={cn(
                      "flex h-9 cursor-grab items-center justify-between gap-2 rounded-md border border-[#32415f] bg-[#2a354d] px-3 text-xs text-[#e7edf8] transition-colors active:cursor-grabbing",
                      dragId === id && "opacity-50",
                      isOver && "border-[#0066ff] bg-[#1a3463]",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Menu className="size-3.5 shrink-0 text-[#8e9db8]" />
                      <span className="truncate">{col.pillLabel}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeColumn(id)}
                      aria-label={`Remover coluna ${col.pillLabel}`}
                      className="grid size-5 shrink-0 place-items-center rounded text-[#8e9db8] hover:bg-white/10 hover:text-white"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                );
              })}

              {draft.length === 0 && (
                <p className="py-6 text-center text-xs text-[#7f8ea9]">
                  Selecione ao menos uma coluna à esquerda.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2d3a54] bg-[#1b2335] px-6 py-3.5">
          <button
            type="button"
            onClick={() => setDraft([...DEFAULT_VISIBLE_COLUMNS_BY_LEVEL[level]])}
            className="text-xs font-medium text-[#9aa8c3] transition-colors hover:text-white"
          >
            Restaurar padrão
          </button>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-md border border-[#3c4b6b] bg-transparent px-4 text-xs font-medium text-[#e6edf8] transition-colors hover:bg-white/5"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={draft.length === 0}
              onClick={() => {
                onSave(draft);
                onClose();
              }}
              className="h-9 rounded-md bg-[#0066ff] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#1a75ff] disabled:opacity-50"
            >
              Salvar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
