import type { AiPersonaOut } from "@/lib/api";

export const PERSONA_FALLBACK: AiPersonaOut = {
  id: "finatik",
  display_name: "Финатик",
  short_bio: "Финансовый помощник",
  avatar_key: "finatik",
};

export const ROBOT_PERSONA: AiPersonaOut = {
  id: "robot",
  display_name: "Робот",
  short_bio: "Служебные сообщения без нейросети",
  avatar_key: "robot",
};

export function personaById(
  personas: AiPersonaOut[],
  personaId: string | null | undefined
): AiPersonaOut {
  if (personaId === ROBOT_PERSONA.id) {
    return personas.find((p) => p.id === ROBOT_PERSONA.id) ?? ROBOT_PERSONA;
  }
  if (!personaId) return personas[0] ?? PERSONA_FALLBACK;
  return personas.find((p) => p.id === personaId) ?? personas[0] ?? PERSONA_FALLBACK;
}
