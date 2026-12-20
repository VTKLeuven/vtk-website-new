-- De taal van de app per toestel, zodat een pushbericht in die taal vertrekt. Een kolom die
-- leeg mag zijn: een toestel dat er al stond, krijgt ze bij zijn volgende start (de app
-- registreert zich telkens opnieuw), en tot dan geldt de taal van de site.

-- AlterTable
ALTER TABLE "AppPushDevice" ADD COLUMN "locale" "Locale";
