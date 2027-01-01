import { AppLink } from '@/app/link.tsx';
import { Fact, LegalPage } from './legal-page.tsx';
import { PUBLISHER } from './publisher.ts';

/** Ce que Punaise conserve, pourquoi, combien de temps, et les droits de chacun (RGPD, articles 13 et 14). */
export function PrivacyNoticeFr() {
  return (
    <LegalPage title="Politique de confidentialité">
      <section>
        <h2>Responsable du traitement</h2>
        <p>
          Le responsable du traitement de vos données est <Fact value={PUBLISHER.name} missing="name" />,{' '}
          <Fact value={PUBLISHER.address} missing="address" />. Pour toute question sur cette politique, écrivez à{' '}
          <Fact value={PUBLISHER.email} missing="email" />.
        </p>
      </section>
      <section>
        <h2>Données conservées et finalités</h2>
        <ul>
          <li>
            Votre compte&nbsp;: adresse e-mail, dates de connexion, adresse IP et navigateur de chaque session ouverte
            et, si vous vous connectez avec GitHub, votre identifiant, votre nom et l’adresse de votre avatar. Votre nom
            affiché vient de GitHub ou du début de votre adresse e-mail. Pour vous connecter et indiquer qui a écrit
            quoi. Base légale&nbsp;: le contrat que vous acceptez en utilisant Punaise.
          </li>
          <li>
            Ce que vous écrivez&nbsp;: espaces de travail et leurs colonnes, cartes et leurs détails (priorité,
            échéance, raison d’un blocage, personne assignée, étiquettes, jalon, listes de contrôle, critères
            d’acceptation et leurs preuves, les cartes dont chacune dépend), jalons, commentaires, passations et liens
            GitHub, ainsi que le journal d’activité indiquant qui a modifié quoi et par quel client. C’est le service
            lui-même. Même base légale.
          </li>
          <li>
            Vos prises en charge&nbsp;: la carte sur laquelle vous ou l’un de vos clients MCP travaillez, depuis quand
            et jusqu’à quand. Pour éviter que deux sessions travaillent sur la même carte et pour montrer aux membres de
            l’espace de travail quand le client a été actif pour la dernière fois. Une prise en charge est supprimée
            quand elle est libérée ou reprise, quand vous quittez son espace de travail, quand la carte est terminée ou
            archivée et, une fois expirée, à la prochaine prise de carte dans son espace de travail&#8239;; elle est
            aussi supprimée avec la carte ou avec votre compte. Même base légale.
          </li>
          <li>
            Les relevés de tokens, si vous les activez pour un client&nbsp;: le nombre de tokens qu’il a utilisés
            pendant qu’il avait une carte en charge, par modèle, et quand. Pour indiquer ce qu’une carte a coûté au
            moins. Les membres de l’espace de travail voient les tokens de la carte par modèle, son coût estimé et les
            dates des relevés, sans votre nom, mais l’activité de la carte indique qui l’a prise en charge. Punaise ne
            reçoit ainsi ni demande, ni réponse, ni fichier. Les relevés sont supprimés avec la carte, ou quand vous les
            supprimez sur votre page de compte. Si vous supprimez votre compte, ils restent sur la carte sans lien avec
            vous. Même base légale.
          </li>
          <li>
            Vos notifications&nbsp;: déduites du journal d’activité, et l’indication de celles que vous avez lues. Pour
            vous montrer ce que d’autres personnes, et vos propres clients MCP, ont fait sur les cartes que vous avez
            créées ou qui vous sont assignées. Même base légale.
          </li>
          <li>
            Les clients MCP que vous autorisez, ce que vous avez permis à chacun et sa dernière utilisation (à cinq
            minutes près). Pour faire respecter ces limites et distinguer vos clients. Leur dernière utilisation n’est
            visible que par vous et disparaît quand vous révoquez le client. Même base légale.
          </li>
          <li>
            L’historique de vos autorisations&nbsp;: chaque fois que l’accès d’un client à un espace de travail, ou à la
            création d’espaces de travail sur votre compte, a été accordé, modifié ou retiré. Il n’est visible que par
            vous et disparaît avec votre compte. Pour garder une trace de ce que vous avez permis. Même base légale.
          </li>
          <li>
            Si la personne propriétaire d’un espace de travail y relie l’application GitHub&nbsp;: les comptes et dépôts
            GitHub que GitHub lui a présentés, ceux qu’elle a reliés à l’espace de travail, et quand&#8239;; pour chaque
            pull request liée, son état et le nombre de vérifications réussies, échouées ou en cours, sans titre ni nom.
            Pour afficher l’état en direct sur les cartes. Un lien est supprimé quand il est retiré, ou quand la
            personne qui l’a créé quitte l’espace de travail ou supprime son compte&#8239;; les noms des comptes et
            dépôts présentés par GitHub, reliés ou non, restent jusqu’à la désinstallation de l’application sur GitHub.
            La liste de ceux auxquels la personne propriétaire a accès est supprimée quand la liaison est terminée ou
            annulée&#8239;; celle d’une liaison abandonnée l’est lors d’une liaison ultérieure. Même base légale.
          </li>
          <li>
            Les journaux techniques. Le service de connexion enregistre les connexions et les modifications du compte,
            avec votre adresse e-mail, ainsi que des adresses IP. Le serveur MCP écrit une ligne par requête, avec votre
            identifiant d’utilisateur et celui du client, et une par appel d’outil, avec l’outil et l’identifiant du
            client. Quand un appel est refusé, cette ligne contient aussi le message d’erreur, qui peut citer ce que le
            client a envoyé et le contenu de l’espace de travail&nbsp;: noms des membres, des colonnes, des étiquettes
            et des jalons, titres de cartes, critères d’acceptation. L’application GitHub écrit une ligne par requête,
            avec les numéros de l’installation, du dépôt et de la pull request et l’identifiant de la carte ou de
            l’espace de travail. Pour assurer la sécurité du service et trouver les pannes. Base légale&nbsp;: l’intérêt
            légitime à disposer d’un service sûr.
          </li>
        </ul>
        <p>
          Aucune publicité, aucune mesure d’audience, aucun pistage, et rien n’est vendu ni partagé à des fins
          commerciales.
        </p>
      </section>
      <section>
        <h2>Durée de conservation</h2>
        <p>
          Votre compte est conservé jusqu’à ce que vous le supprimiez, tout comme l’historique qu’en tient le service de
          connexion. Un espace de travail dont vous êtes le seul membre est supprimé avec votre compte. Dans un espace
          partagé, ce que vous avez écrit reste, attribué à un compte supprimé, jusqu’à ce que quelqu’un le supprime ou
          qu’une personne propriétaire supprime l’espace de travail. Supabase conserve ses journaux de requêtes et de
          connexion, adresses IP comprises, un jour et ne fait aucune sauvegarde avec l’offre utilisée par
          Punaise&#8239;; Vercel conserve les journaux du serveur MCP et de l’application GitHub, messages d’erreur
          compris, un jour.
        </p>
      </section>
      <section>
        <h2>Qui traite vos données</h2>
        <ul>
          <li>Supabase&nbsp;: base de données, connexion et e-mails de connexion.</li>
          <li>Vercel&nbsp;: hébergement du site et du serveur MCP.</li>
          <li>
            GitHub&nbsp;: si vous vous connectez avec GitHub, pour vérifier votre identité, sans aucun accès à vos
            dépôts. Les photos GitHub sont chargées depuis GitHub partout où elles s’affichent&nbsp;: dans le menu du
            compte, sur une carte assignée à quelqu’un, dans la liste des personnes à qui assigner une carte et dans les
            notifications. GitHub voit alors l’adresse IP et le navigateur de la personne qui regarde, même si elle ne
            se connecte jamais avec GitHub et que la photo est celle de quelqu’un d’autre. Par ailleurs, quand la
            personne propriétaire d’un espace de travail installe l’application GitHub de Punaise, Punaise lit l’état
            des pull requests et leurs vérifications dans les dépôts qu’elle a choisis, en lecture seule, et, pour faire
            le lien, les installations et dépôts auxquels elle a accès, avec un jeton révoqué aussitôt.
          </li>
        </ul>
        <p>
          La base de données est à Paris (Supabase, sur AWS eu-west-3) et le serveur MCP fonctionne à Paris (Vercel,
          cdg1). Vercel et GitHub sont établis aux États-Unis et Supabase à Singapour. Les transferts vers Vercel sont
          encadrés par les clauses contractuelles types de son accord de traitement des données. Il reste à confirmer
          auprès de Supabase que son accord couvre l’offre gratuite utilisée par ce projet&#8239;; d’ici là, les
          inscriptions sont fermées.
        </p>
      </section>
      <section>
        <h2>Sur votre appareil</h2>
        <p>
          Votre navigateur conserve dans son stockage local votre session de connexion (et, pendant la connexion, un
          code à usage unique qui rattache la réponse à ce navigateur), vos choix de thème et de langue, l’ouverture de
          la barre latérale, l’activation des raccourcis à une touche, le dernier espace de travail ouvert et le fait
          d’avoir fermé, dans un espace de travail, la proposition de convertir des étiquettes en jalons. Si une
          nouvelle version recharge la page, l’onglet le retient aussi jusqu’à ce qu’elle s’affiche. Ces éléments sont
          nécessaires au fonctionnement de l’application telle que vous l’avez réglée&#8239;; aucun consentement n’est
          donc demandé. Pendant qu’une personne propriétaire relie l’application GitHub, un cookie conserve
          l’identifiant de cette liaison pendant dix minutes, pour rattacher la réponse de GitHub à son navigateur.
          Punaise ne dépose aucun autre cookie ni traceur. Quand votre navigateur contacte Supabase, par exemple pour
          vous connecter, le domaine de Supabase peut déposer son propre cookie de sécurité (<code>__cf_bm</code>)
          pendant 30&nbsp;minutes.
        </p>
      </section>
      <section>
        <h2>Vos droits</h2>
        <p>
          Vous pouvez accéder à vos données, les rectifier, les exporter ou les effacer, vous opposer à leur traitement
          ou en demander la limitation. Votre{' '}
          <AppLink to="/account" className="underline">
            page de compte
          </AppLink>{' '}
          supprime votre compte et exporte un fichier contenant votre compte, ses identités de connexion et ses
          sessions, ce que vous avez écrit et fait, les cartes qui vous sont assignées, vos prises en charge et vos
          relevés de tokens, vos notifications dans les espaces de travail dont vous êtes membre, les clients MCP que
          vous avez autorisés avec l’historique de vos autorisations, et les liens GitHub que vous avez créés. Ce
          fichier ne contient ni l’historique de vos connexions tenu par le service de connexion, ni son enregistrement
          des consentements donnés aux clients MCP, ni une liaison de l’application GitHub encore en cours, ni les
          journaux techniques. Pour les demander, ou pour toute autre demande, écrivez à l’adresse ci-dessus. Vous
          pouvez aussi introduire une réclamation auprès de la CNIL (
          <a href="https://www.cnil.fr" className="underline">
            cnil.fr
          </a>
          ).
        </p>
      </section>
    </LegalPage>
  );
}
