/**
 * Kan dit toestel een Apple Wallet-pas toevoegen? Een iPhone, iPad of iPod, en
 * een Mac: daar opent een `.pkpass` in Wallet en komt de pas via iCloud op de
 * iPhone. Een iPad die de desktopsite vraagt, stelt zich voor als Mac en valt
 * hier dus ook onder.
 *
 * Op Android, Windows of Linux levert het badge enkel een bestand op waar niets
 * mee te doen valt, en zo'n knop kost meer vertrouwen dan ze waard is. Apple
 * vraagt dan instructies om de pagina op een iPhone te openen; we laten het
 * badge daar liever weg.
 */
export function canAddToAppleWallet(userAgent: string | null | undefined): boolean {
  if (!userAgent || /android/i.test(userAgent)) return false;
  return /iphone|ipad|ipod|macintosh/i.test(userAgent);
}
