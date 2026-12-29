// F.Bus / S.Port physical IDs, mirroring drivers/fbus_sensor.h in the firmware.

// Physical IDs run from 0x00 to 0x1A
export const FBUS_MAX_PHYSICAL_ID = 0x1b;
export const FBUS_INVALID_PHYSICAL_ID = 0xff;

// IDs the FC answers itself on the receiver's line: MSP and the FC's own sensors
export const FBUS_FC_MSP_PHYSICAL_ID = 0x0d;
export const FBUS_FC_COMMON_PHYSICAL_ID = 0x1b;

// Whether a sensor with this physical ID can be forwarded to the radio.
// Mirrors fbusSensorIsForwardablePhysicalId().
export function isForwardablePhysicalId(physicalId) {
  return (
    Number.isInteger(physicalId) &&
    physicalId >= 0 &&
    physicalId < FBUS_MAX_PHYSICAL_ID &&
    physicalId !== FBUS_FC_MSP_PHYSICAL_ID &&
    physicalId !== FBUS_FC_COMMON_PHYSICAL_ID
  );
}

// The slot list with every ID that cannot be forwarded freed.
// Mirrors fbusSensorFixForwardedIds().
export function fixForwardedIds(physicalIds) {
  return physicalIds.map((id) =>
    id === FBUS_INVALID_PHYSICAL_ID || isForwardablePhysicalId(id)
      ? id
      : FBUS_INVALID_PHYSICAL_ID,
  );
}

// Two hex digits, as the FrSky tools and the XACT tab show physical IDs
export function formatPhysicalId(physicalId) {
  return physicalId.toString(16).toUpperCase().padStart(2, "0");
}
