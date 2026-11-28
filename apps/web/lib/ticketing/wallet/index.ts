import "server-only";

import {
  generateAppleWalletPass as generateDirectApplePass,
  isAppleWalletAvailable as isDirectAppleConfigured,
} from "./apple";
import {
  generateGoogleWalletSaveUrl as generateDirectGoogleSaveUrl,
  isGoogleWalletAvailable as isDirectGoogleConfigured,
} from "./google";
import { generateViaWalletWallet, isWalletWalletConfigured } from "./walletwallet";
import { findVenue } from "../venueMatch";
import { getTicketVenues } from "../venues";
import type { WalletTicketInput } from "./types";

export type { WalletTicketInput } from "./types";

export function isAppleWalletAvailable(): boolean {
  return isDirectAppleConfigured() || isWalletWalletConfigured();
}

export function isGoogleWalletAvailable(): boolean {
  return isDirectGoogleConfigured() || isWalletWalletConfigured();
}

/**
 * Een event zonder eigen coördinaten krijgt die van de vaste locatie met
 * dezelfde naam (/admin/tickets/locaties). Zo komt de pas van een cantus in
 * De Waaiberg op het vergrendelscherm zonder dat iemand bij dat event een adres
 * invulde. Hier en niet in de aanroepers: de knop, de mail en de app lopen
 * allemaal langs deze twee functies.
 */
async function withVenueCoordinates(input: WalletTicketInput): Promise<WalletTicketInput> {
  if (typeof input.event.latitude === "number" && typeof input.event.longitude === "number") return input;
  const venue = findVenue(input.event.location, await getTicketVenues());
  if (!venue) return input;
  return { ...input, event: { ...input.event, latitude: venue.latitude, longitude: venue.longitude } };
}

/** VTK's own Apple Developer certificate wins when both are configured: it's
 * the path VTK fully owns, with walletwallet.dev as the fallback for when
 * that $99/year account isn't (yet) worth it. */
export async function getAppleWalletPass(rawInput: WalletTicketInput): Promise<Buffer> {
  const input = await withVenueCoordinates(rawInput);
  if (isDirectAppleConfigured()) return generateDirectApplePass(input);
  return (await generateViaWalletWallet(input)).applePassBuffer;
}

export async function getGoogleWalletSaveUrl(rawInput: WalletTicketInput): Promise<string> {
  const input = await withVenueCoordinates(rawInput);
  if (isDirectGoogleConfigured()) return generateDirectGoogleSaveUrl(input);
  return (await generateViaWalletWallet(input)).googleSaveUrl;
}
