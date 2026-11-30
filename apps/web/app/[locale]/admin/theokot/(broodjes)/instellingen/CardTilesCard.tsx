import { Card } from "@vtk/ui";
import { SaveForm } from "@/components/ui/SaveForm";
import { getCardTiles } from "@/lib/theokotCardPayment-server";
import { CARD_TILE_AMOUNTS_MAX, CARD_TILE_ITEMS_MAX } from "@/lib/theokotCardTiles";
import { saveCardTilesAction } from "@/app/actions/theokot-card";
import { CardTilesEditor } from "./CardTilesEditor";

/**
 * De tegels van de SumUp-kassa aan de balie: welke bedragen er klaarstaan, en
 * welke knoppen er voor "waarvoor" staan. Zie `lib/theokotCardTiles.ts`.
 */
export async function CardTilesCard({ nl }: { nl: boolean }) {
  const tiles = await getCardTiles();
  return (
    <Card className="p-5" id="sumup-tegels">
      <h2 className="mb-1 text-lg font-semibold">{nl ? "Tegels van de SumUp-kassa" : "SumUp register tiles"}</h2>
      <p className="mb-4 max-w-prose text-sm text-vtk-muted">
        {nl
          ? "Wat er naast de balie klaarstaat om iets bij een bestelling te tellen, of als los bedrag op de SumUp te zetten."
          : "What the register next to the counter offers to add to an order, or to put on the SumUp as a separate amount."}
      </p>
      <SaveForm
        action={saveCardTilesAction}
        submitLabel={nl ? "Tegels opslaan" : "Save tiles"}
        savingLabel={nl ? "Bezig met opslaan..." : "Saving..."}
        savedMessage={nl ? "Tegels opgeslagen. De balie toont ze bij de volgende student." : "Tiles saved. The counter shows them with the next student."}
        fallbackErrorMessage={nl ? "Opslaan van de tegels mislukt." : "Saving the tiles failed."}
        errorMessages={{
          INVALID_TILE_AMOUNT: nl
            ? "Een bedrag klopt niet. Tik het zoals 1,50, tot 100,00."
            : "An amount is not valid. Type it like 1.50, up to 100.00.",
          TOO_MANY_TILES: nl
            ? `Hoogstens ${CARD_TILE_AMOUNTS_MAX} bedragen: meer past er niet in de kassa.`
            : `At most ${CARD_TILE_AMOUNTS_MAX} amounts: no more fit in the register.`,
          INVALID_ITEM_PRICE: nl
            ? "Een prijs klopt niet. Tik ze zoals 1,50, of laat ze leeg."
            : "A price is not valid. Type it like 1.50, or leave it empty.",
          ITEM_LABEL_REQUIRED: nl ? "Een knop met een prijs heeft ook een naam nodig." : "A button with a price also needs a name.",
          DUPLICATE_ITEM: nl ? "Twee knoppen hebben dezelfde naam." : "Two buttons have the same name.",
          TOO_MANY_ITEMS: nl
            ? `Hoogstens ${CARD_TILE_ITEMS_MAX} knoppen voor waarvoor.`
            : `At most ${CARD_TILE_ITEMS_MAX} buttons for what.`,
        }}
      >
        <CardTilesEditor nl={nl} tiles={tiles} />
      </SaveForm>
    </Card>
  );
}
