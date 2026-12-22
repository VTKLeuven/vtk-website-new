import { savePublicCopyAction } from '@/app/actions/public-copy';
import { AdminHead, Field, FieldGrid, Section, Stack, fieldClass } from '@/components/kit';
import { SaveForm } from '@/components/ui/save-form';
import { InfoTip } from '@vtk/ui/info-tip';
import {
  getPublicCopyByLocale,
  PUBLIC_COPY_MAX_LENGTH,
  type PublicCopyKey,
} from '@/lib/public-copy';
import { requireManage } from '@/lib/session';

export const metadata = { title: 'Teksten' };

const SECTIONS: Array<{
  title: string;
  description: string;
  fields: Array<{ key: PublicCopyKey; label: string; rows?: number }>;
}> = [
  {
    title: 'Algemeen',
    description: 'Teksten die op meerdere plaatsen of buiten de inhoudspagina’s staan.',
    fields: [
      { key: 'loginLead', label: 'Uitleg bij inloggen', rows: 2 },
      { key: 'footerLead', label: 'Footer', rows: 2 },
    ],
  },
  {
    title: 'Startpagina',
    description: 'De uitleg onder de knoppen om iets aan te vragen.',
    fields: [
      { key: 'homeMaterialLead', label: 'Materiaal lenen', rows: 2 },
      { key: 'homeVanLead', label: 'Transport', rows: 2 },
    ],
  },
  {
    title: 'Materiaal',
    description: 'Uitleg naast de materiaalcatalogus.',
    fields: [
      { key: 'materialPaymentNote', label: 'Uitleg betaling en waarborg', rows: 3 },
    ],
  },
  {
    title: 'Camionette',
    description: 'Uitleg in het blok Praktische informatie.',
    fields: [
      { key: 'vanDriverInfo', label: 'Chauffeur en helpers', rows: 2 },
      { key: 'vanTimingInfo', label: 'Aanvraagtermijn', rows: 2 },
      { key: 'vanPaymentInfo', label: 'Goedkeuring en betaling', rows: 2 },
    ],
  },
];

const LOCALE_LABELS = { nl: 'Nederlands', en: 'Engels' } as const;

export default async function BeheerTekstenPage() {
  await requireManage();
  const content = await getPublicCopyByLocale();

  return (
    <Stack>
      <AdminHead
        title="Teksten"
        note="De uitleg die leden op de uitleendienst lezen."
        info={
          <InfoTip label="Wat je hier aanpast">
            <p>
              Enkel de informatieve teksten. Knoppen, paginatitels, statussen en foutmeldingen blijven vaste
              interface-elementen.
            </p>
          </InfoTip>
        }
      />

      <SaveForm
        action={savePublicCopyAction}
        submitLabel="Teksten opslaan"
        savingLabel="Opslaan..."
        savedMessage="Teksten opgeslagen."
        errorMessages={{
          TEXT_TOO_LONG: `Een tekst mag maximaal ${PUBLIC_COPY_MAX_LENGTH} tekens bevatten.`,
        }}
        className="grid gap-[18px]"
      >
        {SECTIONS.map((section) => (
          <Section key={section.title} title={section.title} note={section.description}>
            <div className="grid divide-y divide-vtk-navy/10">
              {section.fields.map((field) => (
                <fieldset key={field.key} className="grid gap-2.5 py-4 first:pt-0 last:pb-0">
                  <legend className="contents">
                    <span className="block text-[13.5px] font-semibold text-vtk-ink">{field.label}</span>
                  </legend>
                  <FieldGrid>
                    {(['nl', 'en'] as const).map((locale) => (
                      <Field
                        key={locale}
                        label={<span className="font-normal text-vtk-muted">{LOCALE_LABELS[locale]}</span>}
                      >
                        <textarea
                          name={`${locale}.${field.key}`}
                          defaultValue={content[locale][field.key]}
                          rows={(field.rows ?? 1) + 1}
                          maxLength={PUBLIC_COPY_MAX_LENGTH}
                          lang={locale === 'en' ? 'en' : undefined}
                          className={fieldClass}
                        />
                      </Field>
                    ))}
                  </FieldGrid>
                </fieldset>
              ))}
            </div>
          </Section>
        ))}
      </SaveForm>
    </Stack>
  );
}
