/**
 * Getypte tekst die Postgres en JSON aankunnen: zonder stuurtekens (een NUL weigert de databank)
 * en zonder halve emoji, die overblijft wanneer een toestel midden in een teken afkapt.
 * Regeleinden en tabs blijven.
 */
export function storableText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "");
}
