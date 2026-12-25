import { MlsClient, utf8Decode } from '@react-native-mls/react-native-mls';
import {
  AESEncryptionKey,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
  randomUUID,
} from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { getSecureAsync, setSecure } from '@/db/storage';

const STATE_KEY_NAME = 'mlsStateKey';

let stateKey: AESEncryptionKey | undefined;
let mlsClient: MlsClient | undefined;

export function mlsIdentity(client: MlsClient): string {
  return utf8Decode(client.identity);
}

export function mlsClientId(client: MlsClient): string {
  return mlsIdentity(client).split(':')[1];
}

function stateFile(userId: string) {
  return new File(Paths.document, `mls-${userId}.bin`);
}

async function getStateKey(): Promise<AESEncryptionKey> {
  if (stateKey) {
    return stateKey;
  }
  const stored = await getSecureAsync(STATE_KEY_NAME);
  if (stored) {
    stateKey = await AESEncryptionKey.import(stored, 'hex');
    return stateKey;
  }
  const key = await AESEncryptionKey.generate();
  await setSecure(STATE_KEY_NAME, await key.encoded('hex'));
  stateKey = key;
  return key;
}

async function readState(userId: string): Promise<Uint8Array | undefined> {
  const file = stateFile(userId);
  if (!file.exists) {
    return undefined;
  }
  const key = await getStateKey();
  try {
    const sealed = AESSealedData.fromCombined(await file.bytes());
    return await aesDecryptAsync(sealed, key);
  } catch (e) {
    console.warn('mls: cannot decrypt saved state, starting fresh', e);
    return undefined;
  }
}

export async function loadMlsClient(userId: string): Promise<MlsClient> {
  if (mlsClient) {
    return mlsClient;
  }
  const state = await readState(userId);
  if (state) {
    mlsClient = MlsClient.restore(state);
    return mlsClient;
  }
  const client = MlsClient.create(`${userId}:${randomUUID()}`);
  await saveMlsClient(userId, client);
  mlsClient = client;
  return client;
}

export async function saveMlsClient(
  userId: string,
  client: MlsClient,
): Promise<void> {
  const state = client.exportState();
  const key = await getStateKey();
  const sealed = await aesEncryptAsync(state, key);
  const tmp = new File(Paths.document, `mls-${userId}.bin.tmp`);
  tmp.write(await sealed.combined());
  await tmp.move(stateFile(userId), { overwrite: true });
}

export async function createKeyPackages(
  userId: string,
  count: number,
): Promise<Uint8Array[]> {
  const client = await loadMlsClient(userId);
  const { keyPackages } = client.generateKeyPackages(count);
  await saveMlsClient(userId, client);
  return keyPackages;
}

export async function resetMls(userId: string): Promise<void> {
  mlsClient?.dispose();
  mlsClient = undefined;
  const file = stateFile(userId);
  if (file.exists) {
    file.delete();
  }
}
