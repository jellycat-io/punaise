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
      ready: 'Ready',
      inProgress: 'In progress',
      done: 'Done',
    },
    card: 'Import the gate address database',
    criteria: {
      load: 'Every known address loads',
      glyphs: 'An address with a wrong glyph is refused',
      test: 'A test covers a duplicate address',
    },
    still: {
      ready: 'Dial from the DHD when the computer is down',
      done: 'Sound the alarm on an unscheduled off-world activation',
    },
    captions: {
      ready: '<en>Ready</en>\u00a0: <en>Import the gate address database</en>, 3\u00a0critères.',
      claimed: 'Claude Code appelle <en>next_card</en> et la reçoit. Prise en charge pour 4\u00a0heures.',
      started: '<en>move_card</en> vers <en>In progress</en>. Critère 1 rempli, avec un lien vers le commit.',
      linked: 'Pull request #198 liée. Vérifications en cours.',
      passing: 'Vérifications réussies. Critères 2 et 3 remplis.',
      done: 'Les 3 critères sont remplis, donc <en>move_card</en> vers <en>Done</en> est accepté.',
    },
    checksPassing: 'Vérifications réussies',
    checksRunning: 'Vérifications en cours',
    pause: 'Mettre la démo en pause',
    position: 'La démo, étape {{step}} sur {{total}}\u00a0:',
  },
  shots: {
    heading: 'Là où la dernière session s’est arrêtée',
    board: {
      alt: 'Le tableau Stargate Command dans Punaise, en quatre colonnes : Backlog, Ready, In progress et Done. Dans Ready, « Lock chevron 7 », urgente, attend 1 carte, « Fix the power draw when the seventh chevron engages », en cours. À côté, « Check GDO codes before the iris opens » est urgente, a 2 critères remplis sur 3 et la pull request #214, et est prise en charge via Claude Code.',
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
    heading: 'Comment la session en est arrivée là',
    intro:
      'Une session demande du travail à <code>next_card</code> et reçoit la première carte de la colonne <en>Ready</en>, prise en charge pendant 4\u00a0heures. Voici, raccourcie, celle qui a laissé la carte ci-dessus.',
    calls: 'Appelle',
    refused: 'Refus\u00a0:',
    reply: 'Réponse\u00a0:',
    notes: {
      next: '<en>Lock chevron 7</en> passerait avant, mais elle attend la correction de l’alimentation\u00a0: elle est sautée.',
      refused:
        'La base de données renvoie ce refus à tout client. Forcer le déplacement ne tient qu’à un argument, et la carte garderait le nombre de critères non remplis.',
      handoff: 'Son étape suivante est le critère qui a fait refuser le déplacement.',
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
