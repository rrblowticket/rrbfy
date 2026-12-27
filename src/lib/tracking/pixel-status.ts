export type PixelConnectionStatus =
  | "registered"
  | "pending"
  | "invalid_token"
  | "incomplete"
  | "script_installed"
  | "validated"
  | "inactive";

export const CONNECTION_STATUS_LABELS: Record<PixelConnectionStatus, string> = {
  registered: "Cadastrado",
  pending: "Conexão pendente",
  invalid_token: "Token inválido",
  incomplete: "Configuração incompleta",
  script_installed: "Script instalado",
  validated: "Rastreamento validado",
  inactive: "Inativo",
};
