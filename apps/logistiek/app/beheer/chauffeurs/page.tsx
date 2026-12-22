import { InfoTip } from '@vtk/ui/info-tip';
import { AdminHead, Section, Stack } from '@/components/kit';
import { requireManage } from '@/lib/session';
import { driverPool, driversPerGroup } from '@/lib/uitleen-server';
import { DriverList } from './driver-list';
import { DriverPicker } from './driver-picker';
import { GroupDriverList } from './group-drivers';
import { PhoneImport } from './phone-import';

export const metadata = { title: 'Chauffeurs' };

export default async function BeheerChauffeursPage() {
  await requireManage();
  const [drivers, groups] = await Promise.all([driverPool(), driversPerGroup()]);
  const withVan = drivers.filter((driver) => driver.canDriveVan).length;

  return (
    <Stack>
      <AdminHead
        title="Chauffeurs"
        note={`${drivers.length} in de lijst, ${withVan} ${withVan === 1 ? 'rijdt' : 'rijden'} met de kar.`}
        info={
          <InfoTip label="Wie staat er in de chauffeurslijst?">
            <p>
              Wie hier staat, kan je bij een rit als chauffeur kiezen. De lijst is de post Logistiek van dit
              werkingsjaar plus wie je zelf toevoegt.
            </p>
            <p>
              Iemand toevoegen geeft géén beheerrechten: die persoon ziet enkel zijn eigen ritten onder &quot;Mijn
              ritten&quot;. De voertuigen zelf beheer je bij Instellingen.
            </p>
          </InfoTip>
        }
      />

      {/* Toevoegen bovenaan en open: de vraag "waar voeg ik een chauffeur toe"
          kwam uit de feedback, en het stond onderaan achter een uitklapper. */}
      <Section
        title="Chauffeur toevoegen"
        note={'Zoek een lid van vtk.be; zo weet de app wie er straks "Mijn ritten" te zien krijgt.'}
      >
        <DriverPicker />
      </Section>

      <DriverList drivers={drivers} />

      {/* De doorsnede per post (F4.10), onder de lijst zelf: ze leest die lijst,
          ze vervangt hem niet. */}
      <GroupDriverList groups={groups} />

      {/* De gedeelde gsm-lijst (F4.3): die vult enkel de telefoonnummers van de
          lijst hierboven, een keer per jaar. */}
      <Section
        title="Nummers uit de gsm-lijst"
        note="Kies de gedeelde contacten van het praesidium (.vcf); je kijkt per chauffeur na wat er verandert."
        info={
          <InfoTip label="Hoe het inlezen werkt">
            <p>
              Exporteer de gedeelde contacten van het praesidium als .vcf en kies het bestand hieronder. Je krijgt een
              nakijklijst: per chauffeur wat er nu staat en wat de lijst voorstelt.
            </p>
            <p>Het bestand blijft in je browser, enkel wat je aanvinkt wordt opgeslagen.</p>
          </InfoTip>
        }
      >
        <PhoneImport drivers={drivers} />
      </Section>
    </Stack>
  );
}
