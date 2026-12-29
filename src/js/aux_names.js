// AUX channel names (firmware pg/aux_name.h): what each AUX channel is used
// for. The FC stores them, nothing in flight reads them.

// The longest name the firmware stores (AUX_CHANNEL_NAME_LENGTH)
export const AUX_NAME_LENGTH = 12;

// Cleans a name to what the firmware accepts: printable ASCII without "#"
// and "?" (the CLI would not take them back from a dump), no outer spaces, at
// most AUX_NAME_LENGTH characters. A lone "-" is the CLI's empty name.
export function cleanAuxName(name) {
  const cleaned = (name ?? "")
    .replace(/[^\x20-\x7E]|[#?]/g, "")
    .trim()
    .slice(0, AUX_NAME_LENGTH)
    .trim();
  return cleaned === "-" ? "" : cleaned;
}

// `label` with the name of AUX channel `aux` (0 = AUX1) after it, e.g.
// "AUX 1 (Arm)". `names` is FC.AUX_NAMES, null on firmware without names.
export function withAuxName(label, names, aux) {
  const name = names?.[aux];
  return name ? `${label} (${name})` : label;
}

// MSP2_GET_AUX_CHANNEL_NAMES: U8 channel count, U8 name length, then that many
// zero-padded bytes per channel. Null for an empty reply, which is what
// firmware without the message sends.
export function decodeAuxNames(bytes) {
  if (bytes.length < 2) return null;
  const [count, length] = bytes;
  return Array.from({ length: count }, (_, i) => {
    const start = 2 + i * length;
    const name = Array.from(bytes.slice(start, start + length));
    const end = name.indexOf(0);
    return String.fromCharCode(...(end < 0 ? name : name.slice(0, end)));
  });
}

export function encodeAuxNames(names) {
  return Uint8Array.from([
    names.length,
    AUX_NAME_LENGTH,
    ...names.flatMap((name) =>
      Array.from({ length: AUX_NAME_LENGTH }, (_, i) =>
        i < name.length ? name.charCodeAt(i) : 0,
      ),
    ),
  ]);
}

// MSP2_SET_AUX_CHANNEL_NAME: U8 channel, then the name (nothing clears it)
export function encodeAuxName(aux, name) {
  return [aux, ...Array.from(cleanAuxName(name), (c) => c.charCodeAt(0))];
}
