'use client';

import { useState } from 'react';
import Link from '@vtk/ui/link';
import type { UitleenVehicle } from '@prisma/client';
import {
  formatEuro,
  NOTIFY_KINDS,
  PRICING_MODE_LABELS,
  STATS_MAX_TRIP_HOURS_RANGE,
  TRIP_HANDOVER_MODES,
  type LogistiekNotifyEmails,
  type NotifyKind,
  type TripHandoverMode,
  type TripHandoverNotify,
} from '@/lib/uitleen';
import { saveLogistiekSettingsAction, saveVehicleAction, setVehicleActiveAction } from '@/app/actions/beheer';
import {
  VEHICLE_PATTERNS,
  VEHICLE_PATTERN_LABELS,
  vehiclePatternClass,
} from '@/lib/driver-colors';
import { VEHICLE_ICONS, VEHICLE_ICON_LABELS, vehicleIconName } from '@/lib/vehicle-icon';
import { LogisticsIcon } from '@/components/logistics-icon';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { SaveForm } from '@/components/ui/save-form';
import { Disclosure } from '@/components/disclosure';
import {
  AddButton,
  CheckRow,
  Choice,
  Field,
  fieldClass,
  FieldGrid,
  FoldGroup,
  FoldRow,
  Group,
  GroupTitle,
  IconButton,
  Meta,
  Panel,
  Row,
  Section,
  Tile,
} from '@/components/kit';
import type { IconName } from '@/components/logistics-icon';
import { FormPart } from '@/app/beheer/stock-list';
import { InfoTip } from '@vtk/ui/info-tip';

const VEHICLE_ERRORS = {
  NAME_REQUIRED: 'Geef het voertuig een naam.',
  AMOUNT_INVALID: 'Het tarief moet een bedrag zijn, bv. 0,35.',
};

const PRICING_MODES: Array<{ value: string; label: string }> = [
  { value: 'FREE', label: 'Gratis' },
  { value: 'PER_HOUR', label: 'Per uur' },
  { value: 'PER_KM', label: 'Per kilometer' },
  { value: 'FLAT', label: 'Vast bedrag' },
];

/** Het voorbeeld naast een keuzelijst: het patroon of het icoon. */
const previewClass =
  'grid h-11 w-16 shrink-0 place-items-center rounded-control border border-vtk-navy/15 bg-vtk-paper text-vtk-ink';

function euroInput(cents: number): string {
  return cents === 0 ? '' : (cents / 100).toFixed(2).replace('.', ',');
}

/**
 * De arcering van dit voertuig in de transportplanning (K1), met het patroon
 * ernaast getekend.
 *
 * Een keuzelijst zonder voorbeeld zou "Ruitjes" tegenover "Stippen" zetten
 * zonder dat je ziet welke van de twee straks naast de kar staat, en dat is
 * precies waarvoor je hier bent.
 */
function VehiclePatternField({ pattern }: { pattern: string }) {
  const [chosen, setChosen] = useState(pattern);
  return (
    <Field
      label="Arcering in de transportplanning"
      hint="De kleur van een rit is de chauffeur, dit patroon het voertuig. Geef elk voertuig een ander."
    >
      <span className="flex items-center gap-2.5">
        <select
          name="pattern"
          value={chosen}
          onChange={(event) => setChosen(event.target.value)}
          className={`${fieldClass} flex-1`}
        >
          {VEHICLE_PATTERNS.map((value) => (
            <option key={value} value={value}>
              {VEHICLE_PATTERN_LABELS[value]}
            </option>
          ))}
        </select>
        <span aria-hidden className={`${previewClass} ${vehiclePatternClass(chosen)}`} />
      </span>
    </Field>
  );
}

