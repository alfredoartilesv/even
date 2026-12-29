import { loadClaudeKey, type SecretStore } from "../settings/secrets";

/**
 * The two ways to use Claude (You > Connections > Claude) are independent and can both be on:
 * Coach (the in-app chat) on the owner's own API key, and Claude's own apps through the health
 * connector, on their Claude plan (docs/users.md section 10). Coach shows once a key is saved on
 * this device (a rejected key still shows it, to fix), unless the owner switched it off.
 */
export async function chatAvailable(secrets: SecretStore): Promise<boolean> {
  return Boolean(await loadClaudeKey(secrets));
}
