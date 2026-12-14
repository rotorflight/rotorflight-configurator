// Channel value for "AUTO" in the channel dropdowns: not picked yet, and set
// to the next channel that moves. It only exists in the Configurator.
export const AUTO_CHANNEL = -1;

// Older versions could save AUTO, which the FC stores as an unsigned 255.
// Show those as AUTO again, so the user can see the channel was never set.
export function channelFromFc(channel) {
  return channel === 255 ? AUTO_CHANNEL : channel;
}
