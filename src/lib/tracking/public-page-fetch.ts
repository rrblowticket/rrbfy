import { Resolver } from "node:dns/promises";
import { isIP } from "node:net";
import { request } from "node:https";
import { checkServerIdentity } from "node:tls";

const MAX_BYTES = 2_000_000;
const MAX_REDIRECTS = 3;
const BUDGET_MS = 12_000;

export function publicPageUrl(raw: string): URL {
  if (!raw || raw.length > 2048) throw new Error("Informe uma URL HTTPS pública válida.");
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.port || url.username || url.password ||
      isIP(url.hostname.replace(/^\[|\]$/g, "")) ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i.test(url.hostname) ||
      /\.(?:local|localhost|internal|lan|home|test|invalid|example|onion)$/i.test(url.hostname)) {
    throw new Error("Use um domínio HTTPS público, sem credenciais ou portas alternativas.");
  }
  url.hash = "";
  return url;
}

// Only explicitly public IPv4 destinations. Never fall back to an unvalidated IPv6 address.
export function publicIpv4(ip: string): boolean {
  if (isIP(ip) !== 4) return false;
  const [a,b,c,d] = ip.split(".").map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113) ||
    (a === 168 && b === 63 && c === 129 && d === 16));
}

type ResponsePage = { status: number; html: string; location?: string };

async function requestHtml(url: URL, ip: string, deadline: number): Promise<ResponsePage> {
  return new Promise((resolve,reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) { reject(new Error("Tempo limite ao consultar a página.")); return; }
    let timer: ReturnType<typeof setTimeout>;
    // Connect to the previously validated address, but verify TLS for the original domain.
    const req = request({
      hostname: ip, port: 443, servername: url.hostname,
      checkServerIdentity: (_hostname, certificate) => checkServerIdentity(url.hostname, certificate),
      method: "GET", path: url.pathname + url.search, agent: false, rejectUnauthorized: true,
      headers: { Host: url.hostname, Accept: "text/html,application/xhtml+xml", "Accept-Encoding": "identity",
        "User-Agent": "RRBFY-Page-Diagnostic/1.0" },
    }, res => {
      const status = res.statusCode ?? 0;
      if ([301,302,303,307,308].includes(status)) {
        const location = res.headers.location;
        res.destroy(); clearTimeout(timer); resolve({status,html:"",location}); return;
      }
      if (status < 200 || status >= 300 ||
          !/^\s*(?:text\/html|application\/xhtml\+xml)(?:\s*;|\s*$)/i.test(res.headers["content-type"] ?? "") ||
          (res.headers["content-encoding"] && res.headers["content-encoding"] !== "identity")) {
        res.destroy(); clearTimeout(timer); reject(new Error("A página não retornou HTML público acessível (HTTP " + status + ").")); return;
      }
      if (Number(res.headers["content-length"] ?? 0) > MAX_BYTES) {
        res.destroy(); clearTimeout(timer); reject(new Error("Página muito grande para este diagnóstico.")); return;
      }
      const chunks: Buffer[] = []; let bytes = 0;
      res.on("data",(chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > MAX_BYTES) { req.destroy(new Error("Página muito grande para este diagnóstico.")); return; }
        chunks.push(chunk);
      });
      res.on("error",e => {clearTimeout(timer); reject(e);});
      res.on("end",() => {clearTimeout(timer); resolve({status,html:Buffer.concat(chunks).toString("utf8")});});
      res.on("aborted",() => {clearTimeout(timer); reject(new Error("A página interrompeu a resposta."));});
    });
    timer = setTimeout(() => req.destroy(new Error("Tempo limite ao consultar a página.")), remaining);
    req.on("error",e => { clearTimeout(timer); reject(e); });
    req.end();
  });
}

export async function fetchPublicPage(raw: string) {
  let url = publicPageUrl(raw);
  const deadline = Date.now() + BUDGET_MS;
  const redirects: string[] = [];
  const resolver = new Resolver({timeout: 1500, tries: 1});
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    if (Date.now() >= deadline) throw new Error("Tempo limite ao consultar a página.");
    const addresses = await resolver.resolve4(url.hostname);
    if (!addresses.length || addresses.some(ip => !publicIpv4(ip))) throw new Error("Destino não público ou não permitido.");
    const response = await requestHtml(url, addresses[0], deadline);
    if (response.location) {
      if (i === MAX_REDIRECTS) throw new Error("A página excedeu o limite de redirecionamentos.");
      url = publicPageUrl(new URL(response.location,url).href);
      redirects.push(url.origin + url.pathname);
      continue;
    }
    if (!response.html) throw new Error("A página retornou conteúdo vazio.");
    return {html:response.html, finalUrl:url.href, redirects};
  }
  throw new Error("Redirecionamento não permitido.");
}
