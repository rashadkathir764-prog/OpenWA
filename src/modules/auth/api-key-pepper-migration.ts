import { In, Repository } from 'typeorm';
import { hashApiKey } from './api-key-hash';
import { ApiKey } from './entities/api-key.entity';

export type ApiKeyPepperMigrationResult = 'not_requested' | 'already_current' | 'migrated';

interface ApiKeyPepperEnv {
  API_MASTER_KEY?: string;
  API_KEY_PEPPER?: string;
  API_KEY_PREVIOUS_PEPPER?: string;
}

const present = (value: string | undefined): value is string => Boolean(value?.trim());

/**
 * Re-hash the configured API master key during a deliberate pepper rotation.
 *
 * This is intentionally NOT a dual-pepper authentication fallback. Only the raw
 * `API_MASTER_KEY` is known at boot, so only its exact previous hash can move to
 * the current pepper. Ordinary transport keys remain invalid until re-issued.
 * The compare-and-set runs inside one DB transaction and any ambiguous/missing
 * state aborts startup instead of silently accepting stale credentials.
 */
export async function migrateApiMasterKeyPepper(
  repository: Repository<ApiKey>,
  env: ApiKeyPepperEnv = process.env,
): Promise<ApiKeyPepperMigrationResult> {
  const previousPepper = env.API_KEY_PREVIOUS_PEPPER;
  if (!present(previousPepper)) return 'not_requested';

  const currentPepper = env.API_KEY_PEPPER;
  const masterKey = env.API_MASTER_KEY;
  if (!present(currentPepper) || !present(masterKey)) {
    throw new Error(
      'API key pepper migration requires API_MASTER_KEY and API_KEY_PEPPER when API_KEY_PREVIOUS_PEPPER is set',
    );
  }
  if (currentPepper === previousPepper) {
    throw new Error('API_KEY_PREVIOUS_PEPPER must differ from API_KEY_PEPPER');
  }

  const previousHash = hashApiKey(masterKey, previousPepper);
  const currentHash = hashApiKey(masterKey, currentPepper);

  return repository.manager.transaction(async manager => {
    const transactionalRepository = manager.getRepository(ApiKey);
    const matches = await transactionalRepository.findBy({ keyHash: In([previousHash, currentHash]) });
    const previousMatches = matches.filter(key => key.keyHash === previousHash);
    const currentMatches = matches.filter(key => key.keyHash === currentHash);

    if (currentMatches.length === 1 && previousMatches.length === 0) {
      return 'already_current';
    }
    if (currentMatches.length !== 0 || previousMatches.length !== 1) {
      throw new Error(
        previousMatches.length === 0 && currentMatches.length === 0
          ? 'API key pepper migration failed: previous master key hash was not found'
          : 'API key pepper migration failed: ambiguous master key hash state',
      );
    }

    const result = await transactionalRepository.update(
      { id: previousMatches[0].id, keyHash: previousHash },
      { keyHash: currentHash },
    );
    if (result.affected !== 1) {
      throw new Error('API key pepper migration failed: master key hash changed concurrently');
    }

    return 'migrated';
  });
}
