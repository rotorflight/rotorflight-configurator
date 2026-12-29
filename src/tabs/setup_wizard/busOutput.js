// Servos on a bus output (F.Bus or SBUS) for the setup wizard's bus step.
//
// From API 12.11 servo N is sent on PWM output N where the board has one
// and on channel N of a bus output when one is set up on a serial port
// (firmware flight/servos.c), so a bus output is what gives a model more
// servos than the board has pins.

// Serial port function bits (firmware io/serial.h): FUNCTION_SBUS_OUT and
// FUNCTION_FBUS_MASTER.
export const SBUS_OUT_FUNCTION = 1 << 18;
export const FBUS_OUT_FUNCTION = 1 << 19;
const BUS_FUNCTIONS = SBUS_OUT_FUNCTION | FBUS_OUT_FUNCTION;

// `channelsKey` is the channel count in FC.MIXER_CONFIG.
export const BUS_PROTOCOLS = {
  fbus: {
    mask: FBUS_OUT_FUNCTION,
    channels: [8, 12, 16, 24],
    channelsKey: "fbus_master_channels",
  },
  sbus: {
    mask: SBUS_OUT_FUNCTION,
    channels: [8, 12, 16],
    channelsKey: "sbus_out_channels",
  },
};

function maskOf(port) {
  return port?.functionMask ?? 0;
}

function plainSetMask(port, mask) {
  port.functionMask = mask;
}

// The port the protocol's bus output is on (any bus output without one), or
// null.
export function busPort(ports, protocol = null) {
  const mask = protocol ? (BUS_PROTOCOLS[protocol]?.mask ?? 0) : BUS_FUNCTIONS;
  return ports.find((port) => maskOf(port) & mask) ?? null;
}

// "fbus", "sbus" or null. F.Bus wins if a port list somehow has both.
export function busProtocol(ports) {
  if (ports.some((port) => maskOf(port) & FBUS_OUT_FUNCTION)) return "fbus";
  if (ports.some((port) => maskOf(port) & SBUS_OUT_FUNCTION)) return "sbus";
  return null;
}

// Identifier of the port whose connector is labelled SBUS, or null.
// `portNames` maps identifier -> connector name for the board design
// (PORT_NAMES_RF2[boardDesign]).
export function sbusConnectorIdentifier(portNames) {
  for (const [identifier, name] of Object.entries(portNames ?? {})) {
    if (/^S\.?BUS$/i.test(name)) return Number(identifier);
  }
  return null;
}

// Whether F.Bus on this port needs the pin swap. F.Bus runs half duplex on
// the UART's TX pin. A connector labelled SBUS is a receiver input, the
// UART's RX pin, so F.Bus only reaches it with the pins swapped.
export function needsPinSwap(portNames, port) {
  return !!port && port.identifier === sbusConnectorIdentifier(portNames);
}

// Takes every bus output off the ports. `setMask(port, mask)` stores a
// port's new function mask.
export function clearBusOutput(ports, setMask = plainSetMask) {
  for (const port of ports) {
    if (maskOf(port) & BUS_FUNCTIONS) {
      setMask(port, maskOf(port) & ~BUS_FUNCTIONS);
    }
  }
}

// Puts the protocol's bus output on `port`, and off every other port. The
// port must be free or already a bus output. Returns whether it was set.
export function setBusOutput(ports, port, protocol, setMask = plainSetMask) {
  const config = BUS_PROTOCOLS[protocol];
  if (!config || !port || maskOf(port) & ~BUS_FUNCTIONS) return false;
  clearBusOutput(ports, setMask);
  setMask(port, config.mask);
  return true;
}

// The port to offer first: the SBUS connector if it's free (or already the
// bus output), otherwise none.
export function recommendedPort(ports, portNames) {
  const identifier = sbusConnectorIdentifier(portNames);
  const port = ports.find((p) => p.identifier === identifier);
  if (!port || maskOf(port) & ~BUS_FUNCTIONS) return null;
  return port;
}
