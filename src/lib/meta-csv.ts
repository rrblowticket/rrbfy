import type { ImportedMetaRow } from "@/app/api/meta/import/route";

/** Parse a single CSV line handling quotes and either `,` or `;` delimiter. */
function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

/** Parse PT-BR or EN numbers, stripping currency/percent signs. */
function parsePtNumber(raw: string | undefined): number {
  if (!raw) return 0;
  let cleaned = raw.replace(/R\$|%|\s/g, "").trim();
  if (!cleaned || cleaned === "-" || cleaned === "—") return 0;

  // If both '.' and ',' exist, assume '.' is thousands separator and ',' is decimal
  if (cleaned.includes(",") && cleaned.includes(".")) {
    cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (cleaned.includes(",")) {
    cleaned = cleaned.replace(",", ".");
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function normalizeHeader(h: string): string {
  return h
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function parseDateIso(raw: string | undefined): string {
  if (raw) {
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const br = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Parses a Meta Ads Manager PT-BR CSV export into `ImportedMetaRow[]`.
 */
export function parseMetaCsv(text: string): ImportedMetaRow[] {
  const lines = text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) return [];

  // Auto-detect delimiter
  const headerLine = lines[0];
  const commaCount = (headerLine.match(/,/g) ?? []).length;
  const semiCount = (headerLine.match(/;/g) ?? []).length;
  const delimiter = semiCount > commaCount ? ";" : ",";

  const headers = splitCsvLine(headerLine, delimiter).map(normalizeHeader);

  const findCol = (candidates: string[]) => {
    for (const c of candidates) {
      const norm = normalizeHeader(c);
      const exact = headers.findIndex((h) => h === norm);
      if (exact !== -1) return exact;
    }
    for (const c of candidates) {
      const norm = normalizeHeader(c);
      const partial = headers.findIndex((h) => h.includes(norm));
      if (partial !== -1) return partial;
    }
    return -1;
  };

  const idx = {
    adName: findCol(["Nome do anúncio", "Nome do anuncio", "Ad name"]),
    adsetName: findCol(["Nome do conjunto de anúncios", "Nome do conjunto de anuncios", "Ad set name"]),
    campaignName: findCol(["Nome da campanha", "Campaign name"]),
    status: findCol(["Veiculação de anúncio", "Veiculacao de anuncio", "Veiculação", "Status"]),
    budget: findCol(["Orçamento do conjunto de anúncios", "Orcamento do conjunto de anuncios", "Orçamento"]),
    spend: findCol(["Valor gasto (BRL)", "Valor usado (BRL)", "Valor gasto"]),
    impressions: findCol(["Impressões", "Impressoes"]),
    reach: findCol(["Alcance"]),
    cpm: findCol(["CPM (custo por 1.000 impressões) (BRL)", "CPM"]),
    clicks: findCol(["Cliques no link"]),
    ctr: findCol(["CTR (taxa de cliques no link)", "CTR"]),
    cpc: findCol(["CPC (custo por clique no link) (BRL)", "CPC"]),
    lpv: findCol(["Visualizações da página de destino", "Visualizacoes da pagina de destino"]),
    date: findCol(["Início dos relatórios", "Inicio dos relatorios", "Dia", "Data"]),
  };

  const result: ImportedMetaRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    const adName = idx.adName >= 0 ? cols[idx.adName] : "";
    const campaignName = idx.campaignName >= 0 ? cols[idx.campaignName] : "";
    const adsetName = idx.adsetName >= 0 ? cols[idx.adsetName] : "";

    // Skip summary/total rows at the bottom of Meta exports
    if (!adName && !campaignName && !adsetName) continue;
    const lowered = (adName || campaignName).toLowerCase();
    if (lowered === "total" || lowered.startsWith("resultados de ")) continue;

    result.push({
      date: parseDateIso(idx.date >= 0 ? cols[idx.date] : undefined),
      campaign_name: campaignName || adsetName || adName,
      adset_name: adsetName || adName || campaignName,
      ad_name: adName || adsetName || campaignName,
      status: idx.status >= 0 ? cols[idx.status] || "Ativo" : "Ativo",
      budget: parsePtNumber(idx.budget >= 0 ? cols[idx.budget] : undefined),
      spend: parsePtNumber(idx.spend >= 0 ? cols[idx.spend] : undefined),
      impressions: Math.round(parsePtNumber(idx.impressions >= 0 ? cols[idx.impressions] : undefined)),
      reach: Math.round(parsePtNumber(idx.reach >= 0 ? cols[idx.reach] : undefined)),
      cpm: parsePtNumber(idx.cpm >= 0 ? cols[idx.cpm] : undefined),
      link_clicks: Math.round(parsePtNumber(idx.clicks >= 0 ? cols[idx.clicks] : undefined)),
      ctr: parsePtNumber(idx.ctr >= 0 ? cols[idx.ctr] : undefined),
      cpc: parsePtNumber(idx.cpc >= 0 ? cols[idx.cpc] : undefined),
      landing_page_views: Math.round(parsePtNumber(idx.lpv >= 0 ? cols[idx.lpv] : undefined)),
    });
  }

  return result;
}
