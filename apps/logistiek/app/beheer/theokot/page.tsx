import { redirect } from 'next/navigation';
import { THEOKOT_REQUESTS_PATH } from '@/lib/request-href';

/** Theokot is een kop in de zijbalk, geen pagina: het werk van elke dag staat bij Aanvragen. */
export default function BeheerTheokotPage() {
  redirect(THEOKOT_REQUESTS_PATH);
}
