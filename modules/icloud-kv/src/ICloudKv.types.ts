export type ChangeReason = 'server' | 'initial' | 'quota' | 'account' | 'unknown';

export type ChangeEventPayload = {
  reason: ChangeReason;
  keys: string[];
};

export type ICloudKvModuleEvents = {
  onChange: (params: ChangeEventPayload) => void;
};
