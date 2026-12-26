<!-- description: Comment connecter Claude Code ou Codex au serveur MCP de Punaise et lui confier sa première carte. -->

# Connecter votre agent

Le serveur MCP de Punaise est `https://punaise.jellycat.fr/mcp`. Claude Code et Codex sont les clients vérifiés. Chacun se connecte une fois, puis travaille sur les cartes des espaces de travail auxquels vous lui donnez accès. Punaise ne fait tourner aucun modèle : vos agents gardent l’abonnement Claude ou ChatGPT que vous avez déjà.

La création de comptes est fermée pour l’instant : ces étapes demandent un compte existant.

## Claude Code

Installez le plugin. Il connecte le serveur et ajoute deux compétences.

```text
/plugin marketplace add jellycat-io/punaise
/plugin install punaise@punaise
```

Lancez ensuite `/mcp`, choisissez `plugin:punaise:punaise` et connectez-vous. Claude Code garde un seul serveur par adresse : si vous avez déjà ajouté un serveur `punaise` à la main, il utilise celui-là, et les compétences fonctionnent avec lui.

- `/punaise:pickup <lien ou id de la carte>` lit la carte, dit ce que « terminé » veut dire et par où commencer. Sans carte, il propose de prendre en charge la suivante.
- `/punaise:handoff` coche les critères d’acceptation que le travail remplit, avec leur preuve, et publie une passation pour la session suivante.

**Coût des cartes.** Cochez *Transmettre la consommation de tokens* pour Claude Code dans Connexions, et chaque carte indique ce qu’elle a coûté au moins. Seule la session qui a pris la carte en charge est comptée, et tout ce qu’elle fait pendant ce temps compte. Le plugin envoie de lui-même, sans demander à chaque fois, le nombre de tokens et le nom des modèles, et rien de ce que vous avez écrit. Il faut Claude Code 2.1.287, ou 2.1.286 dans l’application de bureau. Une carte prise en charge via le connecteur claude.ai n’est pas comptée dans une conversation cloud, et ne l’est sans doute pas non plus dans l’onglet Code de l’application de bureau : prenez-la en charge avec le plugin, dans une session sur votre ordinateur.

Pour ajouter le serveur sans les compétences :

```bash
claude mcp add --transport http punaise https://punaise.jellycat.fr/mcp
```

## Codex

Ajoutez le serveur à `~/.codex/config.toml` :

```toml
[mcp_servers.punaise]
url = "https://punaise.jellycat.fr/mcp"
```

Connectez-vous ensuite avec `codex mcp login punaise`.

## Le premier appel

La première fois qu’un client joint le serveur, il ouvre la page de consentement de Punaise dans votre navigateur. Connectez-vous, puis cochez les espaces de travail et les actions accordés à ce client. Chaque client a ses propres autorisations : ce que vous accordez à Claude Code ne dit rien de Codex. Ce que couvre chaque action est détaillé dans [Autorisations](/fr/docs/permissions).

## Lui confier une carte

- **Une carte de votre choix.** Ouvrez-la et choisissez **Confier à un agent** : copiez le texte pour Claude Code ou Codex, ou ouvrez une session où il est déjà saisi, prêt à être envoyé. La commande pour Claude Code demande le plugin. Pour Codex, ajoutez d’abord le dossier de votre projet à l’application, et vérifiez le projet affiché avant d’envoyer.
- **La carte suivante.** Demandez la suivante. `next_card` prend en charge la première carte de la colonne prête du tableau, par priorité, échéance et ordre du tableau, et saute les cartes bloquées, déjà prises en charge, en attente d’une autre carte ou assignées à quelqu’un d’autre.

Une prise en charge dure quatre heures, et les écritures de la session sur la carte la renouvellent. Déplacer la carte vers la colonne terminée ou l’archiver la libère.

Avant que la session s’arrête, demandez-lui une passation (dans Claude Code, `/punaise:handoff`). La session suivante, dans l’un ou l’autre client, part de cette passation.
