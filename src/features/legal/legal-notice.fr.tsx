import { AppLink } from '@/app/link.tsx';
import { Fact, LegalPage } from './legal-page.tsx';
import { HOSTS, PUBLISHER } from './publisher.ts';

/** Les mentions légales (LCEN, article 6), en français. */
export function LegalNoticeFr() {
  const p = PUBLISHER;
  return (
    <LegalPage title="Mentions légales">
      <section>
        <h2>Éditeur</h2>
        <p>
          <Fact value={p.name} missing="name" />, <Fact value={p.status} missing="status" />
        </p>
        <p>
          <Fact value={p.address} missing="address" />
        </p>
        <p>
          <Fact value={p.email} missing="email" /> · <Fact value={p.phone} missing="phone" />
        </p>
        <p>
          Directeur de la publication&nbsp;: <Fact value={p.publicationDirector} missing="director" />
        </p>
      </section>
      <section>
        <h2>Hébergeurs</h2>
        {HOSTS.map((host) => (
          <p key={host.name}>
            {host.name}, {host.role.fr}&nbsp;: {host.address}. Aucun numéro de téléphone publié&#8239;; contact&nbsp;:{' '}
            {host.contact}.
          </p>
        ))}
      </section>
      <section>
        <h2>Données personnelles</h2>
        <p>
          Les données que Punaise conserve à votre sujet et vos droits sur celles-ci sont présentés dans la{' '}
          <AppLink to="/privacy" className="underline">
            politique de confidentialité
          </AppLink>
          .
        </p>
      </section>
    </LegalPage>
  );
}
