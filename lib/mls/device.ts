import { MlsClient } from "@react-native-mls/react-native-mls";
import {
  registerMlsClient,
  unregisterMlsClient,
  uploadKeyPackages,
} from "@/api/mls";
import { storageKey } from "@/constants";
import {
  createKeyPackages,
  loadMlsClient,
  mlsClientId,
  resetMls,
} from "@/db/mls";
import { getKVStore, getSecureAsync } from "@/db/storage";
import { withMls } from "@/lib/mls/queue";
import { toBase64 } from "@/util/base64";

const KEY_PACKAGES_LOW = 10;
const KEY_PACKAGES_BATCH = 30;

export async function registerClient(
  userId: string,
  client: MlsClient,
): Promise<void> {
  const deviceId = await getSecureAsync(storageKey.DEVICE_ID);
  if (!deviceId) {
    return;
  }
  const clientId = mlsClientId(client);
  const count = await registerMlsClient({ deviceId, clientId });
  if (count >= KEY_PACKAGES_LOW) {
    return;
  }
  const keyPackages = await createKeyPackages(userId, KEY_PACKAGES_BATCH);
  await uploadKeyPackages({
    clientId,
    keyPackages: keyPackages.map(toBase64),
  });
}

export async function registerDevice(): Promise<void> {
  await withMls(async () => {
    // Read it here, not before: the user may log out while this waits.
    const userId = getKVStore(storageKey.MY_ID);
    if (!userId) {
      return;
    }
    await registerClient(userId, await loadMlsClient(userId));
  });
}

// Call it inside withMls, together with the rest of the logout.
export async function leaveMls(): Promise<void> {
  const deviceId = await getSecureAsync(storageKey.DEVICE_ID);
  if (deviceId) {
    await unregisterMlsClient(deviceId).catch((e) =>
      console.warn("mls: fail to unregister the device", e),
    );
  }
  await resetMls(getKVStore(storageKey.MY_ID));
}
