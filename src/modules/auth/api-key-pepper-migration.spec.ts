import { DataSource, Repository } from 'typeorm';
import { hashApiKey } from './api-key-hash';
import { migrateApiMasterKeyPepper } from './api-key-pepper-migration';
import { ApiKey, ApiKeyRole } from './entities/api-key.entity';

describe('migrateApiMasterKeyPepper', () => {
  let dataSource: DataSource;
  let repository: Repository<ApiKey>;

  const masterKey = 'master-key-under-test';
  const previousPepper = 'previous-pepper-under-test';
  const currentPepper = 'current-pepper-under-test';

  beforeEach(async () => {
    dataSource = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [ApiKey],
      synchronize: true,
    });
    await dataSource.initialize();
    repository = dataSource.getRepository(ApiKey);
  });

  afterEach(async () => {
    if (dataSource.isInitialized) await dataSource.destroy();
  });

  const insertKey = async (rawKey: string, pepper: string, name = 'key'): Promise<ApiKey> =>
    repository.save(
      repository.create({
        name,
        keyHash: hashApiKey(rawKey, pepper),
        keyPrefix: rawKey.slice(0, 12),
        role: ApiKeyRole.ADMIN,
      }),
    );

  it('atomically migrates only the API master key hash from the previous pepper to the current pepper', async () => {
    const master = await insertKey(masterKey, previousPepper, 'master');
    const transport = await insertKey('transport-key', previousPepper, 'transport');

    await expect(
      migrateApiMasterKeyPepper(repository, {
        API_MASTER_KEY: masterKey,
        API_KEY_PEPPER: currentPepper,
        API_KEY_PREVIOUS_PEPPER: previousPepper,
      }),
    ).resolves.toBe('migrated');

    expect((await repository.findOneByOrFail({ id: master.id })).keyHash).toBe(hashApiKey(masterKey, currentPepper));
    expect((await repository.findOneByOrFail({ id: transport.id })).keyHash).toBe(
      hashApiKey('transport-key', previousPepper),
    );
  });

  it('is idempotent when the master key is already hashed with the current pepper', async () => {
    const master = await insertKey(masterKey, currentPepper, 'master');

    await expect(
      migrateApiMasterKeyPepper(repository, {
        API_MASTER_KEY: masterKey,
        API_KEY_PEPPER: currentPepper,
        API_KEY_PREVIOUS_PEPPER: previousPepper,
      }),
    ).resolves.toBe('already_current');

    expect((await repository.findOneByOrFail({ id: master.id })).keyHash).toBe(hashApiKey(masterKey, currentPepper));
  });

  it('fails closed without changing rows when the previous master-key hash is absent', async () => {
    const transport = await insertKey('transport-key', previousPepper, 'transport');
    const before = (await repository.findOneByOrFail({ id: transport.id })).keyHash;

    await expect(
      migrateApiMasterKeyPepper(repository, {
        API_MASTER_KEY: masterKey,
        API_KEY_PEPPER: currentPepper,
        API_KEY_PREVIOUS_PEPPER: previousPepper,
      }),
    ).rejects.toThrow(/previous master key hash was not found/i);

    expect((await repository.findOneByOrFail({ id: transport.id })).keyHash).toBe(before);
  });
});
