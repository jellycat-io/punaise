import type { Messages } from '../messages.ts';
import type en from '../en/common.ts';

export default {
  shell: {
    skip: 'Aller au contenu',
    sidebar: 'Barre latérale ({{shortcut}})',
    home: 'Punaise',
  },
  pageState: {
    notFound: {
      title: 'Page introuvable',
      heading: 'Page introuvable',
      text: 'L’adresse est peut-être erronée, ou la page n’est pas partagée avec vous.',
      home: 'Aller à vos espaces de travail',
      landing: 'Aller à la page d’accueil',
    },
    reconnecting: {
      title: 'Reconnexion',
      heading: 'Reconnexion à Punaise',
      text: 'La page reviendra dès que la connexion sera rétablie.',
      signIn: 'Se connecter',
    },
    failed: {
      title: 'Page non chargée',
      heading: 'Cette page ne s’est pas chargée',
      text: 'Vérifiez votre connexion, puis réessayez.',
      retry: 'Réessayer',
      retrying: 'Nouvel essai…',
    },
  },
  realtime: {
    paused: 'Mises à jour en direct suspendues. Reconnexion…',
    back: 'Les mises à jour en direct sont rétablies.',
  },
  footer: {
    nav: 'Documentation, mentions et code source',
    docs: 'Documentation',
    privacy: 'Confidentialité',
    legal: 'Mentions légales',
    source: 'Code source',
    sourceWhere: 'sur GitHub',
    version: 'Version',
    build: ', build',
  },
  theme: {
    group: 'Thème',
    system: 'Suivre le système',
    light: 'Clair',
    dark: 'Sombre',
  },
  language: {
    label: 'Langue',
  },
  account: {
    yourAccount: 'Votre compte',
    account: 'Compte',
    connections: 'Connexions',
    shortcuts: 'Raccourcis clavier',
    signOut: 'Se déconnecter',
    signOutFailed: 'La déconnexion a échoué, votre session est toujours ouverte. Réessayez.',
  },
  errors: {
    failed: 'Une erreur est survenue. Réessayez.',
    someone: 'quelqu’un',
  },
  docs: {
    nav: 'Pages de documentation',
    setup: 'Installation',
    permissions: 'Autorisations',
  },
  signIn: {
    link: 'Se connecter',
    title: 'Connexion',
    heading: 'Se connecter à Punaise',
    consentReason: 'Un client MCP demande l’accès à votre tableau.',
    github: 'Continuer avec GitHub',
    or: 'ou',
    email: 'E-mail',
    emailPlaceholder: 'vous@exemple.fr',
    sendLink: 'Recevoir un lien de connexion',
    sent: 'Lien de connexion envoyé à {{email}}.',
    checkInbox: 'Le lien vous attend dans votre boîte de réception.',
    closed: 'Les inscriptions sont fermées pour l’instant. Les comptes existants se connectent comme d’habitude.',
    failed: 'La connexion a échoué. Réessayez.',
    signedOut: 'Votre session est fermée. Reconnectez-vous.',
  },
  notify: {
    close: 'Fermer la notification',
    actionHint: '{{message}} {{action}} se trouve dans les notifications, Alt+T.',
  },
  ui: {
    close: 'Fermer',
    navigation: 'Navigation',
    sidebar: 'Barre latérale',
  },
  earlierAdded: 'Votre version précédente a été ajoutée. Celle-ci est toujours dans le champ.',
  workspaceGone: 'Cet espace de travail a été supprimé, ou vous n’en êtes plus membre.',
  legal: {
    toFill: '[à compléter\u00a0: {{what}}]',
    missing: {
      name: 'nom ou dénomination sociale',
      status: 'statut',
      address: 'adresse',
      email: 'e-mail de contact',
      phone: 'téléphone',
      director: 'directeur de la publication',
    },
  },
} satisfies Messages<typeof en>;
