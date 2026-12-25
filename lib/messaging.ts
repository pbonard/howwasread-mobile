import { MessagingResponse } from "@/types/chat";
import {
  getKVStore,
  getSecureAsync,
  setKVStore,
  setSecure,
} from "@/db/storage";
import { storageKey, contentType } from "@/constants";
import { AxiosError } from "axios";
import { AppState, Platform } from "react-native";
import { getRecentMessages } from "@/api/chat";
import {
  deleteMessage,
  deleteMessagesBeforeQuit,
  downloadFiles,
  saveRecentMessage,
} from "@/db/message";
import { randomUUID } from "expo-crypto";
import {
  getDevicePushTokenAsync,
  getExpoPushTokenAsync,
  requestPermissionsAsync,
} from "expo-notifications";
import { registerNotification } from "@/api/notification";
import { setAudioModeAsync } from "expo-audio";
import { registerDevice } from "@/lib/mls/device";
import { decryptMessage } from "@/lib/mls/message";
import { withMls } from "@/lib/mls/queue";
import { type SQLiteDatabase } from "expo-sqlite";
import { GetProfileResponse } from "@/types/profile";

declare const WebSocket: {
  prototype: WebSocket;
  new (
    url: string,
    protocols?: string | string[] | null,
    options?: {
      headers?: { [header: string]: string };
      [key: string]: any;
    } | null,
  ): WebSocket;
};

let socket: WebSocket | null = null;

export function closeMessagingSocket(): void {
  socket?.close();
  socket = null;
}

async function setUpNotification(): Promise<void> {
  try {
    await setAudioModeAsync({
      allowsRecording: true,
      allowsBackgroundRecording: true,
      shouldPlayInBackground: true,
      shouldRouteThroughEarpiece: true,
      playsInSilentMode: true,
    });
    await requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: true,
        allowSound: true,
      },
    });
    await registerNotification({
      os: Platform.OS,
      devicePushToken:
        Platform.OS === "android"
          ? (await getDevicePushTokenAsync()).data
          : (await getExpoPushTokenAsync()).data,
    });
  } catch (error) {
    console.log(error);
  }
}

