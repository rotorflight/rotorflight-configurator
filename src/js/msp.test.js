import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MSP } from "@/js/msp.svelte.js";
import { MSPCodes } from "@/js/msp/MSPCodes.js";
import { mspHelper } from "@/js/msp/MSPHelper.js";
import { serial } from "@/js/serial.js";

// The transport and the reply handling are real, the rest of the app isn't needed.
vi.mock("@/js/configurator.svelte.js", () => ({ CONFIGURATOR: {} }));
vi.mock("@/js/fc.svelte.js", () => ({ FC: {} }));
vi.mock("@/js/gui.js", () => ({ GUI: {} }));
vi.mock("@/js/localization.js", () => ({ i18n: {} }));
vi.mock("@/js/main.js", () => ({}));
vi.mock("@/js/serial.js", () => ({
  serial: { connected: true, send: vi.fn() },
}));
vi.mock("@/js/serial_backend.js", () => ({}));
vi.mock("@/js/tabs/tabs.js", () => ({ TABS: {} }));
vi.mock("@/js/virtual_fc.js", () => ({}));

const CODE = MSPCodes.MSP2_SET_AUX_CHANNEL_NAME;

// An empty MSP v2 reply from the FC
function receive({ damaged = false } = {}) {
  const frame = new Uint8Array(MSP.encode_message_v2(CODE));
  frame[2] = MSP.symbols.FROM_MWC;
  if (damaged) frame[frame.length - 1] ^= 0xff;
  MSP.read({ data: frame.buffer });
}

describe("MSP.promiseRetry", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    serial.connected = true;
    serial.send.mockClear();
    MSP.listen(mspHelper.process_data.bind(mspHelper));
  });

  afterEach(() => {
    MSP.disconnect_cleanup();
    MSP.clearListeners();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("resolves with an intact reply, sent once", async () => {
    const request = MSP.promiseRetry(CODE, [0, 65]);
    receive();
    expect(await request).toMatchObject({ command: CODE, crcError: false });
    expect(serial.send).toHaveBeenCalledTimes(1);
  });

  it("sends the same request again after a damaged reply", async () => {
    const request = MSP.promiseRetry(CODE, [0, 65]);
    receive({ damaged: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(serial.send).toHaveBeenCalledTimes(2);
    expect(serial.send.mock.calls[1][0]).toEqual(serial.send.mock.calls[0][0]);

    receive();
    expect(await request).toMatchObject({ crcError: false });
    expect(MSP.callbacks).toHaveLength(0);
  });

  it("rejects when the connection is gone", async () => {
    const request = expect(MSP.promiseRetry(CODE, [0, 65])).rejects.toThrow(
      "cancelled",
    );
    serial.connected = false;
    await vi.advanceTimersByTimeAsync(2500);
    await request;
  });
});
