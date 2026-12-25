import { ReactNode, useEffect } from "react";
import { router } from "expo-router";
import { getKVStore } from "@/db/storage";
import { storageKey } from "@/constants";

interface AuthRouteProps {
  children: ReactNode;
}

export default function InitRoute({ children }: AuthRouteProps) {

  useEffect(() => {
    if(!getKVStore(storageKey.DID_AGREE)) {
      router.replace("/profile/term-of-use")
      return;
    }
    if(!!getKVStore(storageKey.MY_NAME)){
      router.replace("/conversations");
      return
    }
    if(!!getKVStore(storageKey.MY_ID)) {
      router.replace("/profile/name")
      return
    }
    router.replace("/auth");
  }, []);

  return <>{children}</>;
}
