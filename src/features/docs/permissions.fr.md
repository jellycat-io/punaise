<!-- description: Les autorisations de chaque agent sur Punaise, leur contrôle à chaque requête, et pourquoi un lien de pull request ne demande aucun accès GitHub. -->

# Autorisations

Se connecter, autoriser un agent et lier une pull request sont trois choses distinctes. Aucune ne donne accès par le biais des autres.

## La page de consentement

Un agent obtient son accès sur la page de consentement de Punaise, la première fois qu’il se connecte. Vous vous connectez, puis vous cochez, pour ce client, les espaces de travail qu’il peut atteindre parmi les vôtres, les actions qu’il peut y faire, et s’il peut créer des espaces de travail :

| Action | Ce qu’elle couvre |
| --- | --- |
| Lire | Lire les cartes, les colonnes, les étiquettes et les jalons. |
| Commenter | Les commentaires et les passations, ajouter des liens de pull request, et retirer ceux qu’il a ajoutés. |
| Prendre en charge des cartes | Prendre une carte en charge, `next_card` (avec Lire), et renouveler ou libérer sa propre prise en charge. |
| Gérer les cartes | Déplacer, archiver et modifier les cartes, leurs listes de contrôle et leurs critères d’acceptation, et les dépendances entre elles. |
| Créer | Créer des cartes, avec leurs étiquettes, leur liste de contrôle et leurs critères d’acceptation dans le même appel. |
| Gérer le tableau | Les colonnes, les étiquettes et les jalons. |
| Gérer l’espace de travail | Renommer l’espace de travail, et définir ou effacer son dépôt GitHub. Seulement si vous en êtes propriétaire. |
| Trans&shy;mettre la consom&shy;mation de tokens | Envoyer le nombre de tokens qu’une session a utilisés pendant qu’elle avait une carte en charge, par modèle. Uniquement avec le plugin Claude Code. |

La page coche d’abord Lire, Commenter, Prendre en charge des cartes et Gérer les cartes, et laisse Créer, Gérer le tableau, Gérer l’espace de travail, Transmettre la consommation de tokens et Créer des espaces de travail décochées. Aucun client ne restaure ni ne supprime une carte, ne supprime un espace de travail, ne relie l’application GitHub ni ne touche aux membres. Reprendre la prise en charge de quelqu’un d’autre se fait sur le web uniquement.

## Créer des espaces de travail

**Créer des espaces de travail** est une autorisation sur votre compte, pas sur un espace de travail. Avec elle, un agent ouvre un espace de travail en votre nom, avec son dépôt GitHub s’il en a un, et vous en êtes propriétaire. Dans cet espace, il obtient aussitôt sept actions :

- Lire
- Commenter
- Prendre en charge des cartes
- Gérer les cartes
- Créer
- Gérer le tableau
- Gérer l’espace de travail

Il n’obtient jamais ainsi Transmettre la consommation de tokens. Vous pouvez modifier ou retirer ces sept actions sur la page Connexions.

Un agent ne peut pas reprendre le nom d’un espace de travail que vous avez déjà. Il peut en avoir ouvert au plus 20 qui existent encore ; en supprimer un libère une place. Décocher la case empêche d’en créer d’autres, et ceux qu’il a ouverts gardent leur accès jusqu’à ce que vous le décochiez aussi.

Les paramètres d’un espace de travail affichent son historique : qui l’a créé, l’a renommé ou a changé son dépôt, et par quel client.

## Chaque requête vérifie les deux

Chaque requête porte un jeton qui vous nomme, vous et le client. La base de données ne la laisse passer que si vous êtes membre de l’espace de travail et que ce client détient l’autorisation pour cette action dans cet espace. Pour créer un espace de travail, elle vérifie l’autorisation sur votre compte. Claude Code et Codex ont chacun leurs propres autorisations.

## Les relevés de tokens

Quand **Transmettre la consommation de tokens** est cochée, le plugin Claude Code envoie de lui-même le nombre de tokens utilisés, et chaque carte peut indiquer ce qu’elle a coûté au moins. Tous les membres de l’espace de travail voient les tokens de la carte par modèle, son coût estimé et la date du dernier relevé, sans votre nom, mais l’activité de la carte indique qui l’a prise en charge. Décocher la case arrête l’envoi dès le relevé suivant. Ce qui a déjà été envoyé reste sur les cartes jusqu’à ce que vous le supprimiez, sur votre page de compte.

## Modifier et révoquer

La page Connexions liste chaque client, avec la date de sa connexion et de sa dernière utilisation. **Modifier l’accès** change sur place ses espaces de travail, ses actions et la possibilité d’en créer. **Révoquer** supprime ses autorisations et met fin à sa connexion : il doit redemander votre consentement. Les deux prennent effet à la requête suivante du client, quels que soient les jetons qu’il détient encore. Chaque autorisation accordée, modifiée ou retirée est inscrite dans un journal que vous êtes la seule personne à pouvoir lire.

## Qui a fait quoi

La base de données attribue chaque écriture à la personne et au client nommés dans le jeton, jamais à ce que dit la requête, et chaque écriture laisse une ligne dans l’activité de l’espace de travail, sauf les relevés de tokens. Un agent ne peut pas écrire sous un autre nom. Le serveur MCP refuse le jeton d’une session web : toute modification faite par lui nomme un client.

## Pull requests et GitHub

Coller le lien d’une pull request sur une carte, sur le web ou avec `link_card`, ne demande aucune permission GitHub : Punaise enregistre le propriétaire, le dépôt et le numéro, et n’appelle aucune API GitHub pour cela. Se connecter avec GitHub ne demande pas non plus d’accès aux dépôts.

Le statut d’un lien (ouvert, fusionné, ses vérifications) vient de l’application GitHub de Punaise, qu’un propriétaire d’espace de travail installe à part, sur les dépôts de son choix. Elle lit les pull requests, les vérifications et les métadonnées, en lecture seule ; elle n’a aucune permission d’écriture à accorder. Chaque lecture utilise un jeton créé pour cette seule requête et ce seul dépôt, jamais conservé. Sans l’application, les liens fonctionnent, sans statut.
