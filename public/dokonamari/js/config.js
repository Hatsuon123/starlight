// Deployment settings.
export const CONFIG = {
  // Where the page fetches what earlier players have taught the game, and
  // where answered rounds are sent so it can learn from them (see
  // netlify/functions/dokonamari.mjs). A round holds measured numbers and the
  // player's answer only; audio is never included. Set this to '' and nothing
  // leaves the device: the game then runs on its built-in knowledge alone.
  endpoint: '/api/dokonamari',
  version: 'proto-1',
};
