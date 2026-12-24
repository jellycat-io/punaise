import type { Messages } from '../messages.ts';
import type en from '../en/landing.ts';

export default {
  heading: 'Un tableau kanban que votre agent de code peut lire.',
  header: {
    signIn: 'Se connecter',
  },
  hero: {
    subline:
      'Confier un travail à une nouvelle session, c’est souvent y recoller l’ancienne conversation. Avec Punaise, la nouvelle session lit la carte.',
    signIn: 'Se connecter',
    watch: 'Voir en action',
  },
  demo: {
    columns: {
      ready: 'Prêt',
      inProgress: 'En cours',
      done: 'Terminé',
    },
    card: 'Limiter le débit de l’endpoint MCP',
    criteria: {
      limit: '429 après 60 appels par minute',
      header: 'Un en-tête Retry-After',
      test: 'Un test couvre la limite',
    },
    still: {
      ready: 'Importer des cartes depuis un CSV',
      done: 'Rédiger la politique de confidentialité',
    },
    captions: {
      ready: 'Prêt\u00a0: Limiter le débit de l’endpoint MCP, 3 critères.',
      claimed: 'Claude Code appelle <tool>next_card</tool> et la reçoit. Prise en charge pour 4\u00a0heures.',
      started: '<tool>move_card</tool> vers En cours. Critère 1 rempli, avec un lien vers le commit.',
      linked: 'Pull request #42 liée. Vérifications en cours.',
      passing: 'Vérifications réussies. Critères 2 et 3 remplis.',
      done: 'Les 3 critères sont remplis, donc <tool>move_card</tool> vers Terminé est accepté.',
    },
    checksPassing: 'Vérifications réussies',
    checksRunning: 'Vérifications en cours',
    pause: 'Mettre la démo en pause',
    position: 'La démo, étape {{step}} sur {{total}}\u00a0:',
  },
  shots: {
    heading: 'Là où la dernière session s’est arrêtée',
    board: {
      alt: 'Le tableau Stargate Command dans Punaise, en quatre colonnes : Backlog, Ready, In progress et Done. Dans Ready, « Lock chevron 7 » attend 1 carte, « Fix the power draw when the seventh chevron engages », en cours. À côté, « Check GDO codes before the iris opens » est urgente, a 2 critères remplis sur 3 et la pull request #214, et est prise en charge via Claude Code.',
    },
    sheet: {
      alt: 'La fiche de « Check GDO codes before the iris opens », ouverte sur le tableau : sa description et ses critères d’acceptation, 2 remplis sur 3.',
    },
    claim: {
      heading: 'Quatre heures, renouvelées à chaque écriture',
      text: 'Les écritures de la session sur la carte la renouvellent. Si elle plante, la prise en charge expire d’elle-même, ou vous la reprenez depuis le web.',
      alt: 'Le champ Prise en charge de la carte : prise en charge via Claude Code pour 4 heures, avec les boutons Libérer et Reprendre.',
    },
    activity: {
      heading: 'Signé d’après le jeton',
      text: 'La base de données signe chaque étape de la personne et du client inscrits dans le jeton OAuth. Un agent ne peut pas y mettre un autre nom.',
      alt: 'L’activité de la carte, une ligne dépliée : Claude Code, 6 étapes, par carter. A pris la carte en charge, a déplacé la carte vers In progress, a rempli le critère « An unknown code keeps the iris shut » avec le commit 7f3a9c2, a rempli le critère « A test covers a revoked code » avec sgc/dialing-computer#214, a ajouté le lien sgc/dialing-computer#214, a fait une passation.',
    },
    pr: {
      heading: 'Liée sans permission GitHub',
      text: 'Le statut vient de l’application GitHub installée sur le dépôt, pas de l’agent. Coller le lien n’a demandé d’accès GitHub ni à vous ni à lui.',
      alt: 'Le lien sgc/dialing-computer#214, une pull request : ouverte, vérifications en cours, 2 sur 9.',
    },
    handoff: {
      heading: 'Lue en premier par la session suivante',
      text: '<code>read_card</code> renvoie une nouvelle session vers la dernière passation : elle part de ce commentaire, pas de l’ancienne conversation.',
      alt: 'Une passation de carter via Claude Code : les codes sont désormais vérifiés sur la liste active, l’affichage en salle de contrôle vient ensuite. Changements : les codes GDO sont vérifiés sur la liste active, plus sur l’historique. Décisions : un code révoqué compte comme inconnu, donc l’iris reste fermé. Étape suivante : afficher la désignation de l’équipe qui envoie le code en salle de contrôle.',
    },
  },
  transcript: {
    heading: 'Une session, en abrégé',
    intro:
      'Une session appelle <code>next_card</code>, reçoit la première carte de la colonne Prêt et la prend en charge pendant 4\u00a0heures. En voici une, raccourcie.',
    calls: 'Appelle',
    refused: 'Refus\u00a0:',
    reply: 'Réponse\u00a0:',
    notes: {
      next: 'En tête de la colonne Prêt. Personne d’autre ne la reçoit pendant 4\u00a0heures.',
      tick: 'La coche porte sa preuve\u00a0: ici, le commit.',
      link: 'Statut en direct une fois l’application GitHub installée sur le dépôt.',
      refused: 'Impossible de sauter le travail par mégarde.',
      moved: 'L’activité indique «\u00a0via Claude Code\u00a0».',
    },
    facts: {
      dependencies:
        'Une carte peut attendre jusqu’à 20 autres cartes. <code>next_card</code> la saute tant qu’elles ne sont pas terminées ou archivées.',
      claims:
        'Une prise en charge dure de 15\u00a0minutes à 12\u00a0heures, et chaque écriture de son détenteur la renouvelle.',
      grants: 'Un client n’accède qu’aux espaces de travail et aux actions que vous cochez pour lui.',
    },
  },
  connect: {
    heading: 'Connecter votre agent',
    claude:
      'Claude Code\u00a0: installez le plugin. Il ajoute <code>/punaise:pickup</code> et <code>/punaise:handoff</code>.',
    claudeLabel: 'les commandes du plugin',
    codex:
      'Codex\u00a0: ajoutez le serveur à <code>~/.codex/config.toml</code>, puis lancez <code>codex mcp login punaise</code>.',
    codexLabel: 'la configuration Codex',
  },
  copy: {
    button: 'Copier {{label}}',
    copied: 'Copié',
    failed: 'La copie a échoué. Sélectionnez les lignes et copiez-les vous-même.',
  },
} satisfies Messages<typeof en>;
