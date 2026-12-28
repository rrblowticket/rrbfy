"use client";

import { useRef, useState, type ChangeEvent } from "react";
import {
  ArrowDownUp,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { useDashboards } from "@/components/providers/dashboard-provider";
import { useDismissable } from "@/hooks/use-dismissable";
import { Button, buttonClasses } from "@/components/ui/button";
import { parseMetaCsv } from "@/lib/meta-csv";
import type { ImportedMetaRow } from "@/app/api/meta/import/route";

type ExportFile = {
  app: "rrbfy";
  version: 1;
  exportedAt: string;
  dashboards: { name: string }[];
};

export function ExportImportMenu({ mobile = false }: { mobile?: boolean } = {}) {
  const {
    dashboards,
    importDashboards,
    hasCsvExport,
    triggerCsvExport,
    markUpdated,
  } = useDashboards();
  const { open, setOpen, ref } = useDismissable();
  const jsonFileRef = useRef<HTMLInputElement>(null);
  const csvFileRef = useRef<HTMLInputElement>(null);

  const [menuMsg, setMenuMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvFileName, setCsvFileName] = useState<string | null>(null);
  const [parsedRows, setParsedRows] = useState<ImportedMetaRow[]>([]);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importedCount, setImportedCount] = useState<number | null>(null);

  function onExportJson() {
    const payload: ExportFile = {
      app: "rrbfy",
      version: 1,
      exportedAt: new Date().toISOString(),
      dashboards: dashboards.map((d) => ({ name: d.name })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rrbfy-config-${payload.exportedAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setOpen(false);
  }

  async function onJsonFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as Partial<ExportFile>;
      if (data.app !== "rrbfy" || !Array.isArray(data.dashboards)) throw new Error();
      const count = await importDashboards(data.dashboards.map((d) => String(d.name ?? "")));
      setMenuMsg({ ok: true, text: `${count} dashboard(s) importado(s).` });
    } catch {
      setMenuMsg({ ok: false, text: "Arquivo inválido. Use um JSON exportado pelo rrbfy." });
    }
  }

  async function onCsvSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setCsvError(null);
    setImportedCount(null);
    setCsvFileName(file.name);
    try {
      const text = await file.text();
      const rows = parseMetaCsv(text);
      if (rows.length === 0) {
        setCsvError(
          "Nenhuma linha válida encontrada. Verifique se o CSV foi exportado do Gerenciador de Anúncios da Meta em PT-BR.",
        );
        setParsedRows([]);
        return;
      }
      setParsedRows(rows);
    } catch {
      setCsvError("Não foi possível ler o arquivo CSV.");
      setParsedRows([]);
    }
  }

  async function onConfirmCsvImport() {
    if (parsedRows.length === 0) return;
    setImporting(true);
    setCsvError(null);
    try {
      const res = await fetch("/api/meta/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: parsedRows }),
      });
      const json = (await res.json()) as { ok?: boolean; imported?: number; error?: string };
      if (!res.ok || !json.ok) {
        setCsvError(json.error ?? "Erro ao salvar linhas no Supabase.");
        return;
      }
      setImportedCount(json.imported ?? parsedRows.length);
      markUpdated();
      setTimeout(() => {
        setCsvModalOpen(false);
        setParsedRows([]);
        setCsvFileName(null);
        setImportedCount(null);
      }, 900);
    } catch {
      setCsvError("Falha de rede ao importar CSV.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <>
      <div ref={ref} className="relative">
        <button
          type="button"
          id={mobile ? "export-import-mobile" : "export-import"}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => {
            setMenuMsg(null);
            setOpen((v) => !v);
          }}
          className={buttonClasses({ variant: "secondary", className: mobile ? "h-11 w-full justify-start px-3 text-xs" : "px-2.5 sm:px-3.5" })}
        >
          <ArrowDownUp />
          <span className={mobile ? "" : "hidden md:inline"}>Exportar / Importar</span>
        </button>

        {open && (
          <div
            role="menu"
            className={mobile ? "mt-2 w-full rounded-xl border border-line bg-surface p-1.5" : "absolute right-0 top-11 z-50 w-72 animate-pop-in rounded-xl border border-line bg-surface p-1.5 shadow-2xl shadow-black/50"}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setCsvError(null);
                setParsedRows([]);
                setCsvFileName(null);
                setImportedCount(null);
                setCsvModalOpen(true);
              }}
              className="flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-elevated"
            >
              <Upload className="mt-0.5 size-4 text-positive" />
              <span>
                <span className="block text-sm text-fg">Importar CSV (Meta Ads)</span>
                <span className="block text-xs text-muted">
                  Gerenciador de Anúncios em PT-BR
                </span>
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={!hasCsvExport}
              onClick={() => {
                triggerCsvExport();
                setOpen(false);
              }}
              className="flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-45"
            >
              <FileSpreadsheet className="mt-0.5 size-4 text-primary" />
              <span>
                <span className="block text-sm text-fg">Exportar CSV</span>
                <span className="block text-xs text-muted">
                  {hasCsvExport
                    ? "Baixar dados filtrados da tabela atual"
                    : "Disponível nas páginas com tabela (ex.: Meta)"}
                </span>
              </span>
            </button>

            <div className="my-1 h-px bg-line" />

            <button
              type="button"
              role="menuitem"
              onClick={onExportJson}
              className="flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-elevated"
            >
              <Download className="mt-0.5 size-4 text-muted" />
              <span>
                <span className="block text-sm text-fg">Exportar dashboards (.json)</span>
                <span className="block text-xs text-muted">Backup da configuração</span>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => jsonFileRef.current?.click()}
              className="flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-elevated"
            >
              <Upload className="mt-0.5 size-4 text-muted" />
              <span>
                <span className="block text-sm text-fg">Importar dashboards (.json)</span>
                <span className="block text-xs text-muted">Restaurar configuração</span>
              </span>
            </button>

            {menuMsg && (
              <p
                role="status"
                className={`px-2.5 py-2 text-xs ${menuMsg.ok ? "text-positive" : "text-negative"}`}
              >
                {menuMsg.text}
              </p>
            )}
            <input
              ref={jsonFileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={onJsonFile}
            />
          </div>
        )}
      </div>

      {/* Modal de Importação CSV Meta Ads */}
      {csvModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={mobile ? "csv-modal-title-mobile" : "csv-modal-title"}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div className="card max-h-[90dvh] w-full max-w-lg animate-pop-in overflow-y-auto">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div>
                <h2 id={mobile ? "csv-modal-title-mobile" : "csv-modal-title"} className="text-base font-semibold text-fg">
                  Importar CSV do Meta Ads
                </h2>
                <p className="mt-0.5 text-xs text-muted">
                  Suba o arquivo CSV exportado do Gerenciador de Anúncios em PT-BR.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCsvModalOpen(false)}
                aria-label="Fechar modal"
                className="grid size-8 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div
                onClick={() => csvFileRef.current?.click()}
                className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-line bg-app/70 px-4 py-8 text-center transition-colors hover:border-primary"
              >
                <FileSpreadsheet className="mb-2 size-8 text-primary" />
                <p className="text-sm font-medium text-fg">
                  {csvFileName ?? "Clique para selecionar o arquivo .csv"}
                </p>
                <p className="mt-1 text-xs text-muted">
                  Colunas suportadas: Nome do anúncio, Veiculação de anúncio, Orçamento, Valor gasto (BRL), Impressões, Alcance, CPM, Cliques no link, CTR, CPC e Visualizações da página de destino.
                </p>
                <input
                  ref={csvFileRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={onCsvSelected}
                />
              </div>

              {parsedRows.length > 0 && (
                <div className="flex items-center gap-2 rounded-lg border border-positive/30 bg-positive/10 px-3 py-2.5 text-xs text-positive">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>
                    <strong>{parsedRows.length}</strong> linha(s) pronta(s) para importação.
                  </span>
                </div>
              )}

              {importedCount !== null && (
                <div className="flex items-center gap-2 rounded-lg border border-positive/30 bg-positive/10 px-3 py-2.5 text-xs text-positive">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>{importedCount} linha(s) salva(s) no Supabase!</span>
                </div>
              )}

              {csvError && (
                <p className="rounded-lg border border-negative/30 bg-negative/10 px-3 py-2 text-xs text-negative">
                  {csvError}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
              <Button variant="secondary" onClick={() => setCsvModalOpen(false)}>
                Cancelar
              </Button>
              <Button
                variant="primary"
                disabled={parsedRows.length === 0 || importing}
                onClick={onConfirmCsvImport}
              >
                {importing ? <Loader2 className="animate-spin" /> : <Upload />}
                {importing ? "Importando..." : "Importar dados"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
