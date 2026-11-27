# Mon Carnet de Lecture

Application Express avec MongoDB, conçue pour fonctionner localement et sur Vercel.

## Démarrage local

1. Utiliser Node.js 22 ou plus récent.
2. Copier `.env.example` vers `.env`, puis remplacer les valeurs par une URI MongoDB et un secret aléatoire d'au moins 32 caractères.
3. Lancer `npm install`, puis `npm start`.
4. Ouvrir `http://localhost:3000`.

## Déploiement Vercel

Importer le dépôt GitHub dans Vercel. Vercel détecte l'application Express dans `server.js`. Dans les variables d'environnement du projet, configurer `MONGO_URI` et `SESSION_SECRET` pour les environnements utilisés. La base MongoDB doit accepter les connexions provenant de Vercel.

Les nouveaux mots de passe sont hachés. Les anciens comptes sont convertis lors de leur prochain login. Les livres déjà présents en base sans propriétaire ne sont pas associés automatiquement à un compte.