async function connectMessaging(
  db: SQLiteDatabase,
  profile: GetProfileResponse,
): Promise<void> {
  setUpNotification();

  // One queue job, so that a message the user sends meanwhile waits: sending moves the
  // group to the latest epoch, and the keys of the missed messages could be deleted.
  // Nothing may be awaited before it: connectIfClosed relies on it being queued at once.
  const missed = await withMls(async () => {
    // logged out, or logged in as someone else, while this was waiting
    if (getKVStore(storageKey.MY_ID) !== profile.id) {
      return [];
    }
    // sending needs it to register this device, so create it before a send can run
    if (!(await getSecureAsync(storageKey.DEVICE_ID))) {
      await setSecure(storageKey.DEVICE_ID, randomUUID());
    }
    const cursor =
      getKVStore(storageKey.RECENT_MESSAGE_ID) ||
      "00000000-0000-7000-8000-000000000000";
    // the server sends them room by room: oldest first, so the chat list puts the newest room on top
    const messages = (await getRecentMessages(cursor)).sort((a, b) =>
      a.id < b.id ? -1 : 1,
    );
    const myQuitMessages = messages.filter(
      (m) => m.contentType === contentType.QUIT,
    );
    const myDeleteMessages = messages.filter(
      (m) => m.contentType === contentType.DELETE,
    );
    for (const q of myQuitMessages) {
      await deleteMessagesBeforeQuit(db, q);
    }
    for (const d of myDeleteMessages) {
      await deleteMessage(db, d.contents[0]);
    }
    const wiped = (m: MessagingResponse) =>
      myQuitMessages.some((q) => q.roomId === m.roomId && q.id > m.id) ||
      myDeleteMessages.some((d) => d.contents[0] === m.id);
    const remaining = messages.filter(
      (m) =>
        m.contentType === contentType.QUIT ||
        m.contentType === contentType.DELETE ||
        !wiped(m),
    );
    for (const m of remaining) {
      if (
        m.contentType === contentType.QUIT ||
        m.contentType === contentType.DELETE ||
        m.contentType === contentType.AUDIO ||
        m.contentType === contentType.IMAGE ||
        m.contentType === contentType.VIDEO
      ) {
        continue;
      }
      // a message can be decrypted only once: save it right away
      await saveRecentMessage(db, await decryptMessage(db, m));
    }
    return remaining;
  });
  // Files are downloaded outside of the queue. recentMessageId moves only past what is
  // saved, so if the app is killed the next connection starts from there.
  for (const m of missed) {
    if (
      m.contentType === contentType.AUDIO ||
      m.contentType === contentType.IMAGE ||
      m.contentType === contentType.VIDEO
    ) {
      try {
        await downloadFiles(m);
      } catch (error) {
        // no network: stop here, the next connection starts from this message again
        if (!(error instanceof AxiosError) || !error.response) {
          throw error;
        }
        // the server refuses the file: trying again won't help, save it without the file
        console.warn("fail to download files", m.id, error);
      }
      if (getKVStore(storageKey.MY_ID) !== profile.id) {
        return;
      }
      await saveRecentMessage(db, m);
    }
    if (getKVStore(storageKey.MY_ID) !== profile.id) {
      return;
    }
    setKVStore(storageKey.RECENT_MESSAGE_ID, m.id);
  }
  registerDevice().catch((e) =>
    console.warn("mls: fail to register the device", e),
  );

  const accessToken = await getSecureAsync(storageKey.ACCESS_TOKEN);
  const deviceId = await getSecureAsync(storageKey.DEVICE_ID);
  if (getKVStore(storageKey.MY_ID) !== profile.id) {
    return;
  }
  closeMessagingSocket();
  socket = new WebSocket(
    `wss://${process.env.EXPO_PUBLIC_API_URL}/chat/messaging/connect`,
    undefined,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        // "X-User-Id": `${Platform.OS === "ios" ? localDevId.ios : localDevId.android}`,
        "Device-Id": deviceId,
      },
    },
  );
  socket.onmessage = async (event) => {
    const m: MessagingResponse = JSON.parse(event.data);
    console.log(m);
    if (
      m.contentType === contentType.AUDIO ||
      m.contentType === contentType.IMAGE ||
      m.contentType === contentType.VIDEO
    ) {
      await downloadFiles(m);
    }
    const message = await withMls(() => decryptMessage(db, m));
    if (getKVStore(storageKey.MY_ID) !== profile.id) {
      return;
    }
    await saveRecentMessage(db, message);
    setKVStore(storageKey.RECENT_MESSAGE_ID, m.id);
  };
}

let connectCurrent: (() => void) | null = null;

// Call it before sending: if the socket is closed, this queues fetching the missed
// messages, so a message sent through withMls after it waits until they are saved.
export function connectIfClosed(): void {
  if (!socket || socket.readyState >= 2) {
    connectCurrent?.();
  }
}

// Returns a function that stops reconnecting for this profile.
export function startMessaging(
  db: SQLiteDatabase,
  profile: GetProfileResponse,
): () => void {
  let connecting = false;
  let wasInBackground = false;

  const connect = async () => {
    if (connecting || getKVStore(storageKey.MY_ID) !== profile.id) {
      return;
    }
    connecting = true;
    closeMessagingSocket();
    try {
      await connectMessaging(db, profile);
    } catch (error) {
      console.warn("fail to connect messaging", error);
    } finally {
      connecting = false;
    }
  };

  setKVStore(storageKey.MY_ID, profile.id);
  setKVStore(storageKey.MY_NAME, profile.name);
  connectCurrent = connect;
  connect();
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "background") {
      wasInBackground = true;
      return;
    }
    if (state !== "active" || connecting) {
      return;
    }
    // After the background the socket may be dead while it still says it is open.
    if (wasInBackground) {
      wasInBackground = false;
      connect();
      return;
    }
    connectIfClosed();
  });
  return () => {
    subscription.remove();
    if (connectCurrent === connect) {
      connectCurrent = null;
    }
  };
}
