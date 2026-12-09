const parameterLabels: Record<string, string> = {
  maxMinutes: "teto em minutos",
  ordinaryMinutes: "duração normal em minutos",
  weekStartWeekday: "início da semana",
  minimumMinutes: "mínimo em minutos",
  appliesFromMinutes: "vale a partir de (minutos)",
  appliesWhen: "limite",
  measuredOn: "conta",
  shortMinimumMinutes: "intervalo curto em minutos",
  shortAppliesAboveMinutes: "intervalo curto acima de (minutos)",
  maximumMinutes: "intervalo máximo em minutos",
  minimumHours: "mínimo em horas",
  minimumDays: "descansos de 24 horas",
  preferSunday: "prefere domingo",
  policy: "política",
  startMinute: "início da janela",
  endMinute: "fim da janela",
  flagAboveMinutes: "marcar acima de (minutos)",
  countsReducedHour: "hora noturna reduzida",
  maxDays: "máximo de dias",
};

const policyLabels: Record<string, string> = {
  allowed: "permitido",
  conditional: "condicional",
  forbidden: "vedado",
  at_least: "a partir de",
  above: "acima de",
  presence: "presença",
  work: "trabalho",
};

const weekdayLabels = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

export function describeParameters(parameters: unknown) {
  if (!parameters || typeof parameters !== "object" || Array.isArray(parameters)) return "Sem parâmetros.";
  return Object.entries(parameters as Record<string, unknown>)
    .map(([key, value]) => {
      const label = parameterLabels[key] ?? key;
      if ((key === "policy" || key === "appliesWhen" || key === "measuredOn") && typeof value === "string") {
        return `${label}: ${policyLabels[value] ?? value}`;
      }
      if (typeof value === "boolean") return `${label}: ${value ? "sim" : "não"}`;
      if (key === "weekStartWeekday" && typeof value === "number") return `${label}: ${weekdayLabels[value] ?? value}`;
      if (
        (key === "maxMinutes" || key === "minimumMinutes" || key === "ordinaryMinutes" || key === "shortMinimumMinutes" || key === "maximumMinutes") &&
        typeof value === "number" &&
        value > 0 &&
        value % 60 === 0
      ) {
        return `${label.replace("em minutos", "em horas")}: ${value / 60}`;
      }
      if ((key === "startMinute" || key === "endMinute") && typeof value === "number") {
        const hour = Math.floor(value / 60);
        const minute = value % 60;
        return `${label}: ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
      }
      return `${label}: ${String(value)}`;
    })
    .join(" · ");
}
