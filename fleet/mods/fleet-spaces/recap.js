export const RECAP_LABEL = "fleet.recap";

export const recapOf = (labels, on = true) => {
  const text = on ? String(labels?.[RECAP_LABEL] ?? "").trim() : "";
  return text || null;
};

export const terminalOf = (row) => row?.asleep?.terminal ?? row?.address ?? null;
