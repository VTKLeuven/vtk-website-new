-- Een ontvangst in het kasboek van Beheer (Dopl WEBSITE-91): cash dat
-- binnenkwam buiten een kassa om, bv. statiegeld voor leeggoed, altijd met een
-- bewijs. Enkel een nieuwe waarde in de enum: bestaande regels behouden hun
-- soort, en geen enkele wordt een ontvangst.
ALTER TYPE "CashBookKind" ADD VALUE 'RECEIPT';