/**
 * Het icoon van dit voertuig in de transportplanning (F4.21), getekend naast de
 * keuzelijst.
 *
 * Met "Automatisch" erin en niet enkel de drie iconen: wat er nu staat, is
 * afgeleid uit de naam, en dat klopt voor de kar, de auto en de bakfiets. Die
 * afleiding vervangen door een keuze die iemand ooit gemaakt heeft, betekent dat
 * een hernoemd voertuig zijn oude icoon blijft dragen. Kiezen doe je pas wanneer
 * de afleiding ernaast zit, bijvoorbeeld bij een gehuurd busje dat "Dockx" heet.
 */
function VehicleIconField({ icon, code }: { icon: string; code: string }) {
  const [chosen, setChosen] = useState(icon);
  return (
    <Field
      label="Icoon in de transportplanning"
      hint="Automatisch leidt het af uit de naam; kies zelf zodra dat ernaast zit, bv. bij een gehuurd busje."
    >
      <span className="flex items-center gap-2.5">
        <select
          name="icon"
          value={chosen}
          onChange={(event) => setChosen(event.target.value)}
          className={`${fieldClass} flex-1`}
        >
          {/* Kort, en niet "Automatisch, uit de naam": de breedte van een
              `select` is die van zijn langste optie, en die telt door tot in de
              breedte van de hele pagina. Met die zin erin liep het beheerscherm
              op een telefoon van 390px over de rand. Wat automatisch doet, staat
              eronder, waar tekst gewoon afbreekt. */}
          <option value="">Automatisch</option>
          {VEHICLE_ICONS.map((value) => (
            <option key={value} value={value}>
              {VEHICLE_ICON_LABELS[value]}
            </option>
          ))}
        </select>
        {/* Het echte icoon en geen naam ernaast: "Bestelwagen" tegenover "Auto"
            zegt niet welk van de twee tekeningetjes straks in het blok staat. */}
        <span aria-hidden className={previewClass}>
          <LogisticsIcon name={vehicleIconName({ code, icon: chosen })} className="h-6 w-6" />
        </span>
      </span>
    </Field>
  );
}

