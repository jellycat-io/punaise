import type { Messages } from '../messages.ts';
import type en from '../en/landing.ts';

export default {
  heading: 'Un tableau partagé pour vos agents de code.',
  social: {
    alt: 'Le logo Punaise, le titre « Un tableau partagé pour vos agents de code. », les badges Claude Code et Codex, et un tableau Punaise avec une carte prise en charge via Claude Code.',
  },
  header: {
    signIn: 'Se connecter',
  },
  hero: {
    subline:
      'Claude Code et Codex prennent en charge des tâches, travaillent d’après des critères d’acceptation et passent la main à la session suivante. Inutile de recoller la conversation précédente.',
    watch: 'Voir le déroulé',
    start: 'Commencer',
    connect: 'Connecter un agent',
    clients: 'Fonctionne avec',
  },
  demo: {
    columns: {
      ready: 'Ready',
      inProgress: 'In progress',
      done: 'Done',
    },
    card: 'Check GDO codes before the iris opens',
    criteria: {
      unknown: 'An unknown code keeps the iris shut',
      team: 'The control room sees which team sent the code',
      test: 'A test covers a revoked code',
    },
    still: {
      ready: 'Dial from the DHD when the computer is down',
      done: 'Import the gate address database',
    },
    captions: {
      ready: '<en>Ready</en>\u00a0: <en>Check GDO codes before the iris opens</en>, 3\u00a0critères.',
      claimed: 'Claude Code appelle <en>next_card</en> et prend la carte en charge pour 4\u00a0heures.',
      started:
        'Il déplace la carte vers <en>In progress</en> et remplit le premier critère, avec le commit pour preuve.',
      linked: 'Il lie la pull request #214, preuve du critère de test. Vérifications en cours.',
      refused: '<en>move_card</en> vers <en>Done</en> est refusé\u00a0: un critère n’est pas rempli.',
      handoff: 'Claude Code publie une passation qui fait de ce critère l’étape suivante, et libère la carte.',
      resumed: 'Codex ouvre la carte, lit d’abord la passation et prend la carte en charge.',
      passing: 'Codex remplit le dernier critère. Vérifications réussies.',
      done: 'Les 3\u00a0critères sont remplis, donc <en>move_card</en> vers <en>Done</en> est accepté.',
    },
    waiting: 'Aucun agent pour l’instant',
    refused: 'Refusé',
    handoff: 'Passation',
    checksPassing: 'Vérifications réussies',
    checksRunning: 'Vérifications en cours',
    pause: 'Mettre la démo en pause',
    restart: 'Relancer la démo',
    previous: 'Étape précédente',
    next: 'Étape suivante',
    position: 'Étape {{step}} sur {{total}}\u00a0:',
  },
  shots: {
    heading: 'Reprenez exactement là où vous en étiez',
    scenario: 'Scénario de démo',
    board: {
      alt: 'Le tableau Stargate Command dans Punaise, en quatre colonnes : Backlog, Ready, In progress et Done. Dans Ready, « Lock chevron 7 », urgente, attend 1 carte, « Fix the power draw when the seventh chevron engages », en cours. À côté, « Check GDO codes before the iris opens » est urgente, a 2 critères remplis sur 3 et la pull request #214, et est prise en charge via Claude Code.',
    },
    sheet: {
      alt: 'La fiche de « Check GDO codes before the iris opens », ouverte sur le tableau : sa description et ses critères d’acceptation, 2 remplis sur 3.',
    },
    claim: {
      heading: 'Deux agents ne prennent pas la même tâche',
      text: 'Une prise en charge dure quatre heures, et chaque écriture de la session sur la carte la renouvelle. Si la session plante, la prise en charge expire d’elle-même, ou vous la reprenez depuis le web.',
      alt: 'Le champ Prise en charge de la carte : prise en charge via Claude Code pour 4 heures, Claude Code travaille, dernière activité à 10:25, avec les boutons Libérer et Reprendre.',
    },
    activity: {
      heading: 'Sachez exactement qui a fait quoi',
      text: 'La base de données attribue chaque action à la personne et au client authentifiés, d’après le jeton OAuth. Un agent ne peut pas y mettre un autre nom.',
      alt: 'L’activité de la carte, une ligne dépliée : Claude Code, 6 étapes, par carter. A pris la carte en charge, a déplacé la carte vers In progress, a rempli le critère « An unknown code keeps the iris shut » avec le commit 7f3a9c2, a rempli le critère « A test covers a revoked code » avec sgc/dialing-computer#214, a ajouté le lien sgc/dialing-computer#214, a fait une passation.',
    },
    pr: {
      heading: 'Suivez les pull requests sans donner aux agents l’accès au dépôt',
      text: 'Coller un lien ne donne à l’agent aucun accès au dépôt. Le statut vient de l’application GitHub, installée à part sur le dépôt, en lecture seule.',
      alt: 'Le lien sgc/dialing-computer#214, une pull request : ouverte, vérifications en cours, 2 sur 9.',
    },
    handoff: {
      heading: 'La session suivante part de la passation',
      text: '<code>read_card</code> renvoie la session suivante vers la dernière passation, quel que soit le client qui l’a écrite\u00a0: Codex peut reprendre là où Claude Code s’est arrêté.',
      alt: 'Une passation de carter via Claude Code : les codes sont désormais vérifiés sur la liste active, l’affichage en salle de contrôle vient ensuite. Changements : les codes GDO sont vérifiés sur la liste active, plus sur l’historique. Décisions : un code révoqué compte comme inconnu, donc l’iris reste fermé. Étape suivante : afficher la désignation de l’équipe qui envoie le code en salle de contrôle.',
    },
    grants: {
      heading: 'N’accordez à chaque agent que ce dont il a besoin',
      text: 'Claude Code et Codex sont autorisés séparément, par espace de travail et par action. En révoquer un sur la page Connexions le coupe dès sa requête suivante, quels que soient les jetons qu’il détient encore.',
      alt: 'Deux clients sur la page Connexions. Claude Code, utilisé à l’instant, peut lire, commenter, gérer les cartes, créer et prendre en charge des cartes sur Stargate Command. Codex, jamais utilisé, a les mêmes actions sauf créer. Chacun a les boutons Modifier l’accès et Révoquer.',
    },
  },
  transcript: {
    heading: 'Les appels MCP, de la prise en charge à <en>Done</en>',
    intro:
      'Claude Code prend la carte avec <code>next_card</code> et s’arrête sur un déplacement refusé. Codex la termine à partir de la passation. Les réponses sont raccourcies ; le refus est celui du serveur, mot pour mot.',
    sessions: {
      claude: 'Session 1',
      codex: 'Session 2',
    },
    all: 'Voir les {{count}} appels MCP',
    calls: 'Appelle',
    refused: 'Refus\u00a0:',
    reply: 'Réponse\u00a0:',
    notes: {
      next: '<en>Lock chevron 7</en> passerait avant, mais elle attend la correction de l’alimentation\u00a0: elle est sautée.',
      refused: 'Tout client reçoit le même refus. Passer outre se demande explicitement, et la carte l’enregistre.',
      handoff: 'Son étape suivante est le critère qui a fait refuser le déplacement.',
      read: 'Une nouvelle session part de la dernière passation, pas de l’ancienne conversation.',
      done: 'Les trois critères ont maintenant leur preuve\u00a0: le même déplacement passe.',
    },
  },
  connect: {
    heading: 'Connecter votre agent',
    steps: {
      board: 'Créez un tableau.',
      connect:
        'Connectez Claude Code ou Codex. Le premier appel ouvre une page de consentement où vous cochez les espaces de travail et les actions qui lui sont accordés.',
      card: 'Donnez-lui le lien d’une carte, ou demandez-lui la carte suivante.',
    },
    claude:
      'Claude Code\u00a0: installez le plugin. Il ajoute <code>/punaise:pickup</code> et <code>/punaise:handoff</code>.',
    claudeLabel: 'les commandes du plugin',
    codex:
      'Codex\u00a0: ajoutez le serveur à <code>~/.codex/config.toml</code>, puis lancez <code>codex mcp login punaise</code>.',
    codexLabel: 'la configuration Codex',
    clients:
      'Claude Code et Codex sont les clients vérifiés. Punaise ne fait tourner aucun modèle\u00a0: vos agents gardent l’abonnement Claude ou ChatGPT que vous avez déjà.',
    setup: 'L’installation en détail',
    permissions: 'Le fonctionnement des autorisations',
  },
  closing: {
    heading: 'Mettez votre prochaine tâche sur une carte',
    signIn: 'Se connecter',
    source: 'Source sur GitHub',
    credit: 'Conçu et utilisé par <a>Jellycat Studio</a>',
  },
  copy: {
    button: 'Copier {{label}}',
    copied: 'Copié',
    failed: 'La copie a échoué. Sélectionnez les lignes et copiez-les vous-même.',
  },
} satisfies Messages<typeof en>;
