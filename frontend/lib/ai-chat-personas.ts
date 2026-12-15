import type { AiPersonaOut } from "@/lib/api";

export const PERSONA_FALLBACK: AiPersonaOut = {
  id: "finatik",
  display_name: "Финатик",
  short_bio: "Финансовый помощник",
  avatar_key: "finatik",
};

export function personaById(
  personas: AiPersonaOut[],
  personaId: string | null | undefined
): AiPersonaOut {
  if (!personaId) return personas[0] ?? PERSONA_FALLBACK;
  return personas.find((p) => p.id === personaId) ?? personas[0] ?? PERSONA_FALLBACK;
}
