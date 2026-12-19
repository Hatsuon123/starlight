// Deployment settings.
export const CONFIG = {
  // Where finished rounds are sent so the model can learn from them. Empty
  // means nothing leaves the device. The payload holds measured numbers and
  // the player's answers only; audio is never included.
  endpoint: '',
  version: 'proto-1',
};
