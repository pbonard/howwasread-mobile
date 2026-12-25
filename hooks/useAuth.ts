import { deleteSecure, removeKVStore, setSecure } from "@/db/storage";
import { storageKey } from "@/constants";
import { deleteAllMessages } from "@/db/message";
import { leaveMls } from "@/lib/mls/device";
import { withMls } from "@/lib/mls/queue";
import { closeMessagingSocket } from "@/lib/messaging";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSQLiteContext } from "expo-sqlite";
import { AxiosError } from "axios";
import Toast from "react-native-toast-message";
import {
  deleteAccount,
  forgetPassword,
  loginInWithEmail,
  logout,
  requestSMSOTP,
  setNewPassword,
  signInWithApple,
  signInWithGoogle,
  signUpWithEmail,
  verifyEmailOTP,
  verifySMSOTP,
} from "@/api/auth";

export function useSignupWithEmail() {
  return useMutation({
    mutationFn: signUpWithEmail,
    onSuccess: async (data) => {
      if (data.verificationId) {
        await setSecure(storageKey.VERIFICATION_ID, data.verificationId);
      }
      console.log("success to save verification Id");
    },
    onError: (error: AxiosError) => {
      Toast.show({
        type: "error",
        text1: String(error?.response?.data),
      });
    },
  });
}

export function useLoginWithEmail() {
  return useMutation({
    mutationFn: loginInWithEmail,
    onSuccess: async (data) => {
      if (data.verificationId) {
        await setSecure(storageKey.VERIFICATION_ID, data.verificationId);
        return;
      }
      if (data.sessionId) {
        await setSecure(storageKey.SESSION_ID, data.sessionId);
        return;
      }
      if (data.accessToken) {
        await setSecure(storageKey.ACCESS_TOKEN, data.accessToken);
      }
    },
    onError: (error: AxiosError) => {
      Toast.show({
        type: "error",
        text1: String(error?.response?.data),
      });
    },
  });
}

export function useRequestSMSOTP() {
  return useMutation({
    mutationFn: requestSMSOTP,
    onSuccess: async (data) => {
      await setSecure(storageKey.VERIFICATION_ID, data.verificationId);
      console.log("success to save verificationId");
    },
    onError: (error: AxiosError) => {
      Toast.show({
        type: "error",
        text1: String(error?.response?.data),
      });
    },
  });
}

export function useVerifyEmailOTP() {
  return useMutation({
    mutationFn: verifyEmailOTP,
    onSuccess: async (data) => {
      if (data.sessionId) {
        await setSecure(storageKey.SESSION_ID, data?.sessionId);
      }
    },
    onError: (error: AxiosError) => {
      Toast.show({
        type: "error",
        text1: String(error?.response?.data),
      });
    },
  });
}

export function useVerifySMSOTP() {
  return useMutation({
    mutationFn: verifySMSOTP,
    onSuccess: async (data) => {
      if (data.accessToken) {
        await setSecure(storageKey.ACCESS_TOKEN, data.accessToken);
      }
    },
    onError: (error: AxiosError) => {
      Toast.show({
        type: "error",
        text1: String(error?.response?.data),
      });
    },
  });
}

export function useSignInWithGoogle() {
  return useMutation({
    mutationFn: signInWithGoogle,
    onSuccess: async (data) => {
      if (data.sessionId) {
        await setSecure(storageKey.SESSION_ID, data.sessionId);
        return;
      }
      if (data.accessToken) {
        await setSecure(storageKey.ACCESS_TOKEN, data.accessToken);
      }
    },
    onError: (error: AxiosError) => {
      Toast.show({
        type: "error",
        text1: String(error?.response?.data),
      });
    },
  });
}

export function useSignInWithApple() {
  return useMutation({
    mutationFn: signInWithApple,
    onSuccess: async (data) => {
      if (data.sessionId) {
        await setSecure(storageKey.SESSION_ID, data.sessionId);
        return;
      }
      if (data.accessToken) {
        await setSecure(storageKey.ACCESS_TOKEN, data.accessToken);
      }
    },
    onError: (error: AxiosError) => {
      Toast.show({
        type: "error",
        text1: String(error?.response?.data),
      });
    },
  });
}

function useForgetSession() {
  const db = useSQLiteContext();
  const queryClient = useQueryClient();
  return async () => {
    // First, so that nothing still running saves a message after the delete.
    closeMessagingSocket();
    removeKVStore(storageKey.MY_ID);
    removeKVStore(storageKey.MY_NAME);
    removeKVStore(storageKey.RECENT_MESSAGE_ID);
    queryClient.clear();
    await deleteAllMessages(db);
    await deleteSecure(storageKey.ACCESS_TOKEN);
  };
}

export function useLogout() {
  const forgetSession = useForgetSession();
  return useMutation({
    mutationFn: async () => {
      await withMls(async () => {
        await leaveMls();
        await logout();
        await forgetSession();
      });
    },
    onError: (error: AxiosError) => {
      Toast.show({
        type: "error",
        text1: String(error?.response?.data),
      });
    },
  });
}

export function useDeleteAccount() {
  const forgetSession = useForgetSession();
  return useMutation({
    mutationFn: async () => {
      await withMls(async () => {
        await leaveMls();
        await deleteAccount();
        await forgetSession();
      });
    },
    onSuccess: () => {
      Toast.show({
        type: "success",
        text1: `Bye, see you.`,
      });
    },
    onError: (error: AxiosError) => {
      Toast.show({
        type: "error",
        text1: String(error?.response?.data),
      });
    },
  });
}

export function useForgetPassword() {
  return useMutation({
    mutationFn: forgetPassword,
    onSuccess: async (data) => {
      if (data.verificationId) {
        await setSecure(storageKey.VERIFICATION_ID, data.verificationId);
      }
      console.log("success to save verification Id");
    },
    onError: (error: AxiosError) => {
      Toast.show({
        type: "error",
        text1: String(error?.response?.data),
      });
    },
  });
}

export function useSetNewPassword() {
  return useMutation({
    mutationFn: setNewPassword,
    onError: (error: AxiosError) => {
      Toast.show({
        type: "error",
        text1: String(error?.response?.data),
      });
    },
  });
}