/**
 * Query and mutation keys of the API layer, in one place so invalidation can match by prefix:
 *
 *   queryClient.invalidateQueries({ queryKey: apiKeys.player.all() })
 *
 * Keys never contain the owner token (React Query prints keys in dev warnings and devtools);
 * player keys carry `identityTag`, a short fingerprint of token + handle (see player.ts).
 */
const ROOT = ['nexus-api'] as const

export const apiKeys = {
  all: () => ROOT,
  player: {
    all: () => [...ROOT, 'player'] as const,
    /** Every /auth-status entry, whatever the identity. */
    authStatusAll: () => [...ROOT, 'player', 'auth-status'] as const,
    /** /auth-status for one identity ('' = no verified handle: the anonymous GET). */
    authStatus: (identityTag: string) => [...ROOT, 'player', 'auth-status', identityTag] as const,
    /** Mutation: verify a handle or an emergency key and store it (the player editor's 인증 button). */
    saveHandle: () => [...ROOT, 'player', 'save-handle'] as const,
  },
  feedback: {
    /** Mutation: POST /feedback. */
    submit: () => [...ROOT, 'feedback', 'submit'] as const,
  },
  update: {
    /** The app's own version.json (deploy update check). */
    version: () => [...ROOT, 'update', 'version'] as const,
  },
} as const
