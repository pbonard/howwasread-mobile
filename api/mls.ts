import { axiosInstance } from "@/api/axios";
import {
  ClaimedKeyPackage,
  MlsCommit,
  MlsIdentity,
  MlsWelcome,
} from "@/types/mls";

export async function registerMlsClient(body: {
  deviceId: string;
  clientId: string;
}): Promise<number> {
  const { data } = await axiosInstance.post("/chat/mls/clients", body);
  return data.keyPackageCount;
}

export async function unregisterMlsClient(deviceId: string): Promise<void> {
  await axiosInstance.delete("/chat/mls/clients", { params: { deviceId } });
}

export async function getMlsClients(
  toIdType: string,
  toId: string,
): Promise<MlsIdentity[]> {
  const { data } = await axiosInstance.get("/chat/mls/clients", {
    params: { toIdType, toId },
  });
  return data;
}

export async function uploadKeyPackages(body: {
  clientId: string;
  keyPackages: string[];
}): Promise<void> {
  await axiosInstance.post("/chat/mls/key-packages", body);
}

export async function claimKeyPackages(body: {
  toIdType: string;
  toId: string;
  clients: MlsIdentity[];
}): Promise<ClaimedKeyPackage[]> {
  const { data } = await axiosInstance.post(
    "/chat/mls/key-packages/claim",
    body,
  );
  return data;
}

export async function getMlsEpoch(
  toIdType: string,
  toId: string,
): Promise<number> {
  const { data } = await axiosInstance.get("/chat/mls/epoch", {
    params: { toIdType, toId },
  });
  return data.epoch;
}

export async function getMlsGroupInfo(
  toIdType: string,
  toId: string,
): Promise<string | null> {
  const { data } = await axiosInstance.get("/chat/mls/group-info", {
    params: { toIdType, toId },
  });
  return data?.groupInfo ?? null;
}

export async function sendMlsCommit(body: {
  toIdType: string;
  toId: string;
  clientId: string;
  epoch: number;
  commit: string;
  welcome?: string;
  added?: MlsIdentity[];
  groupInfo: string;
}): Promise<void> {
  await axiosInstance.post("/chat/mls/commits", body);
}

export async function getMlsCommits(
  toIdType: string,
  toId: string,
  from: number,
): Promise<MlsCommit[]> {
  const { data } = await axiosInstance.get("/chat/mls/commits", {
    params: { toIdType, toId, from },
  });
  return data;
}

export async function getMlsWelcome(
  toIdType: string,
  toId: string,
  clientId: string,
): Promise<MlsWelcome | null> {
  const { data } = await axiosInstance.get("/chat/mls/welcome", {
    params: { toIdType, toId, clientId },
  });
  return data ?? null;
}
