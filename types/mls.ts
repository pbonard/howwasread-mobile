export interface MlsIdentity {
  memberId: string;
  clientId: string;
}

export interface ClaimedKeyPackage extends MlsIdentity {
  keyPackage: string;
}

export interface MlsCommit {
  epoch: number;
  fromId: string;
  fromClientId: string;
  commit: string;
}

export interface MlsWelcome {
  epoch: number;
  welcome: string;
}
