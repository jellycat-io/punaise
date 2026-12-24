import type { Messages } from '../messages.ts';
import type en from '../en/landing.ts';

export default {
  heading: 'Un tableau kanban que votre agent de code peut lire.',
  header: {
    signIn: 'Se connecter',
  },
  hero: {
    subline:
      'Punaise est un petit tableau doté d’un serveur MCP. Une session Claude Code ou Codex appelle <code>next_card</code>, reçoit la première carte de la colonne Prêt et la prend en charge pendant 4\u00a0heures, le temps de travailler.',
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
  transcript: {
    heading: 'Une session, en abrégé',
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
