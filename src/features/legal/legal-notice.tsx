import { AppLink } from '@/app/link.tsx';
import { Fact, LegalPage } from './legal-page.tsx';
import { HOST, PUBLISHER } from './publisher.ts';

/** The mentions légales French law asks of a published site (LCEN, article 6). */
export function LegalNotice() {
  const p = PUBLISHER;
  return (
    <LegalPage title="Legal notice">
      <section>
        <h2>Publisher</h2>
        <p>
          <Fact value={p.name} missing="legal name" />, <Fact value={p.legalForm} missing="legal form and capital" />
        </p>
        <p>
          SIRET <Fact value={p.siret} missing="SIRET" /> ·{' '}
          <Fact value={p.registration} missing="RCS or RNE registration" /> · VAT{' '}
          <Fact value={p.vatNumber} missing="VAT number" />
        </p>
        <p>
          <Fact value={p.address} missing="address" />
        </p>
        <p>
          <Fact value={p.email} missing="contact email" /> · <Fact value={p.phone} missing="phone" />
        </p>
        <p>
          Publication director: <Fact value={p.publicationDirector} missing="publication director" />
        </p>
      </section>
      <section>
        <h2>Host</h2>
        <p>
          <Fact value={HOST.name} missing="host's name" />, <Fact value={HOST.address} missing="host's address" />,{' '}
          <Fact value={HOST.phone} missing="host's phone" />
        </p>
      </section>
      <section>
        <h2>Personal data</h2>
        <p>
          What Punaise keeps about you and your rights over it are set out in the{' '}
          <AppLink to="/privacy" className="underline">
            privacy notice
          </AppLink>
          .
        </p>
      </section>
    </LegalPage>
  );
}
