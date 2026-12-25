import { roomType } from "@/constants";
import { MlsIdentity } from "@/types/mls";

export function identityOf(c: MlsIdentity): string {
  return `${c.memberId}:${c.clientId}`;
}

export function groupIdOf(
  userId: string,
  toIdType: string,
  toId: string,
): string {
  if (toIdType === roomType.PERSONAL) {
    const [a, b] = [userId, toId].sort();
    return `p:${a}:${b}`;
  }
  return `g:${toId}`;
}