function VehicleFields({ vehicle }: { vehicle?: UitleenVehicle }) {
  // De naam wordt hier gestuurd om één reden: bij een voertuig dat nog niet
  // bestaat is er geen code, en dan is de naam waar "Automatisch" straks uit
  // afgeleid wordt. Zonder dit toont de voorvertoning een bestelwagen terwijl je
  // "Auto" aan het typen bent.
  const [nameNl, setNameNl] = useState(vehicle?.nameNl ?? '');
  return (
    <div className="grid gap-5">
      {vehicle ? <input type="hidden" name="id" value={vehicle.id} /> : null}
      <FieldGrid>
        <Field label="Naam (NL)">
          <input
            type="text"
            name="nameNl"
            value={nameNl}
            onChange={(event) => setNameNl(event.target.value)}
            className={fieldClass}
          />
        </Field>
        <Field label="Naam (EN)">
          <input type="text" name="nameEn" defaultValue={vehicle?.nameEn ?? ''} className={fieldClass} />
        </Field>
        <Field label="Tariefmodus">
          <select name="pricingMode" defaultValue={vehicle?.pricingMode ?? 'FREE'} className={fieldClass}>
            {PRICING_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tarief (€)">
          <input
            type="text"
            name="rate"
            inputMode="decimal"
            placeholder="0,00"
            defaultValue={vehicle ? euroInput(vehicle.rateCents) : ''}
            className={fieldClass}
          />
        </Field>
        <Field label="Omschrijving" optional="optioneel" span="full">
          <input type="text" name="description" defaultValue={vehicle?.description ?? ''} className={fieldClass} />
        </Field>
        <VehicleIconField icon={vehicle?.icon ?? ''} code={vehicle?.code ?? nameNl} />
        <VehiclePatternField pattern={vehicle?.pattern ?? 'none'} />
      </FieldGrid>
      <div className="grid max-w-2xl gap-3">
        <CheckRow
          name="needsDriver"
          defaultChecked={vehicle?.needsDriver ?? true}
          label="Logistiek rijdt dit voertuig"
          note="Uit voor wat de aanvrager zelf meeneemt, zoals de bakfiets: dan vraagt de app er geen chauffeur voor en blijft de rit niet als onafgewerkt staan."
        />
        <CheckRow
          name="requestableByMembers"
          defaultChecked={vehicle?.requestableByMembers ?? true}
          label="Leden mogen dit voertuig zelf aanvragen"
          note="Uit voor een gehuurd busje of een voertuig dat enkel Logistiek inplant. Het blijft in de transportplanning staan; enkel het aanvraagformulier toont het niet meer."
        />
        <CheckRow
          name="needsVanDriver"
          defaultChecked={vehicle?.needsVanDriver ?? false}
          label="Vraagt een chauffeur die de kar mag rijden"
          note={
            <>
              Voor de bestelwagen. De chauffeurs die met de kar rijden staan dan bovenaan in de keuzelijst, de rest
              onder &quot;Niet met de kar&quot;. Wie dat is, zet je bij Chauffeurs.
            </>
          }
        />
      </div>
    </div>
  );
}

/** "€ 0,35 per kilometer", in de rij van een dichtgeklapt voertuig. */
function tariffLabel(vehicle: UitleenVehicle): string {
  return vehicle.pricingMode === 'FREE'
    ? 'Gratis'
    : `${formatEuro(vehicle.rateCents)} ${PRICING_MODE_LABELS[vehicle.pricingMode].toLowerCase()}`;
}

export function VehicleSettings({ vehicles }: { vehicles: UitleenVehicle[] }) {
  const [adding, setAdding] = useState(false);
  const active = vehicles.filter((v) => v.active);
  const inactive = vehicles.filter((v) => !v.active);

  return (
    <Group labelledBy="voertuigen">
      <GroupTitle
        id="voertuigen"
        title="Voertuigen en tarieven"
        action={
          <AddButton aria-expanded={adding} onClick={() => setAdding((open) => !open)}>
            Voertuig toevoegen
          </AddButton>
        }
      />

      {adding ? (
        <Section
          as="h3"
          title="Nieuw voertuig"
          action={<IconButton icon="close" size="small" label="Formulier sluiten" onClick={() => setAdding(false)} />}
        >
          <SaveForm
            action={saveVehicleAction}
            submitLabel="Voertuig toevoegen"
            savingLabel="Toevoegen..."
            savedMessage="Voertuig toegevoegd."
            errorMessages={VEHICLE_ERRORS}
            className="grid gap-5"
          >
            <VehicleFields />
          </SaveForm>
        </Section>
      ) : null}

      {/* Elk voertuig dichtgeklapt, met zijn tarief in de kop (M4): open waren het
          drie formulieren van elk een scherm hoog op een telefoon. */}
      {active.length > 0 ? (
        <Panel label="Voertuigen">
          {active.map((vehicle) => (
            <FoldRow
              key={vehicle.id}
              lead={<Tile icon={vehicleIconName(vehicle)} />}
              title={vehicle.nameNl}
              meta={
                <>
                  <Meta>{tariffLabel(vehicle)}</Meta>
                  <Meta icon="driver">
                    {vehicle.needsDriver ? 'Chauffeur van Logistiek' : 'De aanvrager rijdt zelf'}
                  </Meta>
                </>
              }
            >
              <SaveForm
                action={saveVehicleAction}
                submitLabel="Opslaan"
                savingLabel="Opslaan..."
                savedMessage="Voertuig opgeslagen."
                errorMessages={VEHICLE_ERRORS}
                className="grid gap-5"
              >
                <VehicleFields vehicle={vehicle} />
              </SaveForm>
              <div className="mt-4 border-t border-vtk-navy/10 pt-4">
                <ConfirmActionButton
                  label="Deactiveren"
                  successMessage="Voertuig gedeactiveerd."
                  action={setVehicleActiveAction.bind(null, vehicle.id, false)}
                  destructive
                  dialogTitle="Voertuig deactiveren?"
                  dialogDescription="Leden kunnen dit voertuig niet meer kiezen. Bestaande ritten blijven bewaard."
                />
              </div>
            </FoldRow>
          ))}
        </Panel>
      ) : null}
      <p className="text-[13px] text-vtk-muted">
        Bij een tarief per kilometer vult het team de kilometers in bij het afronden van de rit.
      </p>

      {inactive.length > 0 ? (
        <FoldGroup title="Gedeactiveerd" count={inactive.length}>
          <Panel label="Gedeactiveerde voertuigen">
            {inactive.map((vehicle) => (
              <Row
                key={vehicle.id}
                dim
                lead={<Tile icon={vehicleIconName(vehicle)} tone="quiet" />}
                title={vehicle.nameNl}
                actions={
                  <ConfirmActionButton
                    label="Heractiveren"
                    successMessage="Voertuig terug beschikbaar."
                    action={setVehicleActiveAction.bind(null, vehicle.id, true)}
                    confirm={false}
                  />
                }
              />
            ))}
          </Panel>
        </FoldGroup>
      ) : null}
    </Group>
  );
}

const GENERAL_ERRORS = {
  LAST_MINUTE_INVALID: 'De last-minute-termijn moet een aantal dagen tussen 1 en 90 zijn.',
  NOTIFY_EMAIL_INVALID:
    'Een van de meldingsadressen ziet er niet uit als een adres. Splits meerdere adressen met een komma.',
  HANDOVER_EMAIL_INVALID:
    'Vul het vaste adres in waar de melding over een doorgegeven rit naartoe moet, of kies een andere ontvanger.',
  STATS_MAX_INVALID: `De grens voor de statistieken moet een aantal uren tussen ${STATS_MAX_TRIP_HOURS_RANGE.min} en ${STATS_MAX_TRIP_HOURS_RANGE.max} zijn.`,
};

/** Wat elke keuze doet wanneer Logistiek een rit aan een post doorgeeft (F4.8b). */
const HANDOVER_LABELS: Record<TripHandoverMode, { icon: IconName; title: string; hint: string }> = {
  NIEMAND: {
    icon: 'hide',
    title: 'Niemand',
    hint: 'De rit verschijnt bij die post onder "Ritten van mijn post". Er vertrekt geen mail.',
  },
  LEADS: {
    icon: 'person',
    title: 'De verantwoordelijken van die post',
    hint: 'Elke verantwoordelijke (LEAD) van dit werkingsjaar krijgt een mail met de rit en een link om een chauffeur te kiezen.',
  },
  POSTADRES: {
    icon: 'mail',
    title: 'Het postadres',
    hint: 'De mailinglijst van die post zelf (bv. sport@vtk.be). Een post zonder eigen lijst krijgt geen mail; dat zegt de melding na het doorgeven.',
  },
  ADRES: {
    icon: 'pin',
    title: 'Een vast adres',
    hint: 'Altijd hetzelfde adres, ongeacht de post. Handig wanneer één iemand de ritten opvolgt.',
  },
};

/**
 * De ontvanger van de melding bij het doorgeven van een rit.
 *
 * Een radiogroep en geen keuzelijst: het zijn vier keuzes die elk iets anders
 * doen met de mailbox van iemand anders, en die lees je liever naast elkaar dan
 * één voor één. Het adresveld hangt onder zijn eigen keuze en blijft bewaard
 * wanneer je tijdelijk iets anders aanduidt.
 */
function TripHandoverField({ value }: { value: TripHandoverNotify }) {
  const [mode, setMode] = useState<TripHandoverMode>(value.mode);
  return (
    <FormPart
      title="Melding bij het doorgeven van een rit aan een post"
      info={
        <InfoTip label="Wanneer deze melding vertrekt">
          <p>
            Geef je een autorit door, dan duidt die post zelf de chauffeur aan. Wie daarover een mail krijgt, kies je
            hier.
          </p>
          <p>
            Standaard niemand: de rit staat bij hen op &quot;Mijn ritten&quot;, en dat scherm is de melding.
          </p>
        </InfoTip>
      }
    >
      <fieldset>
        <legend className="sr-only">Wie krijgt een mail over een doorgegeven rit?</legend>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {TRIP_HANDOVER_MODES.map((option) => (
            <Choice
              key={option}
              icon={HANDOVER_LABELS[option].icon}
              name="tripHandoverMode"
              value={option}
              checked={mode === option}
              onChange={() => setMode(option)}
              title={HANDOVER_LABELS[option].title}
              note={HANDOVER_LABELS[option].hint}
            />
          ))}
        </div>
      </fieldset>
      <div className="sm:max-w-[22rem]">
        <Field label="Vast adres">
          <input
            type="email"
            name="tripHandoverEmail"
            defaultValue={value.email}
            placeholder="logistiek@vtk.be"
            disabled={mode !== 'ADRES'}
            className={`${fieldClass} disabled:opacity-50`}
          />
        </Field>
      </div>
    </FormPart>
  );
}

/** Wat er per soort in de melding staat, zodat je weet wie je waarvoor aanschrijft. */
const NOTIFY_LABELS: Record<NotifyKind, { title: string; hint: string }> = {
  materiaal: {
    title: 'Materiaal',
    hint: 'Krijgt een mail met de nieuwe materiaalaanvragen.',
  },
  flesserke: {
    title: 'Flesserke',
    hint: 'Krijgt een mail met de nieuwe flesserke-aanvragen.',
  },
  transport: {
    title: 'Transport',
    hint: 'Krijgt een mail met de nieuwe ritaanvragen.',
  },
};

export function GeneralSettings({
  showRentPrices,
  lastMinuteDays,
  externalRequestsOpen,
  notifyEmails,
  tripHandover,
  statsMaxTripHours,
}: {
  showRentPrices: boolean;
  lastMinuteDays: number;
  externalRequestsOpen: boolean;
  notifyEmails: LogistiekNotifyEmails;
  tripHandover: TripHandoverNotify;
  statsMaxTripHours: number;
}) {
  // Wat er nu ingesteld staat, in de kop van het dichtgeklapte blok (M4). Een
  // soort zonder meldingsadres staat erbij: dat is de instelling die stil iets
  // laat liggen.
  const silent = NOTIFY_KINDS.filter((kind) => notifyEmails[kind].length === 0).map((kind) =>
    NOTIFY_LABELS[kind].title.toLowerCase()
  );
  const summary = [
    showRentPrices ? 'Huurprijzen zichtbaar' : 'Enkel waarborg zichtbaar',
    `last minute ${lastMinuteDays} ${lastMinuteDays === 1 ? 'dag' : 'dagen'}`,
    externalRequestsOpen ? 'externen kunnen aanvragen' : 'externen kunnen niet aanvragen',
    `statistieken tot ${statsMaxTripHours} u per rit`,
    silent.length > 0 ? `geen melding voor ${new Intl.ListFormat('nl-BE').format(silent)}` : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Disclosure title="Algemeen" summary={summary}>
      <SaveForm
        action={saveLogistiekSettingsAction}
        submitLabel="Opslaan"
        savingLabel="Opslaan..."
        savedMessage="Instellingen opgeslagen."
        errorMessages={GENERAL_ERRORS}
        className="grid gap-6"
      >
        <div className="grid gap-5">
          <div className="grid max-w-2xl gap-3">
            <CheckRow
              name="showRentPrices"
              defaultChecked={showRentPrices}
              label="Huurprijzen tonen aan leden (naast de waarborg)"
              note="Standaard uit: de uitleendienst rekent doorgaans enkel waarborg aan."
            />
            <CheckRow
              name="externalRequestsOpen"
              defaultChecked={externalRequestsOpen}
              label="Externen mogen aanvragen indienen"
              note="Uit: wie dit werkingsjaar bij geen post of werkgroep hoort, kan alles bekijken maar niets indienen, en ziet het mailadres van Logistiek in de plaats van het formulier."
            />
          </div>
          <FieldGrid>
            <Field
              label="Last minute vanaf (dagen voor de afhaaldag)"
              hint="Zulke aanvragen krijgen de badge &quot;last minute&quot;. Het lid ziet dat al bij het invullen: korter dan dit mag je weigeren."
            >
              <input
                type="number"
                name="lastMinuteDays"
                min={1}
                max={90}
                defaultValue={lastMinuteDays}
                className={fieldClass}
              />
            </Field>
            <Field
              label="Statistieken: ritten langer dan (uren) tellen niet mee"
              hint="Een langer venster is een voertuig dat een dag of een weekend weg was. Zulke ritten staan nog in de lijst van de statistieken, niet in de cijfers. Precies op de grens telt mee."
            >
              <input
                type="number"
                name="statsMaxTripHours"
                min={STATS_MAX_TRIP_HOURS_RANGE.min}
                max={STATS_MAX_TRIP_HOURS_RANGE.max}
                defaultValue={statsMaxTripHours}
                className={fieldClass}
              />
            </Field>
          </FieldGrid>
        </div>

        {/* M1: wie er gewaarschuwd wordt bij een nieuwe aanvraag. Per soort, want
            materiaal, flesserke en transport hebben elk een andere
            verantwoordelijke; één gedeelde mailbox betekent dat iedereen alles
            leest tot niemand nog iets leest. */}
        <FormPart
          title="Melding bij nieuwe aanvragen"
          info={
            // R4: zeggen dát er gewacht wordt. Wie dit niet weet, denkt bij het
            // testen dat de melding stuk is omdat er na het indienen niets komt.
            <InfoTip label="Hoe deze meldingen vertrekken">
              <p>
                De meldingen worden <strong>gebundeld</strong>: hoogstens één mail per uur per soort, met alles wat er
                sinds de vorige binnenkwam. Een aanvraag die binnen 24 uur begint, wacht niet en vertrekt meteen.
              </p>
              <p>
                De mail draagt per aanvraag een samenvatting plus de link ernaartoe. Een mailserver die er niet is,
                houdt een aanvraag nooit tegen.
              </p>
            </InfoTip>
          }
        >
          <p className="-mt-2 text-[13px] text-vtk-muted">Meerdere adressen mogen, gescheiden door een komma.</p>
          {NOTIFY_KINDS.map((kind) => (
            <Field
              key={kind}
              label={NOTIFY_LABELS[kind].title}
              hint={
                notifyEmails[kind].length === 0 ? (
                  <span className="font-semibold text-vtk-danger">
                    Nu leeg: er vertrekt geen enkele melding voor deze soort.
                  </span>
                ) : (
                  NOTIFY_LABELS[kind].hint
                )
              }
            >
              <input
                type="text"
                name={`notify-${kind}`}
                defaultValue={notifyEmails[kind].join(', ')}
                placeholder="logistiek@vtk.be, iemand@vtk.be"
                className={fieldClass}
              />
            </Field>
          ))}
          {/* M21: naast deze lijst kiest elk teamlid zelf. */}
          <p className="text-[13px] leading-[1.45] text-vtk-muted">
            Elk teamlid kan daarnaast zelf kiezen wat het krijgt (ook aanpassingen) en wanneer, op{' '}
            <Link
              href="/beheer/instellingen/meldingen"
              className="font-semibold text-vtk-ink underline underline-offset-4"
            >
              Meldingen
            </Link>
            . Wie dat doet, valt voor die soort uit deze lijst.
          </p>
        </FormPart>

        <TripHandoverField value={tripHandover} />
      </SaveForm>
    </Disclosure>
  );
}
